import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm, router } from '@inertiajs/react';
import { useState } from 'react';
import { fileToBase64 } from '@/lib/utils';
import CategoryIcon, { CATEGORY_ICON_OPTIONS } from '@/Components/Storefront/CategoryIcon';

const inputClass = 'w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300';

function Field({ label, error, children, required, hint }) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
        <label className="block text-sm font-medium text-gray-700">
          {label}
          {required && <span className="text-red-400 ml-0.5">*</span>}
        </label>
        {hint && <span className="text-[11px] text-gray-400">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  );
}

export default function CategoryForm({ category, parents = [], canDelete = false }) {
  const isEdit = !!category.id;
  const selectedParent = parents.find(parent => Number(parent.id) === Number(category.parent_id));
  const [categoryLevel, setCategoryLevel] = useState((selectedParent?.depth || 0) + 1);
  const [submitting, setSubmitting] = useState(false);
  const [imagePreview, setImagePreview] = useState('');

  const { data, setData, setError, clearErrors, processing, errors } = useForm({
    name: category.name || '',
    slug: category.slug || '',
    parent_id: category.parent_id || '',
    icon: category.icon || '',
    description: category.description || '',
    position: category.position || 0,
    is_active: category.is_active ?? true,
    show_in_menu: category.show_in_menu ?? true,
    meta_title: category.meta_title || '',
    meta_description: category.meta_description || '',
    meta_keywords: category.meta_keywords || '',
    image_file: null,
  });

  const submit = async e => {
    e.preventDefault();
    const saveAction = e?.nativeEvent?.submitter?.dataset?.saveAction || 'save';
    clearErrors();
    setSubmitting(true);
    try {
      const formData = new FormData();
      Object.entries(data).forEach(([k, v]) => {
        if (k === 'image_file') return;
        if (typeof v === 'boolean') formData.append(k, v ? '1' : '0');
        else formData.append(k, v ?? '');
      });
      formData.append('save_action', saveAction);
      if (data.image_file) {
        const b64 = await fileToBase64(data.image_file);
        formData.append('image_file_b64', b64);
        formData.append('image_file_name', data.image_file.name || 'category.jpg');
      }
      const options = {
        forceFormData: true,
        onFinish: () => setSubmitting(false),
        onError: validationErrors => {
          setError(validationErrors);
          setSubmitting(false);
        },
      };
      if (isEdit) {
        formData.append('_method', 'PUT');
        router.post(`/admin/categories/${category.id}`, formData, options);
      } else {
        router.post('/admin/categories', formData, options);
      }
    } catch (err) {
      setSubmitting(false);
      console.error(err);
    }
  };

  const errorEntries = Object.entries(errors || {});

  return (
    <>
      <Head title={isEdit ? `Edit: ${category.name}` : 'Add Category'} />
      <AdminLayout title={isEdit ? 'Edit Category' : 'Add Category'}>
        <form onSubmit={submit} className="max-w-3xl space-y-5">
          <a href="/admin/categories" className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 w-fit">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M19 12H5M12 5l-7 7 7 7" />
            </svg>
            Categories
          </a>

          {errorEntries.length > 0 && (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 space-y-1">
              <p className="font-semibold text-sm text-red-800">Please fix {errorEntries.length} error(s):</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {errorEntries.map(([field, msg]) => (
                  <li key={field}>{Array.isArray(msg) ? msg[0] : msg}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-5 space-y-4">
            <h3 className="font-semibold text-gray-900 pb-3 border-b border-gray-50">Category Details</h3>
            <Field label="Name" required error={errors.name}>
              <input value={data.name} onChange={e => setData('name', e.target.value)} className={inputClass} required />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Slug (URL)" error={errors.slug}>
                <input value={data.slug} onChange={e => setData('slug', e.target.value)} className={inputClass} placeholder="auto-generated from name" />
              </Field>
              <Field label="Category level">
                <select
                  aria-label="Category level"
                  value={categoryLevel}
                  onChange={e => {
                    setCategoryLevel(Number(e.target.value));
                    setData('parent_id', '');
                  }}
                  className={inputClass}
                >
                  <option value={1}>Category (top level)</option>
                  <option value={2}>Subcategory</option>
                  <option value={3}>Sub-subcategory</option>
                </select>
              </Field>
            </div>
            {categoryLevel > 1 && (
              <Field label={categoryLevel === 2 ? 'Parent category' : 'Parent subcategory'} error={errors.parent_id} required>
                <select aria-label="Parent category" value={data.parent_id} onChange={e => setData('parent_id', e.target.value)} className={inputClass} required>
                  <option value="">Choose the parent for this category</option>
                  {parents
                    .filter(parent => parent.depth === categoryLevel - 1)
                    .map(parent => (
                      <option key={parent.id} value={parent.id}>
                        {parent.label || parent.name}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            {categoryLevel === 1 && errors.parent_id && <p className="text-sm text-red-600">{errors.parent_id}</p>}
            <p className="rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-500">
              Products can belong to any level. A parent page includes products in that category and its active descendants. Menu visibility applies to the whole branch.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Category Icon" error={errors.icon}>
                <select value={data.icon} onChange={e => setData('icon', e.target.value)} className={inputClass}>
                  <option value="">Auto-detect from category name</option>
                  {data.icon && !CATEGORY_ICON_OPTIONS.some(option => option.value === data.icon) && <option value={data.icon}>Keep current icon</option>}
                  {CATEGORY_ICON_OPTIONS.map(option => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <div className="mt-2 flex items-center gap-2 text-xs text-gray-500">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-orange-50 text-orange-500">
                    <CategoryIcon icon={data.icon} name={data.name} className="h-6 w-6" />
                  </span>
                  <span>Premium icon preview</span>
                </div>
              </Field>
              <Field label="Position" error={errors.position}>
                <input type="number" min="0" value={data.position} onChange={e => setData('position', e.target.value)} className={inputClass} />
              </Field>
            </div>
            <Field label="Description" error={errors.description}>
              <textarea value={data.description} onChange={e => setData('description', e.target.value)} rows={3} className={inputClass} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <Field label="Image" error={errors.image_file}>
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => {
                    const file = e.target.files?.[0] || null;
                    setData('image_file', file);
                    setImagePreview(file && typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : '');
                  }}
                  className={inputClass}
                />
              </Field>
              {(imagePreview || (isEdit && category.image)) && (
                <div className="flex items-center gap-3">
                  <img
                    src={imagePreview || (category.image.startsWith('http') ? category.image : `/${category.image}`)}
                    alt=""
                    className="h-16 w-16 rounded-xl object-cover border border-gray-100"
                  />
                  <span className="text-xs text-gray-400">{imagePreview ? 'New image preview' : 'Current image'}</span>
                </div>
              )}
            </div>
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={data.is_active} onChange={e => setData('is_active', e.target.checked)} className="h-4 w-4 accent-orange-500 rounded" />
                <span className="text-sm text-gray-700">Active (visible on store)</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={data.show_in_menu} onChange={e => setData('show_in_menu', e.target.checked)} className="h-4 w-4 accent-orange-500 rounded" />
                <span className="text-sm text-gray-700">Show in Navbar / Menus</span>
              </label>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-5 space-y-4">
            <h3 className="font-semibold text-gray-900 pb-3 border-b border-gray-50">SEO</h3>
            <Field label="Meta Title" error={errors.meta_title} hint={`${(data.meta_title || '').length} / 60 recommended`}>
              <input value={data.meta_title} onChange={e => setData('meta_title', e.target.value)} className={inputClass} />
            </Field>
            <Field label="Meta Description" error={errors.meta_description} hint={`${(data.meta_description || '').length} / 160 recommended`}>
              <textarea value={data.meta_description} onChange={e => setData('meta_description', e.target.value)} rows={2} className={inputClass} />
            </Field>
            <Field label="Meta Keywords" error={errors.meta_keywords}>
              <input value={data.meta_keywords} onChange={e => setData('meta_keywords', e.target.value)} className={inputClass} />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              data-save-action="save"
              disabled={processing || submitting}
              className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors"
            >
              {processing || submitting ? 'Saving…' : isEdit ? 'Update Category' : 'Create Category'}
            </button>
            {!isEdit && (
              <button
                type="submit"
                data-save-action="save_and_new"
                disabled={processing || submitting}
                className="px-5 py-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
              >
                Create & Add Another
              </button>
            )}
            {isEdit && canDelete && (
              <button
                type="button"
                onClick={() => {
                  window.showConfirm(`Delete "${category.name}"?`, () => router.delete(`/admin/categories/${category.id}`));
                }}
                className="px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-sm font-medium rounded-xl transition-colors"
              >
                Delete
              </button>
            )}
          </div>
        </form>
      </AdminLayout>
    </>
  );
}
