import { cloudinaryUrl } from '@/lib/image-loader';

/**
 * An image URL WebGL may read: Cloudinary's resized copy (served with CORS headers), or the
 * site's own image optimiser for anything else (same origin), at a width the optimiser allows.
 */
export function textureUrl(src: string, width = 1080): string {
  return cloudinaryUrl(src, width) ?? `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75`;
}

/**
 * Whether this visitor gets the 3D moment: WebGL, no reduced-motion request, no data saver, and
 * a device with the cores and memory to draw it smoothly. Everyone else keeps the photographs.
 */
export function canShow3D(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;
  if ((nav.hardwareConcurrency ?? 2) < 4) return false;
  if ((nav.deviceMemory ?? 4) < 4) return false;
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
