'use client';

import { useEffect, useRef, useState } from 'react';
import { Layers, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ActiveChip, Field, FilterBar, PageHeader, Panel, SearchField } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface Category {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  isActive: boolean;
  parentCategory?: {
    _id: string;
    name: string;
    slug: string;
  };
}

const EMPTY_FORM = { name: '', description: '', parentCategory: '' };
type FormErrors = Partial<Record<'name' | 'parentCategory', string>>;

export default function SubcategoriesPage() {
  const confirm = useConfirm();
  const [subcategories, setSubcategories] = useState<Category[]>([]);
  const [parentCategories, setParentCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [editingSubcategoryId, setEditingSubcategoryId] = useState<string | null>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [showForm, editingSubcategoryId]);

  const fetchData = async () => {
    try {
      const response = await axiosInstance.get('/categories');
      const allCategories: Category[] = response.data.data.categories;
      // Parent categories have no parent; subcategories have one
      setParentCategories(allCategories.filter((cat) => !cat.parentCategory));
      setSubcategories(allCategories.filter((cat) => cat.parentCategory));
      setLoadError('');
    } catch (err) {
      setLoadError(errorMessage(err, 'Subcategories could not be loaded'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Loaded once on arrival; the state is set when the answer comes
    void (async () => {
      await fetchData();
    })();
  }, []);

  const closeForm = () => {
    setShowForm(false);
    setFormData(EMPTY_FORM);
    setEditingSubcategoryId(null);
    setError('');
    setErrors({});
  };

  const openNew = () => {
    setEditingSubcategoryId(null);
    setFormData(EMPTY_FORM);
    setError('');
    setErrors({});
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found: FormErrors = {};
    if (!formData.parentCategory) found.parentCategory = 'Choose the parent category.';
    if (!formData.name.trim()) found.name = 'Enter the subcategory name.';
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setFormLoading(true);
    setError('');
    try {
      if (editingSubcategoryId) {
        await axiosInstance.put(`/categories/${editingSubcategoryId}`, formData);
        toast.success('Subcategory saved');
      } else {
        await axiosInstance.post('/categories', formData);
        toast.success('Subcategory created');
      }
      closeForm();
      fetchData();
    } catch (err: unknown) {
      const byField = fieldErrors(err);
      const details = Object.values(byField);
      setError(details.length > 0 ? details.join('. ') : errorMessage(err, 'Failed to save subcategory'));
    } finally {
      setFormLoading(false);
    }
  };

  const handleEdit = (subcategory: Category) => {
    setEditingSubcategoryId(subcategory._id);
    setFormData({
      name: subcategory.name,
      description: subcategory.description || '',
      parentCategory: subcategory.parentCategory?._id || '',
    });
    setShowForm(true);
    setError('');
    setErrors({});
  };

  const handleDelete = async (subcategory: Category) => {
    const ok = await confirm({
      title: `Delete ${subcategory.name}?`,
      description: 'A subcategory that still has products cannot be deleted.',
      confirmLabel: 'Delete subcategory',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await axiosInstance.delete(`/categories/${subcategory._id}`);
      toast.success('Subcategory deleted');
      fetchData();
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to delete subcategory. It may have associated products.'));
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredSubcategories = subcategories.filter(
    (subcategory) => subcategory.name.toLowerCase().includes(query) || subcategory.parentCategory?.name.toLowerCase().includes(query)
  );

  const columns: Column<Category>[] = [
    {
      key: 'name',
      header: 'Subcategory',
      primary: true,
      cell: (subcategory) => (
        <div className="min-w-0">
          <p className="truncate font-bold">{subcategory.name}</p>
          <p className="truncate text-xs text-ink-muted">/{subcategory.slug}</p>
        </div>
      ),
    },
    { key: 'parent', header: 'Parent category', cell: (subcategory) => subcategory.parentCategory?.name ?? '—' },
    {
      key: 'description',
      header: 'Description',
      hideOnMobile: true,
      cell: (subcategory) =>
        subcategory.description ? (
          <p className="max-w-md truncate text-sm">{subcategory.description}</p>
        ) : (
          <span className="text-sm text-ink-muted">No description</span>
        ),
    },
    { key: 'status', header: 'Status', cell: (subcategory) => <ActiveChip active={subcategory.isActive} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (subcategory) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`Edit ${subcategory.name}`} onClick={() => handleEdit(subcategory)}>
            <Pencil aria-hidden="true" />
            <span className="md:sr-only">Edit</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-ruby hover:text-ruby"
            aria-label={`Delete ${subcategory.name}`}
            onClick={() => handleDelete(subcategory)}
          >
            <Trash2 aria-hidden="true" />
            <span className="md:sr-only">Delete</span>
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Subcategories"
        description="Finer groups inside a parent category, such as Studs within Earrings."
        back={{ href: '/admin/categories', label: 'Categories' }}
        actions={
          !showForm && (
            <Button onClick={openNew}>
              <Plus aria-hidden="true" />
              Add Subcategory
            </Button>
          )
        }
      />

      {showForm && (
        <div ref={formRef} className="mb-5 scroll-mt-20">
          <Panel title={editingSubcategoryId ? 'Edit subcategory' : 'New subcategory'}>
            <form onSubmit={handleSubmit} noValidate className="grid max-w-2xl gap-4">
              {error && (
                <div className="border border-[#e6c3bf] bg-[#f6e3e1] px-4 py-3 text-sm text-ruby" role="alert">
                  {error}
                </div>
              )}
              <Field label="Parent Category" htmlFor="parentCategory" required error={errors.parentCategory} help="The category this one sits inside.">
                <Select
                  value={formData.parentCategory}
                  onValueChange={(value) => {
                    setFormData({ ...formData, parentCategory: value });
                    setErrors((prev) => ({ ...prev, parentCategory: undefined }));
                  }}
                >
                  <SelectTrigger id="parentCategory" className="w-full" aria-invalid={errors.parentCategory ? true : undefined}>
                    <SelectValue placeholder="Choose a parent category" />
                  </SelectTrigger>
                  <SelectContent>
                    {parentCategories.map((cat) => (
                      <SelectItem key={cat._id} value={cat._id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Subcategory Name" htmlFor="name" required error={errors.name}>
                <Input
                  id="name"
                  value={formData.name}
                  onChange={(e) => {
                    setFormData({ ...formData, name: e.target.value });
                    setErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder="e.g. Studs, Hoops"
                  aria-invalid={errors.name ? true : undefined}
                />
              </Field>
              <Field label="Description" htmlFor="description">
                <Textarea
                  id="description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Brief description of the subcategory"
                  rows={3}
                />
              </Field>
              <div className="flex flex-wrap gap-2 border-t border-[var(--adm-line)] pt-4">
                <Button type="submit" disabled={formLoading}>
                  {formLoading && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                  {editingSubcategoryId ? 'Update Subcategory' : 'Create Subcategory'}
                </Button>
                <Button type="button" variant="outline" onClick={closeForm}>
                  Cancel
                </Button>
              </div>
            </form>
          </Panel>
        </div>
      )}

      <section className="adm-panel">
        <FilterBar>
          <SearchField
            className="adm-grow sm:max-w-sm"
            label="Search subcategories"
            placeholder="Search subcategories..."
            value={searchQuery}
            onChange={setSearchQuery}
          />
          <span className="adm-help adm-num sm:ml-auto">
            {filteredSubcategories.length} of {subcategories.length}
          </span>
        </FilterBar>
        <DataTable
          label="Subcategories"
          columns={columns}
          rows={filteredSubcategories}
          rowKey={(subcategory) => subcategory._id}
          loading={loading}
          error={loadError}
          onRetry={() => {
            setLoading(true);
            setLoadError('');
            fetchData();
          }}
          empty={
            query
              ? { icon: <Layers />, title: 'No subcategories match', description: `Nothing matches “${searchQuery.trim()}”.` }
              : {
                  icon: <Layers />,
                  title: 'No subcategories yet',
                  description: 'Subcategories are optional. Add one to split a large category into smaller groups.',
                  action: <Button onClick={openNew}>Add your first subcategory</Button>,
                }
          }
        />
      </section>
    </div>
  );
}
