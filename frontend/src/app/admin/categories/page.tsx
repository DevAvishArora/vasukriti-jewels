'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { FolderTree, Loader2, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios-instance';
import { errorMessage, fieldErrors } from '@/lib/api-error';
import { loaderFor } from '@/lib/image-loader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ImageUpload } from '@/components/admin/ImageUpload';
import { ActiveChip, Field, FilterBar, PageHeader, Panel, SearchField } from '@/components/admin/kit';
import { DataTable, type Column } from '@/components/admin/data-table';
import { useConfirm } from '@/components/admin/confirm';

interface Category {
  _id: string;
  name: string;
  slug: string;
  description?: string;
  isActive: boolean;
  image?: {
    url: string;
    publicId: string;
  };
}

const EMPTY_FORM = { name: '', description: '', image: [] as { url: string; publicId?: string }[] };

export default function CategoriesPage() {
  const confirm = useConfirm();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const formRef = useRef<HTMLDivElement>(null);

  const fetchCategories = async () => {
    try {
      // Inactive (deleted) categories too, so they can be re-activated. The API returns every
      // category in one list; limit=100 is sent for when it pages
      const response = await axiosInstance.get('/categories?includeInactive=true&limit=100');
      setCategories(response.data.data.categories);
      setLoadError('');
    } catch (err) {
      setLoadError(errorMessage(err, 'Categories could not be loaded'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Loaded once on arrival; the state is set when the answer comes
    void (async () => {
      await fetchCategories();
    })();
  }, []);

  const retry = () => {
    setLoading(true);
    setLoadError('');
    fetchCategories();
  };

  const closeForm = () => {
    setShowForm(false);
    setFormData(EMPTY_FORM);
    setEditingCategoryId(null);
    setError('');
    setNameError('');
  };

  const openNew = () => {
    setEditingCategoryId(null);
    setFormData(EMPTY_FORM);
    setError('');
    setNameError('');
    setShowForm(true);
  };

  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [showForm, editingCategoryId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      setNameError('Enter the category name.');
      document.getElementById('name')?.focus();
      return;
    }
    setFormLoading(true);
    setError('');

    try {
      const submitData = {
        name: formData.name,
        description: formData.description,
        image: formData.image[0]
          ? {
              url: formData.image[0].url,
              publicId: formData.image[0].publicId,
            }
          : undefined,
      };

      if (editingCategoryId) {
        await axiosInstance.put(`/categories/${editingCategoryId}`, submitData);
        toast.success('Category saved');
      } else {
        await axiosInstance.post('/categories', submitData);
        toast.success('Category created');
      }
      closeForm();
      fetchCategories();
    } catch (err: unknown) {
      const byField = fieldErrors(err);
      if (byField.name) setNameError(byField.name);
      const details = Object.values(byField);
      setError(details.length > 0 ? details.join('. ') : errorMessage(err, 'Failed to save category'));
    } finally {
      setFormLoading(false);
    }
  };

  const handleEdit = (category: Category) => {
    setEditingCategoryId(category._id);
    setFormData({
      name: category.name,
      description: category.description || '',
      image: category.image ? [{ url: category.image.url, publicId: category.image.publicId }] : [],
    });
    setShowForm(true);
    setError('');
    setNameError('');
  };

  const handleDelete = async (category: Category) => {
    const ok = await confirm({
      title: `Deactivate ${category.name}?`,
      description: 'It is hidden from the shop and can be re-activated here. A category that still has products cannot be deactivated.',
      confirmLabel: 'Deactivate',
      tone: 'danger',
    });
    if (!ok) return;

    try {
      await axiosInstance.delete(`/categories/${category._id}`);
      toast.success('Category deactivated');
      fetchCategories();
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to deactivate the category. It may have products.'));
    }
  };

  const handleReactivate = async (id: string) => {
    try {
      await axiosInstance.put(`/categories/${id}`, { isActive: true });
      toast.success('Category re-activated');
      fetchCategories();
    } catch (err) {
      toast.error(errorMessage(err, 'The category could not be re-activated'));
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const filteredCategories = categories.filter((category) => category.name.toLowerCase().includes(query));

  const columns: Column<Category>[] = [
    {
      key: 'category',
      header: 'Category',
      primary: true,
      cell: (category) => (
        <div className="flex min-w-[200px] items-center gap-3">
          {category.image?.url ? (
            <Image src={category.image.url} loader={loaderFor(category.image.url)} alt="" width={44} height={44} className="adm-thumb" />
          ) : (
            <span className="adm-thumb adm-thumb-empty">
              <FolderTree className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate font-bold">{category.name}</p>
            <p className="truncate text-xs text-ink-muted">/{category.slug}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      hideOnMobile: true,
      cell: (category) =>
        category.description ? (
          <p className="max-w-md truncate text-sm">{category.description}</p>
        ) : (
          <span className="text-sm text-ink-muted">No description</span>
        ),
    },
    { key: 'status', header: 'Status', cell: (category) => <ActiveChip active={category.isActive} /> },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      actions: true,
      align: 'right',
      cell: (category) => (
        <div className="flex items-center justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`Edit ${category.name}`} onClick={() => handleEdit(category)}>
            <Pencil aria-hidden="true" />
            <span className="md:sr-only">Edit</span>
          </Button>
          {category.isActive ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-ruby hover:text-ruby"
              aria-label={`Deactivate ${category.name}`}
              onClick={() => handleDelete(category)}
            >
              <Trash2 aria-hidden="true" />
              <span className="md:sr-only">Deactivate</span>
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => handleReactivate(category._id)}>
              <RotateCcw aria-hidden="true" />
              Re-activate
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Categories"
        description="How the shop groups its pieces. Each category has its own page and menu entry."
        actions={
          !showForm && (
            <Button onClick={openNew}>
              <Plus aria-hidden="true" />
              Add Category
            </Button>
          )
        }
      />

      {showForm && (
        <div ref={formRef} className="mb-5 scroll-mt-20">
          <Panel title={editingCategoryId ? 'Edit category' : 'New category'}>
            <form onSubmit={handleSubmit} noValidate className="grid gap-4">
              {error && (
                <div className="border border-[#e6c3bf] bg-[#f6e3e1] px-4 py-3 text-sm text-ruby" role="alert">
                  {error}
                </div>
              )}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="grid content-start gap-4">
                  <Field label="Category Name" htmlFor="name" required error={nameError || undefined}>
                    <Input
                      id="name"
                      value={formData.name}
                      onChange={(e) => {
                        setFormData({ ...formData, name: e.target.value });
                        if (nameError) setNameError('');
                      }}
                      placeholder="e.g. Necklaces, Rings, Earrings"
                      aria-invalid={nameError ? true : undefined}
                    />
                  </Field>
                  <Field label="Description" htmlFor="description" help="A line or two shown on the category page.">
                    <Textarea
                      id="description"
                      value={formData.description}
                      onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                      placeholder="Brief description of the category"
                      rows={3}
                    />
                  </Field>
                </div>
                <ImageUpload
                  label="Category Image"
                  help="Shown in the round medallion on the home page."
                  value={formData.image}
                  onChange={(images) => setFormData((prev) => ({ ...prev, image: images }))}
                  onBusyChange={setUploading}
                  maxImages={1}
                  required={false}
                  folder="categories"
                />
              </div>
              <div className="flex flex-wrap gap-2 border-t border-[var(--adm-line)] pt-4">
                <Button type="submit" disabled={formLoading || uploading}>
                  {formLoading && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                  {editingCategoryId ? 'Update Category' : 'Create Category'}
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
            label="Search categories"
            placeholder="Search categories..."
            value={searchQuery}
            onChange={setSearchQuery}
          />
          <span className="adm-help adm-num sm:ml-auto">
            {filteredCategories.length} of {categories.length}
          </span>
        </FilterBar>
        <DataTable
          label="Categories"
          columns={columns}
          rows={filteredCategories}
          rowKey={(category) => category._id}
          loading={loading}
          error={loadError}
          onRetry={retry}
          empty={
            query
              ? { icon: <FolderTree />, title: 'No categories match', description: `Nothing matches “${searchQuery.trim()}”.` }
              : {
                  icon: <FolderTree />,
                  title: 'No categories yet',
                  description: 'Add the first category, then put products in it.',
                  action: <Button onClick={openNew}>Add your first category</Button>,
                }
          }
        />
      </section>
    </div>
  );
}
