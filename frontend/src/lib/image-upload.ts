/** The image types the upload API accepts (uploadController ALLOWED_MIME_TYPES); SVG is refused. */
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'] as const;

/** For <input type="file" accept=…>. */
export const IMAGE_ACCEPT = ALLOWED_IMAGE_TYPES.join(',');

export const IMAGE_TYPES_LABEL = 'JPEG, PNG, WebP, GIF or AVIF';

export function isAllowedImage(file: File): boolean {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type);
}
