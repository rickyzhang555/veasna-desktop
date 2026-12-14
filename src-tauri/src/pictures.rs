//! Pictures in chats, at the size they are shown.
//!
//! A file's bytes live only once on this computer, in the encrypted account database, under the
//! hash of its encrypted blob (PROTOCOL §5); a file that is already here is never asked for again.
//! The chat asks for a picture only when its message comes near the screen. This module turns the
//! file into a small JPEG at about the size shown (phone photos are 12 megapixels and more) and
//! keeps the most recently shown ones in memory, by blob hash and size, so the same picture in
//! two chats, or scrolled past twice, is decoded once. Nothing is written to disk: the decrypted
//! picture never leaves memory.

use std::collections::VecDeque;
use std::io::Cursor;
use std::sync::Mutex;

use base64::Engine;
use image::{DynamicImage, ImageDecoder, ImageReader, imageops::FilterType};

/// Total size of the kept data URLs.
const MAX_KEPT_BYTES: usize = 48 * 1024 * 1024;
/// Largest side asked for (a 2× screen showing a 320 px bubble wants 640).
pub const MAX_SIDE: u32 = 1280;
/// Smallest side asked for.
const MIN_SIDE: u32 = 64;

static KEPT: Mutex<Kept> = Mutex::new(Kept { items: VecDeque::new(), bytes: 0 });

struct Kept {
    /// Oldest first: (hash@side, data URL).
    items: VecDeque<(String, String)>,
    bytes: usize,
}

impl Kept {
    fn get(&mut self, key: &str) -> Option<String> {
        let i = self.items.iter().position(|(k, _)| k == key)?;
        let item = self.items.remove(i)?;
        let url = item.1.clone();
        self.items.push_back(item);
        Some(url)
    }

    fn put(&mut self, key: String, url: String) {
        self.bytes += url.len();
        self.items.push_back((key, url));
        while self.bytes > MAX_KEPT_BYTES {
            let Some((_, old)) = self.items.pop_front() else { break };
            self.bytes -= old.len();
        }
    }
}

/// The side to ask for, kept to a few steps so neighbouring sizes share one copy.
pub fn step(side: u32) -> u32 {
    let s = side.clamp(MIN_SIDE, MAX_SIDE);
    // 64, 128, 256, 384, 512, 768, 1024, 1280
    for v in [64, 128, 256, 384, 512, 768, 1024] {
        if s <= v {
            return v;
        }
    }
    MAX_SIDE
}

/// A kept picture for this blob at this side, if there is one.
pub fn kept(sha256_hex: &str, side: u32) -> Option<String> {
    KEPT.lock().ok()?.get(&format!("{sha256_hex}@{}", step(side)))
}

/// Makes the data URL of `bytes` scaled so its longer side is at most `side`, and keeps it.
/// GIFs stay as they are (they would stop moving); a picture that can't be read is shown as it is.
pub fn make(sha256_hex: &str, side: u32, mime: &str, bytes: &[u8]) -> String {
    let side = step(side);
    let url = if mime == "image/gif" {
        data_url(mime, bytes)
    } else {
        match scaled_jpeg(bytes, side) {
            Some(jpeg) => data_url("image/jpeg", &jpeg),
            None => data_url(mime, bytes),
        }
    };
    if let Ok(mut k) = KEPT.lock() {
        k.put(format!("{sha256_hex}@{side}"), url.clone());
    }
    url
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Decodes, turns the picture upright (EXIF orientation), scales it down to `side` and encodes
/// it as JPEG. None when it can't be read.
fn scaled_jpeg(bytes: &[u8], side: u32) -> Option<Vec<u8>> {
    let mut decoder = ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?.into_decoder().ok()?;
    let orientation = decoder.orientation().ok();
    let mut img = DynamicImage::from_decoder(decoder).ok()?;
    if let Some(o) = orientation {
        img.apply_orientation(o);
    }
    let img =
        if img.width().max(img.height()) > side { img.resize(side, side, FilterType::Triangle) } else { img };
    let mut out = Vec::new();
    let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85);
    img.to_rgb8().write_with_encoder(enc).ok()?;
    Some(out)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn jpeg(w: u32, h: u32) -> Vec<u8> {
        let img = image::RgbImage::from_fn(w, h, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 40]));
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), image::ImageFormat::Jpeg).unwrap();
        out
    }

    fn decoded(url: &str) -> DynamicImage {
        let b64 = url.split_once(',').unwrap().1;
        image::load_from_memory(&base64::engine::general_purpose::STANDARD.decode(b64).unwrap()).unwrap()
    }

    #[test]
    fn a_big_photo_is_shown_at_the_size_asked() {
        let url = make("aa", 400, "image/jpeg", &jpeg(3000, 2000));
        let img = decoded(&url);
        assert_eq!((img.width(), img.height()), (512, 341), "400 rounds up to the 512 step");
    }

    #[test]
    fn the_same_picture_is_made_once() {
        let first = make("bb", 300, "image/jpeg", &jpeg(1000, 1000));
        assert_eq!(kept("bb", 300).as_deref(), Some(first.as_str()));
        assert_eq!(kept("bb", 290).as_deref(), Some(first.as_str()), "same size step");
        assert!(kept("bb", 900).is_none(), "another size is another copy");
    }

    #[test]
    fn small_pictures_and_unreadable_files_stay_as_they_are() {
        let small = jpeg(100, 80);
        assert_eq!(decoded(&make("cc", 512, "image/jpeg", &small)).width(), 100);
        let junk = b"not a picture";
        assert!(make("dd", 512, "image/png", junk).starts_with("data:image/png;base64,"));
    }

    #[test]
    fn steps() {
        assert_eq!(step(1), 64);
        assert_eq!(step(500), 512);
        assert_eq!(step(5000), MAX_SIDE);
    }
}
