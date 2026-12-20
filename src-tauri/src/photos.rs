//! Photos sent as media (veasna-desktop #44). A photo is drawn again before it is sent, the way
//! Nokor IM's apps send theirs: the long side is at most 2048 px (a smaller picture stays as it
//! is, and nothing is made bigger), the result is JPEG at quality 85, or PNG when something in it
//! is transparent. It is turned the right way up, and it carries no metadata: no EXIF, no
//! location. Only its colour profile is kept, so a wide-colour photo (every iPhone and Mac takes
//! them) keeps its colours. A file this module can't read is sent as it is.

use std::io::Cursor;

use image::{
    DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, ImageReader, Limits, imageops::FilterType,
};

/// The most a photo's long side is sent at.
pub const MAX_SIDE: u32 = 2048;
const QUALITY: u8 = 85;
/// The most this reads and draws again. A bigger file goes as it is.
pub const MAX_INPUT: u64 = 64 * 1024 * 1024;
/// Nothing is decoded that says it is bigger than this on a side.
const MAX_SOURCE_SIDE: u32 = 16_384;

/// The kinds of file that are sent as a photo: everything else always goes as it is.
pub fn is_photo(mime: &str) -> bool {
    matches!(mime, "image/jpeg" | "image/png" | "image/webp")
}

pub struct Photo {
    pub bytes: Vec<u8>,
    /// `image/jpeg` or `image/png`.
    pub mime: &'static str,
    /// `jpg` or `png`, for the file's name.
    pub extension: &'static str,
    pub width: u32,
    pub height: u32,
    /// The tiny picture that goes with it (PROTOCOL §5.4).
    pub thumb: Option<Vec<u8>>,
}

impl Photo {
    /// What the other side's chat shows before the photo arrives (PROTOCOL §5.4).
    pub fn preview(&self) -> veasna_core::media::Preview {
        veasna_core::media::Preview {
            width: Some(self.width),
            height: Some(self.height),
            duration_ms: None,
            thumb: self.thumb.clone(),
        }
    }
}

/// Draws a picture again as a photo. None when it is not a picture this can read: it then goes as
/// it is.
pub fn prepare(bytes: &[u8]) -> Option<Photo> {
    if bytes.len() as u64 > MAX_INPUT {
        return None;
    }
    let reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?;
    let format = reader.format();
    let mut decoder = reader.into_decoder().ok()?;
    // An animated picture would lose all but its first frame: that goes as it is.
    if format == Some(ImageFormat::WebP)
        && image::codecs::webp::WebPDecoder::new(Cursor::new(bytes)).ok()?.has_animation()
    {
        return None;
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SOURCE_SIDE);
    limits.max_image_height = Some(MAX_SOURCE_SIDE);
    decoder.set_limits(limits).ok()?;
    let orientation = decoder.orientation().ok();
    // The colours' meaning: without it, Display P3 colours would be read as sRGB and look dull.
    let icc = decoder.icc_profile().ok().flatten().filter(|p| !p.is_empty());
    let mut img = DynamicImage::from_decoder(decoder).ok()?;
    if let Some(o) = orientation {
        img.apply_orientation(o);
    }
    if img.width().max(img.height()) > MAX_SIDE {
        img = img.resize(MAX_SIDE, MAX_SIDE, FilterType::Triangle);
    }
    // 16-bit pictures are sent at 8 bits, which is how every app shows them.
    let rgba = img.into_rgba8();
    let (width, height) = (rgba.width(), rgba.height());
    let thumb = crate::preview::thumb(&DynamicImage::ImageRgba8(rgba.clone()));
    let transparent = rgba.pixels().any(|p| p.0[3] != 255);
    let format = if transparent { ImageFormat::Png } else { ImageFormat::Jpeg };
    let mut out = Vec::new();
    if format == ImageFormat::Jpeg {
        let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, QUALITY);
        if let Some(icc) = icc {
            enc.set_icc_profile(icc).ok()?;
        }
        DynamicImage::ImageRgba8(rgba).to_rgb8().write_with_encoder(enc).ok()?;
    } else {
        let mut enc = image::codecs::png::PngEncoder::new(&mut out);
        if let Some(icc) = icc {
            enc.set_icc_profile(icc).ok()?;
        }
        rgba.write_with_encoder(enc).ok()?;
    }
    let (mime, extension) = match format {
        ImageFormat::Png => ("image/png", "png"),
        _ => ("image/jpeg", "jpg"),
    };
    Some(Photo { bytes: out, mime, extension, width, height, thumb })
}

/// What is sent for a picture the person attached: the photo, or None when it goes as it is
/// (`keep_file`, another kind of file, or one this can't read).
pub fn from_bytes(bytes: &[u8], mime: &str, keep_file: bool) -> Option<Photo> {
    if keep_file || !is_photo(mime) { None } else { prepare(bytes) }
}

/// The same for a file on this computer. One over `MAX_INPUT` is left alone without being read.
pub fn from_file(path: &std::path::Path, len: u64, mime: &str, keep_file: bool) -> Option<Photo> {
    if len > MAX_INPUT {
        return None;
    }
    from_bytes(&std::fs::read(path).ok()?, mime, keep_file)
}

/// The name a photo is sent under: the file's own name with the photo's extension.
pub fn name_for(file_name: &str, photo: &Photo) -> String {
    let stem = std::path::Path::new(file_name).file_stem().map(|s| s.to_string_lossy().into_owned());
    match stem {
        Some(stem) if !stem.trim().is_empty() => format!("{stem}.{}", photo.extension),
        _ => format!("photo.{}", photo.extension),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use image::GenericImageView;

    fn jpeg(w: u32, h: u32) -> Vec<u8> {
        let img = image::RgbImage::from_fn(w, h, |x, y| image::Rgb([(x % 256) as u8, (y % 256) as u8, 40]));
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Jpeg).unwrap();
        out
    }

    fn png(w: u32, h: u32, alpha: impl Fn(u32, u32) -> u8) -> Vec<u8> {
        let img = image::RgbaImage::from_fn(w, h, |x, y| {
            image::Rgba([(x % 256) as u8, 30, (y % 256) as u8, alpha(x, y)])
        });
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png).unwrap();
        out
    }

    fn decoded(photo: &Photo) -> DynamicImage {
        image::load_from_memory(&photo.bytes).unwrap()
    }

    /// `jpeg` with an EXIF segment in front that turns it `orientation` (6: a quarter turn to the right).
    fn with_exif_orientation(jpeg: &[u8], orientation: u16) -> Vec<u8> {
        assert!(jpeg.starts_with(&[0xff, 0xd8]));
        // EXIF, then a little-endian TIFF header with one entry: the orientation.
        let mut tiff = vec![
            0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00,
            0x00, 0x00,
        ];
        tiff.extend_from_slice(&orientation.to_le_bytes());
        tiff.extend_from_slice(&[0, 0, 0, 0, 0, 0, 0, 0]);
        let mut payload = b"Exif\0\0".to_vec();
        payload.extend_from_slice(&tiff);
        let mut out = vec![0xff, 0xd8, 0xff, 0xe1];
        out.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
        out.extend_from_slice(&payload);
        out.extend_from_slice(&jpeg[2..]);
        out
    }

    #[test]
    fn a_big_photo_is_sent_at_2048_px_on_its_long_side() {
        let photo = prepare(&jpeg(4000, 3000)).unwrap();
        assert_eq!((photo.width, photo.height), (2048, 1536));
        assert_eq!((photo.mime, photo.extension), ("image/jpeg", "jpg"));
        assert!(photo.bytes.starts_with(&[0xff, 0xd8]), "a JPEG");
        assert_eq!(decoded(&photo).dimensions(), (2048, 1536));
    }

    #[test]
    fn a_photo_carries_its_preview() {
        let photo = prepare(&jpeg(3000, 1500)).unwrap();
        let p = photo.preview();
        assert_eq!((p.width, p.height), (Some(2048), Some(1024)));
        let thumb = p.thumb.unwrap();
        assert!(thumb.len() <= veasna_proto::media::THUMB_MAX_BYTES);
        let t = image::load_from_memory(&thumb).unwrap();
        assert_eq!((t.width(), t.height()), (96, 48));
    }

    #[test]
    fn a_small_photo_is_not_made_bigger() {
        let photo = prepare(&jpeg(800, 600)).unwrap();
        assert_eq!((photo.width, photo.height), (800, 600));
        let tall = prepare(&jpeg(600, 5000)).unwrap();
        assert_eq!(tall.height, 2048, "the long side is the tall one");
        assert!((245..=246).contains(&tall.width), "kept in proportion: {}", tall.width);
    }

    #[test]
    fn a_transparent_picture_stays_a_png_and_an_opaque_one_becomes_a_jpeg() {
        let clear = prepare(&png(64, 48, |_, _| 255)).unwrap();
        assert_eq!((clear.mime, clear.extension), ("image/jpeg", "jpg"), "nothing transparent in it");
        let hole = prepare(&png(64, 48, |x, y| if (x, y) == (10, 10) { 0 } else { 255 })).unwrap();
        assert_eq!((hole.mime, hole.extension), ("image/png", "png"));
        assert_eq!(decoded(&hole).dimensions(), (64, 48));
        assert_eq!(decoded(&hole).get_pixel(10, 10).0[3], 0, "the transparent pixel is kept");
    }

    #[test]
    fn the_photo_is_turned_upright_and_carries_no_exif() {
        let turned = prepare(&with_exif_orientation(&jpeg(400, 200), 6)).unwrap();
        assert_eq!((turned.width, turned.height), (200, 400), "a quarter turn to the right");
        assert!(!turned.bytes.windows(4).any(|w| w == b"Exif"), "no EXIF in what is sent");
        let big = prepare(&with_exif_orientation(&jpeg(3000, 1000), 6)).unwrap();
        assert_eq!(big.height, 2048);
        assert!((682..=683).contains(&big.width), "kept in proportion: {}", big.width);
    }

    /// A made-up colour profile: what matters is that the same bytes come out.
    fn icc() -> Vec<u8> {
        (0..600u32).map(|i| (i * 7 % 251) as u8).collect()
    }

    #[test]
    fn the_colour_profile_is_kept() {
        let mut src = Vec::new();
        let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut src, 95);
        enc.set_icc_profile(icc()).unwrap();
        image::RgbImage::from_pixel(3000, 1000, image::Rgb([200, 40, 40])).write_with_encoder(enc).unwrap();
        let photo = prepare(&src).unwrap();
        assert_eq!(photo.width, 2048);
        let mut dec = ImageReader::new(Cursor::new(&photo.bytes))
            .with_guessed_format()
            .unwrap()
            .into_decoder()
            .unwrap();
        assert_eq!(dec.icc_profile().unwrap(), Some(icc()), "the JPEG keeps it");

        let mut src = Vec::new();
        let mut enc = image::codecs::png::PngEncoder::new(&mut src);
        enc.set_icc_profile(icc()).unwrap();
        image::RgbaImage::from_pixel(40, 30, image::Rgba([1, 2, 3, 0])).write_with_encoder(enc).unwrap();
        let photo = prepare(&src).unwrap();
        assert_eq!(photo.mime, "image/png");
        let mut dec = ImageReader::new(Cursor::new(&photo.bytes))
            .with_guessed_format()
            .unwrap()
            .into_decoder()
            .unwrap();
        assert_eq!(dec.icc_profile().unwrap(), Some(icc()), "the PNG keeps it");

        let plain = prepare(&jpeg(64, 64)).unwrap();
        let mut dec = ImageReader::new(Cursor::new(&plain.bytes))
            .with_guessed_format()
            .unwrap()
            .into_decoder()
            .unwrap();
        assert_eq!(dec.icc_profile().unwrap(), None, "and none is added");
    }

    #[test]
    fn a_16_bit_picture_is_sent_at_8_bits() {
        let img = image::ImageBuffer::from_fn(40, 30, |_, _| image::LumaA([30_000u16, 65_535u16]));
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png).unwrap();
        let photo = prepare(&out).unwrap();
        assert_eq!(photo.mime, "image/jpeg", "nothing transparent in it");
        assert_eq!(decoded(&photo).dimensions(), (40, 30));
    }

    #[test]
    fn what_is_not_sent_as_a_photo() {
        assert!(is_photo("image/jpeg") && is_photo("image/png") && is_photo("image/webp"));
        for other in ["image/gif", "image/heic", "image/svg+xml", "video/mp4", "application/pdf"] {
            assert!(!is_photo(other), "{other}");
        }
        assert!(prepare(b"not a picture").is_none());
        assert!(prepare(&[]).is_none());
        // A file over the input limit is left alone, whatever it holds.
        let mut oversized = jpeg(64, 64);
        oversized.resize(MAX_INPUT as usize + 1, 0);
        assert!(prepare(&oversized).is_none());
    }

    #[test]
    fn a_file_goes_as_a_photo_only_when_it_is_one_and_nobody_asked_for_the_original() {
        let dir = tempfile::tempdir().unwrap();
        let picture = dir.path().join("holiday.jpg");
        std::fs::write(&picture, jpeg(3000, 2000)).unwrap();
        let len = std::fs::metadata(&picture).unwrap().len();
        let photo = from_file(&picture, len, "image/jpeg", false).unwrap();
        assert_eq!((photo.width, photo.height), (2048, 1365));
        assert!(from_file(&picture, len, "image/jpeg", true).is_none(), "the original was asked for");
        assert!(from_file(&picture, len, "image/gif", false).is_none(), "another kind of file");
        assert!(from_file(&picture, len + MAX_INPUT, "image/jpeg", false).is_none(), "too big");
        assert!(from_file(&dir.path().join("missing.jpg"), 10, "image/jpeg", false).is_none(), "not there");
        let notes = dir.path().join("notes.pdf");
        std::fs::write(&notes, b"%PDF-1.4").unwrap();
        assert!(from_file(&notes, 8, "application/pdf", false).is_none());
        assert!(from_bytes(&jpeg(64, 64), "image/jpeg", true).is_none());
        assert!(from_bytes(b"not a picture", "image/jpeg", false).is_none());
    }

    #[test]
    fn the_photo_keeps_the_files_name_with_its_own_extension() {
        let photo = prepare(&jpeg(64, 64)).unwrap();
        assert_eq!(name_for("Holiday.PNG", &photo), "Holiday.jpg");
        assert_eq!(name_for("notes.tar.gz", &photo), "notes.tar.jpg");
        assert_eq!(name_for(".hidden", &photo), ".hidden.jpg", "a dot file keeps its name");
        assert_eq!(name_for("", &photo), "photo.jpg");
        assert_eq!(name_for("   .jpg", &photo), "photo.jpg");
    }
}
