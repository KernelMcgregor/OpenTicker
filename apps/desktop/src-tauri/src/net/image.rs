//! Limits on images from sources (logos, #126), checked before anything decodes them: a logo is
//! untrusted, and a small file can declare a huge image (a 20000×20000 PNG decodes to 1.6 GB). The
//! format and size come from the file's header alone; the pixels are decoded later, small, by the
//! ticker (`decodeLogo` in `packages/core`).

/// Image bodies larger than this are refused (logos are a few KB to ~100 KB). Kept in step with
/// `MAX_LOGO_BYTES` in `packages/core/src/led/logo-decode.ts`.
pub const MAX_IMAGE_BYTES: usize = 512 * 1024;

/// The longest side accepted, in pixels; 4096 × 4096 is the renderer's `MAX_SOURCE_PIXELS`. Kept in
/// step with `MAX_LOGO_SIDE` in `logo-decode.ts`. This is what bounds a decode: at most 64 MB RGBA.
pub const MAX_IMAGE_SIDE: u32 = 4096;

/// The formats accepted. Not SVG: it's a document that can carry script, not pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageFormat {
    Png,
    Jpeg,
    Gif,
    Webp,
}

impl ImageFormat {
    /// The media type for this format.
    pub fn mime(self) -> &'static str {
        match self {
            ImageFormat::Png => "image/png",
            ImageFormat::Jpeg => "image/jpeg",
            ImageFormat::Gif => "image/gif",
            ImageFormat::Webp => "image/webp",
        }
    }

    /// Whether a `Content-Type` header names one of the accepted formats (parameters ignored).
    pub fn is_accepted_mime(content_type: &str) -> bool {
        let mime = content_type.split(';').next().unwrap_or_default().trim();
        [Self::Png, Self::Jpeg, Self::Gif, Self::Webp]
            .iter()
            .any(|f| mime.eq_ignore_ascii_case(f.mime()))
    }
}

/// What an image's header says, once it passed [`check`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ImageInfo {
    pub format: ImageFormat,
    pub width: u32,
    pub height: u32,
}

/// Why an image was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageError {
    /// More than [`MAX_IMAGE_BYTES`].
    TooLarge,
    /// Not PNG, JPEG, GIF or WebP, or a header too short or broken to give a size.
    NotAnImage,
    /// A side of 0 or over [`MAX_IMAGE_SIDE`].
    BadDimensions { width: u32, height: u32 },
}

impl std::fmt::Display for ImageError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ImageError::TooLarge => write!(f, "image larger than {MAX_IMAGE_BYTES} bytes"),
            ImageError::NotAnImage => write!(f, "not a PNG, JPEG, GIF or WebP image"),
            ImageError::BadDimensions { width, height } => write!(
                f,
                "image is {width}×{height}; sides must be 1 to {MAX_IMAGE_SIDE}"
            ),
        }
    }
}

impl std::error::Error for ImageError {}

/// Checks `body`'s size, format and dimensions from its header, without decoding it.
pub fn check(body: &[u8]) -> Result<ImageInfo, ImageError> {
    if body.len() > MAX_IMAGE_BYTES {
        return Err(ImageError::TooLarge);
    }
    let (format, width, height) = png(body)
        .map(|s| (ImageFormat::Png, s))
        .or_else(|| jpeg(body).map(|s| (ImageFormat::Jpeg, s)))
        .or_else(|| gif(body).map(|s| (ImageFormat::Gif, s)))
        .or_else(|| webp(body).map(|s| (ImageFormat::Webp, s)))
        .map(|(f, (w, h))| (f, w, h))
        .ok_or(ImageError::NotAnImage)?;
    let side = 1..=MAX_IMAGE_SIDE;
    if !side.contains(&width) || !side.contains(&height) {
        return Err(ImageError::BadDimensions { width, height });
    }
    Ok(ImageInfo {
        format,
        width,
        height,
    })
}

fn u16_be(b: &[u8], at: usize) -> Option<u32> {
    Some(u16::from_be_bytes(b.get(at..at + 2)?.try_into().ok()?).into())
}

fn u16_le(b: &[u8], at: usize) -> Option<u32> {
    Some(u16::from_le_bytes(b.get(at..at + 2)?.try_into().ok()?).into())
}

fn u24_le(b: &[u8], at: usize) -> Option<u32> {
    let s = b.get(at..at + 3)?;
    Some(u32::from(s[0]) | u32::from(s[1]) << 8 | u32::from(s[2]) << 16)
}

/// PNG: the signature, then the IHDR chunk, which must come first.
fn png(b: &[u8]) -> Option<(u32, u32)> {
    if !b.starts_with(b"\x89PNG\r\n\x1a\n") || b.get(12..16)? != b"IHDR" {
        return None;
    }
    let width = u32::from_be_bytes(b.get(16..20)?.try_into().ok()?);
    let height = u32::from_be_bytes(b.get(20..24)?.try_into().ok()?);
    Some((width, height))
}

/// JPEG: walks the segments to the first start-of-frame, which holds the size.
fn jpeg(b: &[u8]) -> Option<(u32, u32)> {
    if !b.starts_with(&[0xFF, 0xD8]) {
        return None;
    }
    let mut at = 2;
    loop {
        if *b.get(at)? != 0xFF {
            return None;
        }
        // Any number of 0xFF fill bytes may come before a marker.
        while *b.get(at)? == 0xFF {
            at += 1;
        }
        let marker = *b.get(at)?;
        at += 1;
        match marker {
            // Markers with no length: restart markers and TEM.
            0x01 | 0xD0..=0xD7 => continue,
            // End of image or start of scan before any frame: no size to read.
            0xD9 | 0xDA => return None,
            // Start of frame (every kind except DHT C4, JPG C8 and DAC CC).
            0xC0..=0xCF if !matches!(marker, 0xC4 | 0xC8 | 0xCC) => {
                return Some((u16_be(b, at + 5)?, u16_be(b, at + 3)?));
            }
            _ => at += usize::try_from(u16_be(b, at)?).ok()?,
        }
    }
}

/// GIF: the logical screen size, grown to hold every frame. A frame may claim to be larger than
/// the screen, and decoders enlarge the canvas to fit it, so each image descriptor is read too.
fn gif(b: &[u8]) -> Option<(u32, u32)> {
    if !b.starts_with(b"GIF87a") && !b.starts_with(b"GIF89a") {
        return None;
    }
    let (mut width, mut height) = (u16_le(b, 6)?, u16_le(b, 8)?);
    let packed = *b.get(10)?;
    let mut at = 13;
    if packed & 0x80 != 0 {
        at += 3 << ((packed & 7) + 1);
    }
    // Data sub-blocks: a length byte, that many bytes, until a 0 length.
    let skip_blocks = |mut at: usize| -> Option<usize> {
        loop {
            let len = usize::from(*b.get(at)?);
            at += 1 + len;
            if len == 0 {
                return Some(at);
            }
        }
    };
    let mut frames = 0;
    loop {
        match *b.get(at)? {
            // Extension: introducer, label, then sub-blocks.
            0x21 => at = skip_blocks(at + 2)?,
            // Image descriptor: its position and size, a local color table, then the LZW data.
            0x2C => {
                width = width.max(u16_le(b, at + 1)? + u16_le(b, at + 5)?);
                height = height.max(u16_le(b, at + 3)? + u16_le(b, at + 7)?);
                let local = *b.get(at + 9)?;
                at += 10;
                if local & 0x80 != 0 {
                    at += 3 << ((local & 7) + 1);
                }
                at = skip_blocks(at + 1)?;
                frames += 1;
            }
            // Trailer: done, if there was a frame to show.
            0x3B if frames > 0 => return Some((width, height)),
            _ => return None,
        }
    }
}

/// WebP: a RIFF container whose first chunk is lossy (VP8), lossless (VP8L) or extended (VP8X).
fn webp(b: &[u8]) -> Option<(u32, u32)> {
    if !b.starts_with(b"RIFF") || b.get(8..12)? != b"WEBP" {
        return None;
    }
    match b.get(12..16)? {
        b"VP8 " => {
            // Frame tag (3 bytes), start code, then 14-bit width and height.
            if b.get(23..26)? != [0x9D, 0x01, 0x2A] {
                return None;
            }
            Some((u16_le(b, 26)? & 0x3FFF, u16_le(b, 28)? & 0x3FFF))
        }
        b"VP8L" => {
            if *b.get(20)? != 0x2F {
                return None;
            }
            let bits = u32::from_le_bytes(b.get(21..25)?.try_into().ok()?);
            Some(((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1))
        }
        b"VP8X" => Some((u24_le(b, 24)? + 1, u24_le(b, 27)? + 1)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A PNG header claiming `width` × `height` (only the header: nothing here decodes pixels).
    fn png_header(width: u32, height: u32) -> Vec<u8> {
        let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        b.extend_from_slice(&width.to_be_bytes());
        b.extend_from_slice(&height.to_be_bytes());
        b.extend_from_slice(&[8, 6, 0, 0, 0, 0, 0, 0, 0]);
        b
    }

    fn jpeg_header(width: u16, height: u16) -> Vec<u8> {
        let mut b = vec![0xFF, 0xD8];
        // An APP0 segment to walk past, with fill bytes before the next marker.
        b.extend_from_slice(&[0xFF, 0xE0, 0x00, 0x06, b'J', b'F', b'I', b'F']);
        b.extend_from_slice(&[0xFF, 0xFF, 0xC2, 0x00, 0x11, 0x08]);
        b.extend_from_slice(&height.to_be_bytes());
        b.extend_from_slice(&width.to_be_bytes());
        b.extend_from_slice(&[3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
        b
    }

    /// A GIF with a `screen_w` × `screen_h` screen, a 2-color global table, a graphic control
    /// extension, and one frame of `frame_w` × `frame_h` at (0, 0) with a 2-entry local table.
    fn gif_file(screen_w: u16, screen_h: u16, frame_w: u16, frame_h: u16) -> Vec<u8> {
        let mut b = b"GIF89a".to_vec();
        b.extend_from_slice(&screen_w.to_le_bytes());
        b.extend_from_slice(&screen_h.to_le_bytes());
        b.extend_from_slice(&[0x80, 0, 0, 0, 0, 0, 255, 255, 255]);
        b.extend_from_slice(&[0x21, 0xF9, 4, 0, 0, 0, 0, 0]);
        b.extend_from_slice(&[0x2C, 0, 0, 0, 0]);
        b.extend_from_slice(&frame_w.to_le_bytes());
        b.extend_from_slice(&frame_h.to_le_bytes());
        b.extend_from_slice(&[0x80, 0, 0, 0, 255, 255, 255, 2, 2, 0x4C, 0x01, 0, 0x3B]);
        b
    }

    fn info(format: ImageFormat, width: u32, height: u32) -> Result<ImageInfo, ImageError> {
        Ok(ImageInfo {
            format,
            width,
            height,
        })
    }

    #[test]
    fn reads_the_size_of_each_format_from_its_header() {
        assert_eq!(
            check(&png_header(500, 250)),
            info(ImageFormat::Png, 500, 250)
        );
        assert_eq!(
            check(&jpeg_header(320, 200)),
            info(ImageFormat::Jpeg, 320, 200)
        );

        assert_eq!(
            check(&gif_file(320, 200, 320, 200)),
            info(ImageFormat::Gif, 320, 200)
        );

        let riff = |chunk: &[u8], payload: &[u8]| {
            let mut b = b"RIFF\0\0\0\0WEBP".to_vec();
            b.extend_from_slice(chunk);
            b.extend_from_slice(&[0; 4]);
            b.extend_from_slice(payload);
            b
        };
        let lossy = riff(
            b"VP8 ",
            &[0, 0, 0, 0x9D, 0x01, 0x2A, 0x40, 0x01, 0xC8, 0x00],
        );
        assert_eq!(check(&lossy), info(ImageFormat::Webp, 320, 200));
        // 14 bits of width - 1, then 14 of height - 1.
        let bits: u32 = 319 | (199 << 14);
        let mut lossless = vec![0x2F];
        lossless.extend_from_slice(&bits.to_le_bytes());
        assert_eq!(
            check(&riff(b"VP8L", &lossless)),
            info(ImageFormat::Webp, 320, 200)
        );
        let extended = riff(b"VP8X", &[0, 0, 0, 0, 0x3F, 0x01, 0x00, 0xC7, 0x00, 0x00]);
        assert_eq!(check(&extended), info(ImageFormat::Webp, 320, 200));
    }

    #[test]
    fn refuses_huge_or_empty_dimensions_before_decoding() {
        // A few dozen bytes that would decode to 1.6 GB.
        assert_eq!(
            check(&png_header(20_000, 20_000)),
            Err(ImageError::BadDimensions {
                width: 20_000,
                height: 20_000
            })
        );
        assert!(check(&png_header(MAX_IMAGE_SIDE, MAX_IMAGE_SIDE)).is_ok());
        assert!(check(&png_header(MAX_IMAGE_SIDE + 1, 1)).is_err());
        assert!(check(&png_header(1, MAX_IMAGE_SIDE + 1)).is_err());
        assert!(check(&png_header(0, 10)).is_err());
        assert!(check(&png_header(u32::MAX, u32::MAX)).is_err());
        assert!(check(&jpeg_header(u16::MAX, 10)).is_err());
    }

    #[test]
    fn a_gif_frame_larger_than_its_screen_counts() {
        // A 10 × 10 screen whose frame claims 20000 × 20000: decoders grow the canvas to fit.
        assert_eq!(
            check(&gif_file(10, 10, 20_000, 20_000)),
            Err(ImageError::BadDimensions {
                width: 20_000,
                height: 20_000
            })
        );
        // A frame offset past the cap counts too.
        let mut offset = gif_file(10, 10, 10, 10);
        let at = offset.iter().position(|&x| x == 0x2C).unwrap();
        offset[at + 1..at + 3].copy_from_slice(&4095u16.to_le_bytes());
        assert!(check(&offset).is_err());
        // No frame, or one cut off before its end: nothing to show.
        let no_frame = [&gif_file(10, 10, 10, 10)[..19], &[0x3B]].concat();
        assert_eq!(check(&no_frame), Err(ImageError::NotAnImage));
        let gif = gif_file(10, 10, 10, 10);
        for len in 0..gif.len() {
            assert_eq!(check(&gif[..len]), Err(ImageError::NotAnImage), "gif {len}");
        }
    }

    #[test]
    fn refuses_bodies_over_the_byte_cap() {
        let mut body = png_header(64, 64);
        body.resize(MAX_IMAGE_BYTES, 0);
        assert!(check(&body).is_ok());
        body.push(0);
        assert_eq!(check(&body), Err(ImageError::TooLarge));
    }

    #[test]
    fn refuses_anything_that_is_not_a_raster_image() {
        for body in [
            &b""[..],
            b"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"10\" height=\"10\"/>",
            b"<!doctype html><title>Not found</title>",
            b"{\"error\":\"not found\"}",
            b"BM\x36\0\0\0", // BMP: not accepted
            b"RIFF\0\0\0\0WAVEfmt ",
        ] {
            assert_eq!(check(body), Err(ImageError::NotAnImage), "{body:?}");
        }
    }

    #[test]
    fn refuses_truncated_or_broken_headers_without_panicking() {
        let png = png_header(64, 64);
        let jpeg = jpeg_header(64, 64);
        for len in 0..png.len().min(24) {
            assert_eq!(check(&png[..len]), Err(ImageError::NotAnImage), "png {len}");
        }
        // The frame's width ends at byte 20.
        for len in 0..20 {
            assert_eq!(
                check(&jpeg[..len]),
                Err(ImageError::NotAnImage),
                "jpeg {len}"
            );
        }
        // A scan before any frame, garbage where a marker should be, and an end with no frame.
        assert!(check(&[0xFF, 0xD8, 0xFF, 0xDA, 0, 2]).is_err());
        assert!(check(&[0xFF, 0xD8, 0x00, 0x00]).is_err());
        assert!(check(&[0xFF, 0xD8, 0xFF, 0xD9]).is_err());
        // A segment length that points past the end.
        assert!(check(&[0xFF, 0xD8, 0xFF, 0xE0, 0xFF, 0xFF]).is_err());
        // A long run of fill bytes ends without a marker.
        let mut fill = vec![0xFF, 0xD8];
        fill.resize(64, 0xFF);
        assert!(check(&fill).is_err());
    }

    #[test]
    fn accepts_only_raster_image_content_types() {
        for ok in [
            "image/png",
            "IMAGE/PNG",
            "image/jpeg; charset=binary",
            "image/webp",
            "image/gif",
        ] {
            assert!(ImageFormat::is_accepted_mime(ok), "{ok}");
        }
        for bad in [
            "image/svg+xml",
            "text/html",
            "application/octet-stream",
            "",
            "image/pngx",
        ] {
            assert!(!ImageFormat::is_accepted_mime(bad), "{bad}");
        }
    }
}
