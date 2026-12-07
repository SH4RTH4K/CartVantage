import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm, router } from '@inertiajs/react';
import { useEffect } from 'react';

const inputClass = "w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-400";

function confirmAction(message, callback) {
  if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
    window.showConfirm(message, callback);
    return;
  }
  callback();
}

function Field({ id, label, error, children, required, hint }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1.5">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      {children}
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  );
}

function formatDateInput(coupon, key) {
  const preformatted = coupon[`${key}_input`];
  if (typeof preformatted === 'string') return preformatted;
  const raw = coupon[key];
  return typeof raw === 'string' ? raw.slice(0, 16) : '';
}

export default function CouponForm({
  coupon = {},
  canDelete = false,
  canViewCoupons = false,
}) {
  const isEdit = !!coupon.id;
  const { data, setData, post, put, processing, errors } = useForm({
    code: coupon.code || '',
    description: coupon.description || '',
    type: coupon.type || 'percentage',
    value: coupon.value ?? '',
    min_order_amount: coupon.min_order_amount ?? '',
    max_discount: coupon.max_discount ?? '',
    max_uses: coupon.max_uses ?? '',
    starts_at: formatDateInput(coupon, 'starts_at'),
    expires_at: formatDateInput(coupon, 'expires_at'),
    is_active: coupon.is_active ?? true,
  });

  useEffect(() => {
    setData({
      code: coupon.code || '',
      description: coupon.description || '',
      type: coupon.type || 'percentage',
      value: coupon.value ?? '',
      min_order_amount: coupon.min_order_amount ?? '',
      max_discount: coupon.max_discount ?? '',
      max_uses: coupon.max_uses ?? '',
      starts_at: formatDateInput(coupon, 'starts_at'),
      expires_at: formatDateInput(coupon, 'expires_at'),
      is_active: coupon.is_active ?? true,
    });
  }, [coupon.id, coupon.code, coupon.starts_at_input, coupon.expires_at_input]);

  const submit = (e) => {
    e.preventDefault();
    if (isEdit) {
      put(`/admin/coupons/${coupon.id}`);
    } else {
      post('/admin/coupons');
    }
  };

  return (
    <>
      <Head title={isEdit ? `Edit: ${coupon.code}` : 'Add Coupon'} />
      <AdminLayout title={isEdit ? 'Edit Coupon' : 'Add Coupon'}>
        <form onSubmit={submit} className="max-w-3xl space-y-5">
          {canViewCoupons && (
            <a href="/admin/coupons" className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 w-fit">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
              Coupons
            </a>
          )}

          {errors.testing_mode && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
              {errors.testing_mode}
            </div>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-4">
            <h3 className="font-semibold text-gray-900 pb-3 border-b border-gray-50">Coupon Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="coupon-code" label="Code" required error={errors.code} hint="Letters, numbers, hyphens, or underscores (uppercase, no spaces)">
                <input
                  id="coupon-code"
                  value={data.code}
                  onChange={e => setData('code', e.target.value.replace(/\s+/g, '').toUpperCase())}
                  className={`${inputClass} font-mono uppercase`}
                  required
                  placeholder="e.g. SAVE20"
                />
              </Field>
              <Field id="coupon-type" label="Type" required error={errors.type}>
                <select id="coupon-type" value={data.type} onChange={e => setData('type', e.target.value)} className={inputClass}>
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed Amount (৳)</option>
                </select>
              </Field>
            </div>

            <Field id="coupon-desc" label="Description" error={errors.description}>
              <input id="coupon-desc" value={data.description} onChange={e => setData('description', e.target.value)} className={inputClass} placeholder="Optional description" />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field id="coupon-value" label={`Value ${data.type === 'percentage' ? '(%)' : '(৳)'}`} required error={errors.value}>
                <input id="coupon-value" type="number" min="0.01" max={data.type === 'percentage' ? '100' : undefined} step="0.01" value={data.value} onChange={e => setData('value', e.target.value)} className={inputClass} required />
              </Field>
              <Field id="coupon-min" label="Min Order Amount (৳)" error={errors.min_order_amount}>
                <input id="coupon-min" type="number" min="0" step="0.01" value={data.min_order_amount} onChange={e => setData('min_order_amount', e.target.value)} className={inputClass} placeholder="Optional" />
              </Field>
              <Field id="coupon-max-disc" label="Max Discount Cap (৳)" error={errors.max_discount} hint={data.type === 'fixed' ? 'Applies to percentage coupons only.' : undefined}>
                <input
                  id="coupon-max-disc"
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={data.type === 'fixed'}
                  value={data.type === 'fixed' ? '' : data.max_discount}
                  onChange={e => setData('max_discount', e.target.value)}
                  className={inputClass}
                  placeholder={data.type === 'fixed' ? 'N/A for fixed' : 'Optional'}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field id="coupon-max-uses" label="Max Uses" error={errors.max_uses}>
                <input id="coupon-max-uses" type="number" min="1" value={data.max_uses} onChange={e => setData('max_uses', e.target.value)} className={inputClass} placeholder="Unlimited" />
              </Field>
              <Field id="coupon-starts" label="Starts At" error={errors.starts_at}>
                <input id="coupon-starts" type="datetime-local" value={data.starts_at} onChange={e => setData('starts_at', e.target.value)} className={inputClass} />
              </Field>
              <Field id="coupon-expires" label="Expires At" error={errors.expires_at}>
                <input id="coupon-expires" type="datetime-local" value={data.expires_at} onChange={e => setData('expires_at', e.target.value)} className={inputClass} />
              </Field>
            </div>

            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={data.is_active} onChange={e => setData('is_active', e.target.checked)} className="h-4 w-4 accent-orange-500 rounded" />
              <span className="text-sm text-gray-700">Active</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors cursor-pointer">
              {processing ? 'Saving…' : (isEdit ? 'Update Coupon' : 'Create Coupon')}
            </button>
            {isEdit && canDelete && (
              <button
                type="button"
                onClick={() => confirmAction(`Delete coupon "${coupon.code}"?`, () => router.delete(`/admin/coupons/${coupon.id}`))}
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
