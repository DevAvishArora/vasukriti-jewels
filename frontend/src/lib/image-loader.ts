import type { ImageLoader } from 'next/image';

/**
 * Product, category and CMS images are stored on Cloudinary. Cloudinary resizes and converts them
 * itself (AVIF or WebP by browser, automatic quality) on its CDN, so they skip Next's image
 * optimiser: no second fetch through the server, and no use of the host's image quota. Any other
 * image (the site's own /images files) keeps the default optimiser.
 */
const CLOUDINARY_UPLOAD = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

/** The Cloudinary URL of `src` at `width` pixels, or null when `src` is not a Cloudinary upload. */
export function cloudinaryUrl(src: string, width: number): string | null {
  const match = CLOUDINARY_UPLOAD.exec(src);
  if (!match) return null;
  // Chained before any transformation the stored URL already has; c_limit never enlarges
  return `${match[1]}f_auto,q_auto,c_limit,w_${Math.round(width)}/${match[2]}`;
}

export const cloudinaryLoader: ImageLoader = ({ src, width }) => cloudinaryUrl(src, width) ?? src;

/** The loader for an image: Cloudinary's for a Cloudinary upload, otherwise Next's default. */
export function loaderFor(src: string | undefined | null): ImageLoader | undefined {
  return src && CLOUDINARY_UPLOAD.test(src) ? cloudinaryLoader : undefined;
}
