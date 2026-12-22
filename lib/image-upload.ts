// Browser-side image decoding and JPEG re-encoding, shared by the PDF
// bundler and photo uploads.

export type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
};

export async function decodeImage(blob: Blob): Promise<DecodedImage> {
  try {
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => bitmap.close(),
    };
  } catch {
    // Safari quirks and SVG go through an <img> element instead.
    return await new Promise<DecodedImage>((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () =>
        resolve({
          source: img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          release: () => URL.revokeObjectURL(url),
        });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("image decode failed"));
      };
      img.src = url;
    });
  }
}

/**
 * Decodes an image and re-encodes it as JPEG, at most `maxDim` on its long
 * side, with transparency flattened onto white.
 */
export async function reencodeAsJpeg(blob: Blob, maxDim: number, quality: number): Promise<Blob> {
  const decoded = await decodeImage(blob);
  try {
    if (!decoded.width || !decoded.height) throw new Error("zero-dimension image");
    const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
    const w = Math.max(1, Math.round(decoded.width * scale));
    const h = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d context unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(decoded.source, 0, 0, w, h);
    // `toBlob` throws on a tainted canvas (SVG, in some engines).
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (!out) throw new Error("canvas encode failed");
    return out;
  } finally {
    decoded.release();
  }
}

const PHOTO_MAX_DIM = 2000;
const PHOTO_QUALITY = 0.85;

/**
 * A photo ready to upload: a phone's 12 MP shot (or a HEIC the browser can
 * decode) becomes a JPEG of a few hundred KB. Throws a readable error when
 * the browser can't read the file.
 */
export async function toUploadJpeg(file: File): Promise<File> {
  let jpeg: Blob;
  try {
    jpeg = await reencodeAsJpeg(file, PHOTO_MAX_DIM, PHOTO_QUALITY);
  } catch {
    throw new Error(`${file.name} couldn't be read as a photo. Take it again or choose a JPEG or PNG.`);
  }
  const base = file.name.replace(/\.[^.]+$/, "") || "photo";
  return new File([jpeg], `${base}.jpg`, { type: "image/jpeg" });
}
