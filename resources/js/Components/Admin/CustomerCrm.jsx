import { router, useForm } from '@inertiajs/react';
import { InventoryDialog } from '@/Components/Admin/InventoryDialogs';
import { hasHighCancelRisk } from '@/lib/customerCrm';

export const crmInput = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-200';
export const crmMoney = value => `৳${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

const COURIER_RISK_TONES = {
  high: 'bg-red-50 text-red-700 border-red-200',
  medium: 'bg-amber-50 text-amber-800 border-amber-200',
  low: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export function CustomerAccountBadge({ customer, approvalRequired = false }) {
  if (!customer.account_id) {
    const missingPhone = customer.phone_key === '' || (!customer.phone_key && !customer.customer_phone);
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold bg-slate-100 text-slate-600">
          Guest buyer
        </span>
        {missingPhone && (
          <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
            No valid phone
          </span>
        )}
      </div>
    );
  }

  const awaitingApproval = Boolean(approvalRequired && !customer.is_active && customer.email_verified);
  const primaryTone = customer.is_active
    ? 'bg-emerald-50 text-emerald-700'
    : 'bg-amber-50 text-amber-800';
  const primaryLabel = customer.is_active
    ? 'Active account'
    : awaitingApproval
      ? 'Pending approval'
      : 'Inactive account';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${primaryTone}`}>
        {primaryLabel}
      </span>
      {customer.email_verified === false && (
        <span className="inline-flex rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
          Unverified email
        </span>
      )}
      {customer.email_verified === true && (
        <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
          Verified email
        </span>
      )}
      {customer.phone_key === '' && (
        <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
          No phone
        </span>
      )}
    </div>
  );
}

export function CustomerRiskBadges({ customer }) {
  const courier = customer?.bdcourier;
  const highCancel = hasHighCancelRisk(customer);
  const isVip = Boolean(customer?.is_vip || Number(customer?.delivered_count || 0) >= 5);
  if (!isVip && !customer?.is_blocked && !highCancel && !courier) return null;

  const courierTone = COURIER_RISK_TONES[courier?.risk_level] || 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <div className="flex flex-wrap gap-1.5">
      {isVip && (
        <span className="inline-flex rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
          VIP ({Number(customer?.delivered_count || 0)} delivered)
        </span>
      )}
      {customer?.is_blocked && (
        <span className="inline-flex rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
          Blocked
        </span>
      )}
      {highCancel && (
        <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
          High cancel
        </span>
      )}
      {courier && (
        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${courierTone}`}>
          Courier {Math.round(Number(courier.success_ratio || 0))}% ({Number(courier.total_parcels || 0)}p)
        </span>
      )}
    </div>
  );
}

export function CustomerBlockPhoneAction({ customer, canBlockPhone = false, canUnblockPhone = false, className = '' }) {
  const phone = customer?.phone_key || customer?.customer_phone;
  if (!phone) return null;

  if (customer?.is_blocked) {
    if (!canUnblockPhone) return null;
    const unblock = () => window.showConfirm(
      `Unblock phone "${phone}" so future orders can proceed?`,
      () => router.delete(`${customer.profile_url}/unblock-phone`, { preserveScroll: true }),
    );
    return (
      <button
        type="button"
        onClick={unblock}
        className={className || 'text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap'}
      >
        Unblock phone
      </button>
    );
  }

  if (!canBlockPhone) return null;
  const block = () => window.showConfirm(
    `Block phone "${phone}" from placing new orders?`,
    () => router.post(`${customer.profile_url}/block-phone`, {}, { preserveScroll: true }),
  );
  return (
    <button
      type="button"
      onClick={block}
      className={className || 'text-xs font-semibold text-red-600 hover:underline whitespace-nowrap'}
    >
      Block phone
    </button>
  );
}

export function CrmFlashBanner({ flash = {} }) {
  const status = flash?.status || flash?.success;
  const error = flash?.error;
  if (!status && !error) return null;

  return (
    <div className="space-y-2">
      {status && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          {status}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      )}
    </div>
  );
}

export function CrmPagination({ pagination, label = 'Pagination', onVisit }) {
  return <footer className="flex flex-wrap justify-between items-center gap-3 border-t border-gray-100 p-4">
    <p className="text-xs text-gray-400">{pagination.from ? `${pagination.from}–${pagination.to} of ${Number(pagination.total).toLocaleString()}` : '0 results'}</p>
    <nav aria-label={label} className="flex flex-wrap gap-1">{(pagination.links || []).map((link, index) => <button key={index} type="button" disabled={!link.url} aria-current={link.active ? 'page' : undefined} onClick={() => onVisit ? onVisit(link.url) : router.get(link.url, {}, { preserveState: true, preserveScroll: true })} dangerouslySetInnerHTML={{ __html: link.label }} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40 ${link.active ? 'bg-orange-500 text-white' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'}`} />)}</nav>
  </footer>;
}

export function CustomerAccountDialog({ customer, onClose }) {
  const active = !customer.is_active;
  const form = useForm({ is_active: active });
  const hasBlockedWarning = active && Boolean(customer.is_blocked);
  const hasUnverifiedWarning = active && customer.email_verified === false;

  return <InventoryDialog title={active ? 'Activate customer account' : 'Deactivate customer account'} onClose={onClose} busy={form.processing}>
    <p className="text-sm text-gray-600 mb-4">{active ? 'Activate' : 'Deactivate'} the account for <strong>{customer.customer_name}</strong>. {active ? 'Existing orders and customer notes will remain available.' : 'The customer will be signed out and unable to sign in. Existing orders and notes remain available to staff.'}</p>
    {(hasBlockedWarning || hasUnverifiedWarning) && (
      <div role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 space-y-1">
        {hasBlockedWarning && <p>Warning: This customer&apos;s phone is currently on the Blocked Phones list.</p>}
        {hasUnverifiedWarning && <p>Warning: This customer has not completed email OTP verification yet.</p>}
      </div>
    )}
    {Object.values(form.errors).map((error, index) => <p key={index} role="alert" className="text-red-600 text-sm mb-3">{error}</p>)}
    <div className="flex justify-end gap-3"><button type="button" disabled={form.processing} onClick={onClose} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm">Cancel</button><button type="button" disabled={form.processing} onClick={() => form.patch(`/admin/customers/${customer.account_id}/toggle`, { preserveScroll: true, onSuccess: onClose })} className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{form.processing ? 'Saving…' : active ? 'Activate account' : 'Deactivate account'}</button></div>
  </InventoryDialog>;
}

export function CustomerNotes({ customer, notes, returnTo, orderStatus = 'all', canAddNote = true }) {
  const form = useForm({ body: '' });
  const submit = event => {
    event.preventDefault();
    if (!canAddNote || !form.data.body.trim() || form.processing) return;
    const query = new URLSearchParams({ return_to: returnTo, order_status: orderStatus });
    form.post(`${customer.profile_url}/notes?${query}`, { preserveScroll: true, onSuccess: () => form.reset('body') });
  };
  return <section className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden">
    <div className="p-5 border-b border-gray-100"><h2 className="font-semibold text-gray-900">Private staff notes</h2><p className="text-xs text-gray-400 mt-1">Keep support and delivery context here. These notes are not shown to customers.</p></div>
    {canAddNote ? (
      <form onSubmit={submit} className="p-5 space-y-3"><label className="block text-sm font-medium text-gray-700">Add a note<textarea value={form.data.body} onChange={event => form.setData('body', event.target.value)} maxLength={2000} rows={3} disabled={form.processing} className={`${crmInput} mt-2`} placeholder="Customer request, follow-up, or support context" /></label>{form.errors.body && <p role="alert" className="text-sm text-red-600">{form.errors.body}</p>}<div className="flex justify-between items-center gap-3"><span className="text-xs text-gray-400">{form.data.body.length}/2000</span><button type="submit" disabled={!form.data.body.trim() || form.processing} className="rounded-xl bg-orange-500 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40">{form.processing ? 'Saving…' : 'Add private note'}</button></div></form>
    ) : (
      <p className="px-5 pt-4 text-xs text-gray-400">Read-only view: you do not have permission to add customer notes.</p>
    )}
    <div className="px-5 pb-5 space-y-3">{!notes.data?.length ? <p className="text-sm text-gray-400">No customer notes yet.</p> : notes.data.map(note => <article key={note.id} className="rounded-xl bg-slate-50 border border-gray-100 p-4"><p className="text-sm text-gray-700 whitespace-pre-wrap break-words">{note.body}</p><p className="text-[11px] text-gray-400 mt-2">{note.author} · {note.created_at} (Dhaka)</p></article>)}</div>
    {notes.last_page > 1 && <CrmPagination pagination={notes} label="Customer notes pagination" />}
  </section>;
}
