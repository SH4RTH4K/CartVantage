import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { buttonClass, inputClass, labels, Status } from './Shared';

const fields = {
  name: '', supplier_code: '', supplier_type: 'local', is_active: true, contact_person: '', mobile: '', whatsapp: '',
  email: '', website: '', business_address: '', city: '', district: '', division: '', country: 'Bangladesh',
  business_name: '', trade_license: '', tax_vat_bin: '', payment_terms: '', notes: '',
};

const groups = [
  {
    key: 'contact',
    title: 'Contact details',
    fields: [
      { name: 'contact_person', label: 'Contact person', maxLength: 120, placeholder: 'Primary contact name' },
      { name: 'mobile', label: 'Mobile number', type: 'tel', maxLength: 40, placeholder: '017XXXXXXXX' },
      { name: 'whatsapp', label: 'WhatsApp number', type: 'tel', maxLength: 40, placeholder: '017XXXXXXXX', copyFrom: 'mobile' },
      { name: 'email', label: 'Email address', type: 'email', maxLength: 180, placeholder: 'vendor@example.com' },
      { name: 'website', label: 'Website', type: 'url', maxLength: 255, placeholder: 'https://example.com', hint: 'Include http:// or https:// (or enter a domain to auto-prefix https://).', full: true },
    ],
  },
  {
    key: 'address',
    title: 'Business address',
    fields: [
      { name: 'business_address', label: 'Street / business address', type: 'textarea', maxLength: 2000, full: true },
      { name: 'city', label: 'City', maxLength: 80 },
      { name: 'district', label: 'District', maxLength: 80 },
      { name: 'division', label: 'Division', maxLength: 80, list: 'bd-divisions' },
      { name: 'country', label: 'Country', maxLength: 80 },
    ],
  },
  {
    key: 'business',
    title: 'Business information',
    fields: [
      { name: 'business_name', label: 'Business/company name', maxLength: 160 },
      { name: 'trade_license', label: 'Trade license number', maxLength: 120 },
      { name: 'tax_vat_bin', label: 'Tax / VAT / BIN', maxLength: 120 },
      { name: 'payment_terms', label: 'Payment terms', maxLength: 120, list: 'payment-terms-options', placeholder: 'e.g. Cash / COD, Net 15 Days' },
      { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 5000, full: true },
    ],
  },
];

const bdDivisions = ['Dhaka', 'Chattogram', 'Rajshahi', 'Khulna', 'Barishal', 'Sylhet', 'Rangpur', 'Mymensingh'];
const paymentTermOptions = ['Cash / COD', 'Advance', 'Net 7 Days', 'Net 15 Days', 'Net 30 Days', 'Bank Transfer', 'Credit'];

const duplicateSignalFields = ['name', 'supplier_code', 'mobile', 'whatsapp', 'email', 'business_name', 'trade_license'];

function Field({ htmlFor, label, action, error, hint, className = '', children }) {
  return (
    <div className={`block text-sm text-gray-700 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="font-medium">{label}</label>
        {action}
      </div>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
      {error && (
        <span role="alert" className="mt-1 block text-xs text-red-600">
          {error}
        </span>
      )}
    </div>
  );
}

export default function SupplierForm({
  supplier,
  types = [],
  defaultType = 'local',
  defaultName = '',
  canViewSuppliers = true,
  canSetStatus = false,
  canManageDropshipping = false,
}) {
  const editing = Boolean(supplier?.id);
  const initial = Object.fromEntries(
    Object.entries(fields).map(([key, value]) => {
      if (key === 'supplier_type' && !supplier?.id) return [key, defaultType || value];
      if (key === 'name' && !supplier?.id) return [key, defaultName || value];
      return [key, supplier?.[key] ?? value];
    }),
  );
  const { data, setData, post, patch, processing, errors, transform, reset } = useForm(initial);

  const [expanded, setExpanded] = useState({ contact: true, address: true, business: true });
  const [lookupQuery, setLookupQuery] = useState('');
  const [hasTypedDuplicateSignal, setHasTypedDuplicateSignal] = useState(Boolean(!editing && defaultName));
  const [lastLookupField, setLastLookupField] = useState(!editing && defaultName ? 'name' : '');
  const [matches, setMatches] = useState([]);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [dismissedMatches, setDismissedMatches] = useState(false);

  const isDirty = JSON.stringify(data) !== JSON.stringify(initial);

  useEffect(() => {
    const errorKeys = Object.keys(errors || {});
    if (!errorKeys.length) return;
    setExpanded(current => {
      const next = { ...current };
      let changed = false;
      groups.forEach(group => {
        if (!next[group.key] && group.fields.some(f => errorKeys.includes(f.name))) {
          next[group.key] = true;
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [errors]);

  const updateField = (key, value) => {
    setData(key, value);
    if (duplicateSignalFields.includes(key)) {
      setHasTypedDuplicateSignal(true);
      setLastLookupField(key);
      setDismissedMatches(false);
    }
  };

  const signalValue = lastLookupField
    ? (data[lastLookupField] || '')
    : (data.supplier_code || data.mobile || data.whatsapp || data.email || data.business_name || data.trade_license || data.name || '');
  const activeQuery = (lookupQuery || (hasTypedDuplicateSignal ? signalValue : '')).trim();

  useEffect(() => {
    if (typeof fetch !== 'function' || activeQuery.length < 2) {
      if (activeQuery.length < 2) setMatches([]);
      return undefined;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLookupBusy(true);
      try {
        const query = `q=${encodeURIComponent(activeQuery)}${editing ? `&exclude_id=${supplier.id}` : ''}`;
        const response = await fetch(`/admin/suppliers/lookup?${query}`, {
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        });
        const body = await response.json().catch(() => null);
        if (!cancelled && response.ok && Array.isArray(body?.matches)) {
          setMatches(body.matches);
        }
      } catch {
        if (!cancelled) setMatches([]);
      } finally {
        if (!cancelled) setLookupBusy(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeQuery, editing, supplier?.id]);

  const submit = event => {
    event.preventDefault();
    if (typeof transform === 'function') {
      transform(current => ({ ...current, save_action: 'view' }));
    }
    editing ? patch(`/admin/suppliers/${supplier.id}`) : post('/admin/suppliers');
  };

  const createAndAddAnother = event => {
    if (editing || processing) return;
    if (event.currentTarget.form && typeof event.currentTarget.form.reportValidity === 'function' && !event.currentTarget.form.reportValidity()) {
      return;
    }
    if (typeof transform === 'function') {
      transform(current => ({ ...current, save_action: 'save_and_new' }));
    }
    post('/admin/suppliers', {
      preserveScroll: true,
      onSuccess: () => {
        if (typeof reset === 'function') reset();
        setLookupQuery('');
        setMatches([]);
        setHasTypedDuplicateSignal(false);
      },
      onFinish: () => {
        if (typeof transform === 'function') {
          transform(current => ({ ...current, save_action: 'view' }));
        }
      },
    });
  };

  const toggleGroup = key => setExpanded(current => ({ ...current, [key]: !current[key] }));

  return (
    <>
      <Head title={editing ? 'Edit Supplier' : 'Add Supplier'} />
      <AdminLayout title="">
        <form onSubmit={submit} className="mx-auto max-w-4xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-gray-900">{editing ? 'Edit Supplier' : 'Add Supplier'}</h1>
                {isDirty && (
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                    Unsaved draft
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-gray-500">Keep supplier contact and business information in one place.</p>
            </div>
            {canViewSuppliers && (
              <a href="/admin/suppliers" className={buttonClass}>
                Back to suppliers
              </a>
            )}
          </div>

          {!editing && (
            <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-bold text-gray-900">Check existing suppliers before creating</h2>
                  <p className="text-xs text-gray-500">Search by name, code, business, phone, WhatsApp, email, city, trade license, BIN, or #ID to avoid duplicates.</p>
                </div>
                {lookupBusy && <span className="text-xs font-medium text-gray-400">Checking directory…</span>}
              </div>
              <input
                type="search"
                aria-label="Check existing suppliers"
                value={lookupQuery}
                onChange={event => {
                  setLookupQuery(event.target.value);
                  setDismissedMatches(false);
                }}
                placeholder="Type at least 2 characters to check existing vendors…"
                className={`mt-3 ${inputClass}`}
              />
            </section>
          )}

          {!dismissedMatches && matches.length > 0 && (
            <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">Possible matching supplier(s) found</p>
                  <p className="mt-0.5 text-xs text-amber-800">Verify this vendor does not already exist before creating a duplicate.</p>
                </div>
                <button type="button" onClick={() => setDismissedMatches(true)} className="text-xs font-semibold text-amber-800 hover:underline">
                  Dismiss
                </button>
              </div>
              <ul className="mt-3 divide-y divide-amber-200/70 rounded-xl bg-white/80">
                {matches.map(match => (
                  <li key={match.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-gray-900">{match.name}</span>
                      <span className="font-mono text-gray-500">{match.supplier_code}</span>
                      <span className="text-gray-500">
                        {[match.business_name, match.mobile, match.whatsapp && match.whatsapp !== match.mobile ? `WA: ${match.whatsapp}` : null, match.email, match.city, match.trade_license ? `Lic: ${match.trade_license}` : null, match.tax_vat_bin ? `BIN: ${match.tax_vat_bin}` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Status active={match.is_active} />
                      {canViewSuppliers && (
                        <a href={`/admin/suppliers/${match.id}`} target="_blank" rel="noreferrer" className="font-semibold text-orange-600 hover:underline">
                          View →
                        </a>
                      )}
                      {canSetStatus && (
                        <a href={`/admin/suppliers/${match.id}/edit`} target="_blank" rel="noreferrer" className="font-semibold text-gray-700 hover:underline">
                          Edit →
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {Object.keys(errors).length > 0 && (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p className="font-semibold">Please fix the highlighted fields before saving:</p>
              <ul className="mt-2 list-inside list-disc space-y-1">
                {Object.entries(errors).map(([key, message]) => (
                  <li key={key}>{message}</li>
                ))}
              </ul>
            </div>
          )}

          {supplier?.integration && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blue-50 p-4 text-sm text-blue-800">
              <p>Integration: {supplier.integration}. Connection credentials are managed in Dropshipping API Settings.</p>
              {canManageDropshipping && (
                <a href={`/admin/dropshipping/settings?supplier_id=${supplier.id}`} className="font-semibold underline">
                  Connection settings
                </a>
              )}
            </div>
          )}

          <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-gray-900">Basic information</h2>
              {editing && <Status active={supplier.is_active} />}
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field htmlFor="supplier-field-name" label="Supplier name *" error={errors.name}>
                <input id="supplier-field-name" required maxLength={120} value={data.name} onChange={e => updateField('name', e.target.value)} className={`mt-1 ${inputClass}`} />
              </Field>
              <Field htmlFor="supplier-field-supplier_type" label="Supplier type *" error={errors.supplier_type}>
                <select id="supplier-field-supplier_type" value={data.supplier_type} onChange={e => updateField('supplier_type', e.target.value)} className={`mt-1 bg-white ${inputClass}`}>
                  {types.map(type => (
                    <option key={type} value={type}>
                      {labels[type] || type}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                htmlFor="supplier-field-supplier_code"
                label="Supplier code"
                error={errors.supplier_code}
                hint={!editing ? 'Leave blank to auto-assign SUP-XXXXX. Allowed: A–Z, 0–9, - and _.' : 'Uppercase letters, numbers, - and _ only.'}
              >
                <input
                  id="supplier-field-supplier_code"
                  maxLength={40}
                  value={data.supplier_code}
                  onChange={e => updateField('supplier_code', e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                  placeholder="Generated automatically when left blank"
                  className={`mt-1 font-mono ${inputClass}`}
                />
              </Field>
              {!editing && canSetStatus && (
                <div className="flex items-start sm:pt-6">
                  <label className="flex w-full cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-3 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={Boolean(data.is_active)}
                      onChange={e => updateField('is_active', e.target.checked)}
                      className="mt-1 h-4 w-4 accent-orange-500"
                    />
                    <span>
                      <span className="block font-medium text-gray-900">Start as active supplier</span>
                      <span className="mt-0.5 block text-xs text-gray-500">Uncheck to stage pending verification before assigning products.</span>
                    </span>
                  </label>
                </div>
              )}
            </div>
          </section>

          {!supplier?.integration && data.supplier_type === 'dropshipping' && (
            <section className="rounded-2xl border border-orange-100 bg-orange-50 p-5 text-sm text-orange-900">
              <h2 className="font-bold">Dropshipping connection</h2>
              <p className="mt-2">
                Supplier type describes your business relationship. Manual dropshipping works without an API. For automatic product and stock updates, connect a supported supplier API.
              </p>
              {!editing ? (
                <p className="mt-3 font-medium">Save this supplier first, then set up its API connection from the supplier details page.</p>
              ) : !supplier.is_active ? (
                <p className="mt-3 font-medium">Activate this supplier before setting up an API connection.</p>
              ) : canManageDropshipping ? (
                <a
                  href={`/admin/dropshipping/settings?connect_supplier_id=${supplier.id}`}
                  className="mt-3 inline-flex rounded-xl bg-orange-500 px-4 py-2.5 font-semibold text-white hover:bg-orange-600"
                >
                  Set up API connection
                </a>
              ) : (
                <p className="mt-3">An administrator with Dropshipping access can set up the API connection.</p>
              )}
            </section>
          )}

          {groups.map(group => {
            const filledCount = group.fields.filter(f => String(data[f.name] || '').trim() !== '' && !(f.name === 'country' && data.country === 'Bangladesh')).length;
            const errorCount = group.fields.filter(f => Boolean(errors[f.name])).length;
            const isOpen = expanded[group.key];
            return (
              <section key={group.key} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-bold text-gray-900">{group.title}</h2>
                    <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">
                      {filledCount}/{group.fields.length} filled
                    </span>
                    {errorCount > 0 && (
                      <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700">
                        {errorCount} error{errorCount === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-gray-500">{isOpen ? 'Hide' : 'Show'}</span>
                </button>
                {isOpen && (
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {group.fields.map(field => (
                      <Field
                        key={field.name}
                        htmlFor={`supplier-field-${field.name}`}
                        label={field.label}
                        error={errors[field.name]}
                        className={field.full ? 'sm:col-span-2' : ''}
                        action={
                          field.copyFrom && data[field.copyFrom] && data[field.name] !== data[field.copyFrom] ? (
                            <button
                              type="button"
                              onClick={() => updateField(field.name, data[field.copyFrom])}
                              className="text-xs font-semibold text-orange-600 hover:underline"
                            >
                              Same as mobile
                            </button>
                          ) : null
                        }
                        hint={
                          field.type === 'textarea'
                            ? `${String(data[field.name] || '').length} / ${field.maxLength} characters`
                            : field.hint
                        }
                      >
                        {field.type === 'textarea' ? (
                          <textarea
                            id={`supplier-field-${field.name}`}
                            maxLength={field.maxLength}
                            value={data[field.name]}
                            onChange={e => updateField(field.name, e.target.value)}
                            className={`mt-1 ${inputClass}`}
                            rows={3}
                          />
                        ) : (
                          <input
                            id={`supplier-field-${field.name}`}
                            type={field.type || 'text'}
                            maxLength={field.maxLength}
                            list={field.list}
                            placeholder={field.placeholder}
                            value={data[field.name]}
                            onChange={e => updateField(field.name, e.target.value)}
                            className={`mt-1 ${inputClass}`}
                          />
                        )}
                      </Field>
                    ))}
                  </div>
                )}
              </section>
            );
          })}

          <datalist id="bd-divisions">
            {bdDivisions.map(div => (
              <option key={div} value={div} />
            ))}
          </datalist>
          <datalist id="payment-terms-options">
            {paymentTermOptions.map(term => (
              <option key={term} value={term} />
            ))}
          </datalist>

          <div className="sticky bottom-3 z-10 flex flex-col-reverse gap-2 rounded-2xl border border-gray-200 bg-white/95 p-3 shadow-lg backdrop-blur sm:static sm:flex-row sm:justify-end sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
            {canViewSuppliers && (
              <a href={editing ? `/admin/suppliers/${supplier.id}` : '/admin/suppliers'} className={`${buttonClass} w-full py-2.5 sm:w-auto`}>
                Cancel
              </a>
            )}
            {!editing && (
              <button
                type="button"
                disabled={processing}
                onClick={createAndAddAnother}
                className="w-full rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 sm:w-auto"
              >
                Create & add another
              </button>
            )}
            <button disabled={processing} className="w-full rounded-xl bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50 sm:w-auto">
              {processing ? 'Saving…' : editing ? 'Save changes' : 'Create supplier'}
            </button>
          </div>
        </form>
      </AdminLayout>
    </>
  );
}
