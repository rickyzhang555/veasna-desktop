//! The tiny picture that goes with a photo or video (PROTOCOL §5.4), so the other side's chat
//! shows it blurred, at its size, before the file arrives: a JPEG whose long side is at most
//! 96 px and which is at most 4 KiB.

use image::{DynamicImage, imageops::FilterType};
use veasna_proto::media::{THUMB_MAX_BYTES, THUMB_MAX_SIDE};

/// Long sides tried, largest first, and the JPEG qualities tried at each.
const SIDES: [u32; 3] = [THUMB_MAX_SIDE, 64, 40];
const QUALITIES: [u8; 3] = [60, 45, 30];

/// The thumbnail of a picture, or None when no small enough JPEG comes out.
pub fn thumb(img: &DynamicImage) -> Option<Vec<u8>> {
    if img.width() == 0 || img.height() == 0 {
        return None;
    }
    for side in SIDES {
        // A picture smaller than this is never made bigger.
        let small = if img.width().max(img.height()) > side {
            img.resize(side, side, FilterType::Triangle).to_rgb8()
        } else {
            img.to_rgb8()
        };
        for q in QUALITIES {
            let mut out = Vec::new();
            let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, q);
            if small.write_with_encoder(enc).is_err() {
                return None;
            }
            if out.len() <= THUMB_MAX_BYTES {
                return Some(out);
            }
        }
    }
    None
}

/// The thumbnail of a picture given as JPEG or PNG bytes (a video's first frame, drawn by the
/// window). None when it can't be read.
pub fn thumb_of_bytes(bytes: &[u8]) -> Option<Vec<u8>> {
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    reader.limits(limits);
    thumb(&reader.decode().ok()?)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use image::{GenericImageView, Rgb, RgbImage};

    /// Noise: the hardest kind of picture to make small.
    fn noisy(w: u32, h: u32) -> DynamicImage {
        let mut seed = 7u32;
        DynamicImage::ImageRgb8(RgbImage::from_fn(w, h, |_, _| {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            let b = seed.to_be_bytes();
            Rgb([b[0], b[1], b[2]])
        }))
    }

    #[test]
    fn a_thumbnail_is_a_small_jpeg_of_the_same_shape() {
        for (w, h) in [(4000, 3000), (720, 1280), (50, 20)] {
            let t = thumb(&noisy(w, h)).unwrap();
            assert!(t.len() <= THUMB_MAX_BYTES, "{} bytes", t.len());
            assert!(t.starts_with(&[0xFF, 0xD8, 0xFF]));
            let back = image::load_from_memory(&t).unwrap();
            let (tw, th) = back.dimensions();
            assert!(tw.max(th) <= THUMB_MAX_SIDE);
            // Same shape, give or take rounding.
            let ratio = |a: u32, b: u32| a as f64 / b as f64;
            assert!((ratio(tw, th) - ratio(w, h)).abs() < 0.1, "{tw}×{th} for {w}×{h}");
        }
    }

    #[test]
    fn a_frame_from_the_window_becomes_a_thumbnail() {
        let mut png = Vec::new();
        noisy(96, 54).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let t = thumb_of_bytes(&png).unwrap();
        assert!(t.len() <= THUMB_MAX_BYTES);
        assert!(thumb_of_bytes(b"not a picture").is_none());
    }
}
