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

function sanitizeSvgMarkup(svg) {
  return String(svg || '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href|src)\s*=\s*(?:"\s*(?:javascript:|data:text\/html)[^"]*"|'\s*(?:javascript:|data:text\/html)[^']*')/gi, '');
}

function FeatureIcon({ icon }) {
  if (!icon) {
    return (
      <div className="w-9 h-9 rounded-xl bg-gray-100 text-gray-400 flex items-center justify-center text-xs shrink-0">
        —
      </div>
    );
  }
  const str = String(icon).trim();
  if (/^<svg\b/i.test(str)) {
    return (
      <div
        className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0 [&>svg]:w-5 [&>svg]:h-5"
        dangerouslySetInnerHTML={{ __html: sanitizeSvgMarkup(str) }}
      />
    );
  }
  if (str.startsWith('M') || str.startsWith('m') || (str.length > 5 && /[0-9]/.test(str))) {
    return (
      <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0 shadow-xs">
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d={str} />
        </svg>
      </div>
    );
  }
  return (
    <div className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center text-lg shrink-0 shadow-xs">
      {str}
    </div>
  );
}

export default function FeaturesIndex({
  features = [],
  liveIds = [],
  summary = {},
  q = '',
  filters = {},
  canAdd = false,
  canEdit = false,
  canDelete = false,
}) {
  const initialQ = filters.q ?? q ?? '';
  const initialStatus = filters.status ?? 'all';
  const initialIconType = filters.icon_type ?? 'all';
  const initialSort = filters.sort ?? 'position_asc';

  const [search, setSearch] = useState(initialQ);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [iconTypeFilter, setIconTypeFilter] = useState(initialIconType);
  const [sortFilter, setSortFilter] = useState(initialSort);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');

  const rows = Array.isArray(features) ? features : [];
  const hasSelectionPerm = canEdit || canDelete;

  useEffect(() => {
    setSearch(filters.q ?? q ?? '');
    setStatusFilter(filters.status ?? 'all');
    setIconTypeFilter(filters.icon_type ?? 'all');
    setSortFilter(filters.sort ?? 'position_asc');
    setSelected([]);
    setBulkAction('');
  }, [q, filters.q, filters.status, filters.icon_type, filters.sort, rows]);

  const visitWithParams = (overrides = {}) => {
    const next = {
      q: overrides.q !== undefined ? overrides.q : search,
      status: overrides.status !== undefined ? overrides.status : statusFilter,
      icon_type: overrides.icon_type !== undefined ? overrides.icon_type : iconTypeFilter,
      sort: overrides.sort !== undefined ? overrides.sort : sortFilter,
    };

    const query = {};
    if (String(next.q).trim() !== '') query.q = String(next.q).trim();
    if (next.status && next.status !== 'all') query.status = next.status;
    if (next.icon_type && next.icon_type !== 'all') query.icon_type = next.icon_type;
    if (next.sort && next.sort !== 'position_asc') query.sort = next.sort;

    router.get('/admin/features', query, { preserveState: true, preserveScroll: true });
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setIconTypeFilter('all');
    setSortFilter('position_asc');
    router.get('/admin/features', {}, { preserveState: true, preserveScroll: true });
  };

  const toggleSelect = (id) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleAll = (e) => setSelected(e.target.checked ? rows.map(f => f.id) : []);

  const handleToggleStatus = (feature) => {
    if (!canEdit) return;
    router.patch(`/admin/features/${feature.id}/toggle`, {}, { preserveScroll: true });
  };

  const handleBulk = () => {
    if (!bulkAction || selected.length === 0) return;
    if (bulkAction === 'delete' && !canDelete) return;
    if ((bulkAction === 'activate' || bulkAction === 'deactivate') && !canEdit) return;

    const run = () => {
      router.post('/admin/features/bulk', { ids: selected, bulk_action: bulkAction }, {
        preserveScroll: true,
        onSuccess: () => { setSelected([]); setBulkAction(''); },
      });
    };

    if (bulkAction === 'delete') {
      confirmAction(`Delete ${selected.length} feature(s)?`, run);
      return;
    }
    run();
  };

  const handleDelete = (feature) => {
    if (!canDelete) return;
    confirmAction(`Delete "${feature.title}"?`, () => {
      router.delete(`/admin/features/${feature.id}`, { preserveScroll: true });
    });
  };

  const activeChips = [];
  if (String(initialQ).trim() !== '') activeChips.push({ key: 'q', label: `Search: "${initialQ}"`, clear: () => visitWithParams({ q: '' }) });
  if (initialStatus !== 'all') activeChips.push({ key: 'status', label: `Status: ${initialStatus}`, clear: () => visitWithParams({ status: 'all' }) });
  if (initialIconType !== 'all') activeChips.push({ key: 'icon_type', label: `Icon: ${initialIconType}`, clear: () => visitWithParams({ icon_type: 'all' }) });
  if (initialSort !== 'position_asc') activeChips.push({ key: 'sort', label: `Sort: ${initialSort}`, clear: () => visitWithParams({ sort: 'position_asc' }) });

  const advancedCount = [
    statusFilter !== 'all',
    iconTypeFilter !== 'all',
    sortFilter !== 'position_asc',
  ].filter(Boolean).length;

  const isReadOnly = !canAdd && !canEdit && !canDelete;

  const storefrontSlotBadge = (feature) => {
    if (!feature.is_active) return null;
    if (liveIds.includes(feature.id)) {
      return (
        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-100">
          Live on store
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-100" title="Only first 5 active badges appear in storefront benefits strip">
        Standby (&gt;5 active)
      </span>
    );
  };

  return (
    <>
      <Head title="Features &amp; Badges" />
      <AdminLayout title="Features &amp; Badges">
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500">
              Store benefits shared by all storefront templates. Up to the first 5 active items render in the storefront benefits strip.
            </p>
            <div className="flex items-center gap-2">
              {isReadOnly && (
                <span className="px-3 py-1.5 rounded-xl bg-gray-100 text-gray-600 text-xs font-semibold">
                  Read-only view
                </span>
              )}
              {canAdd && (
                <a href="/admin/features/create" className="px-4 py-2.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold rounded-xl transition-colors flex items-center gap-2 shadow-xs">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
                  Add Feature
                </a>
              )}
            </div>
          </div>

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={resetFilters}
              className="text-left bg-white rounded-2xl border border-gray-100 p-4 shadow-sm hover:border-orange-200 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-gray-500">Total Features</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{summary.total ?? rows.length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Show all items</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ status: 'active' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialStatus === 'active' ? 'border-green-400 ring-1 ring-green-200' : 'border-gray-100 hover:border-green-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Active</p>
              <p className="text-2xl font-bold text-green-600 mt-1">{summary.active ?? rows.filter(f => f.is_active).length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Eligible for display</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ status: 'hidden' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialStatus === 'hidden' ? 'border-slate-400 ring-1 ring-slate-200' : 'border-gray-100 hover:border-slate-300'}`}
            >
              <p className="text-xs font-medium text-gray-500">Hidden</p>
              <p className="text-2xl font-bold text-gray-700 mt-1">{summary.hidden ?? rows.filter(f => !f.is_active).length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Paused badges</p>
            </button>
            <div className="bg-white rounded-2xl border border-gray-100 p-4 shadow-sm">
              <p className="text-xs font-medium text-gray-500">Live on Store</p>
              <p className="text-2xl font-bold text-emerald-600 mt-1">{summary.live_slots ?? liveIds.length} / 5</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Storefront benefits cap</p>
            </div>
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
                  placeholder="Search title, subtitle, #id, or icon..."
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

              <div className={`${filtersOpen ? 'grid' : 'hidden'} md:grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1`}>
                <select
                  aria-label="Status"
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="hidden">Hidden</option>
                </select>

                <select
                  aria-label="Icon type"
                  value={iconTypeFilter}
                  onChange={e => setIconTypeFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All icon types</option>
                  <option value="path">Vector path</option>
                  <option value="svg">Custom SVG</option>
                  <option value="emoji">Emoji / text</option>
                  <option value="none">No icon</option>
                </select>

                <select
                  aria-label="Sort"
                  value={sortFilter}
                  onChange={e => setSortFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="position_asc">Position (low to high)</option>
                  <option value="newest">Newest first</option>
                  <option value="title_asc">Title (A-Z)</option>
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

            {/* Mobile Select All */}
            {hasSelectionPerm && rows.length > 0 && (
              <div className="md:hidden px-4 py-2.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between text-xs text-gray-600">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    onChange={toggleAll}
                    checked={selected.length === rows.length && rows.length > 0}
                    className="h-4 w-4 accent-orange-500 rounded"
                  />
                  <span>Select all ({rows.length})</span>
                </label>
              </div>
            )}

            {/* Mobile Cards (<768px) */}
            <div className="md:hidden divide-y divide-gray-100">
              {rows.length === 0 ? (
                <div className="px-5 py-12 text-center space-y-3">
                  <p className="text-sm text-gray-400">No features found.</p>
                  {activeChips.length > 0 ? (
                    <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                      Reset filters
                    </button>
                  ) : canAdd ? (
                    <a href="/admin/features/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                      Add Feature
                    </a>
                  ) : null}
                </div>
              ) : rows.map(feature => (
                <div key={feature.id} className={`p-4 space-y-3 ${selected.includes(feature.id) ? 'bg-orange-50/30' : ''}`}>
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {hasSelectionPerm && (
                        <input
                          type="checkbox"
                          checked={selected.includes(feature.id)}
                          onChange={() => toggleSelect(feature.id)}
                          className="mt-1 h-4 w-4 accent-orange-500 rounded shrink-0"
                        />
                      )}
                      <FeatureIcon icon={feature.icon} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-gray-900 truncate">{feature.title}</p>
                          <span className="text-[11px] font-mono text-gray-400">#{feature.id}</span>
                        </div>
                        {feature.subtitle && <p className="text-xs text-gray-500 mt-0.5">{feature.subtitle}</p>}
                      </div>
                    </div>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(feature)}
                        className={`shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full ${feature.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        {feature.is_active ? 'Active' : 'Hidden'}
                      </button>
                    ) : (
                      <span className={`shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full ${feature.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {feature.is_active ? 'Active' : 'Hidden'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    <span>Pos: {feature.position ?? 0}</span>
                    {storefrontSlotBadge(feature)}
                  </div>

                  {(canEdit || canDelete) && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {canEdit && (
                        <a href={`/admin/features/${feature.id}/edit`} className="px-2.5 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-medium transition-colors">Edit</a>
                      )}
                      {canDelete && (
                        <button type="button" onClick={() => handleDelete(feature)} className="px-2.5 py-1.5 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors">Delete</button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Table (>=768px) */}
            <div className="hidden md:block overflow-x-auto">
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
                    {['Feature', 'Position', 'Status', 'Storefront', 'Actions'].map(h => (
                      <th key={h} className={`px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left ${h === 'Actions' ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={hasSelectionPerm ? 6 : 5} className="px-5 py-12 text-center">
                        <p className="text-gray-400 mb-3">No features found.</p>
                        {activeChips.length > 0 ? (
                          <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                            Reset filters
                          </button>
                        ) : canAdd ? (
                          <a href="/admin/features/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                            Add Feature
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  ) : rows.map(feature => (
                    <tr key={feature.id} className={`hover:bg-gray-50/50 transition-colors ${selected.includes(feature.id) ? 'bg-orange-50/30' : ''}`}>
                      {hasSelectionPerm && (
                        <td className="px-5 py-3.5">
                          <input type="checkbox" checked={selected.includes(feature.id)} onChange={() => toggleSelect(feature.id)} className="h-4 w-4 accent-orange-500" />
                        </td>
                      )}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <FeatureIcon icon={feature.icon} />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <p className="font-semibold text-gray-800">{feature.title}</p>
                              <span className="text-xs font-mono text-gray-400">#{feature.id}</span>
                            </div>
                            {feature.subtitle && <p className="text-xs text-gray-400">{feature.subtitle}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-gray-500">{feature.position ?? 0}</td>
                      <td className="px-5 py-3.5">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(feature)}
                            title="Click to toggle status"
                            className={`px-2.5 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer ${feature.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                          >
                            {feature.is_active ? 'Active' : 'Hidden'}
                          </button>
                        ) : (
                          <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${feature.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                            {feature.is_active ? 'Active' : 'Hidden'}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {storefrontSlotBadge(feature) || <span className="text-xs text-gray-400">—</span>}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {(canEdit || canDelete) ? (
                          <div className="flex items-center justify-end gap-1.5">
                            {canEdit && (
                              <a href={`/admin/features/${feature.id}/edit`} className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg font-medium transition-colors">Edit</a>
                            )}
                            {canDelete && (
                              <button type="button" onClick={() => handleDelete(feature)} className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors cursor-pointer">Delete</button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </AdminLayout>
    </>
  );
}
