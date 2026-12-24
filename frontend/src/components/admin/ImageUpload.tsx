'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { AlertCircle, ImagePlus, Loader2, RotateCcw, Star, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { IMAGE_ACCEPT, IMAGE_TYPES_LABEL, isAllowedImage } from '@/lib/image-upload';
import { uploadImageFile, type UploadFolder } from '@/lib/admin-upload';
import { loaderFor } from '@/lib/image-loader';

interface ImageData {
  url: string;
  publicId?: string;
  alt?: string;
  isPrimary?: boolean;
}

interface ImageUploadProps {
  readonly label?: string;
  readonly value: ImageData[];
  readonly onChange: (images: ImageData[]) => void;
  readonly maxImages?: number;
  readonly required?: boolean;
  readonly folder?: UploadFolder;
  /** Shown under the label (what the images are for, the best size). */
  readonly help?: string;
  /** Told whether uploads are still running, so a form can wait for them before saving. */
  readonly onBusyChange?: (busy: boolean) => void;
}

type QueueStatus = 'waiting' | 'preparing' | 'uploading' | 'failed';

interface QueueItem {
  readonly id: string;
  readonly file: File;
  readonly status: QueueStatus;
  readonly progress: number;
  readonly error?: string;
}

let queueCounter = 0;

/**
 * Product and category images. Files are shrunk in the browser (lib/image-prepare) and sent one
 * at a time, each with its own progress bar, timeout and error; a failed file can be retried or
 * dropped without losing the ones that worked. A slow or failing upload never signs the admin out
 * (lib/axios-instance keeps the session on network and server faults).
 */
export function ImageUpload({
  label = 'Images',
  value = [],
  onChange,
  maxImages = 10,
  required = false,
  folder = 'vasukriti-jewels',
  help,
  onBusyChange,
}: ImageUploadProps) {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // The latest images, so each finished upload adds to what the earlier ones added
  const valueRef = useRef(value);
  const queueRef = useRef<QueueItem[]>([]);
  const running = useRef(false);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const busy = queue.some((item) => item.status !== 'failed');
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  const commitQueue = (next: QueueItem[]) => {
    queueRef.current = next;
    setQueue(next);
  };
  const patchItem = (id: string, patch: Partial<QueueItem>) => {
    commitQueue(queueRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const runQueue = async () => {
    if (running.current) return;
    running.current = true;
    let uploaded = 0;
    try {
      for (;;) {
        const next = queueRef.current.find((item) => item.status === 'waiting');
        if (!next) break;
        patchItem(next.id, { status: 'preparing', progress: 0, error: undefined });
        try {
          const result = await uploadImageFile(next.file, {
            folder,
            onPrepared: () => patchItem(next.id, { status: 'uploading' }),
            onProgress: (fraction) => patchItem(next.id, { progress: fraction }),
          });
          const current = valueRef.current;
          const nextImages = [
            ...current,
            { url: result.url, publicId: result.publicId, alt: '', isPrimary: !current.some((img) => img.isPrimary) },
          ];
          valueRef.current = nextImages;
          onChange(nextImages);
          uploaded += 1;
          commitQueue(queueRef.current.filter((item) => item.id !== next.id));
        } catch (error) {
          patchItem(next.id, { status: 'failed', error: error instanceof Error ? error.message : 'The image could not be uploaded' });
        }
      }
    } finally {
      running.current = false;
      const failed = queueRef.current.filter((item) => item.status === 'failed');
      if (uploaded > 0) toast.success(`${uploaded} image${uploaded > 1 ? 's' : ''} uploaded`);
      if (failed.length === 1) {
        toast.error(`${failed[0].file.name} could not be uploaded`, { description: failed[0].error });
      } else if (failed.length > 1) {
        toast.error(`${failed.length} images could not be uploaded`, { description: 'Retry or remove them below.' });
      }
    }
  };

  const handleFileSelect = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const chosen = Array.from(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
    const invalid = chosen.filter((file) => !isAllowedImage(file));
    if (invalid.length > 0) {
      toast.error(`Only ${IMAGE_TYPES_LABEL} images can be uploaded`, {
        description: invalid.map((file) => file.name).join(', '),
      });
    }
    const valid = chosen.filter((file) => isAllowedImage(file));
    if (valid.length === 0) return;
    const slots = maxImages - valueRef.current.length - queueRef.current.length;
    if (slots <= 0) {
      toast.error(`Up to ${maxImages} images can be added`);
      return;
    }
    if (valid.length > slots) {
      toast.error(`Only ${slots} more image${slots === 1 ? '' : 's'} can be added; the rest were left out`);
    }
    const added = valid.slice(0, slots).map<QueueItem>((file) => ({ id: `q${++queueCounter}`, file, status: 'waiting', progress: 0 }));
    commitQueue([...queueRef.current, ...added]);
    void runQueue();
  };

  const retry = (id: string) => {
    patchItem(id, { status: 'waiting', error: undefined, progress: 0 });
    void runQueue();
  };
  const dropFromQueue = (id: string) => commitQueue(queueRef.current.filter((item) => item.id !== id));

  const handleDrag = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'dragenter' || event.type === 'dragover') setDragActive(true);
    else if (event.type === 'dragleave') setDragActive(false);
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    handleFileSelect(event.dataTransfer.files);
  };

  // Removing only changes the form: nothing is lost until it is saved
  const removeImage = (index: number) => {
    const wasPrimary = value[index]?.isPrimary;
    const next = value.filter((_, i) => i !== index).map((img) => ({ ...img }));
    if (wasPrimary && next.length > 0) next[0].isPrimary = true;
    onChange(next);
  };

  const updateAlt = (index: number, alt: string) => {
    onChange(value.map((img, i) => (i === index ? { ...img, alt } : img)));
  };

  const setPrimary = (index: number) => {
    onChange(value.map((img, i) => ({ ...img, isPrimary: i === index })));
  };

  const canAdd = value.length + queue.length < maxImages;
  const inputId = `image-upload-${folder}`;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={inputId} data-slot="label" className="text-sm leading-none">
          {label}
          {required && <span className="adm-required"> *</span>}
        </label>
        <span className="adm-help adm-num">
          {value.length} of {maxImages}
        </span>
      </div>
      {help && <p className="adm-help -mt-1">{help}</p>}

      {canAdd && (
        <button
          type="button"
          className="adm-drop"
          data-active={dragActive ? 'true' : undefined}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus className="h-7 w-7 text-jade-800" strokeWidth={1.5} aria-hidden="true" />
          <span className="text-sm font-bold text-jade-800">Choose images or drop them here</span>
          <span className="text-xs">JPEG, PNG, WebP, GIF or AVIF. Large photos are resized before upload.</span>
        </button>
      )}
      <input
        ref={fileInputRef}
        id={inputId}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        onChange={(event) => handleFileSelect(event.target.files)}
        className="sr-only"
        tabIndex={-1}
      />

      {queue.length > 0 && (
        <ul className="grid gap-2" aria-label="Uploads">
          {queue.map((item) => (
            <li key={item.id} className="adm-panel grid gap-2 p-3" data-testid="upload-item" data-status={item.status}>
              <div className="flex items-center gap-3">
                {item.status === 'failed' ? (
                  <AlertCircle className="h-5 w-5 flex-shrink-0 text-ruby" aria-hidden="true" />
                ) : (
                  <Loader2 className="h-5 w-5 flex-shrink-0 animate-spin text-jade-800 motion-reduce:animate-none" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{item.file.name}</p>
                  <p className={item.status === 'failed' ? 'adm-error-text' : 'adm-help'} role={item.status === 'failed' ? 'alert' : undefined}>
                    {item.status === 'waiting' && 'Waiting'}
                    {item.status === 'preparing' && 'Preparing'}
                    {item.status === 'uploading' && `Uploading ${Math.round(item.progress * 100)}%`}
                    {item.status === 'failed' && item.error}
                  </p>
                </div>
                {item.status === 'failed' && (
                  <div className="flex gap-1">
                    <Button type="button" variant="outline" size="sm" onClick={() => retry(item.id)}>
                      <RotateCcw aria-hidden="true" />
                      Retry
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${item.file.name} from the uploads`}
                      onClick={() => dropFromQueue(item.id)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
              {item.status !== 'failed' && (
                <div
                  className="adm-progress"
                  role="progressbar"
                  aria-label={`Upload of ${item.file.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(item.progress * 100)}
                >
                  <span style={{ width: `${Math.round(item.progress * 100)}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {value.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" aria-label={`${label}: added`}>
          {value.map((image, index) => (
            <li key={`${image.url}-${index}`} className="adm-panel grid min-w-0 content-start gap-2 p-2" data-testid="uploaded-image">
              <div className="relative aspect-square w-full overflow-hidden bg-ivory-deep">
                <Image
                  src={image.url}
                  loader={loaderFor(image.url)}
                  alt={image.alt || `Image ${index + 1}`}
                  fill
                  className="object-cover"
                  sizes="(max-width: 640px) 45vw, 240px"
                />
                {image.isPrimary && (
                  <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 bg-jade-800 px-2 py-0.5 text-xs font-bold text-ivory">
                    <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                    Main
                  </span>
                )}
              </div>
              <Input
                aria-label={`Description of image ${index + 1}`}
                placeholder="Describe the image"
                value={image.alt || ''}
                onChange={(event) => updateAlt(index, event.target.value)}
              />
              <div className="flex flex-wrap gap-1">
                {!image.isPrimary && (
                  <Button type="button" variant="outline" size="sm" className="flex-1" onClick={() => setPrimary(index)}>
                    Make main
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="ml-auto text-ruby hover:text-ruby"
                  aria-label={`Remove image ${index + 1}`}
                  onClick={() => removeImage(index)}
                >
                  <Trash2 aria-hidden="true" />
                  <span className="sm:sr-only xl:not-sr-only">Remove</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {busy && <p className="adm-help" role="status">Uploading. You can keep filling in the form.</p>}
      {required && value.length === 0 && !busy && <p className="adm-help">At least one image is needed.</p>}
    </div>
  );
}
