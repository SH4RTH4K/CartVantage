import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { imageUrl } from '@/lib/utils';

function confirmAction(message, callback) {
  if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
    window.showConfirm(message, callback);
    return;
  }
  callback();
}

function combinedStock(product) {
  if (!product) return 0;
  return (
    Number(product.stock_quantity || 0)
    + Number(product.sourced_stock_quantity || 0)
    + Number(product.variants_stock_sum || 0)
  );
}

function productHealthBadges(product) {
  const badges = [];
  if (!product.is_published) {
    badges.push({ label: 'Unpublished', tone: 'bg-amber-100 text-amber-800' });
  }
  const stock = combinedStock(product);
  if (stock <= 0 && !product.allow_backorder) {
    badges.push({ label: 'Out of stock', tone: 'bg-red-100 text-red-700' });
  } else if (Number(product.stock_quantity || 0) <= 0 && Number(product.sourced_stock_quantity || 0) > 0) {
    badges.push({ label: `Sourced (${product.sourced_stock_quantity})`, tone: 'bg-sky-100 text-sky-700' });
  }
  return badges;
}

export default function FlashSaleIndex({
  flashProducts = [],
  available,
  categories = [],
  q,
  filters = {},
  summary = {},
  endsAt,
  timerExpired = false,
  homepageLimit = 10,
  homepageFlashSaleEnabled = true,
  homepageFlashSaleOrder = 'manual',
  errors = {},
  canAdd = false,
  canEdit = false,
  canDelete = false,
  canViewProducts = false,
  canViewSettings = false,
}) {
  const initialQ = filters.q ?? q ?? '';
  const [search, setSearch] = useState(initialQ);
  const [categoryFilter, setCategoryFilter] = useState(filters.category ? String(filters.category) : '');
  const [productStatus, setProductStatus] = useState(filters.product_status || 'all');
  const [imageType, setImageType] = useState(filters.image_type || 'all');
  const [bannerUsage, setBannerUsage] = useState(filters.banner_usage || 'all');
  const [stockOperator, setStockOperator] = useState(filters.stock_operator || 'any');
  const [stockValue, setStockValue] = useState(filters.stock_value ?? '');
  const [priceAdjustment, setPriceAdjustment] = useState(filters.price_adjustment || '');
  const [sortFilter, setSortFilter] = useState(filters.sort || 'newest');
  const [rowsPerPage, setRowsPerPage] = useState(String(filters.per_page || 24));
  const [endTime, setEndTime] = useState(endsAt ? endsAt.replace(' ', 'T').slice(0, 16) : '');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedFlash, setSelectedFlash] = useState([]);
  const [selectedAvailable, setSelectedAvailable] = useState([]);

  const availableRows = available?.data || [];

  useEffect(() => {
    setSearch(filters.q ?? q ?? '');
    setCategoryFilter(filters.category ? String(filters.category) : '');
    setProductStatus(filters.product_status || 'all');
    setImageType(filters.image_type || 'all');
    setBannerUsage(filters.banner_usage || 'all');
    setStockOperator(filters.stock_operator || 'any');
    setStockValue(filters.stock_value ?? '');
    setPriceAdjustment(filters.price_adjustment || '');
    setSortFilter(filters.sort || 'newest');
    setRowsPerPage(String(filters.per_page || 24));
    setSelectedAvailable([]);
  }, [
    q,
    filters.q,
    filters.category,
    filters.product_status,
    filters.image_type,
    filters.banner_usage,
    filters.stock_operator,
    filters.stock_value,
    filters.price_adjustment,
    filters.sort,
    filters.per_page,
    availableRows,
  ]);

  useEffect(() => {
    setEndTime(endsAt ? endsAt.replace(' ', 'T').slice(0, 16) : '');
  }, [endsAt]);

  useEffect(() => {
    setSelectedFlash(prev => prev.filter(id => flashProducts.some(p => p.id === id)));
  }, [flashProducts]);

  const minEndTime = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const flashIds = flashProducts.map(product => product.id);
  const availableIds = availableRows.map(product => product.id);
  const allFlashSelected = flashIds.length > 0 && flashIds.every(id => selectedFlash.includes(id));
  const allAvailableSelected = availableIds.length > 0 && availableIds.every(id => selectedAvailable.includes(id));

  const numericStockOperators = ['gt', 'gte', 'eq', 'lte', 'lt'];
  const visitWithParams = (overrides = {}) => {
    const nextStockOp = overrides.stock_operator !== undefined ? overrides.stock_operator : stockOperator;
    const raw = {
      q: overrides.q !== undefined ? overrides.q : search,
      category: overrides.category !== undefined ? overrides.category : categoryFilter,
      product_status: overrides.product_status !== undefined ? overrides.product_status : productStatus,
      image_type: overrides.image_type !== undefined ? overrides.image_type : imageType,
      banner_usage: overrides.banner_usage !== undefined ? overrides.banner_usage : bannerUsage,
      stock_operator: nextStockOp,
      stock_value: numericStockOperators.includes(nextStockOp)
        ? (overrides.stock_value !== undefined ? overrides.stock_value : stockValue)
        : '',
      price_adjustment: overrides.price_adjustment !== undefined ? overrides.price_adjustment : priceAdjustment,
      sort: overrides.sort !== undefined ? overrides.sort : sortFilter,
      per_page: overrides.per_page !== undefined ? overrides.per_page : rowsPerPage,
    };

    const query = {};
    if (String(raw.q || '').trim() !== '') query.q = String(raw.q).trim();
    if (raw.category) query.category = raw.category;
    if (raw.product_status && raw.product_status !== 'all') query.product_status = raw.product_status;
    if (raw.image_type && raw.image_type !== 'all') query.image_type = raw.image_type;
    if (raw.banner_usage && raw.banner_usage !== 'all') query.banner_usage = raw.banner_usage;
    if (raw.stock_operator && raw.stock_operator !== 'any') query.stock_operator = raw.stock_operator;
    if (numericStockOperators.includes(raw.stock_operator) && raw.stock_value !== '' && raw.stock_value !== null) {
      query.stock_value = raw.stock_value;
    }
    if (raw.price_adjustment) query.price_adjustment = raw.price_adjustment;
    if (raw.sort && raw.sort !== 'newest') query.sort = raw.sort;
    if (String(raw.per_page) !== '24') query.per_page = raw.per_page;

    router.get('/admin/flash-sale', query, {
      preserveState: true,
      preserveScroll: true,
      onSuccess: () => setSelectedAvailable([]),
    });
  };

  const clearFilters = () => {
    setSearch('');
    setCategoryFilter('');
    setProductStatus('all');
    setImageType('all');
    setBannerUsage('all');
    setStockOperator('any');
    setStockValue('');
    setPriceAdjustment('');
    setSortFilter('newest');
    setRowsPerPage('24');
    router.get('/admin/flash-sale', {}, {
      preserveState: true,
      preserveScroll: true,
      onSuccess: () => setSelectedAvailable([]),
    });
  };

  const handleAdd = (productId) => {
    if (!canAdd) return;
    router.post(`/admin/flash-sale/${productId}`, {}, { preserveScroll: true });
  };

  const handleRemove = (product) => {
    if (!canDelete) return;
    confirmAction(`Remove "${product.name}" from Flash Sale?`, () => {
      router.delete(`/admin/flash-sale/${product.id}`, { preserveScroll: true });
    });
  };

  const handleSaveEndTime = () => {
    if (!canEdit) return;
    router.put('/admin/flash-sale/ends-at', { flash_sale_ends_at: endTime }, { preserveScroll: true });
  };

  const primaryImage = (product) => {
    const img = (product.images || []).find(i => i.is_primary) || (product.images || [])[0];
    return imageUrl(img?.path, product.name);
  };

  const supplierProduct = (product) => {
    const link = product.supplier_links?.[0] || product.supplierLinks?.[0];
    return link?.supplier_product || link?.supplierProduct || null;
  };

  const supplierName = (product) => supplierProduct(product)?.supplier?.name || '';
  const supplierCode = (product) => {
    const source = supplierProduct(product);
    return product.sku || source?.product_code || source?.supplier_product_id || '';
  };

  const productMeta = (product) => {
    const supplier = supplierName(product);
    const code = supplierCode(product);
    return [
      supplier ? `Supplier: ${supplier}` : null,
      code ? `Code: ${code}` : null,
    ].filter(Boolean).join(' | ');
  };

  const money = (value) => `৳${Number(value || 0).toLocaleString()}`;
  const productDiscount = (product) => {
    const regular = Number(product.regular_price) || 0;
    const sale = Number(product.sale_price) || 0;
    if (sale <= 0 || regular <= sale) return null;

    const amount = regular - sale;
    return {
      amount,
      percent: Math.round((amount / regular) * 100),
    };
  };

  const toggleSelected = (id, selected, setSelected) => {
    setSelected(selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id]);
  };

  const toggleAllFlash = () => {
    setSelectedFlash(allFlashSelected ? [] : flashIds);
  };

  const toggleAllAvailable = () => {
    setSelectedAvailable(allAvailableSelected ? [] : availableIds);
  };

  const bulk = (ids, action, setSelected) => {
    if (ids.length === 0) return;
    if (action === 'add' && !canAdd) return;
    if (action === 'remove' && !canDelete) return;
    router.post('/admin/flash-sale/bulk', { ids, bulk_action: action }, {
      preserveScroll: true,
      onSuccess: () => setSelected([]),
    });
  };

  const removeSelectedFlash = () => {
    if (!canDelete || selectedFlash.length === 0) return;
    confirmAction(`Remove ${selectedFlash.length} selected product(s) from Flash Sale?`, () => {
      bulk(selectedFlash, 'remove', setSelectedFlash);
    });
  };

  const moveFlashProduct = (productId, direction) => {
    if (!canEdit) return;
    const currentIndex = flashProducts.findIndex(product => product.id === productId);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= flashProducts.length) return;

    const order = flashProducts.map(product => product.id);
    [order[currentIndex], order[targetIndex]] = [order[targetIndex], order[currentIndex]];
    router.put('/admin/flash-sale/reorder', { order }, { preserveScroll: true });
  };

  const activeChips = [];
  if (String(initialQ).trim() !== '') activeChips.push({ key: 'q', label: `Search: "${initialQ}"`, clear: () => visitWithParams({ q: '' }) });
  if (filters.category) {
    const catName = categories.find(c => String(c.id) === String(filters.category))?.name || `#${filters.category}`;
    activeChips.push({ key: 'category', label: `Category: ${catName}`, clear: () => visitWithParams({ category: '' }) });
  }
  if ((filters.product_status || 'all') !== 'all') activeChips.push({ key: 'status', label: `Status: ${filters.product_status}`, clear: () => visitWithParams({ product_status: 'all' }) });
  if ((filters.image_type || 'all') !== 'all') activeChips.push({ key: 'image_type', label: 'Primary image', clear: () => visitWithParams({ image_type: 'all' }) });
  if ((filters.banner_usage || 'all') !== 'all') activeChips.push({ key: 'banner_usage', label: `Banner: ${filters.banner_usage}`, clear: () => visitWithParams({ banner_usage: 'all' }) });
  if ((filters.stock_operator || 'any') !== 'any') activeChips.push({ key: 'stock', label: `Stock: ${filters.stock_operator}${numericStockOperators.includes(filters.stock_operator) && filters.stock_value !== null ? ` ${filters.stock_value}` : ''}`, clear: () => visitWithParams({ stock_operator: 'any', stock_value: '' }) });
  if (filters.price_adjustment) activeChips.push({ key: 'price', label: `Pricing: ${filters.price_adjustment}`, clear: () => visitWithParams({ price_adjustment: '' }) });
  if ((filters.sort || 'newest') !== 'newest') activeChips.push({ key: 'sort', label: `Sort: ${filters.sort}`, clear: () => visitWithParams({ sort: 'newest' }) });

  const advancedCount = [
    categoryFilter !== '',
    productStatus !== 'all',
    imageType !== 'all',
    bannerUsage !== 'all',
    stockOperator !== 'any',
    priceAdjustment !== '',
    sortFilter !== 'newest',
    rowsPerPage !== '24',
  ].filter(Boolean).length;

  const isReadOnly = !canAdd && !canEdit && !canDelete;

  return (
    <>
      <Head title="Flash Sale" />
      <AdminLayout title="Flash Sale">
        <div className="space-y-6">
          {/* Header & Read-only Indicator */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500">Manage curated Flash Sale products, display priority, and countdown schedule.</p>
            {isReadOnly && (
              <span className="rounded-xl bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-600">
                Read-only view
              </span>
            )}
          </div>

          {!homepageFlashSaleEnabled && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
              Homepage Flash Sale section is currently hidden in Homepage Settings.
            </div>
          )}

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-gray-500">Flash Sale Items</p>
              <p className="mt-1 text-2xl font-bold text-gray-900">{summary.flash_total ?? flashProducts.length}</p>
              <p className="mt-0.5 text-[11px] text-gray-400">
                Shows up to {homepageLimit} ({homepageFlashSaleOrder === 'newest' ? 'Newest' : 'Manual'} order)
              </p>
            </div>
            <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-gray-500">Published &amp; Live</p>
              <p className="mt-1 text-2xl font-bold text-green-600">
                {summary.flash_live ?? flashProducts.filter(p => p.is_published).length}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">Visible on storefront</p>
            </div>
            <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-gray-500">Needs Attention</p>
              <p className={`mt-1 text-2xl font-bold ${(summary.flash_needs_attention ?? 0) > 0 ? 'text-amber-600' : 'text-gray-800'}`}>
                {summary.flash_needs_attention ?? 0}
              </p>
              <p className="mt-0.5 text-[11px] text-gray-400">Unpublished or 0 stock</p>
            </div>
            <button
              type="button"
              onClick={clearFilters}
              className="cursor-pointer rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-sm transition-colors hover:border-orange-200"
            >
              <p className="text-xs font-medium text-gray-500">Available Pool</p>
              <p className="mt-1 text-2xl font-bold text-orange-600">{summary.available_total ?? available?.total ?? availableRows.length}</p>
              <p className="mt-0.5 text-[11px] text-gray-400">Reset catalog filters</p>
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
            <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
              <h3 className="mb-3 font-semibold text-gray-900">Flash Sale Timer</h3>
              {timerExpired && (
                <div className="mb-3 rounded-xl border border-red-100 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
                  The saved timer has expired. Set a future date/time to show Flash Sale on the storefront.
                </div>
              )}
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-3">
                  <input type="datetime-local" value={endTime} min={minEndTime} onChange={e => setEndTime(e.target.value)}
                    className={`rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 ${errors.flash_sale_ends_at ? 'border-red-300' : 'border-gray-200'}`} />
                  <button type="button" onClick={handleSaveEndTime} className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600">Save</button>
                  {endTime && (
                    <button type="button" onClick={() => { setEndTime(''); router.put('/admin/flash-sale/ends-at', { flash_sale_ends_at: '' }, { preserveScroll: true }); }}
                      className="px-3 py-2 text-sm text-gray-500 hover:text-gray-700">Clear</button>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm font-medium text-gray-700">
                  {endsAt || 'No countdown deadline configured'}
                </div>
              )}
              {errors.flash_sale_ends_at && <p className="mt-2 text-xs font-medium text-red-600">{errors.flash_sale_ends_at}</p>}
              <p className="mt-3 text-xs text-gray-400">This countdown appears in the Flash Sale homepage section for both storefront templates.</p>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-orange-50 p-5">
              <h3 className="font-semibold text-gray-900">How It Works</h3>
              <p className="mt-2 text-sm leading-6 text-gray-600">Add products, set the timer, then use Homepage Settings to show/hide the section, choose product limit, and choose manual or newest order.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {canViewSettings && (
                  <a href="/admin/settings" className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-orange-600 shadow-sm">Homepage Settings</a>
                )}
                <a href="/" target="_blank" rel="noreferrer" className="rounded-xl bg-[#1f2430] px-4 py-2 text-sm font-semibold text-white">Preview Storefront</a>
              </div>
            </div>
          </div>

          {/* Flash Sale Products */}
          <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-gray-50 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-semibold text-gray-900">Flash Sale Products ({flashProducts.length})</h3>
                <p className="mt-1 text-xs text-gray-400">Use arrows for manual order. Homepage can use this order.</p>
              </div>
              {canDelete && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedFlash.length > 0 && <span className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-700">{selectedFlash.length} selected</span>}
                  <button type="button" disabled={selectedFlash.length === 0} onClick={removeSelectedFlash}
                    className="rounded-xl bg-red-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:bg-red-50 disabled:text-red-300">Remove selected</button>
                  {selectedFlash.length > 0 && <button type="button" onClick={() => setSelectedFlash([])} className="px-2 text-sm text-gray-500 hover:text-gray-800">Clear</button>}
                </div>
              )}
            </div>

            {canDelete && flashProducts.length > 0 && (
              <div className="flex items-center justify-between border-b border-gray-100 bg-gray-50/70 px-4 py-2.5 text-xs text-gray-600 lg:hidden">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={allFlashSelected} onChange={toggleAllFlash} className="h-4 w-4 rounded accent-orange-500" aria-label="Select all flash sale products" />
                  <span>Select all ({flashProducts.length})</span>
                </label>
              </div>
            )}

            {/* Mobile & Tablet Card List (<1024px) */}
            <div className="divide-y divide-gray-100 lg:hidden">
              {flashProducts.length === 0 ? (
                <div className="px-5 py-12 text-center text-gray-400">No products in flash sale yet.</div>
              ) : flashProducts.map((product, index) => {
                const discount = productDiscount(product);
                const badges = productHealthBadges(product);
                return (
                  <div key={product.id} className={`space-y-3 p-4 ${selectedFlash.includes(product.id) ? 'bg-orange-50/40' : ''}`}>
                    <div className="flex items-start gap-3">
                      {canDelete && (
                        <input
                          type="checkbox"
                          checked={selectedFlash.includes(product.id)}
                          onChange={() => toggleSelected(product.id, selectedFlash, setSelectedFlash)}
                          className="mt-1 h-4 w-4 shrink-0 rounded accent-orange-500"
                          aria-label={`Select ${product.name}`}
                        />
                      )}
                      <img src={primaryImage(product)} alt="" className="h-12 w-12 shrink-0 rounded-xl border border-gray-100 object-cover" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-mono text-gray-400">#{index + 1}</span>
                          {canViewProducts ? (
                            <a href={`/admin/products/${product.id}/edit`} className="truncate font-semibold text-orange-600 hover:underline">{product.name}</a>
                          ) : (
                            <p className="truncate font-semibold text-gray-800">{product.name}</p>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
                          <span>{money(product.regular_price)}{product.sale_price ? ` → ${money(product.sale_price)}` : ''}</span>
                          {discount && (
                            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-extrabold text-orange-600 ring-1 ring-orange-100">
                              Save {money(discount.amount)} ({discount.percent}% off)
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
                          <span>{product.sku || supplierCode(product) || '-'}</span>
                          <span>·</span>
                          <span>{product.category?.name || 'No category'}</span>
                          <span>· Stock: {combinedStock(product)}</span>
                          {badges.map(b => (
                            <span key={b.label} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${b.tone}`}>{b.label}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                    {(canEdit || canDelete) && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canEdit && (
                          <>
                            <button type="button" disabled={index === 0} onClick={() => moveFlashProduct(product.id, -1)} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-500 disabled:opacity-30">↑</button>
                            <button type="button" disabled={index === flashProducts.length - 1} onClick={() => moveFlashProduct(product.id, 1)} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-500 disabled:opacity-30">↓</button>
                          </>
                        )}
                        {canDelete && (
                          <button type="button" onClick={() => handleRemove(product)} className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-100">Remove</button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Grid (>=1024px) */}
            <div className="hidden lg:block overflow-x-auto">
              <div className="min-w-[1000px]">
                <div className="grid grid-cols-[44px_54px_84px_minmax(280px,1fr)_120px_160px_200px] items-center bg-gray-50/70 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-400">
                  <div>
                    {canDelete && (
                      <input type="checkbox" checked={allFlashSelected} onChange={toggleAllFlash} disabled={flashProducts.length === 0} className="h-4 w-4 rounded accent-orange-500 disabled:opacity-40" aria-label="Select all flash sale products" />
                    )}
                  </div>
                  <div>SL</div>
                  <div>Image</div>
                  <div>Product</div>
                  <div>SKU</div>
                  <div>Category</div>
                  <div className="text-right">Action</div>
                </div>
                <div className="divide-y divide-gray-50">
                  {flashProducts.length === 0 ? (
                    <div className="px-5 py-12 text-center text-gray-400">No products in flash sale yet.</div>
                  ) : flashProducts.map((product, index) => {
                    const discount = productDiscount(product);
                    const badges = productHealthBadges(product);
                    return (
                      <div key={product.id} className={`grid grid-cols-[44px_54px_84px_minmax(280px,1fr)_120px_160px_200px] items-center px-5 py-3.5 transition-colors hover:bg-gray-50/50 ${selectedFlash.includes(product.id) ? 'bg-orange-50/40' : ''}`}>
                        <div>
                          {canDelete && (
                            <input type="checkbox" checked={selectedFlash.includes(product.id)} onChange={() => toggleSelected(product.id, selectedFlash, setSelectedFlash)} className="h-4 w-4 rounded accent-orange-500" aria-label={`Select ${product.name}`} />
                          )}
                        </div>
                        <div className="text-sm text-gray-500">{index + 1}</div>
                        <img src={primaryImage(product)} alt="" className="h-11 w-11 shrink-0 rounded-xl border border-gray-100 object-cover" />
                        <div className="min-w-0 flex-1 pr-3">
                          {canViewProducts ? (
                            <a href={`/admin/products/${product.id}/edit`} className="block truncate font-semibold text-orange-600 hover:underline">{product.name}</a>
                          ) : (
                            <p className="truncate font-semibold text-gray-800">{product.name}</p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-400">
                            <span>{money(product.regular_price)}{product.sale_price ? ` → ${money(product.sale_price)}` : ''}</span>
                            <span>· Stock: {combinedStock(product)}</span>
                            {discount && (
                              <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-extrabold text-orange-600 ring-1 ring-orange-100">
                                Save {money(discount.amount)} ({discount.percent}% off)
                              </span>
                            )}
                            {badges.map(b => (
                              <span key={b.label} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${b.tone}`}>{b.label}</span>
                            ))}
                          </div>
                        </div>
                        <div className="truncate text-sm text-gray-600">{product.sku || supplierCode(product) || '-'}</div>
                        <div className="truncate text-sm text-gray-600">{product.category?.name || 'No category'}</div>
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && (
                            <>
                              <button type="button" disabled={index === 0} onClick={() => moveFlashProduct(product.id, -1)} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-500 disabled:opacity-30">↑</button>
                              <button type="button" disabled={index === flashProducts.length - 1} onClick={() => moveFlashProduct(product.id, 1)} className="grid h-8 w-8 place-items-center rounded-lg border border-gray-200 text-gray-500 disabled:opacity-30">↓</button>
                            </>
                          )}
                          {canDelete && (
                            <button type="button" onClick={() => handleRemove(product)} className="ml-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-100">Remove</button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Add Products */}
          <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="border-b border-gray-50 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-semibold text-gray-900">Add Products</h3>
                  <p className="mt-1 text-xs text-gray-400">Filter by local product details, subcategories, combined stock, supplier info, media, and banner usage.</p>
                </div>
                {canAdd && (
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedAvailable.length > 0 && <span className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-700">{selectedAvailable.length} selected</span>}
                    <button type="button" disabled={selectedAvailable.length === 0} onClick={() => bulk(selectedAvailable, 'add', setSelectedAvailable)}
                      className="rounded-xl bg-orange-500 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-orange-100 disabled:text-orange-300">Add selected</button>
                    {selectedAvailable.length > 0 && <button type="button" onClick={() => setSelectedAvailable([])} className="px-2 text-sm text-gray-500 hover:text-gray-800">Clear</button>}
                  </div>
                )}
              </div>

              <form onSubmit={e => { e.preventDefault(); visitWithParams(); }} className="mt-4 space-y-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-end gap-2.5">
                  <label className="min-w-[220px] flex-1">
                    <span className="mb-1.5 block text-xs font-semibold text-gray-600">Search media or products</span>
                    <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, #id, SKU, supplier, product code, or image alt"
                      className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-orange-300" />
                  </label>
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(prev => !prev)}
                    className="rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-100 lg:hidden"
                  >
                    Filters{advancedCount > 0 ? ` (${advancedCount})` : ''}
                  </button>
                  <button type="submit" className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600">Apply filters</button>
                  {activeChips.length > 0 && (
                    <button type="button" onClick={clearFilters} className="rounded-xl bg-gray-100 px-4 py-2.5 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-200">Clear</button>
                  )}
                </div>

                <div className={`${filtersOpen ? 'grid' : 'hidden'} lg:grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 pt-1`}>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Category</span>
                    <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
                      <option value="">All categories</option>
                      {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Status</span>
                    <select value={productStatus} onChange={e => setProductStatus(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
                      <option value="all">All statuses</option>
                      <option value="published">Published</option>
                      <option value="unpublished">Unpublished</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Image type</span>
                    <select value={imageType} onChange={e => setImageType(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
                      <option value="all">All images</option>
                      <option value="primary">Primary only</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Banner usage</span>
                    <select value={bannerUsage} onChange={e => setBannerUsage(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
                      <option value="all">All banner usage</option>
                      <option value="hero">In Hero Slider</option>
                      <option value="hero_side">In Hero Side Promo</option>
                      <option value="middle">In Middle Banner</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Stock comparison</span>
                    <select value={stockOperator} onChange={e => setStockOperator(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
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
                    <input type="number" min="0" value={stockValue} onChange={e => setStockValue(e.target.value)} disabled={!numericStockOperators.includes(stockOperator)} placeholder="e.g. 10"
                      className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-orange-300" />
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Price adjustment</span>
                    <select value={priceAdjustment} onChange={e => setPriceAdjustment(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
                      <option value="">Any pricing</option>
                      <option value="custom">Any custom adjustment</option>
                      <option value="fixed">Fixed discount</option>
                      <option value="percent">Percentage discount</option>
                      <option value="regular">Regular-price adjustment</option>
                      <option value="untracked_discount">Untracked sale discount</option>
                      <option value="none">No custom adjustment</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Sort</span>
                    <select value={sortFilter} onChange={e => setSortFilter(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
                      <option value="newest">Newest first</option>
                      <option value="discount_desc">Highest discount</option>
                      <option value="price_asc">Price (low to high)</option>
                      <option value="price_desc">Price (high to low)</option>
                      <option value="stock_desc">Highest stock</option>
                      <option value="name_asc">Name (A-Z)</option>
                    </select>
                  </label>
                  <label>
                    <span className="mb-1 block text-xs font-semibold text-gray-600">Rows per page</span>
                    <select value={rowsPerPage} onChange={e => setRowsPerPage(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 outline-none">
                      <option value="24">24</option>
                      <option value="48">48</option>
                      <option value="100">100</option>
                    </select>
                  </label>
                </div>

                {activeChips.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {activeChips.map(chip => (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={chip.clear}
                        className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-700 hover:bg-orange-100"
                      >
                        <span>{chip.label}</span>
                        <span aria-hidden="true">&times;</span>
                      </button>
                    ))}
                  </div>
                )}
              </form>
            </div>

            {canAdd && availableRows.length > 0 && (
              <div className="flex items-center justify-between border-b border-gray-100 bg-gray-50/70 px-4 py-2.5 text-xs text-gray-600 lg:hidden">
                <label className="flex items-center gap-2 font-medium">
                  <input type="checkbox" checked={allAvailableSelected} onChange={toggleAllAvailable} className="h-4 w-4 rounded accent-orange-500" aria-label="Select all available products" />
                  <span>Select all ({availableRows.length})</span>
                </label>
                <span>{available?.total ?? availableRows.length} results</span>
              </div>
            )}

            {/* Mobile & Tablet Available Cards (<1024px) */}
            <div className="divide-y divide-gray-100 lg:hidden">
              {availableRows.length === 0 ? (
                <div className="space-y-3 px-5 py-10 text-center">
                  <p className="text-sm text-gray-400">No available products found.</p>
                  {activeChips.length > 0 && (
                    <button type="button" onClick={clearFilters} className="rounded-xl bg-gray-100 px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200">
                      Reset filters
                    </button>
                  )}
                </div>
              ) : availableRows.map(product => {
                const discount = productDiscount(product);
                const badges = productHealthBadges(product);
                return (
                  <div key={product.id} className={`space-y-3 p-4 ${selectedAvailable.includes(product.id) ? 'bg-orange-50/40' : ''}`}>
                    <div className="flex items-start gap-3">
                      {canAdd && (
                        <input
                          type="checkbox"
                          checked={selectedAvailable.includes(product.id)}
                          onChange={() => toggleSelected(product.id, selectedAvailable, setSelectedAvailable)}
                          className="mt-1 h-4 w-4 shrink-0 rounded accent-orange-500"
                          aria-label={`Select ${product.name}`}
                        />
                      )}
                      <img src={primaryImage(product)} alt="" className="h-11 w-11 shrink-0 rounded-xl border border-gray-100 object-cover" />
                      <div className="min-w-0 flex-1">
                        {canViewProducts ? (
                          <a href={`/admin/products/${product.id}/edit`} className="block truncate font-semibold text-orange-600 hover:underline">{product.name}</a>
                        ) : (
                          <p className="truncate font-semibold text-gray-800">{product.name}</p>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-500">
                          <span>{money(product.regular_price)}{product.sale_price ? ` → ${money(product.sale_price)}` : ''}</span>
                          {discount && (
                            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-extrabold text-orange-600 ring-1 ring-orange-100">
                              Save {money(discount.amount)} ({discount.percent}% off)
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-400">
                          <span>{product.sku || supplierCode(product) || '-'}</span>
                          <span>·</span>
                          <span>{product.category?.name || '-'}</span>
                          <span>· Stock: {combinedStock(product)}</span>
                          {badges.map(b => (
                            <span key={b.label} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${b.tone}`}>{b.label}</span>
                          ))}
                        </div>
                        {productMeta(product) && <p className="mt-0.5 truncate text-xs text-gray-400">{productMeta(product)}</p>}
                      </div>
                    </div>
                    {canAdd && (
                      <div className="flex justify-end">
                        <button type="button" onClick={() => handleAdd(product.id)} className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-medium text-orange-600 transition-colors hover:bg-orange-100">+ Add</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Grid (>=1024px) */}
            <div className="hidden lg:block overflow-x-auto">
              <div className="min-w-[1000px]">
                <div className="grid grid-cols-[44px_54px_84px_minmax(280px,1fr)_120px_160px_160px] items-center bg-gray-50/70 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-gray-400">
                  <div>
                    {canAdd && (
                      <input type="checkbox" checked={allAvailableSelected} onChange={toggleAllAvailable} disabled={availableRows.length === 0} className="h-4 w-4 rounded accent-orange-500 disabled:opacity-40" aria-label="Select all available products" />
                    )}
                  </div>
                  <div>SL</div>
                  <div>Image</div>
                  <div>Product</div>
                  <div>SKU</div>
                  <div>Category</div>
                  <div className="text-right">Action</div>
                </div>
                <div className="divide-y divide-gray-50">
                  {availableRows.length === 0 ? (
                    <div className="space-y-3 px-5 py-10 text-center">
                      <p className="text-sm text-gray-400">No available products found.</p>
                      {activeChips.length > 0 && (
                        <button type="button" onClick={clearFilters} className="rounded-xl bg-gray-100 px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200">
                          Reset filters
                        </button>
                      )}
                    </div>
                  ) : availableRows.map((product, index) => {
                    const discount = productDiscount(product);
                    const badges = productHealthBadges(product);
                    return (
                      <div key={product.id} className={`grid grid-cols-[44px_54px_84px_minmax(280px,1fr)_120px_160px_160px] items-center px-5 py-3.5 transition-colors hover:bg-gray-50/50 ${selectedAvailable.includes(product.id) ? 'bg-orange-50/40' : ''}`}>
                        <div>
                          {canAdd && (
                            <input type="checkbox" checked={selectedAvailable.includes(product.id)} onChange={() => toggleSelected(product.id, selectedAvailable, setSelectedAvailable)} className="h-4 w-4 rounded accent-orange-500" aria-label={`Select ${product.name}`} />
                          )}
                        </div>
                        <div className="text-sm text-gray-500">{index + 1}</div>
                        <img src={primaryImage(product)} alt="" className="h-10 w-10 shrink-0 rounded-xl border border-gray-100 object-cover" />
                        <div className="min-w-0 pr-3">
                          {canViewProducts ? (
                            <a href={`/admin/products/${product.id}/edit`} className="block truncate font-semibold text-orange-600 hover:underline">{product.name}</a>
                          ) : (
                            <p className="truncate font-semibold text-gray-800">{product.name}</p>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-gray-400">
                            <span>{money(product.regular_price)}{product.sale_price ? ` → ${money(product.sale_price)}` : ''}</span>
                            <span>· Stock: {combinedStock(product)}</span>
                            {discount && (
                              <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-extrabold text-orange-600 ring-1 ring-orange-100">
                                Save {money(discount.amount)} ({discount.percent}% off)
                              </span>
                            )}
                            {badges.map(b => (
                              <span key={b.label} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${b.tone}`}>{b.label}</span>
                            ))}
                          </div>
                          {productMeta(product) && <p className="mt-0.5 truncate text-xs text-gray-400">{productMeta(product)}</p>}
                        </div>
                        <div className="truncate text-sm text-gray-600">{product.sku || supplierCode(product) || '-'}</div>
                        <div className="truncate text-sm text-gray-600">{product.category?.name || '-'}</div>
                        <div className="flex justify-end">
                          {canAdd && (
                            <button type="button" onClick={() => handleAdd(product.id)} className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-medium text-orange-600 transition-colors hover:bg-orange-100">+ Add</button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {available?.links && available.links.length > 3 && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-gray-50 p-4">
                {available.links.map((link, i) => (
                  link.url ? (
                    <button key={i} type="button" onClick={() => router.get(link.url, {}, { preserveState: true, preserveScroll: true })} className={`h-9 min-w-9 rounded-xl px-3 text-sm font-medium transition-colors ${link.active ? 'bg-orange-500 text-white' : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'}`} dangerouslySetInnerHTML={{ __html: link.label }} />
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
