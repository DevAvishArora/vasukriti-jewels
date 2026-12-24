import axios from 'axios';
import axiosInstance from './axios-instance';
import { isAllowedImage, IMAGE_TYPES_LABEL } from './image-upload';
import { prepareImage } from './image-prepare';

/** The Cloudinary folders the API accepts (uploadController ALLOWED_FOLDERS). */
export type UploadFolder = 'vasukriti-jewels' | 'products' | 'categories' | 'hero' | 'brand-story' | 'cms' | 'static';

export interface UploadedImage {
  readonly url: string;
  readonly publicId: string;
}

/** How long one image may take to send before the upload is given up (the API may be waking). */
export const UPLOAD_TIMEOUT_MS = 90_000;

export interface UploadOptions {
  readonly folder?: UploadFolder;
  /** 0 to 1 while the file is sent. */
  readonly onProgress?: (fraction: number) => void;
  /** Called once the file is ready to send (after any resizing). */
  readonly onPrepared?: () => void;
  readonly signal?: AbortSignal;
}

/** A refusal or failure to show the person, in plain words. */
export function uploadErrorMessage(error: unknown): string {
  if (axios.isCancel(error)) return 'Upload cancelled';
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return 'The upload took too long. Check your connection and try again.';
    }
    const status = error.response?.status;
    if (status === 413) return 'This image is too large. Each image must be 5 MB or smaller.';
    if (status && status >= 500) {
      const message = (error.response?.data as { message?: string } | undefined)?.message;
      return message && status !== 500 ? message : 'The server could not store the image. Please try again.';
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return 'The image could not be uploaded. Please try again.';
}

/**
 * Uploads one image for the admin panel: checks the type, shrinks it in the browser
 * (lib/image-prepare), then sends it with a timeout and progress. The folder goes first in the
 * form, so the API can stream the file straight to its storage. Rejects with an Error whose
 * message is ready to show (uploadErrorMessage).
 */
export async function uploadImageFile(file: File, options: UploadOptions = {}): Promise<UploadedImage> {
  if (!isAllowedImage(file)) {
    throw new Error(`Only ${IMAGE_TYPES_LABEL} images can be uploaded`);
  }
  const prepared = await prepareImage(file);
  options.onPrepared?.();
  const formData = new FormData();
  formData.append('folder', options.folder ?? 'vasukriti-jewels');
  formData.append('image', prepared, prepared.name);
  try {
    const response = await axiosInstance.post('/upload/image', formData, {
      // Let the browser set multipart/form-data with its boundary
      headers: { 'Content-Type': undefined },
      timeout: UPLOAD_TIMEOUT_MS,
      signal: options.signal,
      onUploadProgress: (event) => {
        if (event.total) options.onProgress?.(Math.min(1, event.loaded / event.total));
      },
    });
    const data = response.data?.data;
    if (!data?.url) throw new Error('The server did not return the image address. Please try again.');
    return { url: data.url as string, publicId: (data.publicId as string) ?? '' };
  } catch (error) {
    throw new Error(uploadErrorMessage(error), { cause: error });
  }
}
