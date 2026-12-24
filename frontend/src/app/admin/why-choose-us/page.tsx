'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Check,
  Gem,
  Gift,
  Hammer,
  Heart,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ActiveChip, EmptyState, ErrorState, Field, PageHeader, Panel, SkeletonLines } from '@/components/admin/kit';
import { useConfirm } from '@/components/admin/confirm';

interface Feature {
  _id?: string;
  title: string;
  description: string;
  icon: string;
  order: number;
  isActive: boolean;
}

const ICONS: ReadonlyArray<{ value: string; label: string; desc: string; Icon: LucideIcon }> = [
  { value: 'shield', label: 'Shield', desc: 'Security, protection', Icon: Shield },
  { value: 'truck', label: 'Truck', desc: 'Delivery, shipping', Icon: Truck },
  { value: 'award', label: 'Award', desc: 'Excellence, achievement', Icon: Award },
  { value: 'refresh', label: 'Refresh', desc: 'Renewal, care', Icon: RefreshCw },
  { value: 'heart', label: 'Heart', desc: 'Love, care', Icon: Heart },
  { value: 'sparkles', label: 'Sparkles', desc: 'Luxury, premium', Icon: Sparkles },
  { value: 'certificate', label: 'Certificate', desc: 'Authentic, genuine', Icon: BadgeCheck },
  { value: 'hammer', label: 'Hammer', desc: 'Craftsmanship, handmade', Icon: Hammer },
  { value: 'star', label: 'Star', desc: 'Quality', Icon: Star },
  { value: 'check', label: 'Check', desc: 'Verified, approved', Icon: Check },
  { value: 'gift', label: 'Gift', desc: 'Present, packaging', Icon: Gift },
  { value: 'diamond', label: 'Diamond', desc: 'Value, premium', Icon: Gem },
];

const iconFor = (value: string) => ICONS.find((icon) => icon.value === value)?.Icon ?? Award;

const TEMPLATES = [
  { key: 'trust', name: 'Trust & Quality', description: 'Focus on certification and quality assurance', Icon: Shield },
  { key: 'service', name: 'Superior Service', description: 'Highlight customer service and support', Icon: Star },
  { key: 'value', name: 'Best Value', description: 'Emphasize pricing and unique offerings', Icon: Gem },
];

const EMPTY: Feature = { title: '', description: '', icon: 'award', order: 0, isActive: true };

/** Title, icon and description fields for adding or editing a feature. */
function FeatureFields({ form, onChange, idPrefix }: Readonly<{ form: Feature; onChange: (next: Feature) => void; idPrefix: string }>) {
  return (
    <div className="grid gap-4">
      <div className="adm-fields-2">
        <Field label="Title" htmlFor={`${idPrefix}-title`} required>
          <Input id={`${idPrefix}-title`} value={form.title} onChange={(e) => onChange({ ...form, title: e.target.value })} placeholder="e.g. Handcrafted" />
        </Field>
        <Field label="Icon" htmlFor={`${idPrefix}-icon`}>
          <Select value={form.icon} onValueChange={(icon) => onChange({ ...form, icon })}>
            <SelectTrigger id={`${idPrefix}-icon`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ICONS.map(({ value, label, desc, Icon }) => (
                <SelectItem key={value} value={value}>
                  <Icon className="text-jade-800" aria-hidden="true" />
                  {label}
                  <span className="text-ink-muted">· {desc}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field label="Description" htmlFor={`${idPrefix}-description`} required>
        <Input id={`${idPrefix}-description`} value={form.description} onChange={(e) => onChange({ ...form, description: e.target.value })} placeholder="e.g. Each piece is finished by hand" />
      </Field>
    </div>
  );
}

export default function WhyChooseUsManagement() {
  const confirm = useConfirm();
  const [features, setFeatures] = useState<Feature[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Feature>(EMPTY);
  const [showAddForm, setShowAddForm] = useState(false);
  const [busy, setBusy] = useState(false);

  const fetchFeatures = useCallback(async () => {
    try {
      const response = await axiosInstance.get('/why-choose-us/admin');
      setFeatures(response.data.data ?? []);
    } catch (error) {
      setLoadError(errorMessage(error, 'Failed to fetch features'));
      toast.error('Failed to fetch features');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // After the first paint, as the settings page does, so the load never cascades a render
    const timer = setTimeout(() => {
      fetchFeatures();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchFeatures]);

  /** Loads again after a failure, showing the skeleton meanwhile. */
  const retry = () => {
    setLoading(true);
    setLoadError('');
    fetchFeatures();
  };

  const handleApplyTemplate = async (template: (typeof TEMPLATES)[number]) => {
    const ok = await confirm({
      title: `Apply the ${template.name} template?`,
      description: 'This will replace all existing features.',
      confirmLabel: 'Replace features',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await axiosInstance.post('/why-choose-us/apply-template', { template: template.key });
      toast.success('Template applied successfully!');
      fetchFeatures();
    } catch {
      toast.error('Failed to apply template');
    }
  };

  const handleAdd = async () => {
    if (!editForm.title.trim() || !editForm.description.trim()) {
      toast.error('Title and description are required');
      return;
    }
    try {
      setBusy(true);
      await axiosInstance.post('/why-choose-us', { ...editForm, order: features.length + 1 });
      toast.success('Feature added successfully!');
      setShowAddForm(false);
      setEditForm(EMPTY);
      fetchFeatures();
    } catch {
      toast.error('Failed to add feature');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (id: string) => {
    try {
      setBusy(true);
      await axiosInstance.put(`/why-choose-us/${id}`, editForm);
      toast.success('Feature updated successfully!');
      setEditingId(null);
      fetchFeatures();
    } catch {
      toast.error('Failed to update feature');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (feature: Feature) => {
    const ok = await confirm({
      title: `Delete "${feature.title}"?`,
      description: 'It is removed from the home page.',
      confirmLabel: 'Delete feature',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await axiosInstance.delete(`/why-choose-us/${feature._id}`);
      toast.success('Feature deleted successfully!');
      fetchFeatures();
    } catch {
      toast.error('Failed to delete feature');
    }
  };

  const startEdit = (feature: Feature) => {
    setShowAddForm(false);
    setEditingId(feature._id || null);
    setEditForm(feature);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditForm(EMPTY);
  };

  return (
    <div>
      <PageHeader
        title="Why Choose Us"
        description="The short promises shown on the home page. Keep them true: no ratings, years in business or certifications the shop cannot show."
        back={{ href: '/admin/cms', label: 'Content' }}
        actions={
          <Button
            onClick={() => {
              setEditingId(null);
              setEditForm(EMPTY);
              setShowAddForm((open) => !open);
            }}
          >
            <Plus aria-hidden="true" />
            Add feature
          </Button>
        }
      />

      <div className="grid gap-5">
        {showAddForm && (
          <Panel title="New feature">
            <FeatureFields form={editForm} onChange={setEditForm} idPrefix="new-feature" />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={handleAdd} disabled={busy}>
                Save feature
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setShowAddForm(false);
                  setEditForm(EMPTY);
                }}
              >
                Cancel
              </Button>
            </div>
          </Panel>
        )}

        <Panel title="Current features" description={loading ? undefined : `${features.length} on the home page`} flush>
          {loading ? (
            <div className="adm-panel-body">
              <SkeletonLines lines={5} label="Loading features" />
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={retry} />
          ) : features.length === 0 ? (
            <EmptyState icon={<Sparkles />} title="No features yet" description="Add your first feature, or start from one of the templates below." />
          ) : (
            <ul>
              {features.map((feature) => {
                const Icon = iconFor(feature.icon);
                return (
                  <li key={feature._id} className="adm-card-row">
                    {editingId === feature._id ? (
                      <div>
                        <FeatureFields form={editForm} onChange={setEditForm} idPrefix={`feature-${feature._id}`} />
                        <div className="mt-4 flex flex-wrap gap-2">
                          <Button onClick={() => handleUpdate(feature._id!)} disabled={busy}>
                            Save
                          </Button>
                          <Button variant="outline" onClick={cancelEdit}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3">
                        <span className="adm-state-icon !mb-0 h-10 w-10 flex-shrink-0" aria-hidden="true">
                          <Icon />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-bold">{feature.title}</p>
                          <p className="text-sm text-ink-muted">{feature.description}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <ActiveChip active={feature.isActive} />
                            <span className="text-xs text-ink-muted">Position {feature.order}</span>
                          </div>
                        </div>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${feature.title}`} onClick={() => startEdit(feature)}>
                            <Pencil aria-hidden="true" />
                          </Button>
                          <Button variant="ghost" size="icon-sm" className="text-ruby hover:text-ruby" aria-label={`Delete ${feature.title}`} onClick={() => handleDelete(feature)}>
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="Start from a template" description="Replaces every feature above with a ready-made set you can then edit.">
          <div className="grid gap-3 md:grid-cols-3">
            {TEMPLATES.map((template) => (
              <button
                key={template.key}
                type="button"
                onClick={() => handleApplyTemplate(template)}
                className="adm-panel flex items-start gap-3 p-4 text-left transition-colors hover:border-[var(--adm-jade)] hover:bg-[var(--adm-hover)]"
              >
                <template.Icon className="mt-0.5 h-5 w-5 flex-shrink-0 text-jade-800" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-bold">{template.name}</span>
                  <span className="block text-sm text-ink-muted">{template.description}</span>
                </span>
              </button>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
