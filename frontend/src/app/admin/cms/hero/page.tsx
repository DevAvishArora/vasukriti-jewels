'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { ImageIcon, ImagePlus, Loader2, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { IMAGE_ACCEPT } from '@/lib/image-upload';
import { uploadImageFile } from '@/lib/admin-upload';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Field, FormSection, PageHeader, SaveBar, StatusChip } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface HeroImage {
  url: string;
  publicId: string;
  alt: string;
}

interface HeroSection {
  _id?: string;
  title: string;
  subtitle: string;
  description: string;
  images: HeroImage[];
  cta: { text: string; link: string; style: string };
  secondaryCta: { text: string; link: string; style: string };
  design: {
    layout: string;
    overlay: { enabled: boolean; color: string };
    textAlignment: string;
    animation: string;
    height: string;
  };
  isActive: boolean;
  isDraft: boolean;
  order: number;
}

/**
 * A new hero. The shop lays the hero out itself (an emerald room with arched photographs,
 * DESIGN.md), so the stored design options are kept as they are but are not edited here.
 */
const defaultHero: HeroSection = {
  title: '',
  subtitle: '',
  description: '',
  images: [],
  cta: { text: 'Shop Now', link: '/shop', style: 'primary' },
  secondaryCta: { text: '', link: '', style: 'outline' },
  design: {
    layout: 'fullscreen',
    overlay: { enabled: true, color: 'rgba(0, 0, 0, 0.4)' },
    textAlignment: 'center',
    animation: 'fade',
    height: '100vh',
  },
  isActive: true,
  isDraft: false,
  order: 0,
};

function HeroStatus({ hero }: Readonly<{ hero: HeroSection }>) {
  if (hero.isDraft) return <StatusChip tone="warning">Draft</StatusChip>;
  if (hero.isActive) return <StatusChip tone="success">Active</StatusChip>;
  return <StatusChip tone="neutral">Hidden</StatusChip>;
}

export default function HeroPage() {
  const confirm = useConfirm();
  const [heroes, setHeroes] = useState<HeroSection[]>([]);
  const [editingHero, setEditingHero] = useState<HeroSection | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [titleError, setTitleError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const fetchHeroes = useCallback(async () => {
    try {
      const response = await axiosInstance.get('/cms/hero');
      setHeroes(response.data.data || []);
    } catch (error) {
      setLoadError(errorMessage(error, 'Failed to load hero sections'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // After the first paint, as the settings page does, so the load never cascades a render
    const timer = setTimeout(() => {
      fetchHeroes();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchHeroes]);

  /** Loads again after a failure, showing the skeleton meanwhile. */
  const retry = () => {
    setLoading(true);
    setLoadError('');
    fetchHeroes();
  };

  const openEditor = (hero: HeroSection) => {
    setEditingHero(hero);
    setTitleError('');
    setUploadError('');
  };

  const update = (patch: Partial<HeroSection>) => setEditingHero((current) => (current ? { ...current, ...patch } : current));

  const handleSave = async () => {
    if (!editingHero) return;
    if (!editingHero.title.trim()) {
      setTitleError('Enter the title.');
      document.getElementById('hero-title')?.focus();
      toast.error('Title is required');
      return;
    }
    try {
      setSaving(true);
      if (editingHero._id) {
        await axiosInstance.put(`/cms/hero/${editingHero._id}`, editingHero);
        toast.success('Hero section updated successfully');
      } else {
        await axiosInstance.post('/cms/hero', editingHero);
        toast.success('Hero section created successfully');
      }
      setEditingHero(null);
      fetchHeroes();
    } catch (error) {
      toast.error('Failed to save hero section', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async (id: string) => {
    try {
      await axiosInstance.post(`/cms/hero/${id}/publish`);
      toast.success('Hero section published successfully');
      fetchHeroes();
    } catch {
      toast.error('Failed to publish hero section');
    }
  };

  const handleDelete = async (hero: HeroSection) => {
    const ok = await confirm({
      title: 'Delete this hero section?',
      description: `"${hero.title}" is removed from the home page.`,
      confirmLabel: 'Delete hero',
      tone: 'danger',
    });
    if (!ok || !hero._id) return;
    try {
      await axiosInstance.delete(`/cms/hero/${hero._id}`);
      toast.success('Hero section deleted successfully');
      fetchHeroes();
    } catch {
      toast.error('Failed to delete hero section');
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    try {
      setUploading(true);
      setUploadError('');
      setUploadProgress(0);
      const uploaded = await uploadImageFile(file, { folder: 'hero', onProgress: setUploadProgress });
      setEditingHero((current) =>
        current ? { ...current, images: [...current.images, { url: uploaded.url, publicId: uploaded.publicId, alt: current.title }] } : current
      );
      toast.success('Image uploaded successfully');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to upload image';
      setUploadError(message);
      toast.error('Failed to upload image', { description: message });
    } finally {
      setUploading(false);
    }
  };

  if (editingHero) {
    return (
      <div className="max-w-5xl">
        <PageHeader
          title={editingHero._id ? 'Edit hero' : 'New hero'}
          description="The banner at the top of the home page."
          actions={
            <Button variant="outline" onClick={() => setEditingHero(null)}>
              Back to heroes
            </Button>
          }
        />

        <section className="adm-panel mb-5" aria-label="Preview">
          <p className="adm-panel-head adm-panel-title">Preview</p>
          <div className="bg-jade-800 px-5 py-8 text-center text-ivory sm:px-10">
            {editingHero.subtitle && <p className="adm-label-sm !text-gilt-500">{editingHero.subtitle}</p>}
            <p className="mt-2 font-display text-2xl leading-tight sm:text-3xl [overflow-wrap:anywhere]">{editingHero.title || 'Your title'}</p>
            {editingHero.description && <p className="mx-auto mt-3 max-w-xl text-sm text-jade-200">{editingHero.description}</p>}
            {(editingHero.cta.text || editingHero.secondaryCta.text) && (
              <div className="mt-5 flex flex-wrap justify-center gap-2 text-xs font-bold">
                {editingHero.cta.text && <span className="bg-gilt-500 px-4 py-2 text-jade-900">{editingHero.cta.text}</span>}
                {editingHero.secondaryCta.text && <span className="border border-gilt-500 px-4 py-2 text-gilt-300">{editingHero.secondaryCta.text}</span>}
              </div>
            )}
          </div>
          <p className="adm-help px-4 py-2 sm:px-5">The shop sets the photographs in its arches beside these words.</p>
        </section>

        <div className="adm-panel">
          <FormSection title="Words">
            <Field label="Title" htmlFor="hero-title" required error={titleError || undefined}>
              <Input
                id="hero-title"
                value={editingHero.title}
                onChange={(e) => {
                  update({ title: e.target.value });
                  if (titleError) setTitleError('');
                }}
                placeholder="e.g. Colour, made by hand"
                aria-invalid={titleError ? true : undefined}
                aria-describedby={titleError ? 'hero-title-error' : undefined}
              />
            </Field>
            <Field label="Subtitle" htmlFor="hero-subtitle" help="A short line above the title.">
              <Input id="hero-subtitle" value={editingHero.subtitle} onChange={(e) => update({ subtitle: e.target.value })} placeholder="e.g. New colourways" />
            </Field>
            <Field label="Description" htmlFor="hero-description">
              <Textarea id="hero-description" rows={3} value={editingHero.description} onChange={(e) => update({ description: e.target.value })} />
            </Field>
          </FormSection>

          <FormSection title="Buttons" description="Leave the second button empty to use the shop's gift link.">
            <div className="adm-fields-2">
              <Field label="Primary CTA Text" htmlFor="hero-cta-text">
                <Input id="hero-cta-text" value={editingHero.cta.text} onChange={(e) => update({ cta: { ...editingHero.cta, text: e.target.value } })} placeholder="Shop Now" />
              </Field>
              <Field label="Primary CTA Link" htmlFor="hero-cta-link">
                <Input id="hero-cta-link" value={editingHero.cta.link} onChange={(e) => update({ cta: { ...editingHero.cta, link: e.target.value } })} placeholder="/shop" />
              </Field>
              <Field label="Secondary CTA Text" htmlFor="hero-cta2-text">
                <Input id="hero-cta2-text" value={editingHero.secondaryCta.text} onChange={(e) => update({ secondaryCta: { ...editingHero.secondaryCta, text: e.target.value } })} placeholder="Optional" />
              </Field>
              <Field label="Secondary CTA Link" htmlFor="hero-cta2-link">
                <Input id="hero-cta2-link" value={editingHero.secondaryCta.link} onChange={(e) => update({ secondaryCta: { ...editingHero.secondaryCta, link: e.target.value } })} placeholder="/about" />
              </Field>
            </div>
          </FormSection>

          <FormSection title="Images" description="Without images the hero uses the shop's trending product photos.">
            {editingHero.images.length > 0 && (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {editingHero.images.map((image, index) => (
                  <li key={`${image.url}-${index}`} className="relative aspect-[4/5] overflow-hidden border border-[var(--adm-line)] bg-ivory-deep">
                    <Image src={image.url} loader={loaderFor(image.url)} alt={image.alt || `Hero image ${index + 1}`} fill sizes="240px" className="object-cover" />
                    <Button
                      type="button"
                      variant="secondary"
                      size="icon-sm"
                      className="absolute right-1.5 top-1.5"
                      aria-label={`Remove hero image ${index + 1}`}
                      onClick={() => update({ images: editingHero.images.filter((_, i) => i !== index) })}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <input ref={fileInput} type="file" accept={IMAGE_ACCEPT} onChange={handleImageUpload} className="sr-only" id="hero-image-upload" tabIndex={-1} />
            <button type="button" className="adm-drop" disabled={uploading} onClick={() => fileInput.current?.click()}>
              {uploading ? <Loader2 className="h-7 w-7 animate-spin text-jade-800 motion-reduce:animate-none" aria-hidden="true" /> : <ImagePlus className="h-7 w-7 text-jade-800" strokeWidth={1.5} aria-hidden="true" />}
              <span className="text-sm font-bold text-jade-800">{uploading ? `Uploading ${Math.round(uploadProgress * 100)}%` : 'Add an image'}</span>
              <span className="text-xs">JPEG, PNG, WebP, GIF or AVIF. Large photos are resized before upload.</span>
            </button>
            {uploadError && <p className="adm-error-text" role="alert">{uploadError}</p>}
          </FormSection>

          <FormSection title="Publishing">
            <div className="sm:max-w-[240px]">
              <Field label="Display Order" htmlFor="hero-order" help="Lower numbers appear first.">
                <Input id="hero-order" type="number" inputMode="numeric" value={editingHero.order || 0} onChange={(e) => update({ order: parseInt(e.target.value) || 0 })} />
              </Field>
            </div>
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="hero-active" className="text-sm font-bold">
                  Active
                </label>
                <p className="adm-help">Show on the website.</p>
              </div>
              <Switch id="hero-active" checked={editingHero.isActive} onCheckedChange={(checked) => update({ isActive: checked })} />
            </div>
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="hero-draft" className="text-sm font-bold">
                  Save as draft
                </label>
                <p className="adm-help">Keep it unpublished.</p>
              </div>
              <Switch id="hero-draft" checked={editingHero.isDraft} onCheckedChange={(checked) => update({ isDraft: checked })} />
            </div>
          </FormSection>
        </div>

        <SaveBar note={uploading ? 'An image is still uploading.' : 'Fields marked * are required.'}>
          <Button variant="outline" onClick={() => setEditingHero(null)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || uploading}>
            {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            Save
          </Button>
        </SaveBar>
      </div>
    );
  }

  const columns: Column<HeroSection>[] = [
    {
      key: 'hero',
      header: 'Hero',
      primary: true,
      cell: (hero) => (
        <div className="flex min-w-[240px] items-center gap-3">
          {hero.images?.[0]?.url ? (
            <Image src={hero.images[0].url} loader={loaderFor(hero.images[0].url)} alt="" width={44} height={44} className="adm-thumb" />
          ) : (
            <span className="adm-thumb adm-thumb-empty">
              <ImageIcon className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-bold">{hero.title}</p>
            {hero.subtitle && <p className="truncate text-xs text-ink-muted">{hero.subtitle}</p>}
          </div>
        </div>
      ),
    },
    { key: 'cta', header: 'Button', cell: (hero) => (hero.cta?.text ? <span className="adm-nowrap">{hero.cta.text} <span className="text-ink-muted">→ {hero.cta.link}</span></span> : <span className="text-ink-muted">None</span>) },
    { key: 'order', header: 'Order', align: 'right', cell: (hero) => hero.order ?? 0 },
    { key: 'status', header: 'Status', cell: (hero) => <HeroStatus hero={hero} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (hero) => (
        <div className="flex items-center justify-end gap-1">
          {hero.isDraft && hero._id && (
            <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); handlePublish(hero._id!); }}>
              <Send aria-hidden="true" />
              Publish
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label={`Edit hero: ${hero.title}`} onClick={(e) => { e.stopPropagation(); openEditor(hero); }}>
            <Pencil aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-ruby hover:text-ruby" aria-label={`Delete hero: ${hero.title}`} onClick={(e) => { e.stopPropagation(); handleDelete(hero); }}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Hero Section"
        description="The banner at the top of the home page. The active, published hero with the lowest order shows first."
        back={{ href: '/admin/cms', label: 'Content' }}
        actions={
          <Button onClick={() => openEditor(defaultHero)}>
            <Plus aria-hidden="true" />
            New hero
          </Button>
        }
      />
      <section className="adm-panel">
        <DataTable
          label="Hero sections"
          columns={columns}
          rows={heroes}
          rowKey={(hero) => hero._id ?? hero.title}
          loading={loading}
          error={loadError}
          onRetry={retry}
          onRowClick={openEditor}
          empty={{
            icon: <ImageIcon />,
            title: 'No hero sections yet',
            description: 'Without one, the home page shows the shop’s built-in hero.',
            action: (
              <Button variant="outline" onClick={() => openEditor(defaultHero)}>
                <Plus aria-hidden="true" />
                Create your first hero
              </Button>
            ),
          }}
        />
      </section>
    </div>
  );
}
