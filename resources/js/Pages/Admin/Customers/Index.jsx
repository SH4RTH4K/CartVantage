import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router, usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import {
  CrmFlashBanner,
  CrmPagination,
  CustomerAccountBadge,
  CustomerAccountDialog,
  CustomerBlockPhoneAction,
  CustomerRiskBadges,
  crmInput,
  crmMoney,
} from '@/Components/Admin/CustomerCrm';
import {
  customerAccountStatusOptions,
  customerBuyerTypeOptions,
  customerGuestStageOptions,
  customerInactiveReasonOptions,
  customerJoinedOptions,
  customerMinSpentOptions,
  customerNewOrderHref,
  customerPhoneStatusOptions,
  customerProfileHref,
  customerReorderHref,
  customerRepeatTierOptions,
  customerRiskOptions,
  customerSegments,
} from '@/lib/customerCrm';

function CustomerSummaryBlock({ customer, listUrl }) {
  return (
    <div className="flex items-start gap-3">
      <span className="h-10 w-10 shrink-0 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center font-bold">
        {(customer.customer_name || '?')[0].toUpperCase()}
      </span>
      <div className="min-w-0">
        <a href={customerProfileHref(customer, listUrl)} className="font-semibold text-slate-800 hover:text-orange-600 break-words">
          {customer.customer_name}
        </a>
        {customer.username && (
          <p className="text-[11px] text-gray-400">@{customer.username}</p>
        )}
        <div className="text-xs text-gray-400 mt-1 space-y-1">
          {customer.customer_phone && (
            <p><a href={`tel:${customer.customer_phone}`} className="hover:text-orange-600">{customer.customer_phone}</a></p>
          )}
          {customer.customer_email && <p className="break-all">{customer.customer_email}</p>}
          {customer.city && <p>{customer.city}</p>}
        </div>
      </div>
    </div>
  );
}

function CustomerRowActions({ customer, listUrl, canEdit, canAddOrder, canBlockPhone, canUnblockPhone, onToggleAccount, compact = false }) {
  return (
    <div className={compact ? 'flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100' : 'flex flex-col items-end gap-1.5'}>
      <a href={customerProfileHref(customer, listUrl)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap">
        View profile
      </a>
      {canAddOrder && (customer.account_id || customer.customer_phone) && (
        <a href={customerNewOrderHref(customer)} className="text-xs font-semibold text-slate-700 hover:text-orange-600 whitespace-nowrap">
          + New Order
        </a>
      )}
      {canAddOrder && Number(customer.delivered_count || 0) >= 2 && customer.latest_reorder_id && (
        <a href={customerReorderHref(customer.latest_reorder_id)} className="text-xs font-semibold text-orange-600 hover:underline whitespace-nowrap">
          Repeat last order
        </a>
      )}
      <CustomerBlockPhoneAction customer={customer} canBlockPhone={canBlockPhone} canUnblockPhone={canUnblockPhone} />
      {canEdit && customer.account_id && (
        <>
          <a href={`/admin/customers/${customer.account_id}/edit?return_to=${encodeURIComponent(listUrl)}`} className="text-xs text-gray-500 hover:text-orange-600">
            Edit account
          </a>
          <button type="button" onClick={() => onToggleAccount(customer)} className="text-xs text-orange-600">
            {customer.is_active ? 'Deactivate' : 'Activate'}
          </button>
        </>
      )}
    </div>
  );
}

function SegmentKpiStrip({ ariaLabel, cards, columnsClass, disabled }) {
  return (
    <section aria-label={ariaLabel} className={`grid gap-3 ${columnsClass}`}>
      {cards.map(card => (
        <button
          key={card.key}
          type="button"
          disabled={disabled}
          onClick={card.onClick}
          className={`text-left rounded-2xl border p-3.5 bg-white shadow-sm disabled:opacity-50 ${card.active ? 'border-orange-300 ring-1 ring-orange-100' : 'border-gray-100 hover:border-gray-200'}`}
        >
          <p className="text-[11px] font-semibold text-gray-500">{card.label}</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{Number(card.value || 0).toLocaleString()}</p>
        </button>
      ))}
    </section>
  );
}

export default function CustomersIndex({
  customers,
  filters = {},
  summary = {},
  deliveredValue = 0,
  registeredSummary = null,
  guestSummary = null,
  repeatSummary = null,
  noOrdersSummary = null,
  inactiveSummary = null,
  approvalRequired = false,
  canEdit: canEditProp,
  canDelete: canDeleteProp,
  canExecute: canExecuteProp,
  canAddOrder: canAddOrderProp,
  canBlockPhone: canBlockPhoneProp,
  canUnblockPhone: canUnblockPhoneProp,
  canViewAbandonedCarts: canViewAbandonedCartsProp,
}) {
  const page = usePage();
  const url = page.url || '/admin/customers';
  const { auth = {}, flash = {} } = page.props || {};
  const user = auth?.user;
  const isAdmin = Boolean(user?.is_super_admin || user?.role === 'admin');
  const hasPerm = perm => Boolean(isAdmin || (user?.permissions || []).includes(perm));
  const canEdit = canEditProp ?? (user ? hasPerm('customers.edit') : true);
  const canDelete = canDeleteProp ?? (user ? hasPerm('customers.delete') : true);
  const canExecute = canExecuteProp ?? (user ? hasPerm('customers.execute') : true);
  const canAddOrder = canAddOrderProp ?? (user ? hasPerm('orders.add') : true);
  const canBlockPhone = canBlockPhoneProp ?? (user ? hasPerm('blocked_phones.add') : true);
  const canUnblockPhone = canUnblockPhoneProp ?? (user ? hasPerm('blocked_phones.delete') : true);
  const canViewAbandonedCarts = canViewAbandonedCartsProp ?? (user ? hasPerm('abandoned_carts.view') : false);
  const canBulkManage = canEdit || canDelete;

  const [draft, setDraft] = useState({ q: '', activity: '', ...filters });
  const [loading, setLoading] = useState(false);
  const [accountDialog, setAccountDialog] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);

  useEffect(() => {
    setDraft({ q: '', activity: '', ...filters });
  }, [filters.q, filters.activity, filters.risk, filters.account_status, filters.joined, filters.guest_stage, filters.buyer_type, filters.repeat_tier, filters.min_spent, filters.phone_status, filters.abandoned, filters.inactive_reason, filters.segment, filters.sort, filters.per_page]);

  useEffect(() => {
    setSelectedIds([]);
  }, [customers.data, filters.segment, filters.q, filters.activity, filters.risk, filters.account_status, filters.joined, filters.guest_stage, filters.buyer_type, filters.repeat_tier, filters.min_spent, filters.phone_status, filters.abandoned, filters.inactive_reason]);

  const visit = (overrides = {}) => router.get(
    '/admin/customers',
    { ...filters, ...draft, ...overrides },
    { preserveState: true, preserveScroll: true, onStart: () => setLoading(true), onFinish: () => setLoading(false) },
  );

  const exportUrl = '/admin/customers/export?' + new URLSearchParams(
    Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && value != null)),
  );
  const segment = customerSegments.find(item => item.key === filters.segment) || customerSegments[0];
  const isGuestSegment = segment.key === 'guest';
  const isRegisteredSegment = segment.key === 'registered';
  const isRepeatSegment = segment.key === 'repeat';
  const isNoOrdersSegment = segment.key === 'no_orders';
  const isInactiveSegment = segment.key === 'inactive';
  const hasActiveFilters = Boolean(
    filters.q || filters.activity || filters.risk || filters.account_status || filters.joined
    || filters.guest_stage || filters.buyer_type || filters.repeat_tier || filters.min_spent
    || filters.phone_status || filters.abandoned || filters.inactive_reason,
  );
  const riskLabel = customerRiskOptions.find(opt => opt.key === filters.risk)?.label || filters.risk;
  const accountStatusLabel = customerAccountStatusOptions.find(opt => opt.key === filters.account_status)?.label || filters.account_status;
  const joinedLabel = customerJoinedOptions.find(opt => opt.key === filters.joined)?.label || filters.joined;
  const guestStageLabel = customerGuestStageOptions.find(opt => opt.key === filters.guest_stage)?.label || filters.guest_stage;
  const buyerTypeLabel = customerBuyerTypeOptions.find(opt => opt.key === filters.buyer_type)?.label || filters.buyer_type;
  const repeatTierLabel = customerRepeatTierOptions.find(opt => opt.key === filters.repeat_tier)?.label || filters.repeat_tier;
  const minSpentLabel = customerMinSpentOptions.find(opt => String(opt.key) === String(filters.min_spent || ''))?.label || `${crmMoney(filters.min_spent)}+`;
  const phoneStatusLabel = customerPhoneStatusOptions.find(opt => opt.key === filters.phone_status)?.label || filters.phone_status;
  const inactiveReasonLabel = customerInactiveReasonOptions.find(opt => opt.key === filters.inactive_reason)?.label || filters.inactive_reason;

  const registeredKpiCards = registeredSummary ? [
    { key: 'active', label: 'Active Accounts', value: registeredSummary.active, active: filters.account_status === 'active', onClick: () => visit({ account_status: filters.account_status === 'active' ? '' : 'active' }) },
    { key: 'pending', label: 'Pending Approval', value: registeredSummary.pending_approval, active: filters.account_status === 'pending_approval', onClick: () => visit({ account_status: filters.account_status === 'pending_approval' ? '' : 'pending_approval' }) },
    { key: 'unverified', label: 'Unverified Email', value: registeredSummary.unverified, active: filters.account_status === 'unverified', onClick: () => visit({ account_status: filters.account_status === 'unverified' ? '' : 'unverified' }) },
    { key: 'inactive', label: 'All Inactive', value: registeredSummary.inactive, active: filters.account_status === 'inactive', onClick: () => visit({ account_status: filters.account_status === 'inactive' ? '' : 'inactive' }) },
    { key: 'joined_7d', label: 'Joined Last 7 Days', value: registeredSummary.joined_7d, active: filters.joined === '7d', onClick: () => visit({ joined: filters.joined === '7d' ? '' : '7d' }) },
  ] : [];

  const guestKpiCards = guestSummary ? [
    { key: 'repeat', label: 'Repeat Guests', value: guestSummary.repeat, active: filters.guest_stage === 'repeat', onClick: () => visit({ guest_stage: filters.guest_stage === 'repeat' ? '' : 'repeat' }) },
    { key: 'first_time', label: 'One-Time Guests', value: guestSummary.first_time, active: filters.guest_stage === 'first_time', onClick: () => visit({ guest_stage: filters.guest_stage === 'first_time' ? '' : 'first_time' }) },
    { key: 'open_orders', label: 'With Open Orders', value: guestSummary.with_open_orders, active: filters.risk === 'open_orders', onClick: () => visit({ risk: filters.risk === 'open_orders' ? '' : 'open_orders' }) },
    { key: 'high_cancel', label: 'High Cancel Guests', value: guestSummary.high_cancel, active: filters.risk === 'high_cancel', onClick: () => visit({ risk: filters.risk === 'high_cancel' ? '' : 'high_cancel' }) },
    { key: 'blocked', label: 'Blocked Phones', value: guestSummary.blocked, active: filters.risk === 'blocked', onClick: () => visit({ risk: filters.risk === 'blocked' ? '' : 'blocked' }) },
    { key: 'missing_phone', label: 'No Valid Phone', value: guestSummary.missing_phone, active: filters.guest_stage === 'missing_phone', onClick: () => visit({ guest_stage: filters.guest_stage === 'missing_phone' ? '' : 'missing_phone' }) },
  ] : [];

  const repeatKpiCards = repeatSummary ? [
    { key: 'vip', label: 'VIP (5+ Delivered)', value: repeatSummary.vip, active: filters.repeat_tier === 'vip_5plus', onClick: () => visit({ repeat_tier: filters.repeat_tier === 'vip_5plus' ? '' : 'vip_5plus' }) },
    { key: 'registered', label: 'Registered Repeat', value: repeatSummary.registered, active: filters.buyer_type === 'registered', onClick: () => visit({ buyer_type: filters.buyer_type === 'registered' ? '' : 'registered' }) },
    { key: 'guest', label: 'Guest Repeat', value: repeatSummary.guest, active: filters.buyer_type === 'guest', onClick: () => visit({ buyer_type: filters.buyer_type === 'guest' ? '' : 'guest' }) },
    { key: 'dormant', label: 'Dormant >90d', value: repeatSummary.dormant_90d, active: filters.activity === 'dormant', onClick: () => visit({ activity: filters.activity === 'dormant' ? '' : 'dormant' }) },
    { key: 'open_orders', label: 'With Open Orders', value: repeatSummary.with_open_orders, active: filters.risk === 'open_orders', onClick: () => visit({ risk: filters.risk === 'open_orders' ? '' : 'open_orders' }) },
    { key: 'high_cancel', label: 'High Cancel Risk', value: repeatSummary.high_cancel, active: filters.risk === 'high_cancel', onClick: () => visit({ risk: filters.risk === 'high_cancel' ? '' : 'high_cancel' }) },
  ] : [];

  const noOrdersKpiCards = noOrdersSummary ? [
    { key: 'active_verified', label: 'Active & Verified', value: noOrdersSummary.active_verified, active: filters.account_status === 'active', onClick: () => visit({ account_status: filters.account_status === 'active' ? '' : 'active' }) },
    { key: 'pending_approval', label: 'Pending Approval', value: noOrdersSummary.pending_approval, active: filters.account_status === 'pending_approval', onClick: () => visit({ account_status: filters.account_status === 'pending_approval' ? '' : 'pending_approval' }) },
    { key: 'unverified', label: 'Unverified Email', value: noOrdersSummary.unverified, active: filters.account_status === 'unverified', onClick: () => visit({ account_status: filters.account_status === 'unverified' ? '' : 'unverified' }) },
    { key: 'missing_phone', label: 'Missing Phone', value: noOrdersSummary.missing_phone, active: filters.phone_status === 'missing_phone', onClick: () => visit({ phone_status: filters.phone_status === 'missing_phone' ? '' : 'missing_phone' }) },
    { key: 'stale_30d', label: 'Waiting >30 Days', value: noOrdersSummary.stale_30d, active: filters.joined === 'older_30d', onClick: () => visit({ joined: filters.joined === 'older_30d' ? '' : 'older_30d' }) },
    ...(noOrdersSummary.with_abandoned != null ? [
      { key: 'with_abandoned', label: 'Open Abandoned Cart', value: noOrdersSummary.with_abandoned, active: filters.abandoned === 'open', onClick: () => visit({ abandoned: filters.abandoned === 'open' ? '' : 'open' }) },
    ] : []),
  ] : [];

  const inactiveKpiCards = inactiveSummary ? [
    { key: 'pending_approval', label: 'Pending Approval (0 Orders)', value: inactiveSummary.pending_approval, active: filters.inactive_reason === 'pending_approval', onClick: () => visit({ inactive_reason: filters.inactive_reason === 'pending_approval' ? '' : 'pending_approval' }) },
    { key: 'unverified', label: 'Unverified Email', value: inactiveSummary.unverified, active: filters.inactive_reason === 'unverified', onClick: () => visit({ inactive_reason: filters.inactive_reason === 'unverified' ? '' : 'unverified' }) },
    { key: 'deactivated_buyers', label: 'Deactivated Buyers', value: inactiveSummary.deactivated_buyers, active: filters.inactive_reason === 'deactivated_buyers', onClick: () => visit({ inactive_reason: filters.inactive_reason === 'deactivated_buyers' ? '' : 'deactivated_buyers' }) },
    { key: 'blocked', label: 'Blocked Phones', value: inactiveSummary.blocked, active: filters.risk === 'blocked', onClick: () => visit({ risk: filters.risk === 'blocked' ? '' : 'blocked' }) },
    { key: 'stale_30d', label: 'Waiting >30 Days', value: inactiveSummary.stale_30d, active: filters.joined === 'older_30d', onClick: () => visit({ joined: filters.joined === 'older_30d' ? '' : 'older_30d' }) },
  ] : [];

  const selectableAccountIds = (customers.data || []).filter(c => Boolean(c.account_id)).map(c => c.account_id);
  const allSelectableChecked = selectableAccountIds.length > 0 && selectableAccountIds.every(id => selectedIds.includes(id));

  const toggleSelect = accountId => setSelectedIds(prev => (
    prev.includes(accountId) ? prev.filter(id => id !== accountId) : [...prev, accountId]
  ));

  const toggleSelectAll = () => setSelectedIds(allSelectableChecked ? [] : selectableAccountIds);

  const runBulk = bulkAction => {
    if (!selectedIds.length || loading) return;
    const submitBulk = () => router.post(
      '/admin/customers/bulk',
      { ids: selectedIds, bulk_action: bulkAction },
      {
        preserveState: true,
        preserveScroll: true,
        onStart: () => setLoading(true),
        onFinish: () => setLoading(false),
        onSuccess: () => setSelectedIds([]),
      },
    );
    if (bulkAction === 'delete') {
      window.showConfirm(`Delete ${selectedIds.length} selected customer account(s)? Existing orders will remain in order history.`, submitBulk);
      return;
    }
    if (bulkAction === 'activate') {
      const selectedRows = (customers.data || []).filter(c => selectedIds.includes(c.account_id));
      const blockedCount = selectedRows.filter(c => c.is_blocked).length;
      const unverifiedCount = selectedRows.filter(c => c.email_verified === false).length;
      if (blockedCount > 0 || unverifiedCount > 0) {
        const parts = [];
        if (blockedCount > 0) parts.push(`${blockedCount} blocked phone(s)`);
        if (unverifiedCount > 0) parts.push(`${unverifiedCount} unverified email(s)`);
        window.showConfirm(`Warning: ${selectedIds.length} selected account(s) include ${parts.join(' and ')}. Activate anyway?`, submitBulk);
        return;
      }
    }
    submitBulk();
  };

  return (
    <>
      <Head title="Customer CRM" />
      <AdminLayout title="Customer CRM">
        <div className="space-y-5 max-w-[1600px]">
          <CrmFlashBanner flash={flash} />
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-orange-600 font-semibold mb-1">Customer relationships</p>
              <h1 className="text-2xl font-bold text-slate-900">Customer CRM</h1>
              <p className="text-sm text-gray-500 mt-1">Know your buyers, review their history, and keep useful support context.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canAddOrder && (
                <a href="/admin/orders/create" className="rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white">
                  + New Order
                </a>
              )}
              {canExecute && (
                <a href={exportUrl} className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                  Export CSV
                </a>
              )}
            </div>
          </header>

          <nav aria-label="Customer segments" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {customerSegments.map(item => (
              <button
                key={item.key}
                type="button"
                disabled={loading}
                onClick={() => visit({ segment: item.key })}
                aria-current={segment.key === item.key ? 'page' : undefined}
                className={`text-left rounded-2xl border p-4 bg-white shadow-sm disabled:opacity-50 ${segment.key === item.key ? 'border-orange-300 ring-1 ring-orange-100' : 'border-gray-100 hover:border-gray-200'}`}
              >
                <p className="text-xs font-semibold text-gray-500">{item.label}</p>
                <p className="text-2xl font-bold text-slate-900 mt-2">{Number(summary[item.key] || 0).toLocaleString()}</p>
                <p className="text-[10px] text-gray-400 mt-2 leading-relaxed">{item.note}</p>
              </button>
            ))}
          </nav>

          {isRegisteredSegment && registeredSummary && (
            <SegmentKpiStrip
              ariaLabel="Registered account breakdown"
              cards={registeredKpiCards}
              columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
              disabled={loading}
            />
          )}

          {isGuestSegment && guestSummary && (
            <SegmentKpiStrip
              ariaLabel="Guest buyer breakdown"
              cards={guestKpiCards}
              columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
              disabled={loading}
            />
          )}

          {isRepeatSegment && repeatSummary && (
            <SegmentKpiStrip
              ariaLabel="Repeat buyer breakdown"
              cards={repeatKpiCards}
              columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
              disabled={loading}
            />
          )}

          {isNoOrdersSegment && noOrdersSummary && (
            <SegmentKpiStrip
              ariaLabel="Zero-order account breakdown"
              cards={noOrdersKpiCards}
              columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6"
              disabled={loading}
            />
          )}

          {isInactiveSegment && inactiveSummary && (
            <SegmentKpiStrip
              ariaLabel="Inactive account breakdown"
              cards={inactiveKpiCards}
              columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
              disabled={loading}
            />
          )}

          <section className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden" aria-busy={loading}>
            <div className="p-4 sm:p-5 border-b border-gray-100">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                  <h2 className="font-semibold text-gray-900">{segment.label} · {Number(customers.total || 0).toLocaleString()}</h2>
                  <p className="text-xs text-gray-400 mt-1">Delivered order value in this view: {crmMoney(deliveredValue)}</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <select
                    aria-label="Sort customers"
                    value={filters.sort || 'recent'}
                    disabled={loading}
                    onChange={event => visit({ sort: event.target.value })}
                    className="rounded-lg border border-gray-200 px-2 py-2 text-xs"
                  >
                    <option value="recent">Latest order first</option>
                    <option value="spent">Delivered value: high to low</option>
                    <option value="delivered">Most delivered first</option>
                    <option value="aov">Avg order value: high to low</option>
                    <option value="orders">Most orders first</option>
                    <option value="registered">Newest accounts first</option>
                    <option value="registered_oldest">Oldest signups first</option>
                    <option value="name">Name: A–Z</option>
                  </select>
                  <label className="text-xs text-gray-500">
                    Rows{' '}
                    <select
                      aria-label="Customers per page"
                      value={filters.per_page || 20}
                      disabled={loading}
                      onChange={event => visit({ per_page: event.target.value })}
                      className="rounded-lg border border-gray-200 px-2 py-2 ml-1"
                    >
                      <option>20</option>
                      <option>50</option>
                      <option>100</option>
                    </select>
                  </label>
                </div>
              </div>

              <form onSubmit={event => { event.preventDefault(); visit(); }} className="mt-4 flex flex-col lg:flex-row lg:flex-wrap gap-3">
                <input
                  type="search"
                  maxLength={200}
                  aria-label="Search customers"
                  value={draft.q}
                  onChange={event => setDraft(current => ({ ...current, q: event.target.value }))}
                  placeholder="Search name, phone, order #, SKU, coupon, email, or city…"
                  className={`${crmInput} lg:flex-1 lg:min-w-[240px]`}
                />
                {!isGuestSegment && !isRepeatSegment && !isInactiveSegment && (
                  <select
                    aria-label="Account status"
                    value={draft.account_status || ''}
                    onChange={event => setDraft(current => ({ ...current, account_status: event.target.value }))}
                    className={`${crmInput} lg:w-48`}
                  >
                    {customerAccountStatusOptions.map(opt => (
                      <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                    ))}
                  </select>
                )}
                {isInactiveSegment && (
                  <select
                    aria-label="Inactive reason"
                    value={draft.inactive_reason || ''}
                    onChange={event => setDraft(current => ({ ...current, inactive_reason: event.target.value }))}
                    className={`${crmInput} lg:w-52`}
                  >
                    {customerInactiveReasonOptions.map(opt => (
                      <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                    ))}
                  </select>
                )}
                {!isGuestSegment && !isRepeatSegment && (
                  <select
                    aria-label="Joined date"
                    value={draft.joined || ''}
                    onChange={event => setDraft(current => ({ ...current, joined: event.target.value }))}
                    className={`${crmInput} lg:w-44`}
                  >
                    {customerJoinedOptions.map(opt => (
                      <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                    ))}
                  </select>
                )}
                {!isRegisteredSegment && !isRepeatSegment && !isNoOrdersSegment && !isInactiveSegment && (
                  <select
                    aria-label="Guest buyer stage"
                    value={draft.guest_stage || ''}
                    onChange={event => setDraft(current => ({ ...current, guest_stage: event.target.value }))}
                    className={`${crmInput} lg:w-48`}
                  >
                    {customerGuestStageOptions.map(opt => (
                      <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                    ))}
                  </select>
                )}
                {(isNoOrdersSegment || isInactiveSegment) && (
                  <select
                    aria-label="Phone status"
                    value={draft.phone_status || ''}
                    onChange={event => setDraft(current => ({ ...current, phone_status: event.target.value }))}
                    className={`${crmInput} lg:w-44`}
                  >
                    {customerPhoneStatusOptions.map(opt => (
                      <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                    ))}
                  </select>
                )}
                {isNoOrdersSegment && canViewAbandonedCarts && (
                  <select
                    aria-label="Abandoned cart status"
                    value={draft.abandoned || ''}
                    onChange={event => setDraft(current => ({ ...current, abandoned: event.target.value }))}
                    className={`${crmInput} lg:w-48`}
                  >
                    <option value="">All cart states</option>
                    <option value="open">With open abandoned cart</option>
                  </select>
                )}
                {isRepeatSegment && (
                  <>
                    <select
                      aria-label="Buyer type"
                      value={draft.buyer_type || ''}
                      onChange={event => setDraft(current => ({ ...current, buyer_type: event.target.value }))}
                      className={`${crmInput} lg:w-44`}
                    >
                      {customerBuyerTypeOptions.map(opt => (
                        <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Loyalty tier"
                      value={draft.repeat_tier || ''}
                      onChange={event => setDraft(current => ({ ...current, repeat_tier: event.target.value }))}
                      className={`${crmInput} lg:w-44`}
                    >
                      {customerRepeatTierOptions.map(opt => (
                        <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Minimum spend"
                      value={String(draft.min_spent || '')}
                      onChange={event => setDraft(current => ({ ...current, min_spent: event.target.value }))}
                      className={`${crmInput} lg:w-44`}
                    >
                      {customerMinSpentOptions.map(opt => (
                        <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                      ))}
                    </select>
                  </>
                )}
                {!isNoOrdersSegment && (
                  <select
                    aria-label="Customer activity"
                    value={draft.activity}
                    onChange={event => setDraft(current => ({ ...current, activity: event.target.value }))}
                    className={`${crmInput} lg:w-44`}
                  >
                    <option value="">All activity</option>
                    <option value="recent">Ordered in last 30 days</option>
                    <option value="dormant">No order in over 90 days</option>
                  </select>
                )}
                <select
                  aria-label="Customer risk"
                  value={draft.risk || ''}
                  onChange={event => setDraft(current => ({ ...current, risk: event.target.value }))}
                  className={`${crmInput} lg:w-44`}
                >
                  {customerRiskOptions.map(opt => (
                    <option key={opt.key || 'all'} value={opt.key}>{opt.label}</option>
                  ))}
                </select>
                <button disabled={loading} className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 whitespace-nowrap">
                  Apply filters
                </button>
                {hasActiveFilters && (
                  <button type="button" onClick={() => visit({ q: '', activity: '', risk: '', account_status: '', joined: '', guest_stage: '', buyer_type: '', repeat_tier: '', min_spent: '', phone_status: '', abandoned: '', inactive_reason: '' })} className="text-sm text-gray-500 px-2">
                    Reset
                  </button>
                )}
              </form>

              {hasActiveFilters && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {filters.q && (
                    <button
                      type="button"
                      onClick={() => visit({ q: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200"
                    >
                      Search: {filters.q} ×
                    </button>
                  )}
                  {filters.inactive_reason && (
                    <button
                      type="button"
                      onClick={() => visit({ inactive_reason: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-800 hover:bg-amber-100"
                    >
                      Inactive: {inactiveReasonLabel} ×
                    </button>
                  )}
                  {filters.account_status && (
                    <button
                      type="button"
                      onClick={() => visit({ account_status: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs text-orange-800 hover:bg-orange-100"
                    >
                      Account: {accountStatusLabel} ×
                    </button>
                  )}
                  {filters.joined && (
                    <button
                      type="button"
                      onClick={() => visit({ joined: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200"
                    >
                      {joinedLabel} ×
                    </button>
                  )}
                  {filters.guest_stage && (
                    <button
                      type="button"
                      onClick={() => visit({ guest_stage: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-800 hover:bg-blue-100"
                    >
                      Guest: {guestStageLabel} ×
                    </button>
                  )}
                  {filters.buyer_type && (
                    <button
                      type="button"
                      onClick={() => visit({ buyer_type: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs text-indigo-800 hover:bg-indigo-100"
                    >
                      Buyer: {buyerTypeLabel} ×
                    </button>
                  )}
                  {filters.repeat_tier && (
                    <button
                      type="button"
                      onClick={() => visit({ repeat_tier: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs text-indigo-800 hover:bg-indigo-100"
                    >
                      Tier: {repeatTierLabel} ×
                    </button>
                  )}
                  {filters.min_spent && (
                    <button
                      type="button"
                      onClick={() => visit({ min_spent: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-800 hover:bg-emerald-100"
                    >
                      Spend: {minSpentLabel} ×
                    </button>
                  )}
                  {filters.phone_status && (
                    <button
                      type="button"
                      onClick={() => visit({ phone_status: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200"
                    >
                      {phoneStatusLabel} ×
                    </button>
                  )}
                  {filters.abandoned && (
                    <button
                      type="button"
                      onClick={() => visit({ abandoned: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-800 hover:bg-amber-100"
                    >
                      Open abandoned cart ×
                    </button>
                  )}
                  {filters.activity && (
                    <button
                      type="button"
                      onClick={() => visit({ activity: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200"
                    >
                      Activity: {filters.activity} ×
                    </button>
                  )}
                  {filters.risk && (
                    <button
                      type="button"
                      onClick={() => visit({ risk: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-800 hover:bg-amber-100"
                    >
                      Risk: {riskLabel} ×
                    </button>
                  )}
                </div>
              )}

              {canBulkManage && selectedIds.length > 0 && (
                <div role="region" aria-label="Bulk customer actions" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-200 bg-orange-50/70 px-4 py-2.5">
                  <p className="text-xs font-semibold text-slate-800">
                    {selectedIds.length} registered account{selectedIds.length === 1 ? '' : 's'} selected
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && (
                      <>
                        <button type="button" disabled={loading} onClick={() => runBulk('activate')} className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                          Activate selected
                        </button>
                        {!isInactiveSegment && (
                          <button type="button" disabled={loading} onClick={() => runBulk('deactivate')} className="rounded-lg border border-amber-300 bg-white hover:bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 disabled:opacity-50">
                            Deactivate selected
                          </button>
                        )}
                      </>
                    )}
                    {canDelete && (
                      <button type="button" disabled={loading} onClick={() => runBulk('delete')} className="rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 px-3 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-50">
                        Delete selected
                      </button>
                    )}
                    <button type="button" onClick={() => setSelectedIds([])} className="text-xs text-gray-500 px-2">
                      Clear
                    </button>
                  </div>
                </div>
              )}

              <p className="text-[11px] text-gray-400 mt-3">Segment counts follow your applied search, activity, and risk filters. Delivered value excludes open and cancelled orders.</p>
              {approvalRequired && (
                <p className="text-[11px] text-amber-700 mt-1">Account approval is enabled. Inactive accounts may be awaiting approval or have been deactivated.</p>
              )}
            </div>

            {!customers.data?.length ? (
              <div className="py-14 px-4 text-center text-sm text-gray-400">
                No customers match this view. Try another segment or reset the filters.
              </div>
            ) : (
              <>
                <div className="lg:hidden divide-y divide-gray-100">
                  {canBulkManage && selectableAccountIds.length > 0 && (
                    <div className="px-4 py-2.5 bg-gray-50 flex items-center gap-2 text-xs text-gray-600">
                      <input
                        type="checkbox"
                        aria-label="Select all registered accounts"
                        checked={allSelectableChecked}
                        onChange={toggleSelectAll}
                        className="h-4 w-4 accent-orange-500 rounded"
                      />
                      <span>Select all registered accounts on page</span>
                    </div>
                  )}
                  {customers.data.map(customer => (
                    <article key={customer.key} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {canBulkManage && customer.account_id && (
                            <input
                              type="checkbox"
                              aria-label={`Select customer ${customer.customer_name}`}
                              checked={selectedIds.includes(customer.account_id)}
                              onChange={() => toggleSelect(customer.account_id)}
                              className="mt-1 h-4 w-4 accent-orange-500 rounded shrink-0"
                            />
                          )}
                          <CustomerSummaryBlock customer={customer} listUrl={url} />
                        </div>
                        <div className="flex flex-col items-end gap-1.5">
                          <CustomerAccountBadge customer={customer} approvalRequired={approvalRequired} />
                          <CustomerRiskBadges customer={customer} />
                          {canViewAbandonedCarts && Number(customer.abandoned_count || 0) > 0 && (customer.phone_key || customer.customer_phone) && (
                            <a
                              href={`/admin/abandoned-checkouts?q=${encodeURIComponent(customer.phone_key || customer.customer_phone)}`}
                              className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              {customer.abandoned_count} abandoned cart ({crmMoney(customer.abandoned_value)})
                            </a>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
                        <div>
                          <p className="text-gray-400">Order history</p>
                          <p className="font-semibold text-gray-800 mt-0.5">{customer.orders_count} orders</p>
                          <p className="text-gray-500 mt-0.5">{customer.delivered_count} delivered · {customer.cancelled_count} cancelled</p>
                          {customer.open_count > 0 && (
                            <p className="text-blue-600 mt-0.5">{customer.open_count} open · {crmMoney(customer.open_value)}</p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="text-gray-400">Delivered value</p>
                          <p className="font-semibold text-gray-800 mt-0.5 tabular-nums">{crmMoney(customer.total_spent)}</p>
                          {Number(customer.delivered_count || 0) > 0 && customer.avg_order_value != null && (
                            <p className="text-[10px] text-gray-500 mt-0.5">Avg {crmMoney(customer.avg_order_value)}/order</p>
                          )}
                          <p className="text-gray-500 mt-0.5">{customer.last_order_at_formatted || 'No orders yet'}</p>
                          {customer.first_order_at_formatted && customer.first_order_at_formatted !== customer.last_order_at_formatted && (
                            <p className="text-[10px] text-gray-400 mt-0.5">Since {customer.first_order_at_formatted}</p>
                          )}
                          {customer.registered_at_formatted && (
                            <p className="text-[10px] text-gray-400 mt-0.5">Joined {customer.registered_at_formatted}</p>
                          )}
                        </div>
                      </div>
                      <CustomerRowActions
                        customer={customer}
                        listUrl={url}
                        canEdit={canEdit}
                        canAddOrder={canAddOrder}
                        canBlockPhone={canBlockPhone}
                        canUnblockPhone={canUnblockPhone}
                        onToggleAccount={setAccountDialog}
                        compact
                      />
                    </article>
                  ))}
                </div>

                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-sm min-w-[850px]">
                    <thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-400">
                      <tr>
                        {canBulkManage && selectableAccountIds.length > 0 && (
                          <th className="w-10 px-4 py-3 text-left">
                            <input
                              type="checkbox"
                              aria-label="Select all registered accounts on page"
                              checked={allSelectableChecked}
                              onChange={toggleSelectAll}
                              className="h-4 w-4 accent-orange-500 rounded"
                            />
                          </th>
                        )}
                        {['Customer', 'Order history', 'Delivered value', 'Last order', 'Account & risk', 'Actions'].map(label => (
                          <th key={label} className={`px-4 py-3 font-semibold ${label === 'Actions' ? 'text-right' : 'text-left'}`}>{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {customers.data.map(customer => (
                        <tr key={customer.key} className="hover:bg-gray-50/50">
                          {canBulkManage && selectableAccountIds.length > 0 && (
                            <td className="px-4 py-4 align-top">
                              {customer.account_id ? (
                                <input
                                  type="checkbox"
                                  aria-label={`Select customer ${customer.customer_name}`}
                                  checked={selectedIds.includes(customer.account_id)}
                                  onChange={() => toggleSelect(customer.account_id)}
                                  className="mt-1 h-4 w-4 accent-orange-500 rounded"
                                />
                              ) : null}
                            </td>
                          )}
                          <td className="px-4 py-4">
                            <CustomerSummaryBlock customer={customer} listUrl={url} />
                          </td>
                          <td className="px-4 py-4 align-top">
                            <p className="font-semibold text-gray-800">{customer.orders_count} orders</p>
                            <p className="text-xs text-gray-400 mt-1">{customer.delivered_count} delivered · {customer.cancelled_count} cancelled</p>
                            {customer.open_count > 0 && (
                              <p className="text-xs text-blue-600 mt-1">{customer.open_count} open · {crmMoney(customer.open_value)}</p>
                            )}
                          </td>
                          <td className="px-4 py-4 align-top">
                            <p className="font-semibold text-gray-800 tabular-nums">{crmMoney(customer.total_spent)}</p>
                            {Number(customer.delivered_count || 0) > 0 && customer.avg_order_value != null && (
                              <p className="text-[11px] text-gray-500 mt-1 tabular-nums">Avg {crmMoney(customer.avg_order_value)}/order</p>
                            )}
                          </td>
                          <td className="px-4 py-4 align-top text-xs text-gray-500">
                            <p>{customer.last_order_at_formatted || 'No orders yet'}</p>
                            {customer.first_order_at_formatted && customer.first_order_at_formatted !== customer.last_order_at_formatted && (
                              <p className="text-[10px] text-gray-400 mt-1">Since {customer.first_order_at_formatted}</p>
                            )}
                            {customer.registered_at_formatted && (
                              <p className="text-[10px] text-gray-400 mt-1">Joined {customer.registered_at_formatted}</p>
                            )}
                          </td>
                          <td className="px-4 py-4 align-top space-y-1.5">
                            <CustomerAccountBadge customer={customer} approvalRequired={approvalRequired} />
                            <CustomerRiskBadges customer={customer} />
                            {canViewAbandonedCarts && Number(customer.abandoned_count || 0) > 0 && (customer.phone_key || customer.customer_phone) && (
                              <div>
                                <a
                                  href={`/admin/abandoned-checkouts?q=${encodeURIComponent(customer.phone_key || customer.customer_phone)}`}
                                  className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                                >
                                  {customer.abandoned_count} abandoned cart ({crmMoney(customer.abandoned_value)})
                                </a>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-4 align-top text-right">
                            <CustomerRowActions
                              customer={customer}
                              listUrl={url}
                              canEdit={canEdit}
                              canAddOrder={canAddOrder}
                              canBlockPhone={canBlockPhone}
                              canUnblockPhone={canUnblockPhone}
                              onToggleAccount={setAccountDialog}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <CrmPagination
              pagination={customers}
              label="Customer pagination"
              onVisit={pageUrl => router.get(pageUrl, {}, { preserveState: true, preserveScroll: true })}
            />
          </section>
          {accountDialog && <CustomerAccountDialog customer={accountDialog} onClose={() => setAccountDialog(null)} />}
        </div>
      </AdminLayout>
    </>
  );
}
