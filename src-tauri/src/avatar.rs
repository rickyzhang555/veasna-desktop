//! Profile pictures (PROTOCOL §4.6): any common picture in, a 512 × 512 JPEG out. Decoding and
//! encoding again keeps only the pixels, so no metadata (EXIF, GPS, XMP, text chunks) is sent.

use image::{ImageReader, imageops::FilterType};
use std::io::Cursor;

/// Side of the square sent.
pub const SIDE: u32 = 512;
/// The protocol's limit for the picture's blob, with room for the blob's own overhead.
const MAX_BYTES: usize = 500 * 1024;
/// Pictures bigger than this are refused before decoding.
const MAX_INPUT: usize = 40 * 1024 * 1024;

/// Cuts the middle square of a picture, scales it to 512 × 512 and encodes it as JPEG.
pub fn square_jpeg(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() > MAX_INPUT {
        return Err("That picture is too big. Pick one under 40 MB.".into());
    }
    let img = ImageReader::new(Cursor::new(input))
        .with_guessed_format()
        .ok()
        .and_then(|r| r.decode().ok())
        .ok_or("That file isn't a picture Veasna Lite can read. Use a JPEG, PNG, WebP or GIF.")?;
    let (w, h) = (img.width(), img.height());
    let side = w.min(h);
    if side == 0 {
        return Err("That picture is empty.".into());
    }
    let square = img.crop_imm((w - side) / 2, (h - side) / 2, side, side);
    let rgb = square.resize_exact(SIDE, SIDE, FilterType::Lanczos3).to_rgb8();
    for quality in [85u8, 75, 60, 45] {
        let mut out = Vec::new();
        let enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality);
        rgb.write_with_encoder(enc).map_err(|_| "Could not prepare the picture.".to_string())?;
        if out.len() <= MAX_BYTES {
            return Ok(out);
        }
    }
    Err("Could not make that picture small enough. Try another one.".into())
}

/// Side of the public directory picture (PROTOCOL §2.7.5).
pub const THUMB_SIDE: u32 = 128;

/// A 128 × 128 WebP of a picture for the member directory, at most 16 KiB. WebP here is
/// lossless, so colours are reduced step by step until it fits.
pub fn thumb_webp(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() > MAX_INPUT {
        return Err("That picture is too big.".into());
    }
    let img =
        image::load_from_memory(input).map_err(|_| "Could not read your profile picture.".to_string())?;
    let (w, h) = (img.width(), img.height());
    let side = w.min(h);
    if side == 0 {
        return Err("That picture is empty.".into());
    }
    let small = img
        .crop_imm((w - side) / 2, (h - side) / 2, side, side)
        .resize_exact(THUMB_SIDE, THUMB_SIDE, FilterType::Lanczos3)
        .to_rgb8();
    for bits in [8u8, 6, 5, 4, 3] {
        let mask = 0xFFu8 << (8 - bits);
        let mut q = small.clone();
        q.pixels_mut().for_each(|p| p.0.iter_mut().for_each(|c| *c &= mask));
        let mut out = Vec::new();
        let enc = image::codecs::webp::WebPEncoder::new_lossless(&mut out);
        q.write_with_encoder(enc).map_err(|_| "Could not prepare the picture.".to_string())?;
        if out.len() <= veasna_proto::rep::MAX_THUMB {
            return Ok(out);
        }
    }
    Err("Could not make your picture small enough for the directory.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_picture_becomes_a_square_jpeg_without_metadata() {
        let img =
            image::RgbImage::from_fn(900, 600, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 90]));
        let mut png = Vec::new();
        img.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png).expect("png");
        let jpeg = square_jpeg(&png).expect("jpeg");
        assert_eq!(&jpeg[..2], &[0xFF, 0xD8]);
        // No EXIF (APP1) segment.
        assert!(!jpeg.windows(4).any(|w| w == b"Exif"));
        let back = image::load_from_memory(&jpeg).expect("decode");
        assert_eq!((back.width(), back.height()), (SIDE, SIDE));
        assert!(square_jpeg(b"not a picture").is_err());
    }

    #[test]
    fn a_noisy_photo_still_makes_a_small_directory_picture() {
        let mut seed = 7u32;
        let img = image::RgbImage::from_fn(600, 600, |_, _| {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12345);
            let b = seed.to_be_bytes();
            image::Rgb([b[0], b[1], b[2]])
        });
        let jpeg = square_jpeg(&{
            let mut png = Vec::new();
            img.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png).expect("png");
            png
        })
        .expect("jpeg");
        let webp = thumb_webp(&jpeg).expect("webp");
        assert!(webp.len() <= veasna_proto::rep::MAX_THUMB);
        assert_eq!(&webp[..4], b"RIFF");
        let back = image::load_from_memory(&webp).expect("decode");
        assert_eq!((back.width(), back.height()), (THUMB_SIDE, THUMB_SIDE));
    }
}
