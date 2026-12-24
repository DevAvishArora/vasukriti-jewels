/**
 * Shrinks a photo in the browser before it is uploaded. A phone photo is often 4000 px and 4 to
 * 12 MB; the shop shows products at most about 1,200 px wide, so the long edge is brought down to
 * 2,000 px and the file re-encoded at quality 0.85. That keeps uploads fast on a phone connection,
 * well under the API's 5 MB limit, and light on the API's memory.
 *
 * The pure helpers (fitWithin, needsShrinking) carry the decisions and are unit-tested; the
 * canvas work is in prepareImage.
 */

/** The longest edge, in pixels, of an image after it is shrunk. */
export const MAX_EDGE = 2000;
/** The quality used for JPEG and WebP re-encoding. */
export const QUALITY = 0.85;
/** The API's limit for one image. */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** A file at most this size and MAX_EDGE is uploaded as it is (no quality is lost). */
export const KEEP_AS_IS_BYTES = 1.5 * 1024 * 1024;

/** The size of an image scaled down (never up) so that its longest edge is at most maxEdge. */
export function fitWithin(width: number, height: number, maxEdge = MAX_EDGE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Whether a file must be re-encoded before upload. Animated GIFs are kept when small enough. */
export function needsShrinking(file: { size: number; type: string }, width: number, height: number): boolean {
  if (file.type === 'image/gif') return file.size > MAX_UPLOAD_BYTES;
  return file.size > KEEP_AS_IS_BYTES || Math.max(width, height) > MAX_EDGE;
}

/** The type a shrunk image is saved as: JPEG stays JPEG (no transparency to keep), others WebP. */
export function outputTypeFor(type: string): 'image/jpeg' | 'image/webp' {
  return type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
}

export class ImagePrepareError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImagePrepareError';
  }
}

function renamed(name: string, type: string): string {
  const base = name.replace(/\.[^.]+$/, '') || 'image';
  return `${base}.${type === 'image/jpeg' ? 'jpg' : 'webp'}`;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * The file to upload for `file`: the file itself when it is already small, otherwise a copy
 * scaled to MAX_EDGE and re-encoded. Throws ImagePrepareError when the browser cannot read the
 * image, or the result is still over the API's limit.
 */
export async function prepareImage(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    // Applies the photo's EXIF orientation, so a portrait phone photo stays upright
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (file.size <= MAX_UPLOAD_BYTES) return file; // Let the server judge an unusual file
    throw new ImagePrepareError(`${file.name} could not be read as an image`);
  }
  try {
    if (!needsShrinking(file, bitmap.width, bitmap.height)) return file;
    const size = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new ImagePrepareError(`${file.name} could not be resized in this browser`);
    let type: string = outputTypeFor(file.type);
    if (type === 'image/jpeg') {
      // JPEG has no transparency: a transparent edge becomes white, not black
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, size.width, size.height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    let blob = await toBlob(canvas, type, QUALITY);
    // A browser without WebP encoding hands back a PNG: use JPEG instead, which is far smaller
    if (!blob || blob.type !== type) {
      type = 'image/jpeg';
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, size.width, size.height);
      blob = await toBlob(canvas, type, QUALITY);
    }
    if (blob && blob.size > MAX_UPLOAD_BYTES) blob = await toBlob(canvas, type, 0.7);
    if (!blob) throw new ImagePrepareError(`${file.name} could not be resized in this browser`);
    if (blob.size > MAX_UPLOAD_BYTES) throw new ImagePrepareError(`${file.name} is still over 5 MB after resizing`);
    // Keep the original when shrinking did not make it smaller (an already well-compressed file)
    if (blob.size >= file.size && file.size <= MAX_UPLOAD_BYTES && Math.max(bitmap.width, bitmap.height) <= MAX_EDGE) {
      return file;
    }
    return new File([blob], renamed(file.name, type), { type, lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}
