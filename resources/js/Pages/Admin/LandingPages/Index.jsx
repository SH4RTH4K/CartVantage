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

function effectiveStock(product) {
  if (!product) return 0;
  return Number(product.stock_quantity || 0) + Number(product.sourced_stock_quantity || 0);
}

function productHealthBadge(product) {
  if (!product) {
    return { label: 'No product linked', tone: 'bg-red-100 text-red-700' };
  }
  if (!product.is_published) {
    return { label: 'Product unpublished', tone: 'bg-amber-100 text-amber-800' };
  }
  if (effectiveStock(product) <= 0) {
    return { label: 'Out of stock', tone: 'bg-red-100 text-red-700' };
  }
  return null;
}

export default function LandingPagesIndex({
  pages,
  designs = {},
  summary = {},
  q = '',
  filters = {},
  canAdd = false,
  canEdit = false,
  canDelete = false,
  canViewProducts = false,
}) {
  const initialQ = filters.q ?? q ?? '';
  const initialStatus = filters.status ?? 'all';
  const initialDesign = filters.design ?? 'all';
  const initialProductStatus = filters.product_status ?? 'all';
  const initialSort = filters.sort ?? 'newest';
  const initialPerPage = Number(filters.per_page ?? 20);

  const [search, setSearch] = useState(initialQ);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [designFilter, setDesignFilter] = useState(initialDesign);
  const [productStatusFilter, setProductStatusFilter] = useState(initialProductStatus);
  const [sortFilter, setSortFilter] = useState(initialSort);
  const [perPage, setPerPage] = useState(initialPerPage);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);

  const rows = pages?.data || [];
  const hasSelectionPerm = canEdit || canDelete;

  useEffect(() => {
    setSearch(filters.q ?? q ?? '');
    setStatusFilter(filters.status ?? 'all');
    setDesignFilter(filters.design ?? 'all');
    setProductStatusFilter(filters.product_status ?? 'all');
    setSortFilter(filters.sort ?? 'newest');
    setPerPage(Number(filters.per_page ?? 20));
    setSelectedIds([]);
  }, [
    q,
    filters.q,
    filters.status,
    filters.design,
    filters.product_status,
    filters.sort,
    filters.per_page,
    rows,
  ]);

  const visitWithParams = (overrides = {}) => {
    const next = {
      q: overrides.q !== undefined ? overrides.q : search,
      status: overrides.status !== undefined ? overrides.status : statusFilter,
      design: overrides.design !== undefined ? overrides.design : designFilter,
      product_status: overrides.product_status !== undefined ? overrides.product_status : productStatusFilter,
      sort: overrides.sort !== undefined ? overrides.sort : sortFilter,
      per_page: overrides.per_page !== undefined ? overrides.per_page : perPage,
    };

    const query = {};
    if (String(next.q).trim() !== '') query.q = String(next.q).trim();
    if (next.status && next.status !== 'all') query.status = next.status;
    if (next.design && next.design !== 'all') query.design = next.design;
    if (next.product_status && next.product_status !== 'all') query.product_status = next.product_status;
    if (next.sort && next.sort !== 'newest') query.sort = next.sort;
    if (Number(next.per_page) !== 20) query.per_page = Number(next.per_page);

    router.get('/admin/landing-pages', query, { preserveState: true, preserveScroll: true });
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setDesignFilter('all');
    setProductStatusFilter('all');
    setSortFilter('newest');
    setPerPage(20);
    router.get('/admin/landing-pages', {}, { preserveState: true, preserveScroll: true });
  };

  const handleToggle = (page) => {
    if (!canEdit) return;
    router.patch(`/admin/landing-pages/${page.id}/toggle`, {}, { preserveScroll: true });
  };

  const handleDuplicate = (page) => {
    if (!canAdd) return;
    router.post(`/admin/landing-pages/${page.id}/duplicate`);
  };

  const handleDelete = (page) => {
    if (!canDelete) return;
    confirmAction(`Delete landing page "${page.title}"?`, () => {
      router.delete(`/admin/landing-pages/${page.id}`, { preserveScroll: true });
    });
  };

  const handleBulkStatus = (action) => {
    if (!canEdit || selectedIds.length === 0) return;
    router.patch('/admin/landing-pages/bulk-status', { ids: selectedIds, bulk_action: action }, {
      preserveScroll: true,
      onSuccess: () => setSelectedIds([]),
    });
  };

  const handleBulkDelete = () => {
    if (!canDelete || selectedIds.length === 0) return;
    confirmAction(`Delete ${selectedIds.length} selected landing page(s)?`, () => {
      router.delete('/admin/landing-pages/bulk-delete', {
        data: { ids: selectedIds },
        preserveScroll: true,
        onSuccess: () => setSelectedIds([]),
      });
    });
  };

  const allSelected = rows.length > 0 && rows.every(r => selectedIds.includes(r.id));
  const toggleSelectAll = (checked) => {
    setSelectedIds(checked ? rows.map(r => r.id) : []);
  };
  const toggleSelectOne = (id, checked) => {
    setSelectedIds(prev => checked ? Array.from(new Set([...prev, id])) : prev.filter(x => x !== id));
  };

  const activeChips = [];
  if (String(initialQ).trim() !== '') activeChips.push({ key: 'q', label: `Search: "${initialQ}"`, clear: () => visitWithParams({ q: '' }) });
  if (initialStatus !== 'all') activeChips.push({ key: 'status', label: `Status: ${initialStatus}`, clear: () => visitWithParams({ status: 'all' }) });
  if (initialDesign !== 'all') activeChips.push({ key: 'design', label: `Design: ${designs[initialDesign]?.label || initialDesign}`, clear: () => visitWithParams({ design: 'all' }) });
  if (initialProductStatus !== 'all') activeChips.push({ key: 'product_status', label: `Product: ${initialProductStatus.replace('_', ' ')}`, clear: () => visitWithParams({ product_status: 'all' }) });
  if (initialSort !== 'newest') activeChips.push({ key: 'sort', label: `Sort: ${initialSort}`, clear: () => visitWithParams({ sort: 'newest' }) });

  const advancedCount = [
    statusFilter !== 'all',
    designFilter !== 'all',
    productStatusFilter !== 'all',
    sortFilter !== 'newest',
    perPage !== 20,
  ].filter(Boolean).length;

  const isReadOnly = !canAdd && !canEdit && !canDelete;

  const pagePublicHref = (page) => page.public_url || (page.is_active ? `/lp/${page.slug}` : `/lp/${page.slug}?preview=1`);

  return (
    <>
      <Head title="Landing Pages" />
      <AdminLayout title="Landing Pages">
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm text-gray-500">Custom marketing campaign pages linked directly to catalog products.</p>
            </div>
            <div className="flex items-center gap-2">
              {isReadOnly && (
                <span className="px-3 py-1.5 rounded-xl bg-gray-100 text-gray-600 text-xs font-semibold">
                  Read-only view
                </span>
              )}
              {canAdd && (
                <a
                  href="/admin/landing-pages/create"
                  className="px-4 py-2.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold rounded-xl transition-colors flex items-center gap-2"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
                  Create Page
                </a>
              )}
            </div>
          </div>

          {/* Interactive Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={resetFilters}
              className="text-left bg-white rounded-2xl border border-gray-100 p-4 shadow-sm hover:border-orange-200 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-gray-500">Total Pages</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{summary.total ?? pages?.total ?? rows.length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">All campaigns</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ status: 'published' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialStatus === 'published' ? 'border-green-400 ring-1 ring-green-200' : 'border-gray-100 hover:border-green-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Published</p>
              <p className="text-2xl font-bold text-green-600 mt-1">{summary.published ?? 0}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Live for customers</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ status: 'draft' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialStatus === 'draft' ? 'border-slate-400 ring-1 ring-slate-200' : 'border-gray-100 hover:border-slate-300'}`}
            >
              <p className="text-xs font-medium text-gray-500">Drafts</p>
              <p className="text-2xl font-bold text-gray-700 mt-1">{summary.draft ?? 0}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Hidden from store</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ product_status: 'unpublished' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialProductStatus === 'unpublished' ? 'border-amber-400 ring-1 ring-amber-200' : 'border-gray-100 hover:border-amber-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Needs Attention</p>
              <p className={`text-2xl font-bold mt-1 ${(summary.needs_attention ?? 0) > 0 ? 'text-amber-600' : 'text-gray-800'}`}>
                {summary.needs_attention ?? 0}
              </p>
              <p className="text-[11px] text-gray-400 mt-0.5">Unpublished or 0-stock product</p>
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
                  placeholder="Search title, #id, slug, or product SKU..."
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

              <div className={`${filtersOpen ? 'grid' : 'hidden'} md:grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1`}>
                <select
                  aria-label="Status"
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All statuses</option>
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>

                <select
                  aria-label="Design"
                  value={designFilter}
                  onChange={e => setDesignFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All designs</option>
                  {Object.entries(designs).map(([key, meta]) => (
                    <option key={key} value={key}>
                      {meta.label} ({summary?.by_design?.[key] ?? 0})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Product Status"
                  value={productStatusFilter}
                  onChange={e => setProductStatusFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All linked products</option>
                  <option value="published">Published product</option>
                  <option value="unpublished">Unpublished / Missing product</option>
                  <option value="in_stock">In stock</option>
                  <option value="out_of_stock">Out of stock</option>
                </select>

                <select
                  aria-label="Sort"
                  value={sortFilter}
                  onChange={e => setSortFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="newest">Newest first</option>
                  <option value="updated">Recently updated</option>
                  <option value="title_asc">Title (A-Z)</option>
                  <option value="oldest">Oldest first</option>
                </select>

                <select
                  aria-label="Rows per page"
                  value={perPage}
                  onChange={e => setPerPage(Number(e.target.value))}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value={20}>20 rows</option>
                  <option value={48}>48 rows</option>
                  <option value={100}>100 rows</option>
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
            {hasSelectionPerm && selectedIds.length > 0 && (
              <div className="px-4 py-3 bg-orange-50/70 border-b border-orange-100 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-orange-900">{selectedIds.length} selected</span>
                <div className="flex flex-wrap gap-2">
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleBulkStatus('publish')}
                        className="px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-semibold"
                      >
                        Publish Selected
                      </button>
                      <button
                        type="button"
                        onClick={() => handleBulkStatus('draft')}
                        className="px-3 py-1.5 rounded-lg bg-white border border-gray-200 hover:bg-gray-100 text-gray-700 text-xs font-semibold"
                      >
                        Set Draft
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={handleBulkDelete}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                    >
                      Delete Selected
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Mobile Select-All Bar */}
            {hasSelectionPerm && rows.length > 0 && (
              <div className="md:hidden px-4 py-2.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between text-xs text-gray-600">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={e => toggleSelectAll(e.target.checked)}
                    className="h-4 w-4 accent-orange-500 rounded"
                  />
                  <span>Select all ({rows.length})</span>
                </label>
                <span>Showing {pages?.total ?? rows.length} total</span>
              </div>
            )}

            {/* Mobile Card View (<768px) */}
            <div className="md:hidden divide-y divide-gray-100">
              {rows.length === 0 ? (
                <div className="px-5 py-12 text-center space-y-3">
                  <p className="text-sm text-gray-400">No landing pages found.</p>
                  {activeChips.length > 0 ? (
                    <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                      Reset filters
                    </button>
                  ) : canAdd ? (
                    <a href="/admin/landing-pages/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                      Create Page
                    </a>
                  ) : null}
                </div>
              ) : rows.map(page => {
                const health = productHealthBadge(page.product);
                return (
                  <div key={page.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {hasSelectionPerm && (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(page.id)}
                            onChange={e => toggleSelectOne(page.id, e.target.checked)}
                            className="mt-1 h-4 w-4 accent-orange-500 rounded shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-gray-900 truncate">{page.title}</p>
                            <span className="text-[11px] font-mono text-gray-400">#{page.id}</span>
                          </div>
                          <p className="text-xs font-mono text-gray-500 truncate mt-0.5">/lp/{page.slug}</p>
                        </div>
                      </div>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => handleToggle(page)}
                          className={`shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full ${page.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                        >
                          {page.is_active ? 'Published' : 'Draft'}
                        </button>
                      ) : (
                        <span className={`shrink-0 px-2.5 py-1 text-xs font-semibold rounded-full ${page.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                          {page.is_active ? 'Published' : 'Draft'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-medium">
                        {page.design_label || designs[page.design]?.label || page.design}
                      </span>
                      {page.product && (
                        canViewProducts ? (
                          <a href={`/admin/products/${page.product.id}/edit`} className="text-orange-600 hover:underline font-medium">
                            {page.product.name}{page.product.sku ? ` (${page.product.sku})` : ''}
                          </a>
                        ) : (
                          <span className="text-gray-700 font-medium">
                            {page.product.name}{page.product.sku ? ` (${page.product.sku})` : ''}
                          </span>
                        )
                      )}
                      {health && (
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${health.tone}`}>
                          {health.label}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <a
                        href={pagePublicHref(page)}
                        target="_blank"
                        rel="noopener"
                        className="px-2.5 py-1.5 text-xs bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg font-medium transition-colors"
                      >
                        {page.is_active ? 'View Live' : 'Preview Draft'}
                      </a>
                      {canEdit && (
                        <a
                          href={`/admin/landing-pages/${page.id}/edit`}
                          className="px-2.5 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-medium transition-colors"
                        >
                          Edit
                        </a>
                      )}
                      {canAdd && (
                        <button
                          type="button"
                          onClick={() => handleDuplicate(page)}
                          className="px-2.5 py-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors"
                        >
                          Duplicate
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(page)}
                          className="px-2.5 py-1.5 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View (>=768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50/50">
                    {hasSelectionPerm && (
                      <th className="w-10 px-4 py-3 text-left">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={e => toggleSelectAll(e.target.checked)}
                          className="h-4 w-4 accent-orange-500 rounded"
                        />
                      </th>
                    )}
                    {['Page & Slug', 'Design', 'Linked Product', 'Status', 'Actions'].map(h => (
                      <th key={h} className={`px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left ${h === 'Actions' ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={hasSelectionPerm ? 6 : 5} className="px-5 py-12 text-center">
                        <p className="text-gray-400 mb-3">No landing pages found.</p>
                        {activeChips.length > 0 ? (
                          <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                            Reset filters
                          </button>
                        ) : canAdd ? (
                          <a href="/admin/landing-pages/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                            Create Page
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  ) : rows.map(page => {
                    const health = productHealthBadge(page.product);
                    return (
                      <tr key={page.id} className="hover:bg-gray-50/50 transition-colors">
                        {hasSelectionPerm && (
                          <td className="px-4 py-3.5">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(page.id)}
                              onChange={e => toggleSelectOne(page.id, e.target.checked)}
                              className="h-4 w-4 accent-orange-500 rounded"
                            />
                          </td>
                        )}
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-gray-800">{page.title}</span>
                            <span className="text-xs font-mono text-gray-400">#{page.id}</span>
                          </div>
                          <div className="text-gray-500 font-mono text-xs mt-0.5">/lp/{page.slug}</div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="inline-block px-2.5 py-1 text-xs font-medium rounded-lg bg-slate-100 text-slate-700">
                            {page.design_label || designs[page.design]?.label || page.design}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          {page.product ? (
                            <div className="space-y-1">
                              {canViewProducts ? (
                                <a href={`/admin/products/${page.product.id}/edit`} className="font-medium text-orange-600 hover:underline block">
                                  {page.product.name}
                                </a>
                              ) : (
                                <span className="font-medium text-gray-800 block">{page.product.name}</span>
                              )}
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
                                {page.product.sku && <span className="font-mono">{page.product.sku}</span>}
                                {health && (
                                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${health.tone}`}>
                                    {health.label}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-100 text-red-700">
                              No product linked
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          {canEdit ? (
                            <button
                              type="button"
                              onClick={() => handleToggle(page)}
                              title="Click to toggle status"
                              className={`px-2.5 py-1 text-xs font-medium rounded-full transition-colors cursor-pointer ${page.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                            >
                              {page.is_active ? 'Published' : 'Draft'}
                            </button>
                          ) : (
                            <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${page.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                              {page.is_active ? 'Published' : 'Draft'}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <a
                              href={pagePublicHref(page)}
                              target="_blank"
                              rel="noopener"
                              className="px-2.5 py-1 text-xs bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg font-medium transition-colors"
                            >
                              {page.is_active ? 'View Live' : 'Preview Draft'}
                            </a>
                            {canEdit && (
                              <a
                                href={`/admin/landing-pages/${page.id}/edit`}
                                className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg font-medium transition-colors"
                              >
                                Edit
                              </a>
                            )}
                            {canAdd && (
                              <button
                                type="button"
                                onClick={() => handleDuplicate(page)}
                                className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors cursor-pointer"
                              >
                                Duplicate
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDelete(page)}
                                className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors cursor-pointer"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {pages?.links && pages.links.length > 3 && (
              <div className="p-4 border-t border-gray-50 flex flex-wrap gap-1.5 items-center justify-center">
                {pages.links.map((link, i) => (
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
