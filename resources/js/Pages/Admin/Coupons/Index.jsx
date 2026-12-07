import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

function confirmAction(message, callback) {
  if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
    window.showConfirm(message, callback);
    return;
  }
  callback();
}

const STATUS_BADGE = {
  live:      { label: 'Live',      tone: 'bg-green-100 text-green-700 hover:bg-green-200' },
  scheduled: { label: 'Scheduled', tone: 'bg-sky-100 text-sky-700 hover:bg-sky-200' },
  expired:   { label: 'Expired',   tone: 'bg-amber-100 text-amber-800 hover:bg-amber-200' },
  exhausted: { label: 'Exhausted', tone: 'bg-red-100 text-red-700 hover:bg-red-200' },
  inactive:  { label: 'Inactive',  tone: 'bg-gray-100 text-gray-600 hover:bg-gray-200' },
};

function resolveEffectiveStatus(coupon) {
  if (coupon.effective_status && STATUS_BADGE[coupon.effective_status]) {
    return coupon.effective_status;
  }
  return coupon.is_active ? 'live' : 'inactive';
}

export default function CouponsIndex({
  coupons,
  summary = {},
  q = '',
  filters = {},
  canAdd = false,
  canEdit = false,
  canDelete = false,
  canViewOrders = false,
}) {
  const initialQ = filters.q ?? q ?? '';
  const initialState = filters.state ?? 'all';
  const initialType = filters.type ?? 'all';
  const initialSort = filters.sort ?? 'newest';
  const initialPerPage = Number(filters.per_page ?? 15);

  const [search, setSearch] = useState(initialQ);
  const [stateFilter, setStateFilter] = useState(initialState);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [sortFilter, setSortFilter] = useState(initialSort);
  const [perPage, setPerPage] = useState(initialPerPage);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');

  const rows = coupons?.data || [];
  const hasSelectionPerm = canEdit || canDelete;

  useEffect(() => {
    setSearch(filters.q ?? q ?? '');
    setStateFilter(filters.state ?? 'all');
    setTypeFilter(filters.type ?? 'all');
    setSortFilter(filters.sort ?? 'newest');
    setPerPage(Number(filters.per_page ?? 15));
    setSelected([]);
    setBulkAction('');
  }, [q, filters.q, filters.state, filters.type, filters.sort, filters.per_page, rows]);

  const visitWithParams = (overrides = {}) => {
    const next = {
      q: overrides.q !== undefined ? overrides.q : search,
      state: overrides.state !== undefined ? overrides.state : stateFilter,
      type: overrides.type !== undefined ? overrides.type : typeFilter,
      sort: overrides.sort !== undefined ? overrides.sort : sortFilter,
      per_page: overrides.per_page !== undefined ? overrides.per_page : perPage,
    };

    const query = {};
    if (String(next.q).trim() !== '') query.q = String(next.q).trim();
    if (next.state && next.state !== 'all') query.state = next.state;
    if (next.type && next.type !== 'all') query.type = next.type;
    if (next.sort && next.sort !== 'newest') query.sort = next.sort;
    if (Number(next.per_page) !== 15) query.per_page = Number(next.per_page);

    router.get('/admin/coupons', query, { preserveState: true, preserveScroll: true });
  };

  const resetFilters = () => {
    setSearch('');
    setStateFilter('all');
    setTypeFilter('all');
    setSortFilter('newest');
    setPerPage(15);
    router.get('/admin/coupons', {}, { preserveState: true, preserveScroll: true });
  };

  const toggleSelect = (id) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleAll = (e) => setSelected(e.target.checked ? rows.map(c => c.id) : []);

  const handleToggle = (coupon) => {
    if (!canEdit) return;
    router.patch(`/admin/coupons/${coupon.id}/toggle`, {}, { preserveScroll: true });
  };

  const handleBulk = () => {
    if (!bulkAction || selected.length === 0) return;
    if (bulkAction === 'delete' && !canDelete) return;
    if ((bulkAction === 'activate' || bulkAction === 'deactivate') && !canEdit) return;

    const run = () => {
      router.post('/admin/coupons/bulk', { ids: selected, bulk_action: bulkAction }, {
        preserveScroll: true,
        onSuccess: () => { setSelected([]); setBulkAction(''); },
      });
    };

    if (bulkAction === 'delete') {
      confirmAction(`Delete ${selected.length} coupon(s)?`, run);
      return;
    }
    run();
  };

  const handleDelete = (coupon) => {
    if (!canDelete) return;
    confirmAction(`Delete coupon "${coupon.code}"?`, () => {
      router.delete(`/admin/coupons/${coupon.id}`, { preserveScroll: true });
    });
  };

  const formatDateShort = (val) => (val
    ? new Date(val).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
    : '—');

  const activeChips = [];
  if (String(initialQ).trim() !== '') activeChips.push({ key: 'q', label: `Search: "${initialQ}"`, clear: () => visitWithParams({ q: '' }) });
  if (initialState !== 'all') activeChips.push({ key: 'state', label: `Status: ${initialState}`, clear: () => visitWithParams({ state: 'all' }) });
  if (initialType !== 'all') activeChips.push({ key: 'type', label: `Type: ${initialType}`, clear: () => visitWithParams({ type: 'all' }) });
  if (initialSort !== 'newest') activeChips.push({ key: 'sort', label: `Sort: ${initialSort}`, clear: () => visitWithParams({ sort: 'newest' }) });

  const advancedCount = [
    stateFilter !== 'all',
    typeFilter !== 'all',
    sortFilter !== 'newest',
    perPage !== 15,
  ].filter(Boolean).length;

  const isReadOnly = !canAdd && !canEdit && !canDelete;

  return (
    <>
      <Head title="Coupons" />
      <AdminLayout title="Coupons">
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500">Manage discount codes, schedule windows, usage limits, and checkout redemptions.</p>
            <div className="flex items-center gap-2">
              {isReadOnly && (
                <span className="px-3 py-1.5 rounded-xl bg-gray-100 text-gray-600 text-xs font-semibold">
                  Read-only view
                </span>
              )}
              {canAdd && (
                <a href="/admin/coupons/create" className="px-4 py-2.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold rounded-xl transition-colors flex items-center gap-2">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
                  Add Coupon
                </a>
              )}
            </div>
          </div>

          {/* Interactive KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={resetFilters}
              className="text-left bg-white rounded-2xl border border-gray-100 p-4 shadow-sm hover:border-orange-200 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-gray-500">Total Coupons</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{summary.total ?? coupons?.total ?? rows.length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{summary.total_redemptions ?? 0} total redemptions</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ state: 'live' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialState === 'live' ? 'border-green-400 ring-1 ring-green-200' : 'border-gray-100 hover:border-green-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Live Now</p>
              <p className="text-2xl font-bold text-green-600 mt-1">{summary.live ?? 0}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Usable at checkout</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ state: 'scheduled' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialState === 'scheduled' ? 'border-sky-400 ring-1 ring-sky-200' : 'border-gray-100 hover:border-sky-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Scheduled</p>
              <p className="text-2xl font-bold text-sky-600 mt-1">{summary.scheduled ?? 0}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Upcoming start window</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ state: 'expired' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${(initialState === 'expired' || initialState === 'exhausted') ? 'border-amber-400 ring-1 ring-amber-200' : 'border-gray-100 hover:border-amber-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Expired / Exhausted</p>
              <p className="text-2xl font-bold text-amber-600 mt-1">{summary.expired_or_exhausted ?? 0}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{summary.inactive ?? 0} manually inactive</p>
            </button>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            {/* Search & Filters */}
            <form
              onSubmit={e => {
                e.preventDefault();
                visitWithParams();
              }}
              className="p-4 border-b border-gray-100 space-y-3"
            >
              <div className="flex flex-wrap gap-2.5 items-center">
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search coupon code, #id, or description..."
                  className="flex-1 min-w-[200px] border border-gray-200 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300"
                />
                <button
                  type="button"
                  onClick={() => setFiltersOpen(prev => !prev)}
                  className="md:hidden px-3.5 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100"
                >
                  Filters{advancedCount > 0 ? ` (${advancedCount})` : ''}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white text-sm font-medium rounded-xl cursor-pointer"
                >
                  Apply
                </button>
                {activeChips.length > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-3 py-2 text-sm text-gray-500 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl font-medium"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className={`${filtersOpen ? 'grid' : 'hidden'} md:grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1`}>
                <select
                  aria-label="Coupon lifecycle status"
                  value={stateFilter}
                  onChange={e => setStateFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All statuses</option>
                  <option value="live">Live now</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="expired">Expired</option>
                  <option value="exhausted">Exhausted</option>
                  <option value="inactive">Manually inactive</option>
                </select>

                <select
                  aria-label="Discount type"
                  value={typeFilter}
                  onChange={e => setTypeFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All discount types</option>
                  <option value="percentage">Percentage (%)</option>
                  <option value="fixed">Fixed amount (৳)</option>
                </select>

                <select
                  aria-label="Sort"
                  value={sortFilter}
                  onChange={e => setSortFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="newest">Newest first</option>
                  <option value="most_used">Most redeemed</option>
                  <option value="expiring_soon">Expiring soon</option>
                  <option value="code_asc">Code (A-Z)</option>
                  <option value="value_desc">Highest value</option>
                </select>

                <select
                  aria-label="Rows per page"
                  value={perPage}
                  onChange={e => setPerPage(Number(e.target.value))}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value={15}>15 rows</option>
                  <option value={30}>30 rows</option>
                  <option value={60}>60 rows</option>
                </select>
              </div>

              {activeChips.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {activeChips.map(chip => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.clear}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 text-xs font-medium hover:bg-orange-100"
                    >
                      <span>{chip.label}</span>
                      <span aria-hidden="true">&times;</span>
                    </button>
                  ))}
                </div>
              )}
            </form>

            {/* Bulk Toolbar */}
            {hasSelectionPerm && selected.length > 0 && (
              <div className="px-5 py-3 border-b border-gray-50 bg-orange-50 flex flex-wrap items-center gap-3">
                <span className="text-sm font-medium text-orange-700">{selected.length} selected</span>
                <select value={bulkAction} onChange={e => setBulkAction(e.target.value)} className="border border-orange-200 rounded-xl px-3 py-1.5 text-sm bg-white focus:outline-none">
                  <option value="">Choose action…</option>
                  {canEdit && <option value="activate">Activate</option>}
                  {canEdit && <option value="deactivate">Deactivate</option>}
                  {canDelete && <option value="delete">Delete</option>}
                </select>
                <button type="button" onClick={handleBulk} disabled={!bulkAction} className="px-4 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-medium rounded-xl">Apply</button>
                <button type="button" onClick={() => setSelected([])} className="text-sm text-gray-500 ml-auto">Clear</button>
              </div>
            )}

            {/* Mobile/Tablet Select-All (<1024px) */}
            {hasSelectionPerm && rows.length > 0 && (
              <div className="lg:hidden px-4 py-2.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between text-xs text-gray-600">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    onChange={toggleAll}
                    checked={selected.length === rows.length && rows.length > 0}
                    className="h-4 w-4 accent-orange-500 rounded"
                  />
                  <span>Select all ({rows.length})</span>
                </label>
                <span>{coupons?.total ?? rows.length} total</span>
              </div>
            )}

            {/* Mobile & Tablet Cards (<1024px) */}
            <div className="lg:hidden divide-y divide-gray-100">
              {rows.length === 0 ? (
                <div className="px-5 py-12 text-center space-y-3">
                  <p className="text-sm text-gray-400">No coupons found.</p>
                  {activeChips.length > 0 ? (
                    <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                      Reset filters
                    </button>
                  ) : canAdd ? (
                    <a href="/admin/coupons/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                      Add Coupon
                    </a>
                  ) : null}
                </div>
              ) : rows.map(coupon => {
                const eff = resolveEffectiveStatus(coupon);
                const badge = STATUS_BADGE[eff];
                const uses = Number(coupon.used_count ?? 0);
                return (
                  <div key={coupon.id} className={`p-4 space-y-3 ${selected.includes(coupon.id) ? 'bg-orange-50/30' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {hasSelectionPerm && (
                          <input
                            type="checkbox"
                            checked={selected.includes(coupon.id)}
                            onChange={() => toggleSelect(coupon.id)}
                            className="mt-1 h-4 w-4 accent-orange-500 rounded shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-gray-900">{coupon.code}</span>
                            <span className="text-[11px] font-mono text-gray-400">#{coupon.id}</span>
                          </div>
                          {coupon.description && <p className="text-xs text-gray-500 mt-0.5">{coupon.description}</p>}
                        </div>
                      </div>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => handleToggle(coupon)}
                          title="Click to toggle active flag"
                          className={`shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full ${badge.tone}`}
                        >
                          {badge.label}
                        </button>
                      ) : (
                        <span className={`shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full ${badge.tone}`}>
                          {badge.label}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
                      <span className="font-semibold text-gray-800">
                        {coupon.type === 'percentage' ? `${coupon.value}%` : `৳${Number(coupon.value).toLocaleString()}`}
                      </span>
                      <span className="capitalize text-gray-400">{coupon.type}</span>
                      {coupon.min_order_amount && <span>Min: ৳{Number(coupon.min_order_amount).toLocaleString()}</span>}
                      {coupon.max_discount && <span>Cap: ৳{Number(coupon.max_discount).toLocaleString()}</span>}
                      {canViewOrders && uses > 0 ? (
                        <a href={`/admin/orders?q=${encodeURIComponent(coupon.code)}`} className="font-semibold text-orange-600 hover:underline">
                          Uses: {uses}{coupon.max_uses ? `/${coupon.max_uses}` : ''}
                        </a>
                      ) : (
                        <span>Uses: {uses}{coupon.max_uses ? `/${coupon.max_uses}` : ''}</span>
                      )}
                      <span className="text-gray-400">
                        {formatDateShort(coupon.starts_at)} → {formatDateShort(coupon.expires_at)}
                      </span>
                    </div>

                    {(canEdit || canDelete) && (
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        {canEdit && (
                          <a href={`/admin/coupons/${coupon.id}/edit`} className="px-2.5 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-medium transition-colors">Edit</a>
                        )}
                        {canDelete && (
                          <button type="button" onClick={() => handleDelete(coupon)} className="px-2.5 py-1.5 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors">Delete</button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>=1024px) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50/50">
                    {hasSelectionPerm && (
                      <th className="px-5 py-3 w-10 text-left">
                        <input
                          type="checkbox"
                          onChange={toggleAll}
                          checked={selected.length === rows.length && rows.length > 0}
                          className="h-4 w-4 accent-orange-500"
                        />
                      </th>
                    )}
                    {['Code', 'Type', 'Value', 'Min Order', 'Max Discount', 'Uses', 'Dates', 'Status', 'Actions'].map(h => (
                      <th key={h} className={`px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left ${h === 'Actions' ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={hasSelectionPerm ? 10 : 9} className="px-5 py-12 text-center">
                        <p className="text-gray-400 mb-3">No coupons found.</p>
                        {activeChips.length > 0 ? (
                          <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                            Reset filters
                          </button>
                        ) : canAdd ? (
                          <a href="/admin/coupons/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                            Add Coupon
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  ) : rows.map(coupon => {
                    const eff = resolveEffectiveStatus(coupon);
                    const badge = STATUS_BADGE[eff];
                    const uses = Number(coupon.used_count ?? 0);
                    return (
                      <tr key={coupon.id} className={`hover:bg-gray-50/50 transition-colors ${selected.includes(coupon.id) ? 'bg-orange-50/30' : ''}`}>
                        {hasSelectionPerm && (
                          <td className="px-5 py-3.5">
                            <input type="checkbox" checked={selected.includes(coupon.id)} onChange={() => toggleSelect(coupon.id)} className="h-4 w-4 accent-orange-500" />
                          </td>
                        )}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-semibold text-gray-800">{coupon.code}</span>
                            <span className="text-xs font-mono text-gray-400">#{coupon.id}</span>
                          </div>
                          {coupon.description && <p className="text-xs text-gray-400 mt-0.5 truncate max-w-[180px]">{coupon.description}</p>}
                        </td>
                        <td className="px-5 py-3.5 text-gray-500 capitalize">{coupon.type}</td>
                        <td className="px-5 py-3.5 text-gray-800 font-medium">{coupon.type === 'percentage' ? `${coupon.value}%` : `৳${Number(coupon.value).toLocaleString()}`}</td>
                        <td className="px-5 py-3.5 text-gray-500">{coupon.min_order_amount ? `৳${Number(coupon.min_order_amount).toLocaleString()}` : '—'}</td>
                        <td className="px-5 py-3.5 text-gray-500">{coupon.max_discount ? `৳${Number(coupon.max_discount).toLocaleString()}` : '—'}</td>
                        <td className="px-5 py-3.5 text-gray-500">
                          {canViewOrders && uses > 0 ? (
                            <a href={`/admin/orders?q=${encodeURIComponent(coupon.code)}`} className="font-semibold text-orange-600 hover:underline">
                              {uses}{coupon.max_uses ? `/${coupon.max_uses}` : ''}
                            </a>
                          ) : (
                            <span>{uses}{coupon.max_uses ? `/${coupon.max_uses}` : ''}</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-gray-400 whitespace-nowrap">
                          {formatDateShort(coupon.starts_at)} → {formatDateShort(coupon.expires_at)}
                        </td>
                        <td className="px-5 py-3.5">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => handleToggle(coupon)}
                              title="Click to toggle active flag"
                              className={`px-2.5 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer ${badge.tone}`}
                            >
                              {badge.label}
                            </button>
                          ) : (
                            <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${badge.tone}`}>
                              {badge.label}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {(canEdit || canDelete) ? (
                            <div className="flex items-center justify-end gap-1.5">
                              {canEdit && (
                                <a href={`/admin/coupons/${coupon.id}/edit`} className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg font-medium transition-colors">Edit</a>
                              )}
                              {canDelete && (
                                <button type="button" onClick={() => handleDelete(coupon)} className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors cursor-pointer">Delete</button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {coupons?.links && coupons.links.length > 3 && (
              <div className="p-4 border-t border-gray-50 flex flex-wrap gap-1.5 items-center justify-center">
                {coupons.links.map((link, i) => (
                  link.url ? (
                    <button
                      key={i}
                      type="button"
                      onClick={() => router.get(link.url, {}, { preserveState: true, preserveScroll: true })}
                      className={`min-w-[36px] h-9 px-3 rounded-xl text-sm font-medium transition-colors ${link.active ? 'bg-orange-500 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                      dangerouslySetInnerHTML={{ __html: link.label }}
                    />
                  ) : (
                    <span key={i} className="min-w-[36px] h-9 px-3 flex items-center justify-center text-sm text-gray-300" dangerouslySetInnerHTML={{ __html: link.label }} />
                  )
                ))}
              </div>
            )}
          </div>
        </div>
      </AdminLayout>
    </>
  );
}
