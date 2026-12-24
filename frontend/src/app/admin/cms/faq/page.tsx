'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { HelpCircle, Loader2, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Field, FilterBar, FormSection, PageHeader, SaveBar, SearchField, StatusChip } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface FAQ {
  _id?: string;
  question: string;
  answer: string;
  category: string;
  order: number;
  isActive: boolean;
  isDraft: boolean;
  tags: string[];
}

const categories = [
  { value: 'general', label: 'General' },
  { value: 'shipping', label: 'Shipping & Delivery' },
  { value: 'returns', label: 'Returns' },
  { value: 'payment', label: 'Payment' },
  { value: 'products', label: 'Products' },
  { value: 'orders', label: 'Orders' },
  { value: 'account', label: 'Account' },
];

const categoryLabel = (value: string) => categories.find((c) => c.value === value)?.label ?? value;

const defaultFaq: FAQ = {
  question: '',
  answer: '',
  category: 'general',
  order: 0,
  isActive: true,
  isDraft: false,
  tags: [],
};

function FaqStatus({ faq }: Readonly<{ faq: FAQ }>) {
  if (faq.isDraft) return <StatusChip tone="warning">Draft</StatusChip>;
  if (faq.isActive) return <StatusChip tone="success">Active</StatusChip>;
  return <StatusChip tone="neutral">Hidden</StatusChip>;
}

export default function FAQPage() {
  const confirm = useConfirm();
  const [faqs, setFaqs] = useState<FAQ[]>([]);
  const [editingFaq, setEditingFaq] = useState<FAQ | null>(null);
  const [tagsText, setTagsText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<{ question?: string; answer?: string }>({});
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const fetchFaqs = useCallback(async () => {
    try {
      const response = await axiosInstance.get('/cms/faq');
      setFaqs(response.data.data.faqs || []);
    } catch (error) {
      setLoadError(errorMessage(error, 'Failed to load FAQs'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // After the first paint, as the settings page does, so the load never cascades a render
    const timer = setTimeout(() => {
      fetchFaqs();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchFaqs]);

  /** Loads again after a failure, showing the skeleton meanwhile. */
  const retry = () => {
    setLoading(true);
    setLoadError('');
    fetchFaqs();
  };

  const filteredFaqs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return faqs.filter(
      (faq) =>
        (selectedCategory === 'all' || faq.category === selectedCategory) &&
        (!query || faq.question.toLowerCase().includes(query) || faq.answer.toLowerCase().includes(query))
    );
  }, [faqs, selectedCategory, searchQuery]);

  const openEditor = (faq: FAQ) => {
    setEditingFaq(faq);
    setTagsText((faq.tags ?? []).join(', '));
    setErrors({});
  };

  const update = (patch: Partial<FAQ>) => setEditingFaq((current) => (current ? { ...current, ...patch } : current));

  const handleSave = async () => {
    if (!editingFaq) return;
    const found: { question?: string; answer?: string } = {};
    if (!editingFaq.question.trim()) found.question = 'Enter the question.';
    if (!editingFaq.answer.trim()) found.answer = 'Enter the answer.';
    setErrors(found);
    if (found.question || found.answer) {
      toast.error('Question and answer are required');
      return;
    }
    const payload = {
      ...editingFaq,
      tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
    };
    try {
      setSaving(true);
      if (editingFaq._id) {
        await axiosInstance.put(`/cms/faq/${editingFaq._id}`, payload);
        toast.success('FAQ updated successfully');
      } else {
        await axiosInstance.post('/cms/faq', payload);
        toast.success('FAQ created successfully');
      }
      setEditingFaq(null);
      fetchFaqs();
    } catch (error) {
      toast.error('Failed to save FAQ', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async (id: string) => {
    try {
      await axiosInstance.post(`/cms/faq/${id}/publish`);
      toast.success('FAQ published successfully');
      fetchFaqs();
    } catch {
      toast.error('Failed to publish FAQ');
    }
  };

  const handleDelete = async (faq: FAQ) => {
    const ok = await confirm({
      title: 'Delete this FAQ?',
      description: `"${faq.question}" is removed from the FAQ page.`,
      confirmLabel: 'Delete FAQ',
      tone: 'danger',
    });
    if (!ok || !faq._id) return;
    try {
      await axiosInstance.delete(`/cms/faq/${faq._id}`);
      toast.success('FAQ deleted successfully');
      fetchFaqs();
    } catch {
      toast.error('Failed to delete FAQ');
    }
  };

  if (editingFaq) {
    return (
      <div className="max-w-4xl">
        <PageHeader
          title={editingFaq._id ? 'Edit FAQ' : 'New FAQ'}
          description="Questions show on the FAQ page once they are active and not a draft."
          actions={
            <Button variant="outline" onClick={() => setEditingFaq(null)}>
              Back to FAQs
            </Button>
          }
        />
        <div className="adm-panel">
          <FormSection title="Question and answer">
            <Field label="Question" htmlFor="faq-question" required error={errors.question}>
              <Input
                id="faq-question"
                value={editingFaq.question}
                onChange={(e) => update({ question: e.target.value })}
                placeholder="e.g. Do you offer cash on delivery?"
                aria-invalid={errors.question ? true : undefined}
                aria-describedby={errors.question ? 'faq-question-error' : undefined}
              />
            </Field>
            <Field label="Answer" htmlFor="faq-answer" required error={errors.answer}>
              <Textarea
                id="faq-answer"
                rows={6}
                value={editingFaq.answer}
                onChange={(e) => update({ answer: e.target.value })}
                aria-invalid={errors.answer ? true : undefined}
                aria-describedby={errors.answer ? 'faq-answer-error' : undefined}
              />
            </Field>
          </FormSection>
          <FormSection title="Placement">
            <div className="adm-fields-2">
              <Field label="Category" htmlFor="faq-category">
                <Select value={editingFaq.category} onValueChange={(value) => update({ category: value })}>
                  <SelectTrigger id="faq-category" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((cat) => (
                      <SelectItem key={cat.value} value={cat.value}>
                        {cat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Display Order" htmlFor="faq-display-order" help="Lower numbers come first.">
                <Input id="faq-display-order" type="number" inputMode="numeric" value={editingFaq.order || 0} onChange={(e) => update({ order: parseInt(e.target.value) || 0 })} />
              </Field>
            </div>
            <Field label="Tags" htmlFor="faq-tags" help="Separate with commas, e.g. shipping, tracking.">
              <Input id="faq-tags" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
            </Field>
          </FormSection>
          <FormSection title="Visibility">
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="faq-active" className="text-sm font-bold">
                  Active
                </label>
                <p className="adm-help">Show on the website.</p>
              </div>
              <Switch id="faq-active" checked={editingFaq.isActive} onCheckedChange={(checked) => update({ isActive: checked })} />
            </div>
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="faq-save-as-draft" className="text-sm font-bold">
                  Save as draft
                </label>
                <p className="adm-help">Keep it unpublished for now.</p>
              </div>
              <Switch id="faq-save-as-draft" checked={editingFaq.isDraft} onCheckedChange={(checked) => update({ isDraft: checked })} />
            </div>
          </FormSection>
        </div>
        <SaveBar note="Fields marked * are required.">
          <Button variant="outline" onClick={() => setEditingFaq(null)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            Save
          </Button>
        </SaveBar>
      </div>
    );
  }

  const published = faqs.filter((f) => f.isActive && !f.isDraft).length;
  const drafts = faqs.filter((f) => f.isDraft).length;

  const columns: Column<FAQ>[] = [
    {
      key: 'question',
      header: 'Question',
      primary: true,
      cell: (faq) => (
        <div className="min-w-[240px] max-w-[560px]">
          <p className="font-bold">{faq.question}</p>
          <p className="line-clamp-2 text-xs text-ink-muted">{faq.answer}</p>
        </div>
      ),
    },
    { key: 'category', header: 'Category', cell: (faq) => <span className="adm-nowrap">{categoryLabel(faq.category)}</span> },
    { key: 'order', header: 'Order', align: 'right', cell: (faq) => faq.order ?? 0 },
    { key: 'status', header: 'Status', cell: (faq) => <FaqStatus faq={faq} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (faq) => (
        <div className="flex items-center justify-end gap-1">
          {faq.isDraft && faq._id && (
            <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); handlePublish(faq._id!); }}>
              <Send aria-hidden="true" />
              Publish
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label={`Edit FAQ: ${faq.question}`} onClick={(e) => { e.stopPropagation(); openEditor(faq); }}>
            <Pencil aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-ruby hover:text-ruby" aria-label={`Delete FAQ: ${faq.question}`} onClick={(e) => { e.stopPropagation(); handleDelete(faq); }}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="FAQ"
        description="Questions and answers on the FAQ page."
        back={{ href: '/admin/cms', label: 'Content' }}
        actions={
          <Button onClick={() => openEditor(defaultFaq)}>
            <Plus aria-hidden="true" />
            Add FAQ
          </Button>
        }
      />

      <section className="adm-panel mb-5" aria-label="FAQ overview">
        <div className="adm-kpis">
          {[
            ['Total', faqs.length],
            ['Published', published],
            ['Drafts', drafts],
            ['Categories', new Set(faqs.map((f) => f.category)).size],
          ].map(([label, value]) => (
            <div key={label} className="adm-kpi">
              <p className="adm-kpi-label">{label}</p>
              {loading ? <span className="adm-skeleton mt-3" style={{ height: 22, width: '40%' }} /> : <p className="adm-kpi-value">{value}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="adm-panel">
        <FilterBar>
          <SearchField className="adm-grow sm:max-w-sm" label="Search FAQs" placeholder="Search FAQs..." value={searchQuery} onChange={setSearchQuery} />
          <Select value={selectedCategory} onValueChange={setSelectedCategory}>
            <SelectTrigger className="w-full sm:w-[220px]" aria-label="Category">
              <SelectValue placeholder="All categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat.value} value={cat.value}>
                  {cat.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterBar>
        <DataTable
          label="FAQs"
          columns={columns}
          rows={filteredFaqs}
          rowKey={(faq) => faq._id ?? faq.question}
          loading={loading}
          error={loadError}
          onRetry={retry}
          onRowClick={openEditor}
          empty={
            faqs.length > 0
              ? { icon: <HelpCircle />, title: 'No FAQs match', description: 'Try another word or category.' }
              : {
                  icon: <HelpCircle />,
                  title: 'No FAQs yet',
                  description: 'Answer the questions customers ask most: delivery times, cash on delivery, care.',
                  action: (
                    <Button variant="outline" onClick={() => openEditor(defaultFaq)}>
                      <Plus aria-hidden="true" />
                      Create your first FAQ
                    </Button>
                  ),
                }
          }
        />
      </section>
    </div>
  );
}
