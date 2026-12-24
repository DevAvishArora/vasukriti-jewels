'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ImageOff, Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { errorMessage } from '@/lib/api-error';
import { IMAGE_ACCEPT } from '@/lib/image-upload';
import { uploadImageFile } from '@/lib/admin-upload';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState, Field, FormSection, PageHeader, PageSkeleton, Panel, SaveBar } from '@/components/admin/kit';

interface Feature {
  icon: string;
  title: string;
  description: string;
}

/** The icons the home page's brand story can show beside each point. */
const FEATURE_ICONS = ['Gem', 'Shield', 'Award', 'Star', 'Heart', 'Sparkles', 'Crown', 'CheckCircle'] as const;
const ICON_LABELS: Record<string, string> = { CheckCircle: 'Check' };

const BLANK_FEATURES: Feature[] = [
  { icon: 'Gem', title: '', description: '' },
  { icon: 'Sparkles', title: '', description: '' },
  { icon: 'Award', title: '', description: '' },
];

export default function BrandStoryEditor() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [progress, setProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const [imageUrl, setImageUrl] = useState('');
  const [heading, setHeading] = useState('');
  const [paragraph1, setParagraph1] = useState('');
  const [paragraph2, setParagraph2] = useState('');
  const [features, setFeatures] = useState<Feature[]>(BLANK_FEATURES);
  const [ctaText, setCtaText] = useState('');
  const [ctaLink, setCtaLink] = useState('');

  const fetchData = useCallback(async () => {
    try {
      const response = await axiosInstance.get('/cms/brand-story');
      const data = response.data.data ?? {};
      setImageUrl(data.image || '');
      setHeading(data.heading || '');
      setParagraph1(data.paragraph1 || '');
      setParagraph2(data.paragraph2 || '');
      // The home page shows exactly three points
      if (Array.isArray(data.features) && data.features.length === 3) setFeatures(data.features);
      setCtaText(data.ctaText || '');
      setCtaLink(data.ctaLink || '');
    } catch (error) {
      // Saving over content that could not be read would wipe it: show the error instead
      setLoadError(errorMessage(error, 'The brand story could not be loaded'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // After the first paint, as the settings page does, so the load never cascades a render
    const timer = setTimeout(() => {
      fetchData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchData]);

  /** Loads again after a failure, showing the skeleton meanwhile. */
  const retry = () => {
    setLoading(true);
    setLoadError('');
    fetchData();
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    try {
      setUploading(true);
      setUploadError('');
      setProgress(0);
      const uploaded = await uploadImageFile(file, { folder: 'brand-story', onProgress: setProgress });
      setImageUrl(uploaded.url);
      toast.success('Image uploaded successfully!');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to upload image';
      setUploadError(message);
      toast.error('Failed to upload image', { description: message });
    } finally {
      setUploading(false);
    }
  };

  const updateFeature = (index: number, patch: Partial<Feature>) => {
    setFeatures((prev) => prev.map((feature, i) => (i === index ? { ...feature, ...patch } : feature)));
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      await axiosInstance.post('/cms/brand-story', {
        image: imageUrl,
        heading,
        paragraph1,
        paragraph2,
        features,
        ctaText,
        ctaLink,
      });
      toast.success('Changes saved successfully!', { description: 'Your brand story has been updated on the homepage.' });
    } catch (error) {
      toast.error('Failed to save changes', { description: errorMessage(error, 'Please try again or check your connection.') });
    } finally {
      setSaving(false);
    }
  };

  const header = <PageHeader title="Brand Story" description="The image and words about the house on the home page." back={{ href: '/admin/cms', label: 'Content' }} />;

  if (loading) return <PageSkeleton label="Loading the brand story" />;
  if (loadError) {
    return (
      <div>
        {header}
        <Panel>
          <ErrorState message={loadError} onRetry={retry} />
        </Panel>
      </div>
    );
  }

  return (
    <div>
      {header}
      <div className="adm-panel">
        <FormSection title="Image" description="Shown in an arch beside the text. A portrait photo of about 800 × 1000 px works best.">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,260px)_1fr] sm:items-start">
            <div className="relative aspect-[4/5] w-full overflow-hidden border border-[var(--adm-line)] bg-ivory-deep">
              {imageUrl ? (
                <Image src={imageUrl} loader={loaderFor(imageUrl)} alt="Brand story image" fill sizes="260px" className="object-cover" />
              ) : (
                <span className="absolute inset-0 grid place-items-center text-ink-muted">
                  <ImageOff className="h-8 w-8" aria-hidden="true" />
                  <span className="sr-only">No image</span>
                </span>
              )}
            </div>
            <div className="grid gap-2">
              <input ref={fileInput} type="file" id="brand-story-image" accept={IMAGE_ACCEPT} onChange={handleImageUpload} className="sr-only" tabIndex={-1} />
              <Button type="button" variant="outline" className="w-full sm:w-auto sm:justify-self-start" disabled={uploading} onClick={() => fileInput.current?.click()}>
                {uploading ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                {uploading ? `Uploading ${Math.round(progress * 100)}%` : imageUrl ? 'Replace image' : 'Upload image'}
              </Button>
              {uploading && (
                <div className="adm-progress max-w-xs" role="progressbar" aria-label="Image upload" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
                  <span style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
              {uploadError ? <p className="adm-error-text" role="alert">{uploadError}</p> : <p className="adm-help">JPEG, PNG, WebP, GIF or AVIF. Large photos are resized before upload.</p>}
            </div>
          </div>
        </FormSection>

        <FormSection title="Text" description="Keep it true to the shop: no years in business, ratings or certifications it cannot show.">
          <Field label="Heading" htmlFor="brand-heading">
            <Input id="brand-heading" value={heading} onChange={(e) => setHeading(e.target.value)} placeholder="e.g. Made by hand in Jaipur" />
          </Field>
          <Field label="First Paragraph" htmlFor="brand-p1">
            <Textarea id="brand-p1" rows={4} value={paragraph1} onChange={(e) => setParagraph1(e.target.value)} />
          </Field>
          <Field label="Second Paragraph" htmlFor="brand-p2">
            <Textarea id="brand-p2" rows={4} value={paragraph2} onChange={(e) => setParagraph2(e.target.value)} />
          </Field>
        </FormSection>

        <FormSection title="Three points" description="Shown under the text, each with an icon.">
          <div className="grid gap-4 md:grid-cols-3">
            {features.map((feature, index) => (
              <fieldset key={index} className="grid min-w-0 content-start gap-3 border border-[var(--adm-line)] p-3">
                <legend className="px-1 text-sm font-bold">Point {index + 1}</legend>
                <Field label="Icon" htmlFor={`feature-icon-${index}`}>
                  <Select value={feature.icon || 'Gem'} onValueChange={(icon) => updateFeature(index, { icon })}>
                    <SelectTrigger id={`feature-icon-${index}`} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {FEATURE_ICONS.map((icon) => (
                        <SelectItem key={icon} value={icon}>
                          {ICON_LABELS[icon] ?? icon}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Title" htmlFor={`feature-title-${index}`}>
                  <Input id={`feature-title-${index}`} value={feature.title} onChange={(e) => updateFeature(index, { title: e.target.value })} />
                </Field>
                <Field label="Description" htmlFor={`feature-desc-${index}`}>
                  <Input id={`feature-desc-${index}`} value={feature.description} onChange={(e) => updateFeature(index, { description: e.target.value })} />
                </Field>
              </fieldset>
            ))}
          </div>
        </FormSection>

        <FormSection title="Button" description="The link under the brand story.">
          <div className="adm-fields-2">
            <Field label="Button Text" htmlFor="brand-cta-text">
              <Input id="brand-cta-text" value={ctaText} onChange={(e) => setCtaText(e.target.value)} placeholder="e.g. Read our story" />
            </Field>
            <Field label="Button Link" htmlFor="brand-cta-link">
              <Input id="brand-cta-link" value={ctaLink} onChange={(e) => setCtaLink(e.target.value)} placeholder="e.g. /about" />
            </Field>
          </div>
        </FormSection>
      </div>

      <SaveBar note={uploading ? 'The image is still uploading.' : 'Changes show on the home page once saved.'}>
        <Button onClick={handleSave} disabled={saving || uploading}>
          {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {saving ? 'Saving...' : 'Save Changes'}
        </Button>
      </SaveBar>
    </div>
  );
}
