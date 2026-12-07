import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

const CORE_KEYS = ['name', 'email', 'message'];
const inputClass = "w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300";

function confirmAction(message, callback) {
  if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
    window.showConfirm(message, callback);
    return;
  }
  callback();
}

function Field({ id, label, error, children, hint }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>
      {children}
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  );
}

export default function ContactFieldPage({
  field = {},
  types = {},
  canDelete = false,
  canViewFields = false,
}) {
  const isEdit = !!field.id;
  const isCoreSystem = Boolean(isEdit && field.is_system && CORE_KEYS.includes(field.key));
  const [typeValue, setTypeValue] = useState(field.type || 'text');

  const { data, setData, post, put, processing, errors } = useForm({
    label: field.label || '',
    type: field.type || 'text',
    placeholder: field.placeholder || '',
    help_text: field.help_text || '',
    position: field.position ?? 0,
    accept: field.accept || '.jpg,.jpeg,.png,.webp',
    max_size_kb: field.max_size_kb || 4096,
    options_text: (field.options || []).join('\n'),
    is_required: field.is_required ?? false,
    is_active: field.is_active ?? true,
  });

  useEffect(() => {
    setTypeValue(field.type || 'text');
    setData({
      label: field.label || '',
      type: field.type || 'text',
      placeholder: field.placeholder || '',
      help_text: field.help_text || '',
      position: field.position ?? 0,
      accept: field.accept || '.jpg,.jpeg,.png,.webp',
      max_size_kb: field.max_size_kb || 4096,
      options_text: (field.options || []).join('\n'),
      is_required: field.is_required ?? false,
      is_active: field.is_active ?? true,
    });
  }, [field.id, field.label, field.type]);

  const handleTypeChange = (e) => {
    const val = e.target.value;
    setTypeValue(val);
    setData('type', val);
  };

  const submit = (e) => {
    e.preventDefault();
    if (isEdit) put(`/admin/contact-fields/${field.id}`);
    else post('/admin/contact-fields');
  };

  const showFileFields = typeValue === 'file';
  const showOptionsField = typeValue === 'select';
  const bannerError = errors.contact_field || errors.testing_mode;

  return (
    <>
      <Head title={isEdit ? `Edit Field: ${field.label}` : 'Add Contact Field'} />
      <AdminLayout title={isEdit ? 'Edit Contact Field' : 'Add Contact Field'}>
        <form onSubmit={submit} className="max-w-2xl space-y-5">
          {canViewFields && (
            <a href="/admin/contact-fields" className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 w-fit">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
              Contact Form Fields
            </a>
          )}

          {bannerError && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {bannerError}
            </div>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-4">
            <h3 className="font-semibold text-gray-900 pb-3 border-b border-gray-50">Field Details</h3>

            <Field id="cf-label" label="Label (visible to users)" error={errors.label}>
              <input id="cf-label" value={data.label} onChange={e => setData('label', e.target.value)} className={inputClass} required placeholder="e.g. Phone Number" />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="cf-type" label="Field Type" error={errors.type}>
                <select
                  id="cf-type"
                  value={data.type}
                  onChange={handleTypeChange}
                  className={inputClass}
                  disabled={isEdit && field.is_system}
                >
                  {types && Object.entries(types).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
                {isEdit && field.is_system && <p className="text-xs text-gray-400 mt-1">Type cannot be changed for system fields.</p>}
              </Field>

              <Field id="cf-position" label="Position (order on form)" error={errors.position}>
                <input id="cf-position" type="number" min="0" value={data.position} onChange={e => setData('position', e.target.value)} className={inputClass} />
              </Field>
            </div>

            <Field id="cf-placeholder" label="Placeholder text" error={errors.placeholder}>
              <input id="cf-placeholder" value={data.placeholder} onChange={e => setData('placeholder', e.target.value)} className={inputClass} placeholder="e.g. Enter your phone number" />
            </Field>

            <Field id="cf-help" label="Help text (shown below the field)" error={errors.help_text}>
              <input id="cf-help" value={data.help_text} onChange={e => setData('help_text', e.target.value)} className={inputClass} placeholder="e.g. We'll only use this for delivery updates." />
            </Field>

            {showOptionsField && (
              <Field id="cf-options" label="Options (one per line)" error={errors.options_text} hint="Required for dropdown fields — each line becomes a selectable option.">
                <textarea
                  id="cf-options"
                  value={data.options_text}
                  onChange={e => setData('options_text', e.target.value)}
                  rows={5}
                  className={`${inputClass} font-mono text-xs`}
                  placeholder={"Option A\nOption B\nOption C"}
                />
              </Field>
            )}

            {showFileFields && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field id="cf-accept" label="Accepted image types" error={errors.accept} hint="Allowed image formats: .jpg, .jpeg, .png, .gif, .webp">
                  <input id="cf-accept" value={data.accept} onChange={e => setData('accept', e.target.value)} className={inputClass} placeholder=".jpg,.jpeg,.png,.webp" />
                </Field>
                <Field id="cf-maxsize" label="Max file size (KB)" error={errors.max_size_kb}>
                  <input id="cf-maxsize" type="number" min="64" max="10240" value={data.max_size_kb} onChange={e => setData('max_size_kb', e.target.value)} className={inputClass} />
                </Field>
              </div>
            )}

            <div className="flex flex-wrap gap-4 sm:gap-6 pt-2">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={data.is_required}
                  onChange={e => setData('is_required', e.target.checked)}
                  disabled={isCoreSystem}
                  className="h-4 w-4 accent-orange-500 rounded"
                />
                <span className="text-sm text-gray-700">Required field</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={data.is_active}
                  onChange={e => setData('is_active', e.target.checked)}
                  disabled={isCoreSystem}
                  className="h-4 w-4 accent-orange-500 rounded"
                />
                <span className="text-sm text-gray-700">Active (show on form)</span>
              </label>
            </div>

            {isCoreSystem && (
              <p className="text-xs text-gray-400">
                Core inbox fields (Name, Email, and Message) always remain required and visible on the contact form.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors cursor-pointer">
              {processing ? 'Saving…' : (isEdit ? 'Update Field' : 'Add Field')}
            </button>
            {isEdit && !field.is_system && canDelete && (
              <button
                type="button"
                onClick={() => confirmAction(`Delete field "${field.label}"?`, () => router.delete(`/admin/contact-fields/${field.id}`))}
                className="px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-sm font-medium rounded-xl transition-colors cursor-pointer"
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
