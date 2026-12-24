'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Megaphone, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Field, FormSection, PageHeader, SaveBar, StatusChip, humanise } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface Message {
  text: string;
  link: string;
  icon: string;
}

interface PromotionalBar {
  _id?: string;
  messages: Message[];
  design: {
    type: 'sliding' | 'rotating' | 'static' | 'ticker';
    backgroundColor: string;
    textColor: string;
    fontSize: string;
    animation: {
      speed: number;
      direction: 'left' | 'right' | 'up' | 'down';
    };
  };
  isActive: boolean;
  isDraft: boolean;
}

/**
 * A new bar. The shop draws every bar in its own emerald (DESIGN.md), so the colours and font size
 * stored with a bar are not used; new bars carry the house colours.
 */
const defaultBar: PromotionalBar = {
  messages: [{ text: '', link: '', icon: '' }],
  design: {
    type: 'sliding',
    backgroundColor: '#092a20',
    textColor: '#f7f0e3',
    fontSize: '14px',
    animation: { speed: 30, direction: 'left' },
  },
  isActive: false,
  isDraft: true,
};

const MOTION_HELP: Record<PromotionalBar['design']['type'], string> = {
  static: 'The first message stays in place.',
  rotating: 'Messages take turns; the speed is the seconds each one shows.',
  sliding: 'Messages scroll across; the speed is the seconds for one pass.',
  ticker: 'Messages scroll across like a ticker; the speed is the seconds for one pass.',
};

function BarStatus({ bar }: Readonly<{ bar: PromotionalBar }>) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {bar.isActive ? <StatusChip tone="success">Active</StatusChip> : <StatusChip tone="neutral">Inactive</StatusChip>}
      {bar.isDraft && <StatusChip tone="warning">Draft</StatusChip>}
    </span>
  );
}

export default function PromotionalBarPage() {
  const confirm = useConfirm();
  const [bars, setBars] = useState<PromotionalBar[]>([]);
  const [editingBar, setEditingBar] = useState<PromotionalBar | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchBars = useCallback(async () => {
    try {
      const response = await axiosInstance.get('/cms/promotional-bar');
      setBars(response.data.data.promotionalBars || []);
    } catch (error) {
      setLoadError(errorMessage(error, 'Failed to load promotional bars'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // After the first paint, as the settings page does, so the load never cascades a render
    const timer = setTimeout(() => {
      fetchBars();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchBars]);

  /** Loads again after a failure, showing the skeleton meanwhile. */
  const retry = () => {
    setLoading(true);
    setLoadError('');
    fetchBars();
  };

  const handleSave = async () => {
    if (!editingBar) return;
    if (!editingBar.messages.some((message) => message.text.trim())) {
      toast.error('Add at least one message');
      return;
    }
    try {
      setSaving(true);
      if (editingBar._id) {
        await axiosInstance.put(`/cms/promotional-bar/${editingBar._id}`, editingBar);
        toast.success('Promotional bar updated successfully');
      } else {
        await axiosInstance.post('/cms/promotional-bar', editingBar);
        toast.success('Promotional bar created successfully');
      }
      setEditingBar(null);
      fetchBars();
    } catch (error) {
      toast.error('Failed to save promotional bar', { description: errorMessage(error, 'Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async (id: string) => {
    try {
      await axiosInstance.post(`/cms/promotional-bar/${id}/publish`);
      toast.success('Promotional bar published successfully');
      fetchBars();
    } catch {
      toast.error('Failed to publish promotional bar');
    }
  };

  const handleDelete = async (bar: PromotionalBar) => {
    const ok = await confirm({
      title: 'Delete this promotional bar?',
      description: bar.messages[0]?.text ? `"${bar.messages[0].text}" will no longer show.` : undefined,
      confirmLabel: 'Delete bar',
      tone: 'danger',
    });
    if (!ok || !bar._id) return;
    try {
      await axiosInstance.delete(`/cms/promotional-bar/${bar._id}`);
      toast.success('Promotional bar deleted successfully');
      fetchBars();
    } catch {
      toast.error('Failed to delete promotional bar');
    }
  };

  const update = (patch: Partial<PromotionalBar>) => setEditingBar((current) => (current ? { ...current, ...patch } : current));
  const updateDesign = (patch: Partial<PromotionalBar['design']>) =>
    setEditingBar((current) => (current ? { ...current, design: { ...current.design, ...patch } } : current));
  const updateMessage = (index: number, field: keyof Message, value: string) =>
    setEditingBar((current) =>
      current ? { ...current, messages: current.messages.map((message, i) => (i === index ? { ...message, [field]: value } : message)) } : current
    );

  if (editingBar) {
    const messages = editingBar.messages.filter((message) => message.text.trim());
    return (
      <div className="max-w-5xl">
        <PageHeader
          title={editingBar._id ? 'Edit promotional bar' : 'New promotional bar'}
          description="The strip of messages above the shop's header."
          actions={
            <Button variant="outline" onClick={() => setEditingBar(null)}>
              Back to bars
            </Button>
          }
        />

        <section className="adm-panel mb-5" aria-label="Preview">
          <p className="adm-panel-head adm-panel-title">Preview</p>
          <div className="overflow-hidden bg-jade-900 px-4 py-2.5 text-center text-sm text-ivory">
            {messages.length > 0 ? (
              <span className="block truncate">{messages.map((m) => `${m.icon ? `${m.icon} ` : ''}${m.text}`).join('   ·   ')}</span>
            ) : (
              <span className="text-jade-300">Your messages appear here</span>
            )}
          </div>
          <p className="adm-help px-4 py-2 sm:px-5">Shown in the shop&apos;s emerald, moving as set below.</p>
        </section>

        <div className="adm-panel">
          <FormSection title="Messages" description="Each message can link to a page, such as /shop.">
            <ul className="grid gap-3">
              {editingBar.messages.map((message, index) => (
                <li key={index} className="grid grid-cols-1 gap-3 border border-[var(--adm-line)] p-3 sm:grid-cols-[88px_minmax(0,1fr)_minmax(0,180px)_auto] sm:items-end">
                  <Field label="Symbol" htmlFor={`message-icon-${index}`}>
                    <Input id={`message-icon-${index}`} value={message.icon} onChange={(e) => updateMessage(index, 'icon', e.target.value)} maxLength={2} />
                  </Field>
                  <Field label={`Message ${index + 1}`} htmlFor={`message-text-${index}`}>
                    <Input id={`message-text-${index}`} value={message.text} onChange={(e) => updateMessage(index, 'text', e.target.value)} placeholder="e.g. Free shipping on orders over ₹2,500" />
                  </Field>
                  <Field label="Link" htmlFor={`message-link-${index}`}>
                    <Input id={`message-link-${index}`} value={message.link} onChange={(e) => updateMessage(index, 'link', e.target.value)} placeholder="/shop" />
                  </Field>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="justify-self-end"
                    aria-label={`Remove message ${index + 1}`}
                    onClick={() => update({ messages: editingBar.messages.filter((_, i) => i !== index) })}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
            <div>
              <Button variant="outline" onClick={() => update({ messages: [...editingBar.messages, { text: '', link: '', icon: '' }] })}>
                <Plus aria-hidden="true" />
                Add message
              </Button>
            </div>
          </FormSection>

          <FormSection title="Movement" description={MOTION_HELP[editingBar.design.type]}>
            <div className="adm-fields-2">
              <Field label="Animation Type" htmlFor="bar-type">
                <Select value={editingBar.design.type} onValueChange={(value) => updateDesign({ type: value as PromotionalBar['design']['type'] })}>
                  <SelectTrigger id="bar-type" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sliding">Sliding</SelectItem>
                    <SelectItem value="rotating">Rotating</SelectItem>
                    <SelectItem value="static">Static</SelectItem>
                    <SelectItem value="ticker">Ticker</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Animation Speed (seconds)" htmlFor="bar-speed">
                <Input
                  id="bar-speed"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={editingBar.design.animation.speed}
                  onChange={(e) => updateDesign({ animation: { ...editingBar.design.animation, speed: parseInt(e.target.value) || 30 } })}
                />
              </Field>
            </div>
          </FormSection>

          <FormSection title="Publishing">
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="bar-draft" className="text-sm font-bold">
                  Save as draft
                </label>
                <p className="adm-help">Keep it unpublished for review.</p>
              </div>
              <Switch id="bar-draft" checked={editingBar.isDraft} onCheckedChange={(checked) => update({ isDraft: checked })} />
            </div>
            <div className="flex items-center justify-between gap-4 border border-[var(--adm-line)] bg-[var(--adm-sunken)] px-4 py-3">
              <div>
                <label htmlFor="bar-active" className="text-sm font-bold">
                  Active
                </label>
                <p className="adm-help">Show on the website after saving.</p>
              </div>
              <Switch id="bar-active" checked={editingBar.isActive} onCheckedChange={(checked) => update({ isActive: checked })} />
            </div>
          </FormSection>
        </div>

        <SaveBar>
          <Button variant="outline" onClick={() => setEditingBar(null)} disabled={saving}>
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

  const columns: Column<PromotionalBar>[] = [
    {
      key: 'message',
      header: 'Messages',
      primary: true,
      cell: (bar) => (
        <div className="min-w-[220px] max-w-[560px]">
          <p className="truncate font-bold">{bar.messages[0]?.text || 'Untitled'}</p>
          <p className="text-xs text-ink-muted">
            {bar.messages.length} message{bar.messages.length === 1 ? '' : 's'}
          </p>
        </div>
      ),
    },
    { key: 'motion', header: 'Movement', cell: (bar) => humanise(bar.design?.type) },
    { key: 'status', header: 'Status', cell: (bar) => <BarStatus bar={bar} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (bar) => (
        <div className="flex items-center justify-end gap-1">
          {!bar.isActive && bar._id && (
            <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); handlePublish(bar._id!); }}>
              <Send aria-hidden="true" />
              Publish
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Edit promotional bar" onClick={(e) => { e.stopPropagation(); setEditingBar(bar); }}>
            <Pencil aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-ruby hover:text-ruby" aria-label="Delete promotional bar" onClick={(e) => { e.stopPropagation(); handleDelete(bar); }}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Promotional Bar"
        description="Announcements in the strip above the header. The active, published bar shows in the shop."
        back={{ href: '/admin/cms', label: 'Content' }}
        actions={
          <Button onClick={() => setEditingBar(defaultBar)}>
            <Plus aria-hidden="true" />
            New bar
          </Button>
        }
      />
      <section className="adm-panel">
        <DataTable
          label="Promotional bars"
          columns={columns}
          rows={bars}
          rowKey={(bar) => bar._id ?? bar.messages[0]?.text ?? 'bar'}
          loading={loading}
          error={loadError}
          onRetry={retry}
          onRowClick={setEditingBar}
          empty={{
            icon: <Megaphone />,
            title: 'No promotional bars yet',
            description: 'Announce free shipping, a festive collection or cash on delivery.',
            action: (
              <Button variant="outline" onClick={() => setEditingBar(defaultBar)}>
                <Plus aria-hidden="true" />
                Create your first bar
              </Button>
            ),
          }}
        />
      </section>
    </div>
  );
}
