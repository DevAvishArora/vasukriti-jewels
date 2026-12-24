'use client';

import { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  FileText,
  ImagePlus,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Quote,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { errorMessage } from '@/lib/api-error';
import { IMAGE_ACCEPT } from '@/lib/image-upload';
import { uploadImageFile } from '@/lib/admin-upload';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ActiveChip, EmptyState, ErrorState, Field, FormSection, PageHeader, PageSkeleton, Panel, SaveBar, StatusChip, formatDate } from '@/components/admin/kit';
import DynamicAboutContent from '@/components/client/about/dynamic-about-content';

/* eslint-disable @typescript-eslint/no-explicit-any -- a block's content is free-form JSON whose shape depends on its type */

interface ContentBlock {
  type: 'text' | 'heading' | 'paragraph' | 'image' | 'list' | 'stats' | 'quote' | 'image-text';
  content: any;
  order: number;
  design?: {
    style?: 'default' | 'gradient' | 'bordered' | 'minimal' | 'bold';
    alignment?: 'left' | 'center' | 'right';
    size?: 'small' | 'medium' | 'large';
    color?: 'blue' | 'purple' | 'gold' | 'rose' | 'emerald';
  };
  layout?: {
    imagePosition?: 'left' | 'right' | 'top' | 'bottom';
  };
  isVisible?: boolean;
  isDefault?: boolean;
}

interface PageContent {
  _id: string;
  page: string;
  title: string;
  subtitle?: string;
  sections: ContentBlock[];
  metadata?: {
    seoTitle?: string;
    seoDescription?: string;
    keywords?: string[];
  };
  isActive: boolean;
  updatedAt: string;
  lastUpdatedBy?: {
    name: string;
    email: string;
  };
}

const PAGE_LABELS: Record<string, string> = {
  about: 'About Us',
  'brand-story': 'Brand Story',
  testimonials: 'Testimonials',
  newsletter: 'Newsletter',
};

const SECTION_TYPES: ReadonlyArray<{ value: ContentBlock['type']; label: string }> = [
  { value: 'heading', label: 'Heading' },
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'text', label: 'Text' },
  { value: 'image-text', label: 'Image and text' },
  { value: 'list', label: 'List' },
  { value: 'stats', label: 'Figures' },
  { value: 'quote', label: 'Quote' },
  { value: 'image', label: 'Image' },
];

/** The block styles as the shop draws them (components/client/about/dynamic-about-content). */
const DESIGN_STYLES = [
  { value: 'default', label: 'Plain' },
  { value: 'gradient', label: 'Ivory panel' },
  { value: 'bordered', label: 'Gold rules above and below' },
  { value: 'minimal', label: 'Soft' },
  { value: 'bold', label: 'Strong' },
] as const;

/** Heading colours as the shop draws them; blue and purple, stored by older content, read as emerald. */
const COLOR_THEMES = [
  { value: 'emerald', label: 'Emerald' },
  { value: 'gold', label: 'Gold' },
  { value: 'rose', label: 'Ruby' },
] as const;

const shownColor = (color?: string) => (color === 'gold' || color === 'rose' ? color : 'emerald');

const section = (type: ContentBlock['type'], content: any, order: number, design?: ContentBlock['design']): ContentBlock => ({
  type,
  content,
  order,
  isDefault: true,
  isVisible: true,
  design,
});

/**
 * Starting points for the About page. They use only what the owner has confirmed (handcrafted,
 * curated colourways, everyday prices; PRODUCT.md) and no figures, years or certifications: the
 * shop never shows a claim it cannot back. Every word can be edited after applying one.
 */
const ABOUT_TEMPLATES = {
  craft: {
    name: 'Craft',
    description: 'Opens with the hands that make each piece.',
    sections: [
      section('heading', 'Made by hand, worn every day', 1, { style: 'default', alignment: 'center', size: 'large', color: 'emerald' }),
      section('paragraph', 'Every Vasukriti piece is finished by hand. Our enamel bangles are painted segment by segment, so no two are quite alike.', 2, { style: 'bordered', alignment: 'center', size: 'large', color: 'gold' }),
      section('list', { items: ['Handcrafted by artisans', 'Colourways chosen in daylight', 'Priced for everyday wear'] }, 3, { style: 'gradient', alignment: 'left', size: 'medium', color: 'emerald' }),
      section('quote', { text: 'Jewellery should feel special on an ordinary day.', author: 'Vasukriti' }, 4, { style: 'bordered', alignment: 'center', size: 'large', color: 'gold' }),
    ],
  },
  colour: {
    name: 'Colour',
    description: 'Leads with the named colourways.',
    sections: [
      section('heading', 'Colour, chosen with care', 1, { style: 'default', alignment: 'center', size: 'large', color: 'gold' }),
      section('paragraph', 'We curate each colourway, from Pastel Garden to Black Pearl, for how it looks in daylight and how it sits with what you already wear.', 2, { style: 'default', alignment: 'center', size: 'large', color: 'emerald' }),
      section('paragraph', 'Pick one for yourself, or choose one as a gift: every piece arrives ready to give.', 3, { style: 'gradient', alignment: 'center', size: 'medium', color: 'emerald' }),
    ],
  },
  everyday: {
    name: 'Everyday',
    description: 'A short, warm page about wearing it often.',
    sections: [
      section('heading', 'Everyday luxury', 1, { style: 'default', alignment: 'center', size: 'large', color: 'emerald' }),
      section('paragraph', 'Vasukriti makes handcrafted fashion jewellery at everyday prices: pieces that look premium and are made to be worn, not kept in a box.', 2, { style: 'bordered', alignment: 'center', size: 'large', color: 'gold' }),
      section('quote', { text: 'Crafted to adorn your timeless elegance.', author: 'Vasukriti' }, 3, { style: 'bordered', alignment: 'center', size: 'medium', color: 'emerald' }),
    ],
  },
};

/** Starting points for the brand story's text, with the same rules as the About templates. */
const BRAND_STORY_TEMPLATES = {
  craft: {
    name: 'Craft',
    description: 'The making of each piece.',
    sections: [
      section('heading', 'Crafted by hand', 1),
      section('paragraph', 'Every bangle is painted by hand, segment by segment, by the artisans we work with.', 2),
      section('paragraph', 'We choose each colourway for how it looks in daylight.', 3),
    ],
  },
  gift: {
    name: 'Gift',
    description: 'For people buying for someone else.',
    sections: [
      section('heading', 'Ready to give', 1),
      section('paragraph', 'Handcrafted pieces in named colourways, priced for everyday giving.', 2),
      section('paragraph', 'Choose by colour, by budget or by occasion.', 3),
    ],
  },
  everyday: {
    name: 'Everyday',
    description: 'Premium looks for daily wear.',
    sections: [
      section('heading', 'Everyday luxury', 1),
      section('paragraph', 'Jewellery that looks special and is made to be worn often.', 2),
      section('paragraph', 'Handcrafted, curated and fairly priced.', 3),
    ],
  },
};

type TemplateSet = Record<string, { name: string; description: string; sections: ContentBlock[] }>;

/** The upload and address fields for one image in a block. */
function ImageInput({
  id,
  url,
  onUrl,
  onFile,
  uploading,
  progress,
  error,
}: Readonly<{
  id: string;
  url: string;
  onUrl: (url: string) => void;
  onFile: (file: File) => void;
  uploading: boolean;
  progress: number;
  error?: string;
}>) {
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,200px)_1fr] sm:items-start">
      <div className="relative aspect-[4/3] w-full overflow-hidden border border-[var(--adm-line)] bg-ivory-deep">
        {url ? (
          <Image src={url} loader={loaderFor(url)} alt="" fill sizes="200px" className="object-cover" />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-xs text-ink-muted">No image</span>
        )}
      </div>
      <div className="grid gap-2">
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          id={`${id}-file`}
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onFile(file);
          }}
        />
        <Button type="button" variant="outline" className="sm:justify-self-start" disabled={uploading} onClick={() => document.getElementById(`${id}-file`)?.click()}>
          {uploading ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ImagePlus aria-hidden="true" />}
          {uploading ? `Uploading ${Math.round(progress * 100)}%` : url ? 'Replace image' : 'Upload image'}
        </Button>
        <Field label="Or image address" htmlFor={`${id}-url`} error={error}>
          <Input id={`${id}-url`} type="url" value={url} onChange={(e) => onUrl(e.target.value)} placeholder="https://…" />
        </Field>
      </div>
    </div>
  );
}

export default function StaticContentManagement() {
  const searchParams = useSearchParams();
  const pageFilter = searchParams.get('page');

  const [contents, setContents] = useState<PageContent[]>([]);
  const [editingContent, setEditingContent] = useState<PageContent | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [uploadingImage, setUploadingImage] = useState<number | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadErrors, setUploadErrors] = useState<Record<number, string>>({});
  const [showPreview, setShowPreview] = useState(false);
  const [showTemplateSelector, setShowTemplateSelector] = useState(false);
  // What the person typed in a list or figures box, kept as typed (blank lines included) while
  // the parsed items go into the section
  const [rawText, setRawText] = useState<Record<number, string>>({});

  const fetchContents = useCallback(async () => {
    try {
      const response = await axiosInstance.get('/page-content');
      // The hero is edited on its own page
      setContents((response.data.data ?? []).filter((content: PageContent) => content.page !== 'hero'));
    } catch (error) {
      setLoadError(errorMessage(error, 'Failed to fetch page contents'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // After the first paint, as the settings page does, so the load never cascades a render
    const timer = setTimeout(() => {
      fetchContents();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchContents]);

  /** Loads again after a failure, showing the skeleton meanwhile. */
  const retry = () => {
    setLoading(true);
    setLoadError('');
    fetchContents();
  };

  const templatesFor = (page: string): TemplateSet | null =>
    page === 'about' ? ABOUT_TEMPLATES : page === 'brand-story' ? BRAND_STORY_TEMPLATES : null;

  const handleEdit = (content: PageContent) => {
    const edited = structuredClone(content);
    edited.sections = edited.sections ?? [];
    setEditingContent(edited);
    setCollapsed({});
    setUploadErrors({});
    setRawText({});
    // A page with no starting sections yet opens on the templates
    if (templatesFor(content.page) && edited.sections.filter((s) => s.isDefault).length === 0) {
      setShowTemplateSelector(true);
    }
  };

  const applyTemplate = (key: string) => {
    if (!editingContent) return;
    const template = templatesFor(editingContent.page)?.[key];
    if (!template) return;
    const ownSections = editingContent.sections.filter((s) => !s.isDefault);
    setEditingContent({
      ...editingContent,
      sections: [
        ...structuredClone(template.sections),
        ...ownSections.map((s, i) => ({ ...s, order: template.sections.length + i + 1 })),
      ],
    });
    setShowTemplateSelector(false);
    setCollapsed({});
    setRawText({});
    toast.success(`${template.name} template applied`);
  };

  const handleSave = async () => {
    if (!editingContent) return;
    try {
      setSaving(true);
      await axiosInstance.put(`/page-content/${editingContent.page}`, {
        title: editingContent.title,
        subtitle: editingContent.subtitle,
        sections: editingContent.sections,
        metadata: editingContent.metadata,
        isActive: editingContent.isActive,
      });
      toast.success('Content updated successfully!');
      await fetchContents();
      setEditingContent(null);
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to save content'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (page: string) => {
    try {
      await axiosInstance.patch(`/page-content/${page}/toggle`);
      toast.success('Status updated successfully!');
      await fetchContents();
    } catch (error) {
      toast.error(errorMessage(error, 'Failed to update status'));
    }
  };

  const setSections = (update: (sections: ContentBlock[]) => ContentBlock[]) =>
    setEditingContent((current) => (current ? { ...current, sections: update(current.sections) } : current));

  const addSection = () => {
    setSections((sections) => [
      ...sections,
      { type: 'paragraph', content: '', order: sections.length + 1, design: { style: 'default', alignment: 'left', size: 'medium', color: 'emerald' } },
    ]);
  };

  const removeSection = (index: number) => {
    setRawText({});
    setSections((sections) => sections.filter((_, i) => i !== index).map((s, i) => ({ ...s, order: i + 1 })));
  };

  const patchSection = (index: number, patch: Partial<ContentBlock>) => {
    setSections((sections) => sections.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  /** A new type starts with the empty content that type needs. */
  const changeType = (index: number, type: ContentBlock['type']) => {
    setRawText((prev) => ({ ...prev, [index]: '' }));
    const fresh: Partial<ContentBlock> = { type };
    if (type === 'list' || type === 'stats') fresh.content = { items: [] };
    else if (type === 'quote') fresh.content = { text: '', author: '' };
    else if (type === 'image') fresh.content = { url: '', alt: '' };
    else if (type === 'image-text') {
      fresh.content = { image: '', imageAlt: '', title: '', text: '' };
      fresh.layout = { imagePosition: 'left' };
    } else fresh.content = '';
    patchSection(index, fresh);
  };

  const moveSection = (index: number, direction: 'up' | 'down') => {
    setRawText({});
    setSections((sections) => {
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= sections.length) return sections;
      const next = [...sections];
      [next[index], next[target]] = [next[target], next[index]];
      return next.map((s, i) => ({ ...s, order: i + 1 }));
    });
  };

  const handleImageUpload = async (index: number, file: File, fieldName: 'url' | 'image' = 'url') => {
    try {
      setUploadingImage(index);
      setUploadProgress(0);
      setUploadErrors((prev) => ({ ...prev, [index]: '' }));
      const uploaded = await uploadImageFile(file, { folder: 'static', onProgress: setUploadProgress });
      const altFromName = file.name.split('.')[0];
      setSections((sections) =>
        sections.map((s, i) => {
          if (i !== index) return s;
          return fieldName === 'image'
            ? { ...s, content: { ...s.content, image: uploaded.url, imageAlt: s.content?.imageAlt || altFromName } }
            : { ...s, content: { ...s.content, url: uploaded.url, alt: s.content?.alt || altFromName } };
        })
      );
      toast.success('Image uploaded successfully!');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to upload image';
      setUploadErrors((prev) => ({ ...prev, [index]: message }));
      toast.error('Failed to upload image', { description: `${message} You can also paste an image address.` });
    } finally {
      setUploadingImage(null);
    }
  };

  const renderSectionFields = (block: ContentBlock, index: number) => {
    const id = `section-${index}`;
    const setContent = (content: any) => patchSection(index, { content });
    switch (block.type) {
      case 'heading':
      case 'paragraph':
      case 'text':
        return (
          <Field label={SECTION_TYPES.find((t) => t.value === block.type)?.label ?? 'Text'} htmlFor={`${id}-text`}>
            <Textarea id={`${id}-text`} rows={block.type === 'heading' ? 2 : 5} value={typeof block.content === 'string' ? block.content : ''} onChange={(e) => setContent(e.target.value)} />
          </Field>
        );
      case 'list':
        return (
          <Field
            label="List items"
            htmlFor={`${id}-items`}
            help={'One per line. For an item with a title and icon, write {"title":"…","description":"…","icon":"shield"} (icons: shield, award, heart, sparkles, truck, refresh, certificate, hammer).'}
          >
            <Textarea
              id={`${id}-items`}
              rows={6}
              value={rawText[index] ?? (Array.isArray(block.content?.items) ? block.content.items.map((item: any) => (typeof item === 'object' ? JSON.stringify(item) : item)).join('\n') : '')}
              onChange={(e) => {
                setRawText((prev) => ({ ...prev, [index]: e.target.value }));
                const items = e.target.value
                  .split('\n')
                  .filter((line) => line.trim())
                  .map((line) => {
                    try {
                      const parsed = JSON.parse(line);
                      return parsed && typeof parsed === 'object' ? parsed : line;
                    } catch {
                      return line;
                    }
                  });
                setContent({ items });
              }}
            />
          </Field>
        );
      case 'stats':
        return (
          <Field label="Figures" htmlFor={`${id}-stats`} help="One per line as Number | Label. Show only figures the shop can back up.">
            <Textarea
              id={`${id}-stats`}
              rows={5}
              value={rawText[index] ?? (Array.isArray(block.content?.items) ? block.content.items.map((item: any) => (typeof item === 'object' ? `${item.value ?? ''} | ${item.label ?? ''}` : item)).join('\n') : '')}
              onChange={(e) => {
                setRawText((prev) => ({ ...prev, [index]: e.target.value }));
                setContent({
                  // The shop draws each figure from { value, label } (dynamic-about-content)
                  items: e.target.value
                    .split('\n')
                    .filter((line) => line.trim())
                    .map((line) => {
                      const [value, ...label] = line.split('|');
                      return { value: value.trim(), label: label.join('|').trim() };
                    }),
                });
              }}
            />
          </Field>
        );
      case 'quote':
        return (
          <div className="grid gap-4">
            <Field label="Quote" htmlFor={`${id}-quote`}>
              <Textarea id={`${id}-quote`} rows={3} value={block.content?.text || ''} onChange={(e) => setContent({ ...block.content, text: e.target.value })} />
            </Field>
            <Field label="Who said it" htmlFor={`${id}-author`}>
              <Input id={`${id}-author`} value={block.content?.author || ''} onChange={(e) => setContent({ ...block.content, author: e.target.value })} />
            </Field>
          </div>
        );
      case 'image':
        return (
          <div className="grid gap-4">
            <ImageInput
              id={id}
              url={block.content?.url || ''}
              onUrl={(url) => setContent({ ...block.content, url })}
              onFile={(file) => handleImageUpload(index, file)}
              uploading={uploadingImage === index}
              progress={uploadProgress}
              error={uploadErrors[index] || undefined}
            />
            <Field label="Image description" htmlFor={`${id}-alt`} help="For screen readers and search engines.">
              <Input id={`${id}-alt`} value={block.content?.alt || ''} onChange={(e) => setContent({ ...block.content, alt: e.target.value })} />
            </Field>
          </div>
        );
      case 'image-text':
        return (
          <div className="grid gap-4">
            <ImageInput
              id={id}
              url={block.content?.image || ''}
              onUrl={(image) => setContent({ ...block.content, image })}
              onFile={(file) => handleImageUpload(index, file, 'image')}
              uploading={uploadingImage === index}
              progress={uploadProgress}
              error={uploadErrors[index] || undefined}
            />
            <div className="adm-fields-2">
              <Field label="Image position" htmlFor={`${id}-position`}>
                <Select value={block.layout?.imagePosition || 'left'} onValueChange={(value) => patchSection(index, { layout: { ...block.layout, imagePosition: value as 'left' } })}>
                  <SelectTrigger id={`${id}-position`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['left', 'right', 'top', 'bottom'].map((position) => (
                      <SelectItem key={position} value={position}>
                        {position.charAt(0).toUpperCase() + position.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Image description" htmlFor={`${id}-imagealt`}>
                <Input id={`${id}-imagealt`} value={block.content?.imageAlt || ''} onChange={(e) => setContent({ ...block.content, imageAlt: e.target.value })} />
              </Field>
            </div>
            <Field label="Title" htmlFor={`${id}-title`}>
              <Input id={`${id}-title`} value={block.content?.title || ''} onChange={(e) => setContent({ ...block.content, title: e.target.value })} />
            </Field>
            <Field label="Text" htmlFor={`${id}-body`}>
              <Textarea id={`${id}-body`} rows={5} value={block.content?.text || ''} onChange={(e) => setContent({ ...block.content, text: e.target.value })} />
            </Field>
          </div>
        );
      default:
        return null;
    }
  };

  const renderDesignFields = (block: ContentBlock, index: number) => {
    const id = `section-${index}`;
    const design = block.design ?? {};
    const setDesign = (patch: Partial<NonNullable<ContentBlock['design']>>) => patchSection(index, { design: { ...design, ...patch } });
    return (
      <div className="grid gap-4 border-t border-[var(--adm-line)] pt-4 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="Style" htmlFor={`${id}-style`}>
          <Select value={design.style || 'default'} onValueChange={(value) => setDesign({ style: value as 'default' })}>
            <SelectTrigger id={`${id}-style`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DESIGN_STYLES.map((style) => (
                <SelectItem key={style.value} value={style.value}>
                  {style.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Alignment" htmlFor={`${id}-align`}>
          <Select value={design.alignment || 'left'} onValueChange={(value) => setDesign({ alignment: value as 'left' })}>
            <SelectTrigger id={`${id}-align`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="left">Left</SelectItem>
              <SelectItem value="center">Centre</SelectItem>
              <SelectItem value="right">Right</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Size" htmlFor={`${id}-size`}>
          <Select value={design.size || 'medium'} onValueChange={(value) => setDesign({ size: value as 'medium' })}>
            <SelectTrigger id={`${id}-size`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="small">Small</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="large">Large</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Heading colour" htmlFor={`${id}-color`}>
          <Select value={shownColor(design.color)} onValueChange={(value) => setDesign({ color: value as 'emerald' })}>
            <SelectTrigger id={`${id}-color`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COLOR_THEMES.map((theme) => (
                <SelectItem key={theme.value} value={theme.value}>
                  {theme.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
    );
  };

  const pageTitle = pageFilter ? PAGE_LABELS[pageFilter] ?? 'Static Pages' : 'Static Pages';
  const pageDescription =
    pageFilter === 'about'
      ? 'The About page: its title, its sections and how each one looks.'
      : pageFilter === 'brand-story'
        ? 'The brand story text.'
        : 'Standing pages of the shop, such as About Us.';

  if (loading) return <PageSkeleton label="Loading page content" />;

  if (editingContent) {
    const label = PAGE_LABELS[editingContent.page] ?? editingContent.page;
    const templates = templatesFor(editingContent.page);
    return (
      <div>
        <PageHeader
          title={`Edit ${label}`}
          description="Sections show in this order. Hidden sections stay saved but are not shown."
          actions={
            <>
              {templates && (
                <Button variant="outline" onClick={() => setShowTemplateSelector(true)}>
                  <Sparkles aria-hidden="true" />
                  Templates
                </Button>
              )}
              <Button variant="outline" onClick={() => setShowPreview(true)}>
                <Eye aria-hidden="true" />
                Preview
              </Button>
            </>
          }
        />

        <div className="adm-panel">
          <FormSection title="Page">
            <div className="adm-fields-2">
              <Field label="Page Title" htmlFor="page-title">
                <Input id="page-title" value={editingContent.title} onChange={(e) => setEditingContent({ ...editingContent, title: e.target.value })} />
              </Field>
              <Field label="Subtitle" htmlFor="page-subtitle">
                <Input id="page-subtitle" value={editingContent.subtitle || ''} onChange={(e) => setEditingContent({ ...editingContent, subtitle: e.target.value })} />
              </Field>
            </div>
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="isActive" className="text-sm font-bold">
                  Active
                </label>
                <p className="adm-help">Visible on the website.</p>
              </div>
              <Switch id="isActive" checked={editingContent.isActive} onCheckedChange={(checked) => setEditingContent({ ...editingContent, isActive: checked })} />
            </div>
          </FormSection>
        </div>

        <section className="mt-5" aria-labelledby="sections-title">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="sections-title" className="adm-panel-title">
              Sections <span className="font-normal text-ink-muted">({editingContent.sections.length})</span>
            </h2>
            <Button variant="outline" onClick={addSection}>
              <Plus aria-hidden="true" />
              Add section
            </Button>
          </div>
          {editingContent.sections.some((s) => s.isDefault) && (
            <p className="adm-help mb-3 flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
              Template sections can be edited and hidden but not deleted or changed to another type.
            </p>
          )}
          {editingContent.sections.length === 0 ? (
            <Panel>
              <EmptyState icon={<FileText />} title="No sections yet" description={templates ? 'Start from a template, or add a section.' : 'Add a section to start.'} />
            </Panel>
          ) : (
            <ol className="grid gap-3">
              {editingContent.sections.map((block, index) => {
                const isCollapsed = collapsed[index] ?? false;
                const visible = block.isVisible !== false;
                const typeLabel = SECTION_TYPES.find((t) => t.value === block.type)?.label ?? block.type;
                return (
                  <li key={index} className="adm-panel min-w-0">
                    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--adm-line)] px-3 py-2 sm:px-4">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-expanded={!isCollapsed}
                        aria-label={isCollapsed ? `Open section ${index + 1}` : `Close section ${index + 1}`}
                        onClick={() => setCollapsed((prev) => ({ ...prev, [index]: !isCollapsed }))}
                      >
                        {isCollapsed ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
                      </Button>
                      <span className="text-sm font-bold">Section {index + 1}</span>
                      <Select value={block.type} onValueChange={(value) => changeType(index, value as ContentBlock['type'])} disabled={block.isDefault}>
                        <SelectTrigger className="h-8 min-h-8 w-[160px]" aria-label={`Type of section ${index + 1}`}>
                          <SelectValue>{typeLabel}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {SECTION_TYPES.map((type) => (
                            <SelectItem key={type.value} value={type.value}>
                              {type.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {block.isDefault && <StatusChip tone="neutral">Template</StatusChip>}
                      {!visible && <StatusChip tone="warning">Hidden</StatusChip>}
                      <div className="ml-auto flex items-center gap-0.5">
                        <Button variant="ghost" size="icon-sm" aria-label={visible ? `Hide section ${index + 1}` : `Show section ${index + 1}`} onClick={() => patchSection(index, { isVisible: !visible })}>
                          {visible ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Move section ${index + 1} up`} disabled={index === 0} onClick={() => moveSection(index, 'up')}>
                          <ArrowUp aria-hidden="true" />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Move section ${index + 1} down`} disabled={index === editingContent.sections.length - 1} onClick={() => moveSection(index, 'down')}>
                          <ArrowDown aria-hidden="true" />
                        </Button>
                        {!block.isDefault && (
                          <Button variant="ghost" size="icon-sm" className="text-ruby hover:text-ruby" aria-label={`Delete section ${index + 1}`} onClick={() => removeSection(index)}>
                            <Trash2 aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>
                    {!isCollapsed && (
                      <div className="grid gap-4 p-3 sm:p-4">
                        {renderSectionFields(block, index)}
                        {editingContent.page === 'about' && renderDesignFields(block, index)}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <SaveBar note={uploadingImage !== null ? 'An image is still uploading.' : 'Nothing changes on the shop until you save.'}>
          <Button variant="outline" onClick={() => setEditingContent(null)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving || uploadingImage !== null}>
            {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </SaveBar>

        {templates && (
          <Dialog open={showTemplateSelector} onOpenChange={setShowTemplateSelector}>
            <DialogContent className="sm:max-w-3xl">
              <DialogHeader>
                <DialogTitle>Start from a template</DialogTitle>
                <DialogDescription>Replaces the template sections; sections you added yourself are kept. Every word can be edited afterwards.</DialogDescription>
              </DialogHeader>
              <ul className="grid gap-3 md:grid-cols-3">
                {Object.entries(templates).map(([key, template]) => (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => applyTemplate(key)}
                      className="adm-panel flex h-full w-full flex-col items-start gap-1 p-4 text-left transition-colors hover:border-[var(--adm-jade)] hover:bg-[var(--adm-hover)]"
                    >
                      <span className="font-bold text-jade-800">{template.name}</span>
                      <span className="text-sm text-ink-muted">{template.description}</span>
                      <span className="mt-auto pt-2 text-xs text-ink-muted">{template.sections.length} {template.sections.length === 1 ? 'section' : 'sections'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </DialogContent>
          </Dialog>
        )}

        <Dialog open={showPreview} onOpenChange={setShowPreview}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto p-0 sm:max-w-5xl">
            <DialogHeader className="border-b border-[var(--adm-line)] p-4 pr-14">
              <DialogTitle>Preview: {editingContent.title}</DialogTitle>
              <DialogDescription>How the page will look to visitors.</DialogDescription>
            </DialogHeader>
            <div className="sf">
              <DynamicAboutContent content={editingContent} />
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  const shown = pageFilter ? contents.filter((c) => c.page === pageFilter) : contents;

  return (
    <div>
      <PageHeader title={pageTitle} description={pageDescription} back={{ href: '/admin/cms', label: 'Content' }} />
      <Panel flush>
        {loadError ? (
          <ErrorState message={loadError} onRetry={retry} />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<FileText />}
            title={pageFilter ? `No ${pageTitle} page yet` : 'No static pages yet'}
            description="Pages are created by the shop's setup; once one exists it can be edited here."
          />
        ) : (
          <ul>
            {shown.map((content) => {
              const Icon = content.page === 'testimonials' ? Quote : FileText;
              return (
                <li key={content._id} className="adm-card-row flex flex-wrap items-center gap-3">
                  <span className="adm-state-icon !mb-0 h-10 w-10 flex-shrink-0" aria-hidden="true">
                    <Icon />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{content.title}</p>
                    <p className="text-xs text-ink-muted">
                      {PAGE_LABELS[content.page] ?? content.page} · {(content.sections ?? []).length} {(content.sections ?? []).length === 1 ? 'section' : 'sections'} · Updated {formatDate(content.updatedAt)}
                      {content.lastUpdatedBy && ` by ${content.lastUpdatedBy.name}`}
                    </p>
                  </div>
                  <ActiveChip active={content.isActive} />
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label={content.isActive ? `Hide ${content.title}` : `Show ${content.title}`} onClick={() => handleToggleActive(content.page)}>
                      {content.isActive ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                    </Button>
                    <Button size="sm" onClick={() => handleEdit(content)}>
                      <Pencil aria-hidden="true" />
                      Edit
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}
