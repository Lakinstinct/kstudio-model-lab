//! Image plumbing shared by every runner: decode, resize, NCHW tensors,
//! mask handling, cutout compositing and encoding.

use image::{DynamicImage, GrayImage, ImageBuffer, Luma, RgbImage, RgbaImage};
use std::path::Path;

pub fn load_rgb(path: &Path) -> Result<RgbImage, String> {
    let img = image::open(path).map_err(|e| format!("E-IO-401 cannot decode {}: {e}", path.display()))?;
    Ok(img.to_rgb8())
}

pub fn resize_rgb(img: &RgbImage, w: u32, h: u32) -> RgbImage {
    image::imageops::resize(img, w, h, image::imageops::FilterType::Triangle)
}

pub fn resize_gray(img: &GrayImage, w: u32, h: u32) -> GrayImage {
    image::imageops::resize(img, w, h, image::imageops::FilterType::Triangle)
}

/// Fit inside (max_w, max_h) keeping the aspect ratio; never upscales.
pub fn fit(img: &RgbImage, max_w: u32, max_h: u32) -> RgbImage {
    let (w, h) = img.dimensions();
    let s = (max_w as f32 / w as f32).min(max_h as f32 / h as f32).min(1.0);
    if s >= 0.999 {
        return img.clone();
    }
    resize_rgb(img, (w as f32 * s).round().max(1.0) as u32, (h as f32 * s).round().max(1.0) as u32)
}

/// CHW float tensor, RGB order, `v = (pixel/255 - mean) / std`.
pub fn to_nchw(img: &RgbImage, mean: [f32; 3], std: [f32; 3]) -> Vec<f32> {
    let (w, h) = img.dimensions();
    let mut out = vec![0f32; 3 * (w * h) as usize];
    let plane = (w * h) as usize;
    for (x, y, p) in img.enumerate_pixels() {
        let i = y as usize * w as usize + x as usize;
        for c in 0..3 {
            out[c * plane + i] = (p[c] as f32 / 255.0 - mean[c]) / std[c];
        }
    }
    out
}

/// CHW float tensor, BGR order, raw 0..255 (YuNet wants this).
pub fn to_nchw_bgr_raw(img: &RgbImage) -> Vec<f32> {
    let (w, h) = img.dimensions();
    let plane = (w * h) as usize;
    let mut out = vec![0f32; 3 * plane];
    for (x, y, p) in img.enumerate_pixels() {
        let i = y as usize * w as usize + x as usize;
        out[i] = p[2] as f32;
        out[plane + i] = p[1] as f32;
        out[2 * plane + i] = p[0] as f32;
    }
    out
}

/// CHW float tensor in 0..1 RGB (Real-ESRGAN, LaMa).
pub fn to_nchw_unit(img: &RgbImage) -> Vec<f32> {
    to_nchw(img, [0.0, 0.0, 0.0], [1.0, 1.0, 1.0])
}

/// Turn a raw model output of any range into a 0..255 single channel mask.
/// `sigmoid` is applied first when the model emits logits.
pub fn mask_from_output(data: &[f32], w: u32, h: u32, sigmoid: bool, minmax: bool) -> GrayImage {
    let n = (w * h) as usize;
    let mut v: Vec<f32> = data.iter().take(n).copied().collect();
    v.resize(n, 0.0);
    if sigmoid {
        for x in v.iter_mut() {
            *x = 1.0 / (1.0 + (-*x).exp());
        }
    }
    if minmax {
        let mut lo = f32::INFINITY;
        let mut hi = f32::NEG_INFINITY;
        for x in &v {
            lo = lo.min(*x);
            hi = hi.max(*x);
        }
        let span = (hi - lo).max(1e-6);
        for x in v.iter_mut() {
            *x = (*x - lo) / span;
        }
    }
    let mut img: GrayImage = ImageBuffer::new(w, h);
    for (i, px) in img.pixels_mut().enumerate() {
        let val = (v[i].clamp(0.0, 1.0) * 255.0).round() as u8;
        *px = Luma([val]);
    }
    img
}

/// Soft-alpha cutout: RGB kept, alpha from the mask.
pub fn cutout(img: &RgbImage, mask: &GrayImage) -> RgbaImage {
    let (w, h) = img.dimensions();
    let mut out: RgbaImage = ImageBuffer::new(w, h);
    for y in 0..h {
        for x in 0..w {
            let p = img.get_pixel(x, y);
            let a = mask.get_pixel(x.min(mask.width() - 1), y.min(mask.height() - 1))[0];
            out.put_pixel(x, y, image::Rgba([p[0], p[1], p[2], a]));
        }
    }
    out
}

/// Cutout over a flat colour, which is what a passport print needs to show.
pub fn cutout_on(img: &RgbImage, mask: &GrayImage, bg: [u8; 3]) -> RgbImage {
    let (w, h) = img.dimensions();
    let mut out: RgbImage = ImageBuffer::new(w, h);
    for y in 0..h {
        for x in 0..w {
            let p = img.get_pixel(x, y);
            let a = mask.get_pixel(x.min(mask.width() - 1), y.min(mask.height() - 1))[0] as f32 / 255.0;
            let mix = |f: u8, b: u8| (f as f32 * a + b as f32 * (1.0 - a)).round().clamp(0.0, 255.0) as u8;
            out.put_pixel(x, y, image::Rgb([mix(p[0], bg[0]), mix(p[1], bg[1]), mix(p[2], bg[2])]));
        }
    }
    out
}

pub fn save_png(img: &DynamicImage, path: &Path) -> Result<(), String> {
    img.save_with_format(path, image::ImageFormat::Png)
        .map_err(|e| format!("E-IO-402 cannot write {}: {e}", path.display()))
}

pub fn save_rgb(img: &RgbImage, path: &Path) -> Result<(), String> {
    save_png(&DynamicImage::ImageRgb8(img.clone()), path)
}

pub fn save_rgba(img: &RgbaImage, path: &Path) -> Result<(), String> {
    save_png(&DynamicImage::ImageRgba8(img.clone()), path)
}

/// Crop with clamped bounds, so a mask or face box that runs off the edge still works.
pub fn crop_rgb(img: &RgbImage, x: i32, y: i32, w: u32, h: u32) -> RgbImage {
    let (iw, ih) = img.dimensions();
    let x0 = x.clamp(0, iw as i32 - 1) as u32;
    let y0 = y.clamp(0, ih as i32 - 1) as u32;
    let w = w.min(iw - x0).max(1);
    let h = h.min(ih - y0).max(1);
    image::imageops::crop_imm(img, x0, y0, w, h).to_image()
}
