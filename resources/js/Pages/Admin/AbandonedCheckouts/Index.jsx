import AdminLayout from '@/Layouts/AdminLayout';
import { whatsappNumber } from '@/lib/utils';
import { Head, router, usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';

const phoneStatusLabels = {
  callable: 'Callable BD mobile',
  invalid: 'Invalid phone',
  missing_phone: 'Missing phone',
};

const sortLabels = {
  newest: 'Newest active',
  oldest: 'Oldest active',
  value_desc: 'Value: high to low',
  value_asc: 'Value: low to high',
};

function CartItemsPreview({ items }) {
  const [expanded, setExpanded] = useState(false);
  if (!Array.isArray(items) || items.length === 0) {
    return <span className="text-xs text-gray-400">No items captured</span>;
  }
  const visible = expanded ? items : items.slice(0, 3);
  const remaining = items.length - visible.length;

  return (
    <div className="space-y-0.5 text-xs text-gray-600">
      {visible.map((cartItem, idx) => (
        <div key={idx} className="truncate" title={cartItem.name}>
          <span className="font-semibold text-gray-800">{cartItem.qty || cartItem.quantity || 1}×</span> {cartItem.name || 'Item'}
          {cartItem.variant ? <span className="text-gray-400">{` (${cartItem.variant})`}</span> : null}
        </div>
      ))}
      {remaining > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="text-[11px] font-semibold text-orange-600 hover:underline cursor-pointer"
        >
          {`+${remaining} more item(s)`}
        </button>
      )}
    </div>
  );
}

function CheckoutActionButtons({
  item,
  appName,
  canCreateOrder,
  canEdit,
  canDelete,
  onCreateOrder,
  onMarkRecovered,
  onDelete,
  compact = false,
}) {
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? '' : 'justify-end'}`}>
      {canCreateOrder && !item.is_recovered && (
        <button
          type="button"
          onClick={() => onCreateOrder(item)}
          disabled={!item.phone_is_valid}
          className={`inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-white text-xs font-bold transition-all ${
            item.phone_is_valid ? 'bg-orange-500 hover:bg-orange-600 shadow-xs shadow-orange-200 cursor-pointer' : 'cursor-not-allowed bg-gray-300'
          }`}
          title={item.phone_is_valid ? '1-Click Create Order & Mark Recovered' : 'A valid Bangladesh mobile number is required'}
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          <span>Create Order</span>
        </button>
      )}

      {item.phone_is_valid && (
        <a
          href={`https://wa.me/${whatsappNumber(item.customer_phone)}?text=${encodeURIComponent(`Hello ${item.customer_name || 'there'},\n\nWe noticed you left some items in your cart at ${appName}. Do you need any help completing your order?`)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center justify-center p-2 rounded-xl bg-green-50 text-green-600 hover:bg-green-100 transition-colors"
          title="WhatsApp Recovery Message"
        >
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 00-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
          </svg>
        </a>
      )}

      {canEdit && !item.is_recovered && (
        <button
          type="button"
          onClick={() => onMarkRecovered(item.id)}
          className="inline-flex items-center justify-center p-2 rounded-xl bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors cursor-pointer"
          title="Mark as Recovered"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
          </svg>
        </button>
      )}

      {canDelete && (
        <button
          type="button"
          onClick={() => onDelete(item.id)}
          className="inline-flex items-center justify-center p-2 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 transition-colors cursor-pointer"
          title="Delete Record"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        </button>
      )}
    </div>
  );
}

export default function AbandonedCheckoutsIndex({
  checkouts,
  stats = {},
  filter = 'all',
  q = '',
  phoneStatus: phoneStatusProp = '',
  dateFilter: dateFilterProp = 'all',
  fromDate: fromDateProp = '',
  toDate: toDateProp = '',
  sort = 'newest',
  per_page = 15,
  canEdit: canEditProp,
  canExecute: canExecuteProp,
  canDelete: canDeleteProp,
  canAddOrder: canAddOrderProp,
}) {
  const { props } = usePage();
  const { app, flash = {}, errors = {}, auth = {} } = props;
  const appName = app?.name || 'our store';
  const user = auth?.user;
  const isAdminFallback = Boolean(user?.is_super_admin || user?.role === 'admin');
  const hasPerm = perm => Boolean(isAdminFallback || (user?.permissions || []).includes(perm));

  const canEdit = canEditProp ?? (user ? hasPerm('abandoned_carts.edit') : true);
  const canExecute = canExecuteProp ?? (user ? hasPerm('abandoned_carts.execute') : true);
  const canDelete = canDeleteProp ?? (user ? hasPerm('abandoned_carts.delete') : true);
  const canAddOrder = canAddOrderProp ?? (user ? hasPerm('orders.add') : true);
  const canCreateOrder = Boolean(canExecute && canAddOrder);
  const showCheckboxes = Boolean(canEdit || canDelete);

  const [notes, setNotes] = useState({});
  const [search, setSearch] = useState(q || '');
  const [selectedPhoneStatus, setSelectedPhoneStatus] = useState(phoneStatusProp || '');
  const [selectedDateFilter, setSelectedDateFilter] = useState(dateFilterProp || 'all');
  const [customFromDate, setCustomFromDate] = useState(fromDateProp || '');
  const [customToDate, setCustomToDate] = useState(toDateProp || '');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');
  const [loading, setLoading] = useState(false);

  const resultIds = (checkouts.data || []).map(item => item.id).join(',');

  useEffect(() => {
    setSearch(q || '');
    setSelectedPhoneStatus(phoneStatusProp || '');
    setSelectedDateFilter(dateFilterProp || 'all');
    setCustomFromDate(fromDateProp || '');
    setCustomToDate(toDateProp || '');
  }, [q, phoneStatusProp, dateFilterProp, fromDateProp, toDateProp]);

  useEffect(() => {
    setSelected([]);
    setBulkAction('');
  }, [filter, q, phoneStatusProp, dateFilterProp, fromDateProp, toDateProp, sort, per_page, checkouts.current_page, resultIds]);

  const applyFilter = (overrides = {}) => {
    setSelected([]);
    setBulkAction('');
    const nextFilter = Object.hasOwn(overrides, 'filter') ? overrides.filter : filter;
    const nextQ = Object.hasOwn(overrides, 'q') ? overrides.q : search;
    const nextPhone = Object.hasOwn(overrides, 'phone_status') ? overrides.phone_status : selectedPhoneStatus;
    const nextDate = Object.hasOwn(overrides, 'date_filter') ? overrides.date_filter : selectedDateFilter;
    const nextFrom = Object.hasOwn(overrides, 'from_date') ? overrides.from_date : (nextDate === 'custom' ? customFromDate : '');
    const nextTo = Object.hasOwn(overrides, 'to_date') ? overrides.to_date : (nextDate === 'custom' ? customToDate : '');
    const nextSort = Object.hasOwn(overrides, 'sort') ? overrides.sort : sort;
    const nextPerPage = Object.hasOwn(overrides, 'per_page') ? overrides.per_page : per_page;

    const params = {
      ...(nextFilter && nextFilter !== 'all' ? { filter: nextFilter } : {}),
      ...(nextQ ? { q: nextQ } : {}),
      ...(nextPhone ? { phone_status: nextPhone } : {}),
      ...(nextDate && nextDate !== 'all' ? { date_filter: nextDate } : {}),
      ...(nextDate === 'custom' && nextFrom ? { from_date: nextFrom } : {}),
      ...(nextDate === 'custom' && nextTo ? { to_date: nextTo } : {}),
      ...(nextSort && nextSort !== 'newest' ? { sort: nextSort } : {}),
      ...(Number(nextPerPage) !== 15 ? { per_page: nextPerPage } : {}),
    };

    router.get('/admin/abandoned-checkouts', params, {
      preserveState: true,
      preserveScroll: true,
      onStart: () => setLoading(true),
      onFinish: () => setLoading(false),
    });
  };

  const handleClear = () => {
    setSearch('');
    setSelectedPhoneStatus('');
    setSelectedDateFilter('all');
    setCustomFromDate('');
    setCustomToDate('');
    applyFilter({ q: '', phone_status: '', date_filter: 'all', from_date: '', to_date: '', sort: 'newest' });
  };

  const handleNoteChange = (id, value) => {
    setNotes(prev => ({ ...prev, [id]: value }));
  };

  const saveNote = id => {
    if (!canEdit) return;
    router.patch(`/admin/abandoned-checkouts/${id}/note`, { admin_note: notes[id] ?? '' }, { preserveScroll: true });
  };

  const handleCreateOrder = item => {
    if (!canCreateOrder) return;
    window.showConfirm(
      `Confirm & create order for "${item.customer_name || 'Customer'}"? This will automatically create an active order in the Orders list and mark this abandoned cart as recovered.`,
      () => {
        router.post(`/admin/abandoned-checkouts/${item.id}/create-order`);
      }
    );
  };

  const handleMarkRecovered = id => {
    if (!canEdit) return;
    window.showConfirm('Mark this cart as recovered without creating order?', () => {
      router.patch(`/admin/abandoned-checkouts/${id}/recover`, {}, { preserveScroll: true });
    });
  };

  const handleDelete = id => {
    if (!canDelete) return;
    window.showConfirm('Delete this abandoned cart record forever?', () => {
      router.delete(`/admin/abandoned-checkouts/${id}`, { preserveScroll: true });
    });
  };

  const toggleSelect = id => setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const toggleAll = e => setSelected(e.target.checked ? (checkouts.data || []).map(item => item.id) : []);

  const handleBulkApply = () => {
    if (!bulkAction || selected.length === 0) return;
    if (bulkAction === 'recover' && canEdit) {
      window.showConfirm(`Mark ${selected.length} cart(s) as recovered?`, () => {
        router.post('/admin/abandoned-checkouts/bulk-recover', { ids: selected }, {
          preserveScroll: true,
          onSuccess: () => { setSelected([]); setBulkAction(''); },
        });
      });
    } else if (bulkAction === 'delete' && canDelete) {
      window.showConfirm(`Delete ${selected.length} abandoned cart record(s) permanently?`, () => {
        router.post('/admin/abandoned-checkouts/bulk-delete', { ids: selected }, {
          preserveScroll: true,
          onSuccess: () => { setSelected([]); setBulkAction(''); },
        });
      });
    }
  };

  const exportParams = Object.entries({
    filter: filter !== 'all' ? filter : '',
    q: search,
    phone_status: selectedPhoneStatus,
    date_filter: selectedDateFilter !== 'all' ? selectedDateFilter : '',
    from_date: selectedDateFilter === 'custom' ? customFromDate : '',
    to_date: selectedDateFilter === 'custom' ? customToDate : '',
    sort,
  })
    .filter(([, value]) => value !== '' && value != null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  const exportHref = `/admin/abandoned-checkouts/export${exportParams ? `?${exportParams}` : ''}`;

  const activeFilterCount = [
    selectedPhoneStatus,
    selectedDateFilter && selectedDateFilter !== 'all' ? selectedDateFilter : '',
  ].filter(Boolean).length;

  const chips = [
    search ? { key: 'q', label: `Search: "${search}"`, clear: () => { setSearch(''); applyFilter({ q: '' }); } } : null,
    selectedPhoneStatus
      ? { key: 'phone_status', label: `Phone: ${phoneStatusLabels[selectedPhoneStatus] || selectedPhoneStatus}`, clear: () => { setSelectedPhoneStatus(''); applyFilter({ phone_status: '' }); } }
      : null,
    selectedDateFilter && selectedDateFilter !== 'all'
      ? {
          key: 'date',
          label: selectedDateFilter === 'custom' ? `Dates: ${customFromDate || '…'} → ${customToDate || '…'}` : `Date: ${selectedDateFilter}`,
          clear: () => { setSelectedDateFilter('all'); setCustomFromDate(''); setCustomToDate(''); applyFilter({ date_filter: 'all', from_date: '', to_date: '' }); },
        }
      : null,
    sort && sort !== 'newest'
      ? { key: 'sort', label: `Sort: ${sortLabels[sort] || sort}`, clear: () => applyFilter({ sort: 'newest' }) }
      : null,
  ].filter(Boolean);

  const errorMessages = Object.values(errors).filter(Boolean);

  return (
    <AdminLayout title="Abandoned Checkouts">
      <Head title="Abandoned Checkouts" />

      <div className="space-y-5 max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">Abandoned Checkouts</h1>
            <p className="text-xs sm:text-sm text-gray-500 mt-1">Customers who filled their details but haven&rsquo;t completed an order yet.</p>
          </div>
          {canExecute && (
            <a
              href={exportHref}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 shadow-xs self-start sm:self-auto"
            >
              Export CSV
            </a>
          )}
        </div>

        {flash?.status && (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs sm:text-sm font-semibold text-emerald-900">
            {flash.status}
          </div>
        )}

        {errorMessages.length > 0 && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-semibold text-rose-800 space-y-1">
            {errorMessages.map((msg, idx) => <p key={idx}>{msg}</p>)}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => applyFilter({ filter: filter === 'active' ? 'all' : 'active' })}
            className={`bg-white p-4 rounded-2xl border text-left transition cursor-pointer ${
              filter === 'active' ? 'border-orange-400 bg-orange-50 ring-1 ring-orange-200' : 'border-gray-100 hover:border-orange-200'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Active Abandoned</p>
            <p className="mt-1 text-xl font-black text-gray-900">{Number(stats.total_abandoned || 0).toLocaleString()}</p>
            <p className="mt-0.5 text-[11px] text-gray-500">৳{Number(stats.total_abandoned_amount || 0).toLocaleString()} lost value</p>
          </button>
          <button
            type="button"
            onClick={() => applyFilter({ filter: 'active', sort: 'value_desc' })}
            className="bg-white p-4 rounded-2xl border border-gray-100 hover:border-orange-200 text-left transition cursor-pointer"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Lost Value</p>
            <p className="mt-1 text-xl font-black text-orange-600">৳{Number(stats.total_abandoned_amount || 0).toLocaleString()}</p>
            <p className="mt-0.5 text-[11px] text-gray-500">Highest carts first →</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedPhoneStatus('callable');
              applyFilter({ filter: 'active', phone_status: 'callable' });
            }}
            className={`bg-white p-4 rounded-2xl border text-left transition cursor-pointer ${
              selectedPhoneStatus === 'callable' ? 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200' : 'border-gray-100 hover:border-indigo-200'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Callable Leads</p>
            <p className="mt-1 text-xl font-black text-indigo-700">{Number(stats.callable_active || 0).toLocaleString()}</p>
            <p className="mt-0.5 text-[11px] text-gray-500">Valid BD mobile active</p>
          </button>
          <button
            type="button"
            onClick={() => applyFilter({ filter: filter === 'recovered' ? 'all' : 'recovered' })}
            className={`bg-white p-4 rounded-2xl border text-left transition cursor-pointer ${
              filter === 'recovered' ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200' : 'border-gray-100 hover:border-emerald-200'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Recovered</p>
            <p className="mt-1 text-xl font-black text-emerald-700">{Number(stats.total_recovered || 0).toLocaleString()}</p>
            <p className="mt-0.5 text-[11px] text-gray-500">৳{Number(stats.total_recovered_amount || 0).toLocaleString()} recovered</p>
          </button>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => applyFilter({ filter: 'all' })} disabled={loading} className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${filter === 'all' ? 'bg-gray-900 text-white' : 'bg-gray-50 border border-gray-200 text-gray-600 hover:bg-gray-100'}`}>All carts</button>
              <button type="button" onClick={() => applyFilter({ filter: 'active' })} disabled={loading} className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${filter === 'active' ? 'bg-orange-500 text-white' : 'bg-gray-50 border border-gray-200 text-gray-600 hover:bg-gray-100'}`}>Active carts ({Number(stats.total_abandoned || 0).toLocaleString()})</button>
              <button type="button" onClick={() => applyFilter({ filter: 'recovered' })} disabled={loading} className={`px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer ${filter === 'recovered' ? 'bg-emerald-600 text-white' : 'bg-gray-50 border border-gray-200 text-gray-600 hover:bg-gray-100'}`}>Recovered ({Number(stats.total_recovered || 0).toLocaleString()})</button>
            </div>
            <div className="flex items-center gap-2">
              {showCheckboxes && checkouts.data?.length > 0 && (
                <label className="lg:hidden inline-flex items-center gap-1.5 text-xs text-gray-600">
                  <input type="checkbox" aria-label="Select carts on mobile page" onChange={toggleAll} checked={selected.length === checkouts.data?.length && checkouts.data?.length > 0} className="h-4 w-4 accent-orange-500 rounded" />
                  Select page
                </label>
              )}
              <select aria-label="Sort abandoned checkouts" value={sort} onChange={e => applyFilter({ sort: e.target.value })} disabled={loading} className="rounded-xl border border-gray-200 px-2.5 py-1.5 text-xs bg-white">
                <option value="newest">Newest active</option>
                <option value="oldest">Oldest active</option>
                <option value="value_desc">Value: high to low</option>
                <option value="value_asc">Value: low to high</option>
              </select>
              <select aria-label="Rows per page" value={per_page} onChange={e => applyFilter({ per_page: e.target.value })} disabled={loading} className="rounded-xl border border-gray-200 px-2.5 py-1.5 text-xs bg-white">
                {[15, 25, 50, 100].map(value => <option key={value} value={value}>{value} rows</option>)}
              </select>
            </div>
          </div>

          <form onSubmit={e => { e.preventDefault(); applyFilter(); }} className="p-3.5 sm:p-4 border-b border-gray-50 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <svg className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <input
                  type="text"
                  aria-label="Search abandoned checkouts"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Customer name, phone, email, address, item, admin note…"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-300"
                />
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setFiltersOpen(open => !open)} className="px-3 py-2 border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 rounded-xl text-xs font-semibold sm:hidden">
                  {`Filters${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}`}
                </button>
                <button type="submit" disabled={loading} className="flex-1 sm:flex-none px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer">
                  Search
                </button>
                {(search || activeFilterCount > 0 || sort !== 'newest') && (
                  <button type="button" onClick={handleClear} className="px-3 py-2 border border-gray-200 text-gray-500 hover:text-gray-700 rounded-xl text-xs font-medium cursor-pointer">
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className={`${filtersOpen ? 'grid' : 'hidden sm:grid'} grid-cols-1 sm:grid-cols-2 gap-2.5`}>
              <select
                aria-label="Phone readiness"
                value={selectedPhoneStatus}
                onChange={e => { setSelectedPhoneStatus(e.target.value); applyFilter({ phone_status: e.target.value }); }}
                className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
              >
                <option value="">All Contacts</option>
                <option value="callable">Callable BD mobile</option>
                <option value="invalid">Invalid phone number</option>
                <option value="missing_phone">Missing phone (email only)</option>
              </select>

              <select
                aria-label="Abandoned date range"
                value={selectedDateFilter}
                onChange={e => {
                  const val = e.target.value;
                  setSelectedDateFilter(val);
                  if (val !== 'custom') applyFilter({ date_filter: val, from_date: '', to_date: '' });
                }}
                className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="7days">Last 7 Days</option>
                <option value="30days">Last 30 Days</option>
                <option value="custom">Custom Range…</option>
              </select>
            </div>

            {selectedDateFilter === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs">
                <input type="date" aria-label="From date" value={customFromDate} onChange={e => setCustomFromDate(e.target.value)} className="bg-transparent border-0 p-0.5 text-xs text-gray-700 focus:outline-none" />
                <span className="text-gray-400">to</span>
                <input type="date" aria-label="To date" value={customToDate} onChange={e => setCustomToDate(e.target.value)} className="bg-transparent border-0 p-0.5 text-xs text-gray-700 focus:outline-none" />
                <button type="button" onClick={() => applyFilter({ date_filter: 'custom', from_date: customFromDate, to_date: customToDate })} className="ml-auto px-3 py-1 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-xs font-semibold cursor-pointer">
                  Apply
                </button>
              </div>
            )}

            {chips.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {chips.map(chip => (
                  <button key={chip.key} type="button" onClick={chip.clear} className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 cursor-pointer">
                    <span>{chip.label}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
          </form>

          {showCheckboxes && selected.length > 0 && (
            <div className="px-4 py-3 border-b border-gray-100 bg-orange-50 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-sm font-semibold text-orange-700">{`${selected.length} selected`}</span>
                <select aria-label="Bulk abandoned cart action" value={bulkAction} onChange={e => setBulkAction(e.target.value)} className="border border-orange-200 rounded-xl px-3 py-1.5 text-xs bg-white font-medium">
                  <option value="">Choose action…</option>
                  {canEdit && <option value="recover">✓ Mark as Recovered</option>}
                  {canDelete && <option value="delete">🗑 Delete Selected</option>}
                </select>
                <button type="button" onClick={handleBulkApply} disabled={!bulkAction} className="px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer">
                  Apply
                </button>
              </div>
              <button type="button" onClick={() => setSelected([])} className="text-xs text-gray-500 hover:text-gray-700 cursor-pointer">
                Clear selection
              </button>
            </div>
          )}

          {/* Mobile & Tablet Cards (<lg) */}
          <div className="lg:hidden divide-y divide-gray-100">
            {checkouts.data?.length === 0 ? (
              <div className="p-8 text-center text-gray-400 text-xs">No abandoned checkouts found.</div>
            ) : checkouts.data?.map(item => (
              <div key={item.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {showCheckboxes && (
                      <input type="checkbox" aria-label={`Select abandoned cart ${item.id}`} checked={selected.includes(item.id)} onChange={() => toggleSelect(item.id)} className="h-4 w-4 accent-orange-500 rounded shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 text-sm truncate">{item.customer_name || 'N/A'}</p>
                      <p className="text-[11px] text-gray-400">{item.last_active_formatted || new Date(item.last_active_at || item.created_at).toLocaleString()}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 justify-end">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${item.is_recovered ? 'bg-green-50 text-green-700' : 'bg-orange-50 text-orange-700'}`}>
                      {item.is_recovered ? 'Recovered' : 'Active'}
                    </span>
                    {item.has_recent_order && (
                      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                        Recent order exists
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-gray-50/80 border border-gray-100 p-2.5 space-y-1 text-xs">
                  {item.customer_phone ? (
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <a href={`tel:${item.customer_phone}`} className={`font-mono font-bold hover:text-orange-600 ${item.phone_is_valid ? 'text-gray-900' : 'text-red-600'}`}>
                        {item.customer_phone}
                      </a>
                      {!item.phone_is_valid && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">Invalid BD mobile</span>}
                    </div>
                  ) : (
                    <span className="text-[11px] text-amber-700 font-medium">Email only (no phone)</span>
                  )}
                  {item.customer_email && <p className="text-gray-500 truncate">{item.customer_email}</p>}
                  {item.shipping_address && <p className="text-gray-600 truncate" title={item.shipping_address}>{item.shipping_address}</p>}
                </div>

                <div className="flex items-baseline justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <CartItemsPreview items={item.cart_items} />
                  </div>
                  <p className="text-base font-black text-gray-900 shrink-0">{`৳${Number(item.cart_total || 0).toLocaleString()}`}</p>
                </div>

                {(canEdit || item.admin_note) && (
                  <div className="space-y-1.5">
                    {canEdit ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          aria-label={`Admin note for cart ${item.id}`}
                          placeholder="Add admin note…"
                          value={notes[item.id] !== undefined ? notes[item.id] : (item.admin_note || '')}
                          onChange={e => handleNoteChange(item.id, e.target.value)}
                          className="flex-1 text-xs border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-orange-500"
                        />
                        <button type="button" onClick={() => saveNote(item.id)} className="px-3 py-1.5 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg cursor-pointer">
                          Save Note
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-lg px-2.5 py-1.5">{item.admin_note}</p>
                    )}
                  </div>
                )}

                <div className="pt-2 border-t border-gray-100">
                  <CheckoutActionButtons
                    item={item}
                    appName={appName}
                    canCreateOrder={canCreateOrder}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    onCreateOrder={handleCreateOrder}
                    onMarkRecovered={handleMarkRecovered}
                    onDelete={handleDelete}
                    compact
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (hidden lg:block) */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50/60 border-b border-gray-100">
                  {showCheckboxes && (
                    <th className="p-3 w-10">
                      <input type="checkbox" aria-label="Select carts on this page" onChange={toggleAll} checked={selected.length === checkouts.data?.length && checkouts.data?.length > 0} className="h-4 w-4 accent-orange-500 rounded cursor-pointer" />
                    </th>
                  )}
                  <th className="p-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Customer</th>
                  <th className="p-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Contact</th>
                  <th className="p-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Address</th>
                  <th className="p-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Cart Details</th>
                  <th className="p-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Status</th>
                  <th className="p-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Last Active &amp; Note</th>
                  <th className="p-3 text-xs font-semibold text-gray-500 uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {checkouts.data?.length === 0 ? (
                  <tr>
                    <td colSpan={showCheckboxes ? 8 : 7} className="p-10 text-center text-gray-400 text-xs">
                      No abandoned checkouts found.
                    </td>
                  </tr>
                ) : checkouts.data?.map(item => (
                  <tr key={item.id} className="hover:bg-gray-50/50 transition-colors">
                    {showCheckboxes && (
                      <td className="p-3 align-top">
                        <input type="checkbox" aria-label={`Select abandoned cart ${item.id}`} checked={selected.includes(item.id)} onChange={() => toggleSelect(item.id)} className="h-4 w-4 accent-orange-500 rounded cursor-pointer" />
                      </td>
                    )}
                    <td className="p-3 align-top">
                      <span className="font-bold text-gray-900 text-sm">{item.customer_name || 'N/A'}</span>
                      <div className="text-xs text-gray-500 mt-1">
                        {item.cart_items?.length > 0 ? `${item.cart_items.length} item(s)` : 'No items'}
                      </div>
                    </td>
                    <td className="p-3 align-top">
                      {item.customer_phone ? (
                        <>
                          <a href={`tel:${item.customer_phone}`} className={`text-sm font-mono font-semibold hover:text-orange-600 block mb-0.5 ${item.phone_is_valid ? 'text-gray-900' : 'text-red-600'}`}>
                            {item.customer_phone}
                          </a>
                          {!item.phone_is_valid && (
                            <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">Invalid BD mobile</span>
                          )}
                        </>
                      ) : (
                        <span className="text-xs text-amber-700">No phone</span>
                      )}
                      {item.customer_email && <div className="text-xs text-gray-500">{item.customer_email}</div>}
                    </td>
                    <td className="p-3 align-top max-w-[190px]">
                      <div className="truncate text-xs text-gray-600" title={item.shipping_address}>
                        {item.shipping_address || '—'}
                      </div>
                    </td>
                    <td className="p-3 align-top max-w-[230px]">
                      <div className="font-bold text-gray-900 text-sm mb-1">{`৳${Number(item.cart_total || 0).toLocaleString()}`}</div>
                      <CartItemsPreview items={item.cart_items} />
                    </td>
                    <td className="p-3 align-top">
                      <div className="flex flex-col gap-1 items-start">
                        <span className={`inline-flex whitespace-nowrap px-2 py-0.5 rounded-full text-xs font-semibold ${item.is_recovered ? 'bg-green-50 text-green-700' : 'bg-orange-50 text-orange-700'}`}>
                          {item.is_recovered ? 'Recovered' : 'Active'}
                        </span>
                        {item.has_recent_order && (
                          <span className="inline-flex whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                            Recent order exists
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 align-top">
                      <span className="text-xs text-gray-500 block mb-1.5 font-medium">
                        {item.last_active_formatted || new Date(item.last_active_at || item.created_at).toLocaleString()}
                      </span>
                      {canEdit ? (
                        <div className="flex w-full max-w-[190px] flex-col gap-1.5">
                          <textarea
                            aria-label={`Admin note for cart ${item.id}`}
                            className="w-full text-xs border border-gray-200 rounded-lg p-2 focus:ring-1 focus:ring-orange-500 outline-none resize-none"
                            rows="2"
                            placeholder="Add admin note..."
                            value={notes[item.id] !== undefined ? notes[item.id] : (item.admin_note || '')}
                            onChange={e => handleNoteChange(item.id, e.target.value)}
                          />
                          <button type="button" onClick={() => saveNote(item.id)} className="text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 py-1 rounded-lg transition-colors cursor-pointer">
                            Save Note
                          </button>
                        </div>
                      ) : item.admin_note ? (
                        <div className="max-w-[190px] rounded-lg bg-amber-50 border border-amber-100 p-2 text-xs text-amber-800">
                          {item.admin_note}
                        </div>
                      ) : null}
                    </td>
                    <td className="p-3 text-right align-top">
                      <CheckoutActionButtons
                        item={item}
                        appName={appName}
                        canCreateOrder={canCreateOrder}
                        canEdit={canEdit}
                        canDelete={canDelete}
                        onCreateOrder={handleCreateOrder}
                        onMarkRecovered={handleMarkRecovered}
                        onDelete={handleDelete}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="p-4 border-t border-gray-100 flex flex-wrap gap-3 items-center justify-between">
            <p className="text-xs text-gray-400">
              {checkouts.from ? `${checkouts.from}–${checkouts.to} of ${Number(checkouts.total || 0).toLocaleString()} carts` : '0 results'}
            </p>
            {checkouts.links && checkouts.links.length > 3 && (
              <nav aria-label="Abandoned checkouts pagination" className="flex flex-wrap gap-1.5">
                {checkouts.links.map((link, i) => (
                  link.url ? (
                    <button
                      key={i}
                      type="button"
                      onClick={() => router.get(link.url, {}, { preserveState: true, preserveScroll: true })}
                      className={`min-w-[36px] h-9 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${link.active ? 'bg-orange-500 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                      dangerouslySetInnerHTML={{ __html: link.label }}
                    />
                  ) : (
                    <span
                      key={i}
                      className="min-w-[36px] h-9 px-3 flex items-center justify-center rounded-xl text-xs text-gray-300"
                      dangerouslySetInnerHTML={{ __html: link.label }}
                    />
                  )
                ))}
              </nav>
            )}
          </footer>
        </div>
      </div>
    </AdminLayout>
  );
}
