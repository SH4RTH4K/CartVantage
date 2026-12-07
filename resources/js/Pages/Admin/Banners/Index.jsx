import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { imageUrl } from '@/lib/utils';

const positionOptions = [
  ['top-left', 'Top - Left'], ['top-center', 'Top - Center'], ['top-right', 'Top - Right'],
  ['center-left', 'Center - Left'], ['center-center', 'Center - Center'], ['center-right', 'Center - Right'],
  ['bottom-left', 'Bottom - Left'], ['bottom-center', 'Bottom - Center'], ['bottom-right', 'Bottom - Right'],
];

const sortOptions = [
  ['placement_position', 'Placement & position'],
  ['newest', 'Newest first'],
  ['position_asc', 'Position (low → high)'],
  ['title_asc', 'Title (A–Z)'],
];

const numericStockOperators = ['gt', 'gte', 'eq', 'lte', 'lt'];
const controlClass = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-transparent focus:ring-2 focus:ring-orange-300';

function KpiCard({ label, value, hint, accent = 'text-gray-900', onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-sm transition hover:border-orange-300 hover:bg-orange-50/40"
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-1.5 text-xl font-bold sm:text-2xl ${accent}`}>{Number(value || 0).toLocaleString()}</p>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </button>
  );
}

function LinkedProductInfo({ banner, canViewProducts }) {
  if (banner.product) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
        {canViewProducts ? (
          <a href={`/admin/products/${banner.product.id}/edit`} className="font-medium text-orange-600 hover:underline">
            {banner.product.name}
          </a>
        ) : (
          <span className="font-medium text-orange-600">{banner.product.name}</span>
        )}
        {banner.product.sku && <span className="font-mono text-[11px] text-gray-400">({banner.product.sku})</span>}
        {banner.product.is_published === false && (
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">Unpublished</span>
        )}
      </div>
    );
  }
  if (banner.product_id) {
    return <p className="mt-0.5 text-xs text-orange-500">Product link attached</p>;
  }
  if (banner.link_url) {
    return <p className="mt-0.5 truncate max-w-[220px] text-xs text-gray-400">{banner.link_url}</p>;
  }
  return null;
}

export default function BannersIndex({
  banners,
  placements = {},
  styles = {},
  categories = [],
  filters = {},
  summary = null,
  total = 0,
  canAdd = false,
  canEdit = false,
  canDelete = false,
  canViewProducts = false,
}) {
  const [selected, setSelected] = useState([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [textPosition, setTextPosition] = useState('center-left');
  const [imagePosition, setImagePosition] = useState('center-center');
  const [imageOrientation, setImageOrientation] = useState('landscape');
  const [search, setSearch] = useState(filters.q || '');
  const [categoryFilter, setCategoryFilter] = useState(filters.category ? String(filters.category) : '');
  const [productStatus, setProductStatus] = useState(filters.product_status || 'all');
  const [bannerStatus, setBannerStatus] = useState(filters.banner_status || 'all');
  const [styleFilter, setStyleFilter] = useState(filters.style || 'all');
  const [imageType, setImageType] = useState(filters.image_type || 'all');
  const [bannerUsage, setBannerUsage] = useState(filters.banner_usage || 'all');
  const [stockOperator, setStockOperator] = useState(filters.stock_operator || 'any');
  const [stockValue, setStockValue] = useState(filters.stock_value ?? '');
  const [sort, setSort] = useState(filters.sort || 'placement_position');
  const [rowsPerPage, setRowsPerPage] = useState(String(filters.per_page || 24));

  useEffect(() => {
    setSearch(filters.q || '');
    setCategoryFilter(filters.category ? String(filters.category) : '');
    setProductStatus(filters.product_status || 'all');
    setBannerStatus(filters.banner_status || 'all');
    setStyleFilter(filters.style || 'all');
    setImageType(filters.image_type || 'all');
    setBannerUsage(filters.banner_usage || 'all');
    setStockOperator(filters.stock_operator || 'any');
    setStockValue(filters.stock_value ?? '');
    setSort(filters.sort || 'placement_position');
    setRowsPerPage(String(filters.per_page || 24));
    setSelected([]);
  }, [
    filters.q, filters.category, filters.product_status, filters.banner_status,
    filters.style, filters.image_type, filters.banner_usage, filters.stock_operator,
    filters.stock_value, filters.sort, filters.per_page, banners?.current_page,
  ]);

  const canBulk = canEdit || canDelete;
  const bannerRows = Array.isArray(banners) ? banners : (banners?.data || []);
  const shownCount = bannerRows.length;
  const filteredCount = Number(banners?.total ?? shownCount);
  const grandTotal = Number(total || filteredCount);

  const placementLabel = key => {
    if (key === 'hero') return 'Hero Slider';
    if (key === 'hero_side') return 'Hero Side Promo';
    if (key === 'middle') return 'Middle Banner';
    return placements?.[key] || key;
  };

  const filteredIds = bannerRows.map(banner => banner.id);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every(id => selected.includes(id));
  const toggleSelected = id => canBulk && setSelected(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  const selectAll = () => canBulk && setSelected(current => [...new Set([...current, ...filteredIds])]);
  const clearFilteredSelection = () => setSelected(current => current.filter(id => !filteredIds.includes(id)));
  const clearSelected = () => setSelected([]);

  const cleanPayload = payload => Object.fromEntries(
    Object.entries(payload).filter(([key, value]) => {
      if (value === '' || value === null || value === undefined) return false;
      if (key === 'product_status' && value === 'all') return false;
      if (key === 'banner_status' && value === 'all') return false;
      if (key === 'style' && value === 'all') return false;
      if (key === 'image_type' && value === 'all') return false;
      if (key === 'banner_usage' && value === 'all') return false;
      if (key === 'stock_operator' && value === 'any') return false;
      if (key === 'sort' && value === 'placement_position') return false;
      if (key === 'per_page' && String(value) === '24') return false;
      return true;
    })
  );

  const filterPayload = (overrides = {}) => ({
    q: search,
    category: categoryFilter,
    product_status: productStatus,
    banner_status: bannerStatus,
    style: styleFilter,
    image_type: imageType,
    banner_usage: bannerUsage,
    stock_operator: stockOperator,
    stock_value: numericStockOperators.includes(overrides.stock_operator ?? stockOperator) ? (overrides.stock_value ?? stockValue) : '',
    sort,
    per_page: rowsPerPage,
    ...overrides,
  });

  const navigateFilters = payload => {
    router.get('/admin/banners', cleanPayload(payload), {
      preserveState: true,
      preserveScroll: true,
      onSuccess: () => clearSelected(),
    });
  };

  const applyFilters = event => {
    event.preventDefault();
    navigateFilters(filterPayload());
  };

  const quickFilter = next => {
    navigateFilters(next);
  };

  const resetFilters = () => {
    setSearch('');
    setCategoryFilter('');
    setProductStatus('all');
    setBannerStatus('all');
    setStyleFilter('all');
    setImageType('all');
    setBannerUsage('all');
    setStockOperator('any');
    setStockValue('');
    setSort('placement_position');
    setRowsPerPage('24');
    router.get('/admin/banners', {}, {
      preserveState: true,
      preserveScroll: true,
      onSuccess: () => clearSelected(),
    });
  };

  const handleToggle = id => {
    if (!canEdit) return;
    router.patch(`/admin/banners/${id}/toggle`);
  };

  const handleDelete = banner => {
    if (!canDelete) return;
    const message = `Delete "${banner.title || 'this banner'}" permanently?`;
    if (typeof window?.showConfirm === 'function') {
      window.showConfirm(message, () => router.delete(`/admin/banners/${banner.id}`));
    } else {
      router.delete(`/admin/banners/${banner.id}`);
    }
  };

  const updateSelectedStatus = bulkAction => {
    if (!canEdit || selected.length === 0) return;
    const label = bulkAction === 'activate' ? 'Activate' : 'Hide';
    const proceed = () => router.patch('/admin/banners/bulk-status', { ids: selected, bulk_action: bulkAction }, {
      preserveScroll: true,
      onSuccess: () => clearSelected(),
    });
    if (typeof window?.showConfirm === 'function') {
      window.showConfirm(`${label} ${selected.length} selected banner(s)?`, proceed);
    } else {
      proceed();
    }
  };

  const deleteSelected = () => {
    if (!canDelete || selected.length === 0) return;
    const proceed = () => router.delete('/admin/banners/bulk-delete', { data: { ids: selected }, preserveScroll: true, onSuccess: () => clearSelected() });
    if (typeof window?.showConfirm === 'function') {
      window.showConfirm(`Permanently delete ${selected.length} selected banner(s)? This cannot be undone.`, proceed);
    } else {
      proceed();
    }
  };

  const updateSelectedPosition = () => {
    if (!canEdit || selected.length === 0) return;
    const proceed = () => router.patch('/admin/banners/bulk-position', {
      ids: selected,
      text_position: textPosition,
      image_position: imagePosition,
      image_orientation: imageOrientation,
    }, {
      preserveScroll: true,
      onSuccess: () => clearSelected(),
    });
    if (typeof window?.showConfirm === 'function') {
      window.showConfirm(`Apply these display settings to ${selected.length} selected banner(s)?`, proceed);
    } else {
      proceed();
    }
  };

  const activeAdvancedCount = [
    filters.category,
    filters.banner_status && filters.banner_status !== 'all' ? filters.banner_status : '',
    filters.banner_usage && filters.banner_usage !== 'all' ? filters.banner_usage : '',
    filters.style && filters.style !== 'all' ? filters.style : '',
    filters.product_status && filters.product_status !== 'all' ? filters.product_status : '',
    filters.image_type && filters.image_type !== 'all' ? filters.image_type : '',
    filters.stock_operator && filters.stock_operator !== 'any' ? filters.stock_operator : '',
    filters.sort && filters.sort !== 'placement_position' ? filters.sort : '',
  ].filter(Boolean).length;

  const filterChips = [
    filters.q ? { key: 'q', label: `Search: "${filters.q}"` } : null,
    filters.banner_status && filters.banner_status !== 'all' ? { key: 'banner_status', label: `Banner: ${filters.banner_status}`, reset: 'all' } : null,
    filters.banner_usage && filters.banner_usage !== 'all' ? { key: 'banner_usage', label: `Usage: ${placementLabel(filters.banner_usage)}`, reset: 'all' } : null,
    filters.style && filters.style !== 'all' ? { key: 'style', label: `Style: ${styles?.[filters.style] || filters.style}`, reset: 'all' } : null,
    filters.category ? { key: 'category', label: `Category: ${categories.find(c => String(c.id) === String(filters.category))?.name || `#${filters.category}`}`, reset: '' } : null,
    filters.product_status && filters.product_status !== 'all' ? { key: 'product_status', label: `Product: ${filters.product_status}`, reset: 'all' } : null,
    filters.image_type && filters.image_type !== 'all' ? { key: 'image_type', label: 'Primary image', reset: 'all' } : null,
    filters.stock_operator && filters.stock_operator !== 'any' ? { key: 'stock_operator', label: `Stock: ${filters.stock_operator}${filters.stock_value != null ? ` ${filters.stock_value}` : ''}`, reset: 'any' } : null,
    filters.sort && filters.sort !== 'placement_position' ? { key: 'sort', label: `Sort: ${sortOptions.find(([k]) => k === filters.sort)?.[1] || filters.sort}`, reset: 'placement_position' } : null,
  ].filter(Boolean);

  return (
    <>
      <Head title="Banners" />
      <AdminLayout title="Banners">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Banners & Sliders</h1>
              <p className="mt-1 text-sm text-gray-500">Manage homepage hero slides, promo blocks, styles, and product links.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!canAdd && !canEdit && !canDelete && (
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">Read-only view</span>
              )}
              {canAdd && (
                <a href="/admin/banners/create" className="inline-flex items-center gap-2 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14" /></svg>
                  Add Banner
                </a>
              )}
            </div>
          </div>

          {summary && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <KpiCard label="Total Banners" value={summary.total} hint="Reset filters" onClick={resetFilters} />
              <KpiCard label="Active" value={summary.active} accent="text-emerald-600" hint="Visible on store" onClick={() => quickFilter({ banner_status: 'active' })} />
              <KpiCard label="Hidden" value={summary.hidden} accent={summary.hidden > 0 ? 'text-amber-600' : 'text-gray-500'} hint="Paused from store" onClick={() => quickFilter({ banner_status: 'hidden' })} />
              <KpiCard label="Hero Slider" value={summary.hero} accent="text-blue-600" hint="Main slides" onClick={() => quickFilter({ banner_usage: 'hero' })} />
              <KpiCard label="Hero Side" value={summary.hero_side} hint="Promo card" onClick={() => quickFilter({ banner_usage: 'hero_side' })} />
              <KpiCard label="Middle Banner" value={summary.middle} hint={`${Number(summary.with_product || 0).toLocaleString()} linked`} onClick={() => quickFilter({ banner_usage: 'middle' })} />
            </div>
          )}

          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
            <form onSubmit={applyFilters} className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="flex-1">
                  <span className="mb-1.5 block text-xs font-semibold text-gray-600">Search banners, media, or products</span>
                  <input
                    type="search"
                    aria-label="Search banners"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder="Title, subtitle, SKU, category, URL, alt text, or #ID"
                    className={controlClass}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(open => !open)}
                    className="inline-flex items-center justify-center rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 sm:hidden"
                  >
                    Filters{activeAdvancedCount > 0 ? ` (${activeAdvancedCount})` : ''}
                  </button>
                  <button type="submit" className="flex-1 rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600 sm:flex-none">
                    Apply filters
                  </button>
                  <button type="button" onClick={resetFilters} className="rounded-xl bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-200">
                    Clear
                  </button>
                </div>
              </div>

              <div className={`${filtersOpen ? 'grid' : 'hidden sm:grid'} grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5`}>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Banner status</span>
                  <select aria-label="Banner status" value={bannerStatus} onChange={event => setBannerStatus(event.target.value)} className={controlClass}>
                    <option value="all">All banner statuses</option>
                    <option value="active">Active (visible)</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Banner usage</span>
                  <select aria-label="Banner usage" value={bannerUsage} onChange={event => setBannerUsage(event.target.value)} className={controlClass}>
                    <option value="all">All placements</option>
                    <option value="hero">Hero Slider</option>
                    <option value="hero_side">Hero Side Promo</option>
                    <option value="middle">Middle Banner</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Style</span>
                  <select aria-label="Banner style" value={styleFilter} onChange={event => setStyleFilter(event.target.value)} className={controlClass}>
                    <option value="all">All styles</option>
                    {Object.entries(styles).map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Category</span>
                  <select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)} className={controlClass}>
                    <option value="">All categories</option>
                    {categories.map(category => (
                      <option key={category.id} value={category.id}>{category.label || category.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Linked product status</span>
                  <select value={productStatus} onChange={event => setProductStatus(event.target.value)} className={controlClass}>
                    <option value="all">All product statuses</option>
                    <option value="published">Published</option>
                    <option value="unpublished">Unpublished</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Image type</span>
                  <select value={imageType} onChange={event => setImageType(event.target.value)} className={controlClass}>
                    <option value="all">All images</option>
                    <option value="primary">Primary only</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Stock comparison</span>
                  <select value={stockOperator} onChange={event => setStockOperator(event.target.value)} className={controlClass}>
                    <option value="any">Any stock</option>
                    <option value="in_stock">In stock</option>
                    <option value="out_of_stock">Out of stock</option>
                    <option value="gt">Greater than</option>
                    <option value="gte">Greater than or equal</option>
                    <option value="eq">Equal to</option>
                    <option value="lte">Less than or equal</option>
                    <option value="lt">Less than</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Stock value</span>
                  <input
                    type="number"
                    min="0"
                    value={stockValue}
                    onChange={event => setStockValue(event.target.value)}
                    disabled={!numericStockOperators.includes(stockOperator)}
                    placeholder="e.g. 10"
                    className={`${controlClass} disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400`}
                  />
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Sort</span>
                  <select aria-label="Sort banners" value={sort} onChange={event => setSort(event.target.value)} className={controlClass}>
                    {sortOptions.map(([key, label]) => (
                      <option key={key} value={key}>{label}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold text-gray-600">Rows per page</span>
                  <select value={rowsPerPage} onChange={event => setRowsPerPage(event.target.value)} className={controlClass}>
                    <option value="24">24</option>
                    <option value="48">48</option>
                    <option value="100">100</option>
                  </select>
                </label>
              </div>
            </form>

            {filterChips.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {filterChips.map(chip => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => navigateFilters(filterPayload({ [chip.key]: chip.reset ?? '', ...(chip.key === 'stock_operator' ? { stock_value: '' } : {}) }))}
                    className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100"
                  >
                    <span>{chip.label}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}

            <p className="mt-3 text-xs text-gray-400">
              Showing <span className="font-semibold text-gray-600">{shownCount}</span> of <span className="font-semibold text-gray-600">{filteredCount}</span> filtered banners
              {grandTotal !== filteredCount && <> from {grandTotal} total</>}
            </p>
          </div>

          {canBulk && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              {selected.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-700">{selected.length} selected</span>
                  {canEdit && (
                    <>
                      <button type="button" onClick={() => updateSelectedStatus('activate')} className="rounded-xl bg-green-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-green-700">Set Active</button>
                      <button type="button" onClick={() => updateSelectedStatus('deactivate')} className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50">Set Inactive</button>
                    </>
                  )}
                  {canDelete && (
                    <button type="button" onClick={deleteSelected} className="rounded-xl bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700">Delete Selected</button>
                  )}
                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-indigo-100 bg-indigo-50/60 p-1.5">
                      <select value={textPosition} onChange={event => setTextPosition(event.target.value)} className="rounded-lg border border-indigo-100 bg-white px-2 py-1.5 text-xs font-semibold text-indigo-900 outline-none">
                        {positionOptions.map(([value, label]) => <option key={value} value={value}>Text: {label}</option>)}
                      </select>
                      <select value={imagePosition} onChange={event => setImagePosition(event.target.value)} className="rounded-lg border border-indigo-100 bg-white px-2 py-1.5 text-xs font-semibold text-indigo-900 outline-none">
                        {positionOptions.map(([value, label]) => <option key={value} value={value}>Focus: {label}</option>)}
                      </select>
                      <select value={imageOrientation} onChange={event => setImageOrientation(event.target.value)} className="rounded-lg border border-indigo-100 bg-white px-2 py-1.5 text-xs font-semibold text-indigo-900 outline-none">
                        <option value="landscape">Landscape</option>
                        <option value="portrait">Portrait</option>
                        <option value="square">Square</option>
                      </select>
                      <button type="button" onClick={updateSelectedPosition} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-indigo-700">Apply Position</button>
                    </div>
                  )}
                  <button type="button" onClick={clearSelected} className="px-2 text-sm text-gray-500 hover:text-gray-800">Clear</button>
                </div>
              ) : (
                <button type="button" onClick={selectAll} disabled={bannerRows.length === 0} className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50">
                  Select all shown
                </button>
              )}
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="divide-y divide-gray-100 md:hidden">
              {bannerRows.length === 0 ? (
                <div className="space-y-3 px-5 py-12 text-center text-sm text-gray-500">
                  <p>{grandTotal === 0 ? 'No banners found.' : 'No banners match these filters.'}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {filterChips.length > 0 && (
                      <button type="button" onClick={resetFilters} className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                        Clear filters
                      </button>
                    )}
                    {canAdd && (
                      <a href="/admin/banners/create" className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600">
                        Add Banner
                      </a>
                    )}
                  </div>
                </div>
              ) : bannerRows.map(banner => (
                <div key={banner.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {canBulk && (
                        <input
                          type="checkbox"
                          checked={selected.includes(banner.id)}
                          onChange={() => toggleSelected(banner.id)}
                          className="mt-1 h-4 w-4 shrink-0 rounded accent-orange-500"
                          aria-label={`Select ${banner.title || 'banner'} card`}
                        />
                      )}
                      {banner.image ? (
                        <img src={imageUrl(banner.image, banner.title)} alt="" className="h-12 w-20 shrink-0 rounded-lg border border-gray-100 object-cover" />
                      ) : (
                        <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-xs text-gray-400">No image</div>
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-800">{banner.title || '—'}</p>
                        {banner.subtitle && <p className="mt-0.5 line-clamp-2 text-xs text-gray-400">{banner.subtitle}</p>}
                        <LinkedProductInfo banner={banner} canViewProducts={canViewProducts} />
                      </div>
                    </div>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => handleToggle(banner.id)}
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${banner.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}
                      >
                        {banner.is_active ? 'Active' : 'Hidden'}
                      </button>
                    ) : (
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${banner.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {banner.is_active ? 'Active' : 'Hidden'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-600">{placementLabel(banner.placement)}</span>
                    <span className="rounded-full bg-gray-100 px-2 py-0.5 capitalize">{banner.style}</span>
                    <span className="text-gray-500">Pos: {banner.position ?? 0}</span>
                  </div>

                  {(canEdit || canDelete) && (
                    <div className="flex gap-2">
                      {canEdit && (
                        <a href={`/admin/banners/${banner.id}/edit`} className="flex-1 rounded-xl bg-gray-100 px-3 py-2 text-center text-xs font-semibold text-gray-700 hover:bg-gray-200">
                          Edit
                        </a>
                      )}
                      {canDelete && (
                        <button type="button" onClick={() => handleDelete(banner)} className="flex-1 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-100">
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50/50">
                    {canBulk && (
                      <th className="w-12 px-5 py-3 text-left">
                        <input type="checkbox" checked={allFilteredSelected} onChange={event => event.target.checked ? selectAll() : clearFilteredSelection()} className="h-4 w-4 rounded accent-orange-500" aria-label="Select all shown banners" />
                      </th>
                    )}
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Banner</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Placement</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Style</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Position</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Status</th>
                    {(canEdit || canDelete) && (
                      <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-400">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {bannerRows.length === 0 ? (
                    <tr>
                      <td colSpan={(canBulk ? 1 : 0) + 5 + (canEdit || canDelete ? 1 : 0)} className="px-5 py-12 text-center text-gray-400">
                        <p>{grandTotal === 0 ? 'No banners found.' : 'No banners match these filters.'}</p>
                        {filterChips.length > 0 && (
                          <button type="button" onClick={resetFilters} className="mt-3 rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">
                            Clear filters
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : bannerRows.map(banner => (
                    <tr key={banner.id} className="transition-colors hover:bg-gray-50/50">
                      {canBulk && (
                        <td className="px-5 py-3.5">
                          <input type="checkbox" checked={selected.includes(banner.id)} onChange={() => toggleSelected(banner.id)} className="h-4 w-4 rounded accent-orange-500" aria-label={`Select ${banner.title || 'banner'}`} />
                        </td>
                      )}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {banner.image ? (
                            <img src={imageUrl(banner.image, banner.title)} alt="" className="h-10 w-20 shrink-0 rounded-lg border border-gray-100 object-cover" />
                          ) : (
                            <div className="flex h-10 w-20 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-xs text-gray-400">No image</div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-800">{banner.title || '—'}</p>
                            {banner.subtitle && <p className="max-w-[200px] truncate text-xs text-gray-400">{banner.subtitle}</p>}
                            <LinkedProductInfo banner={banner} canViewProducts={canViewProducts} />
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-600">{placementLabel(banner.placement)}</span>
                      </td>
                      <td className="px-5 py-3.5 capitalize text-gray-500">{banner.style}</td>
                      <td className="px-5 py-3.5 text-gray-500">{banner.position ?? 0}</td>
                      <td className="px-5 py-3.5">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => handleToggle(banner.id)}
                            className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${banner.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                          >
                            {banner.is_active ? 'Active' : 'Hidden'}
                          </button>
                        ) : (
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${banner.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                            {banner.is_active ? 'Active' : 'Hidden'}
                          </span>
                        )}
                      </td>
                      {(canEdit || canDelete) && (
                        <td className="px-5 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {canEdit && (
                              <a href={`/admin/banners/${banner.id}/edit`} className="rounded-lg bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-200">
                                Edit
                              </a>
                            )}
                            {canDelete && (
                              <button type="button" onClick={() => handleDelete(banner)} className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-600 transition-colors hover:bg-red-100">
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {banners?.links && banners.links.length > 3 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-gray-50 p-4">
                {banners.links.map((link, i) => (
                  link.url ? (
                    <button
                      key={i}
                      type="button"
                      onClick={() => router.get(link.url, {}, { preserveState: true, preserveScroll: true, onSuccess: () => clearSelected() })}
                      className={`h-9 min-w-9 rounded-xl px-3 text-sm font-medium transition-colors ${link.active ? 'bg-orange-500 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`}
                      dangerouslySetInnerHTML={{ __html: link.label }}
                    />
                  ) : (
                    <span key={i} className="flex h-9 min-w-9 items-center justify-center px-3 text-sm text-gray-300" dangerouslySetInnerHTML={{ __html: link.label }} />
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
