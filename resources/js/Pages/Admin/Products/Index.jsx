import AdminLayout from '@/Layouts/AdminLayout';
import CategoryPicker from '@/Components/Admin/CategoryPicker';
import { Head, router, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';

const EMPTY_FILTERS = {
  q: '',
  category: '',
  exclude_category: '',
  category_scope: 'all',
  supplier: '',
  source: '',
  sourcing: '',
  status: '',
  stock: '',
  type: '',
  flag: '',
  health: '',
  image_status: '',
  min_price: '',
  max_price: '',
};

export function catalogParameters(filters) {
  return Object.fromEntries(
    Object.entries(filters).filter(
      ([key, value]) => value !== '' && value !== null && value !== undefined && !(key === 'category_scope' && value === 'all')
    )
  );
}

function ProductPrice({ product, money }) {
  const hasDiscount = product.sale_price != null && Number(product.sale_price) < Number(product.regular_price);
  const discountPct = Number(product.discount_percent || 0);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <p className="font-bold text-slate-900 tabular-nums">{money(product.price)}</p>
        {hasDiscount && discountPct > 0 && (
          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
            {`-${discountPct}%`}
          </span>
        )}
      </div>
      {hasDiscount && (
        <p className="text-xs text-gray-400 line-through mt-0.5 tabular-nums">{money(product.regular_price)}</p>
      )}
      <details className="text-xs mt-2">
        <summary className="text-gray-400 cursor-pointer hover:text-orange-600">Price details</summary>
        <dl className="space-y-1 mt-2">
          {[
            ['Regular', product.regular_price],
            ['Selling', product.selling_price],
            ['Discounted', product.sale_price],
            ['Minimum', product.minimum_price],
            ['Maximum', product.maximum_price],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3">
              <dt className="text-gray-400">{label}</dt>
              <dd className="text-gray-700 tabular-nums">
                {value == null ? (label === 'Discounted' ? 'No discount' : 'Not set') : money(value)}
              </dd>
            </div>
          ))}
        </dl>
        {product.price_details_source && (
          <p className="text-[10px] text-gray-400 mt-2 max-w-44">
            {product.price_details_source === 'supplier_snapshot'
              ? 'Includes last calculated supplier prices.'
              : 'Includes estimates from current supplier rules.'}
          </p>
        )}
      </details>
    </div>
  );
}

function ProductStock({ product }) {
  const quantity = Number(product.available_stock_quantity ?? product.stock_quantity) || 0;

  return (
    <div>
      <p className="font-semibold text-slate-800 tabular-nums">{quantity.toLocaleString()}</p>
      <p className={`text-[10px] mt-1 ${quantity === 0 ? 'text-red-600' : quantity <= 5 ? 'text-amber-700' : 'text-emerald-700'}`}>
        {quantity === 0 ? 'Out of stock' : quantity <= 5 ? 'In stock · low' : 'In stock'}
      </p>
      <p className="mt-1 text-[10px] text-gray-500">Current stock: {Number(product.stock_quantity || 0).toLocaleString()}</p>
      <p className="mt-1 text-[10px] text-gray-500">Locally received: {Number(product.sourced_stock_quantity || 0).toLocaleString()}</p>
      {product.supplier_stock_quantity != null && (
        <p className="mt-1 text-[10px] text-gray-500">Supplier availability: {Number(product.supplier_stock_quantity).toLocaleString()}</p>
      )}
      {product.allow_backorder && (
        <span className="mt-2 inline-flex rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">
          Sourcing enabled
        </span>
      )}
    </div>
  );
}

function ProductVisibility({ product, onToggle, canEdit, busy }) {
  const style = `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
    product.is_published ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
  }`;
  const content = (
    <>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {product.is_published ? 'Published' : 'Draft'}
    </>
  );

  return canEdit ? (
    <button
      type="button"
      disabled={busy}
      onClick={() => onToggle(product)}
      aria-label={`${product.is_published ? 'Set to draft' : 'Publish'} ${product.name}`}
      className={`${style} disabled:opacity-50`}
    >
      {content}
    </button>
  ) : (
    <span className={style}>{content}</span>
  );
}

function ProductBadges({ product }) {
  const badges = [];
  if (product.is_flash_sale) badges.push(['Flash Sale', 'bg-rose-50 text-rose-700']);
  if (product.is_featured) badges.push(['Featured', 'bg-orange-50 text-orange-700']);
  if (product.is_best_seller) badges.push(['Best Seller', 'bg-amber-50 text-amber-800']);
  if (product.is_new_arrival) badges.push(['New', 'bg-sky-50 text-sky-700']);
  if (product.is_free_shipping) badges.push(['Free Ship', 'bg-teal-50 text-teal-700']);
  if (product.has_video) badges.push(['Video', 'bg-indigo-50 text-indigo-700']);
  if (product.images_count === 0) {
    badges.push(['No image', 'bg-red-50 text-red-600']);
  } else if (product.image_health?.status === 'broken') {
    badges.push(['Broken image', 'bg-red-50 text-red-700']);
  } else if (product.image_health?.status === 'external') {
    badges.push(['External URL', 'bg-amber-50 text-amber-700']);
  }
  if (product.has_seo === false) badges.push(['Missing SEO', 'bg-slate-100 text-slate-600']);
  if (!product.category?.name) badges.push(['Uncategorized', 'bg-slate-100 text-slate-600']);

  if (!badges.length) return null;

  return (
    <div className="flex flex-wrap gap-1 mt-1.5">
      {badges.map(([label, cls]) => (
        <span key={label} className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${cls}`}>
          {label}
        </span>
      ))}
    </div>
  );
}

function ProductThumbnail({ product }) {
  const [imgFailed, setImgFailed] = useState(false);
  const flaggedBroken = product.images_count === 0 || product.image_health?.status === 'broken' || imgFailed;

  return (
    <div
      className={`relative h-12 w-12 rounded-xl border shrink-0 overflow-hidden bg-white ${
        flaggedBroken ? 'border-red-300 bg-red-50/40' : 'border-gray-100'
      }`}
      title={product.image_health?.error || undefined}
    >
      <img
        src={product.image_url}
        alt=""
        onError={() => setImgFailed(true)}
        className="h-full w-full object-contain"
      />
      {flaggedBroken && (
        <span
          aria-label="Image issue"
          className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white"
        />
      )}
    </div>
  );
}

export default function ProductsIndex({
  products,
  categories = [],
  suppliers = [],
  filters = {},
  summary = {},
  canAdd = false,
  canEdit = false,
  canDelete = false,
  canExport = false,
  canViewInventory = true,
  canViewSeo = false,
  canViewMedia = false,
  canConfigureVariants = false,
}) {
  const { url, props } = usePage();
  const currency = props.app?.currency_symbol || '৳';
  const money = value => `${currency}${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const initial = { ...EMPTY_FILTERS, sort: 'newest', per_page: 15, ...filters };

  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');
  const [bulkCategory, setBulkCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);
  const [auditMode, setAuditMode] = useState('unchecked_repair');
  const [auditProgress, setAuditProgress] = useState(null);
  const auditAbortRef = useRef(false);

  const rows = products.data || [];
  const resultIds = rows.map(product => product.id).join(',');
  const canSelect = canEdit || canDelete;

  const filterKeys = Object.keys(EMPTY_FILTERS);
  const filterSyncDeps = [
    ...filterKeys.map(key => filters[key]),
    filters.sort,
    filters.per_page,
  ];

  useEffect(() => {
    setDraft({ ...EMPTY_FILTERS, sort: 'newest', per_page: 15, ...filters });
  }, filterSyncDeps);

  useEffect(() => {
    setSelected([]);
    setBulkAction('');
    setBulkCategory('');
  }, [...filterSyncDeps, products.current_page, resultIds]);

  const options = {
    preserveState: true,
    preserveScroll: true,
    onStart: () => setBusy(true),
    onFinish: () => setBusy(false),
  };
  const clearSelection = () => {
    setSelected([]);
    setBulkAction('');
    setBulkCategory('');
  };
  const visit = overrides => {
    clearSelection();
    router.get('/admin/products', catalogParameters({ ...initial, ...overrides }), options);
  };
  const toggleSelect = id =>
    setSelected(current => (current.includes(id) ? current.filter(value => value !== id) : [...current, id]));
  const selectedRows = rows.filter(product => selected.includes(product.id));
  const toggleVisibility = product =>
    router.patch(`/admin/products/${product.id}/toggle`, { is_published: !product.is_published }, options);
  const removeProduct = product =>
    window.showConfirm(`Delete "${product.name}" permanently?`, () =>
      router.delete(`/admin/products/${product.id}?return_to=${encodeURIComponent(url)}`, options)
    );
  const bulk = () => {
    if (!bulkAction || !selectedRows.length || busy || (bulkAction === 'move_category' && !bulkCategory)) return;
    const save = () =>
      router.post(
        '/admin/products/bulk',
        {
          ids: selectedRows.map(product => product.id),
          bulk_action: bulkAction,
          ...(bulkAction === 'move_category' ? { category_id: bulkCategory } : {}),
        },
        { ...options, onSuccess: clearSelection }
      );
    bulkAction === 'delete'
      ? window.showConfirm(`Delete ${selectedRows.length} selected products permanently?`, save)
      : save();
  };
  const auditModes = {
    unchecked_repair: { label: 'Unchecked pending images (safe batches)', scope: 'unchecked', verify_remote: true, repair: true, limit: 80, remote_limit: 10 },
    issues_repair: { label: 'Retry broken & issue images', scope: 'issues', verify_remote: true, repair: true, limit: 40, remote_limit: 10 },
    local_only: { label: 'Fast local disk check', scope: 'all', verify_remote: false, repair: false, limit: 150, remote_limit: 10 },
    full_rescan: { label: 'Full catalog re-check & repair', scope: 'all', verify_remote: true, repair: true, limit: 80, remote_limit: 10 },
  };
  const auditConfig = auditModes[auditMode] || auditModes.unchecked_repair;

  const stopImageAudit = () => {
    auditAbortRef.current = true;
  };

  const auditAllImages = async (resume = false) => {
    if (!canEdit || busy || auditProgress?.running) return;
    const isResume = resume === true && auditProgress && Number(auditProgress.remaining || 0) > 0;
    const activeConfig = isResume && auditProgress.modeKey ? (auditModes[auditProgress.modeKey] || auditConfig) : auditConfig;
    const activeModeKey = isResume && auditProgress.modeKey ? auditProgress.modeKey : auditMode;

    if (typeof fetch !== 'function') {
      router.post(
        '/admin/products/audit-images',
        { verify_remote: false, repair: false, scope: activeConfig.scope },
        {
          ...options,
          onError: errors => {
            setAuditProgress({
              running: false,
              modeKey: activeModeKey,
              modeLabel: activeConfig.label,
              checked: 0,
              ok: 0,
              broken: 0,
              remaining: 0,
              totalTarget: 0,
              nextAfterId: 0,
              missingProducts: 0,
              stopped: true,
              error: Object.values(errors || {}).flat()[0] || 'Unable to run image audit.',
            });
          },
        }
      );
      return;
    }

    auditAbortRef.current = false;
    let afterId = isResume ? Number(auditProgress.nextAfterId || 0) : 0;
    let totalChecked = isResume ? Number(auditProgress.checked || 0) : 0;
    let totalOk = isResume ? Number(auditProgress.ok || 0) : 0;
    let totalBroken = isResume ? Number(auditProgress.broken || 0) : 0;
    let lastRemaining = isResume ? Number(auditProgress.remaining || 0) : 0;
    let initialTotalTarget = isResume && auditProgress.totalTarget != null ? Number(auditProgress.totalTarget) : null;
    let missingProducts = isResume && auditProgress.missingProducts != null ? Number(auditProgress.missingProducts) : 0;
    let auditError = '';

    setAuditProgress({
      running: true,
      modeKey: activeModeKey,
      modeLabel: activeConfig.label,
      checked: totalChecked,
      ok: totalOk,
      broken: totalBroken,
      remaining: isResume ? lastRemaining : null,
      totalTarget: initialTotalTarget,
      nextAfterId: afterId,
      missingProducts: isResume ? missingProducts : null,
      stopped: false,
      error: '',
    });

    const csrfToken =
      typeof document !== 'undefined'
        ? document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
        : '';

    const postAuditBatch = async cursorId => {
      const requestBody = {
        verify_remote: activeConfig.verify_remote,
        repair: activeConfig.repair,
        scope: activeConfig.scope,
        after_id: cursorId,
        limit: activeConfig.limit,
        remote_limit: activeConfig.remote_limit,
      };
      const init = {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {}),
        },
        body: JSON.stringify(requestBody),
      };
      const first = await fetch('/admin/products/audit-images', init);
      if ([502, 503, 504].includes(first.status) && !auditAbortRef.current) {
        await new Promise(resolve => setTimeout(resolve, 500));
        return fetch('/admin/products/audit-images', init);
      }
      return first;
    };

    try {
      for (let step = 0; step < 2000; step++) {
        if (auditAbortRef.current) break;

        const response = await postAuditBatch(afterId);

        let payload = null;
        try {
          payload = await response.json();
        } catch {
          payload = null;
        }

        if (!response.ok) {
          auditError =
            payload?.message ||
            (response.status === 419
              ? 'Session expired (CSRF token mismatch). Reload this page and click Continue audit to resume.'
              : response.status === 403
                ? 'You do not have permission to audit product images.'
                : `Image audit paused due to server response HTTP ${response.status}. Progress so far is saved.`);
          break;
        }

        const batchChecked = Number(payload?.checked || 0);
        totalChecked += batchChecked;
        totalOk += Number(payload?.ok || 0);
        totalBroken += Number(payload?.broken || 0);
        lastRemaining = Number(payload?.remaining || 0);
        missingProducts = Number(payload?.missing_products || 0);
        if (initialTotalTarget === null) {
          initialTotalTarget = Number(payload?.total_target ?? batchChecked);
        }
        afterId = Number(payload?.next_after_id || afterId);

        setAuditProgress({
          running: !auditAbortRef.current && batchChecked > 0 && lastRemaining > 0,
          modeKey: activeModeKey,
          modeLabel: activeConfig.label,
          checked: totalChecked,
          ok: totalOk,
          broken: totalBroken,
          remaining: lastRemaining,
          totalTarget: initialTotalTarget,
          nextAfterId: afterId,
          missingProducts,
          stopped: auditAbortRef.current,
          error: '',
        });

        if (batchChecked === 0 || lastRemaining === 0 || afterId <= 0) {
          break;
        }
      }
    } catch {
      auditError = 'Network connection interrupted during image audit. Click Continue audit to resume.';
    }

    const wasStopped = auditAbortRef.current;
    setAuditProgress({
      running: false,
      modeKey: activeModeKey,
      modeLabel: activeConfig.label,
      checked: totalChecked,
      ok: totalOk,
      broken: totalBroken,
      remaining: lastRemaining,
      totalTarget: initialTotalTarget ?? totalChecked,
      nextAfterId: afterId,
      missingProducts,
      stopped: wasStopped,
      error: auditError,
    });

    if (totalChecked > 0 && typeof router.reload === 'function') {
      router.reload({ only: ['products', 'summary'], preserveScroll: true });
    }
  };

  const inventoryParams = catalogParameters({
    q: initial.q,
    category: initial.category,
    supplier: initial.supplier,
    product_source: initial.source,
    sourcing: initial.sourcing,
    visibility: initial.status,
    stock_level: initial.stock,
    type: initial.type,
  });
  const inventoryHref = '/admin/inventory?' + new URLSearchParams(inventoryParams);
  const exportHref = '/admin/products/export?' + new URLSearchParams(catalogParameters(initial));
  const editHref = product => `/admin/products/${product.id}/edit?return_to=${encodeURIComponent(url)}`;
  const duplicateHref = product => `/admin/products/create?duplicate=${product.id}&return_to=${encodeURIComponent(url)}`;

  const actions = product => (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {product.is_published && (
        <a
          href={`/product/${product.url_key}`}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs text-gray-600 hover:border-orange-200 hover:text-orange-600"
        >
          View ↗
        </a>
      )}
      {canViewInventory && product.sku && (
        <a
          href={`/admin/inventory?q=${encodeURIComponent(product.sku)}`}
          className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:border-gray-300"
        >
          Stock
        </a>
      )}
      {canAdd && (
        <a
          href={duplicateHref(product)}
          className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:border-gray-300"
        >
          Duplicate
        </a>
      )}
      {canEdit && (
        <a href={editHref(product)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">
          Edit
        </a>
      )}
      {canDelete && (
        <button
          disabled={busy}
          onClick={() => removeProduct(product)}
          className="rounded-lg border border-red-100 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-600 disabled:opacity-50"
        >
          Delete
        </button>
      )}
    </div>
  );

  const description = product => (
    <div className="min-w-0 break-words">
      <p className="font-semibold text-slate-800 line-clamp-2 leading-snug">
        {canEdit ? (
          <a href={editHref(product)} className="hover:text-orange-600">
            {product.name}
          </a>
        ) : (
          product.name
        )}
      </p>
      <p className="text-[11px] text-gray-400 mt-1">
        SKU: {product.sku || 'Not set'} · {product.category?.name || 'Uncategorized'}
      </p>
      <p className="text-[10px] text-gray-500 mt-1">
        {product.has_variants ? (
          canEdit ? (
            <a href={`${editHref(product)}#variants`} className="text-orange-600 hover:underline font-medium">
              {product.variants_count} variant options
            </a>
          ) : (
            `${product.variants_count} variant options`
          )
        ) : (
          'Simple product'
        )}
        {product.brand ? ` · ${product.brand}` : ''}
      </p>
      {product.supplier && (
        <p className="text-[10px] text-blue-600 mt-1">
          Supplier: {product.supplier}
          {product.supplier_account_code ? ` (${product.supplier_account_code})` : ''}
        </p>
      )}
      {product.supplier_code && (
        <p className="text-[10px] font-mono text-indigo-600 mt-1">
          Supplier code: {product.supplier_code}
          {product.supplier_product_id && product.supplier_product_id !== product.supplier_code
            ? ` · ID: ${product.supplier_product_id}`
            : ''}
        </p>
      )}
      <p className="text-[10px] text-gray-500 mt-1">Source: {product.source_type || 'manual'}</p>
      <p className="text-[10px] text-gray-400 mt-1 hidden lg:block xl:hidden">
        Updated {product.updated_at || '—'}
      </p>
      <ProductBadges product={product} />
    </div>
  );

  const dirty = filterKeys.some(key => String(draft[key] ?? '') !== String(initial[key] ?? ''));
  const activeFilterEntries = filterKeys.filter(
    key => (initial[key] !== '' && initial[key] != null) && !(key === 'category_scope' && initial[key] === 'all')
  );
  const activeFilters = activeFilterEntries.length > 0;
  const activeSelectCount = activeFilterEntries.filter(key => key !== 'q').length;

  const selects = [
    ['category', 'Category', [['', 'All categories'], ...categories.map(category => [category.id, category.label || category.name])]],
    ['category_scope', 'Category scope', [['all', 'Category and subcategories'], ['direct', 'Only this category']]],
    ['exclude_category', 'Exclude category', [['', 'No excluded category'], ...categories.map(category => [category.id, category.label || category.name])]],
    ['status', 'Visibility', [['', 'All visibility'], ['published', 'Published'], ['draft', 'Draft']]],
    ['stock', 'Stock level', [['', 'All stock levels'], ['in', 'Healthy (>5)'], ['low', 'Low (1–5)'], ['out', 'Out of stock']]],
    ['sourcing', 'Sourcing status', [['', 'All products'], ['enabled', 'Sourcing enabled'], ['disabled', 'Sourcing disabled']]],
    ['type', 'Product type', [['', 'All product types'], ['simple', 'Simple'], ['variable', 'Variable']]],
    ['supplier', 'Supplier', [['', 'All suppliers'], ...suppliers.map(supplier => [supplier.id, supplier.name])]],
    ['source', 'Product source', [['', 'All sources'], ['manual', 'Manual'], ['dropshipping', 'Dropshipping'], ['other', 'Other']]],
    ['flag', 'Promotion & badges', [
      ['', 'All promotions'],
      ['on_sale', 'Discounted (On sale)'],
      ['flash_sale', 'Flash sale'],
      ['featured', 'Featured'],
      ['best_seller', 'Best seller'],
      ['new_arrival', 'New arrival'],
      ['free_shipping', 'Free shipping'],
    ]],
    ['health', 'Catalog health', [
      ['', 'All catalog health'],
      ['image_issues', 'All image issues'],
      ['missing_image', 'Missing image (0 rows)'],
      ['broken_image', 'Broken image'],
      ['external_image', 'External image URLs'],
      ['missing_seo', 'Missing SEO'],
      ['uncategorized', 'Uncategorized'],
      ['zero_price', 'Zero customer price'],
    ]],
    ['image_status', 'Image filter', [
      ['', 'All image states'],
      ['image_issues', 'All image issues'],
      ['broken_image', 'Broken / missing file'],
      ['missing_image', 'No images in DB'],
      ['external_unmirrored', 'Pending external URLs'],
      ['healthy', 'Healthy images'],
    ]],
  ];

  const categoryName = id => {
    const match = categories.find(c => String(c.id) === String(id));
    return match ? match.label || match.name : `#${id}`;
  };
  const supplierName = id => {
    const match = suppliers.find(s => String(s.id) === String(id));
    return match ? match.name : `#${id}`;
  };
  const chipLabel = key => {
    const val = initial[key];
    switch (key) {
      case 'q': return `Search: "${val}"`;
      case 'category': return `Category: ${categoryName(val)}`;
      case 'category_scope': return 'Scope: Direct only';
      case 'exclude_category': return `Exclude: ${categoryName(val)}`;
      case 'supplier': return `Supplier: ${supplierName(val)}`;
      case 'status': return `Visibility: ${val}`;
      case 'stock': return `Stock: ${val}`;
      case 'sourcing': return `Sourcing: ${val}`;
      case 'type': return `Type: ${val}`;
      case 'source': return `Source: ${val}`;
      case 'flag': return `Promo: ${String(val).replace(/_/g, ' ')}`;
      case 'health': return `Health: ${String(val).replace(/_/g, ' ')}`;
      case 'image_status': return `Images: ${String(val).replace(/_/g, ' ')}`;
      case 'min_price': return `Min: ${money(val)}`;
      case 'max_price': return `Max: ${money(val)}`;
      default: return `${key}: ${val}`;
    }
  };

  return (
    <>
      <Head title="Product catalog" />
      <AdminLayout title="">
        <div className="space-y-5 max-w-[1600px]">
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-orange-600 font-semibold mb-1">Catalog management</p>
              <h1 className="text-2xl font-bold text-slate-900">Product catalog</h1>
              <p className="text-sm text-gray-500 mt-1">Find products, review prices, and manage storefront visibility.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canViewInventory && (
                <a href={inventoryHref} className="rounded-xl bg-white border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:border-gray-300">
                  Inventory
                </a>
              )}
              {canViewSeo && (
                <a href="/admin/settings/seo-completion" className="rounded-xl bg-white border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:border-gray-300">
                  SEO audit
                </a>
              )}
              {canViewMedia && (
                <a href="/admin/media?usage=broken" className="rounded-xl bg-white border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:border-gray-300">
                  Media manager
                </a>
              )}
              {canConfigureVariants && (
                <a href="/admin/variant-configuration" className="rounded-xl bg-white border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:border-orange-300">
                  Color &amp; Size presets
                </a>
              )}
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Audit image mode"
                    disabled={busy || auditProgress?.running}
                    value={auditMode}
                    onChange={event => setAuditMode(event.target.value)}
                    className="rounded-xl bg-white border border-gray-200 px-3 py-2.5 text-xs font-medium text-gray-700 disabled:opacity-50"
                  >
                    <option value="unchecked_repair">Unchecked pending (safe batches)</option>
                    <option value="issues_repair">Retry broken &amp; issues</option>
                    <option value="local_only">Fast local disk check</option>
                    <option value="full_rescan">Full catalog re-check</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy || auditProgress?.running}
                    onClick={() => auditAllImages(false)}
                    className="rounded-xl bg-white border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:border-orange-300 hover:text-orange-700 disabled:opacity-50"
                  >
                    {auditProgress?.running ? 'Auditing…' : 'Audit images'}
                  </button>
                </div>
              )}
              {canExport && (
                <a href={exportHref} className="rounded-xl bg-white border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-600 hover:border-gray-300">
                  Export CSV
                </a>
              )}
              {canAdd && (
                <a href={`/admin/products/create?return_to=${encodeURIComponent(url)}${initial.category ? `&category=${initial.category}` : ''}`} className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600">
                  Add product
                </a>
              )}
            </div>
          </header>

          {auditProgress && (
            <section
              aria-live="polite"
              aria-label="Image audit progress"
              className={`rounded-2xl border p-4 shadow-sm ${
                auditProgress.error
                  ? 'border-red-200 bg-red-50/70'
                  : auditProgress.running
                    ? 'border-orange-200 bg-orange-50/60'
                    : auditProgress.remaining > 0 || auditProgress.stopped
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-emerald-200 bg-emerald-50/60'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {auditProgress.running
                      ? `Running: ${auditProgress.modeLabel}`
                      : auditProgress.error
                        ? 'Image audit paused'
                        : auditProgress.remaining > 0
                          ? `Image audit paused — ${Number(auditProgress.remaining).toLocaleString()} remaining`
                          : auditProgress.stopped
                            ? 'Image audit stopped'
                            : 'Image audit complete'}
                  </p>
                  {auditProgress.error && (
                    <p role="alert" className="text-sm font-medium text-red-700 break-words">
                      {auditProgress.error}
                    </p>
                  )}
                  <p className="text-sm text-slate-700 break-words">
                    Audited <strong className="tabular-nums">{auditProgress.checked.toLocaleString()}</strong> image(s):{' '}
                    <strong className="text-emerald-700 tabular-nums">{auditProgress.ok.toLocaleString()}</strong> ok,{' '}
                    <strong className="text-red-700 tabular-nums">{auditProgress.broken.toLocaleString()}</strong> broken/missing file
                    {auditProgress.missingProducts != null && (
                      <>
                        {', '}
                        <strong className="tabular-nums">{auditProgress.missingProducts.toLocaleString()}</strong> product(s) without images
                      </>
                    )}
                    {auditProgress.remaining > 0 && (
                      <span className="text-amber-800 font-medium"> · {auditProgress.remaining.toLocaleString()} remaining</span>
                    )}
                  </p>
                  {!auditProgress.running && (auditProgress.broken > 0 || (auditProgress.missingProducts || 0) > 0) && (
                    <p className="text-xs text-slate-600 pt-0.5">
                      Next step: click <strong>Shortlist image issues</strong> to replace dead images on Edit or bulk-mirror external URLs (or run{' '}
                      <code className="rounded bg-white/80 px-1 py-0.5 text-[11px]">php artisan storefront:audit-images --verify-remote --repair</code>).
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {auditProgress.running ? (
                    <button
                      type="button"
                      onClick={stopImageAudit}
                      className="rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-xs font-semibold text-orange-800 hover:bg-orange-100"
                    >
                      Stop
                    </button>
                  ) : (
                    <>
                      {auditProgress.remaining > 0 && canEdit && (
                        <button
                          type="button"
                          onClick={() => auditAllImages(true)}
                          className="rounded-lg bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
                        >
                          Continue audit ({Number(auditProgress.remaining).toLocaleString()} left)
                        </button>
                      )}
                      {(auditProgress.broken > 0 || (auditProgress.missingProducts || 0) > 0) && (
                        <button
                          type="button"
                          onClick={() => visit({ health: 'image_issues' })}
                          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                        >
                          Shortlist image issues
                        </button>
                      )}
                      {canViewMedia && auditProgress.broken > 0 && (
                        <a
                          href="/admin/media?usage=broken"
                          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-orange-300"
                        >
                          Media manager
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setAuditProgress(null)}
                        aria-label="Dismiss image audit status"
                        className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50"
                      >
                        Dismiss
                      </button>
                    </>
                  )}
                </div>
              </div>
              {auditProgress.totalTarget > 0 && (auditProgress.running || auditProgress.remaining > 0) && (
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-orange-100">
                  <div
                    className={`h-full transition-all duration-300 ${auditProgress.running ? 'bg-orange-500' : 'bg-amber-500'}`}
                    style={{
                      width: `${Math.min(100, Math.max(4, Math.round((auditProgress.checked / auditProgress.totalTarget) * 100)))}%`,
                    }}
                  />
                </div>
              )}
            </section>
          )}

          <nav aria-label="Product visibility segments" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
            {[
              ['status', '', 'All products', summary.all, initial.status === '' && !initial.stock && !initial.flag && !initial.health && !initial.image_status],
              ['status', 'published', 'Published', summary.published, initial.status === 'published'],
              ['status', 'draft', 'Draft', summary.draft, initial.status === 'draft'],
              ['stock', 'out', 'Out of stock', summary.out_of_stock, initial.stock === 'out'],
              ['flag', 'on_sale', 'On sale', summary.on_sale, initial.flag === 'on_sale'],
              ['health', 'image_issues', 'Image issues', summary.image_issues, initial.health === 'image_issues' || initial.image_status === 'image_issues'],
            ].map(([field, value, label, count, active]) => (
              <button
                key={label}
                type="button"
                disabled={busy}
                aria-current={active ? 'page' : undefined}
                onClick={() =>
                  visit(
                    field === 'status'
                      ? { status: value }
                      : { [field]: initial[field] === value ? '' : value }
                  )
                }
                className={`text-left rounded-2xl border bg-white shadow-sm p-3.5 sm:p-4 disabled:opacity-50 transition ${
                  active ? 'border-orange-300 ring-1 ring-orange-100' : 'border-gray-100 hover:border-gray-200'
                }`}
              >
                <p className="text-xs text-gray-500 font-semibold">{label}</p>
                <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">{Number(count || 0).toLocaleString()}</p>
              </button>
            ))}
          </nav>

          <section className="rounded-2xl border border-gray-100 bg-white shadow-sm p-4 sm:p-5">
            <form
              onSubmit={event => {
                event.preventDefault();
                visit(draft);
              }}
              className="space-y-4"
            >
              <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
                <input
                  type="search"
                  aria-label="Search products"
                  maxLength={200}
                  value={draft.q}
                  onChange={event => setDraft(current => ({ ...current, q: event.target.value }))}
                  placeholder="Search by name, SKU, brand, variant, supplier, #ID, or product URL…"
                  className="flex-1 min-w-0 rounded-xl border border-gray-200 px-3 py-2.5 text-sm focus:ring-2 focus:ring-orange-200 focus:outline-none"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFiltersMobile(open => !open)}
                    className="lg:hidden rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm font-medium text-gray-700"
                  >
                    {showFiltersMobile ? 'Hide filters' : `Filters${activeSelectCount ? ` (${activeSelectCount})` : ''}`}
                  </button>
                  <button disabled={busy} className="flex-1 sm:flex-none rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                    {busy ? 'Loading…' : 'Apply filters'}
                  </button>
                  {activeFilters && (
                    <button
                      type="button"
                      onClick={() => visit(EMPTY_FILTERS)}
                      className="text-sm text-gray-500 px-2 hover:text-gray-800"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              </div>

              <div className={`${showFiltersMobile ? 'grid' : 'hidden lg:grid'} grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3`}>
                {selects.map(([key, label, choices]) => (
                  <label key={key} className="text-xs font-medium text-gray-500">
                    {label}
                    <select
                      aria-label={label}
                      value={draft[key]}
                      disabled={key === 'category_scope' && !draft.category}
                      onChange={event =>
                        setDraft(current => ({
                          ...current,
                          [key]: event.target.value,
                          ...(key === 'category' && !event.target.value ? { category_scope: 'all' } : {}),
                        }))
                      }
                      className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm disabled:bg-gray-50 disabled:text-gray-400"
                    >
                      {!choices.some(([value]) => String(value) === String(draft[key])) && draft[key] !== '' && (
                        <option value={draft[key]}>Unavailable selection</option>
                      )}
                      {choices.map(([value, name]) => (
                        <option key={value} value={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs font-medium text-gray-500">
                    Min ({currency})
                    <input
                      type="number"
                      min="0"
                      step="1"
                      aria-label="Minimum price"
                      value={draft.min_price}
                      onChange={event => setDraft(current => ({ ...current, min_price: event.target.value }))}
                      placeholder="0"
                      className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2.5 text-sm"
                    />
                  </label>
                  <label className="text-xs font-medium text-gray-500">
                    Max ({currency})
                    <input
                      type="number"
                      min="0"
                      step="1"
                      aria-label="Maximum price"
                      value={draft.max_price}
                      onChange={event => setDraft(current => ({ ...current, max_price: event.target.value }))}
                      placeholder="Any"
                      className="mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2.5 text-sm"
                    />
                  </label>
                </div>
              </div>

              {activeFilters && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {activeFilterEntries.map(key => (
                    <button
                      key={key}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        visit({
                          [key]: key === 'category_scope' ? 'all' : '',
                          ...(key === 'category' ? { category_scope: 'all' } : {}),
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-800 hover:bg-orange-100"
                    >
                      <span>{chipLabel(key)}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}

              <p className="text-[11px] text-gray-400">
                {dirty
                  ? 'You have unapplied changes. Apply filters to update results.'
                  : 'Search matches all entered words across names, SKUs, brands, variants, suppliers, and URLs. Visibility counts use all other applied filters.'}
              </p>
              <p className="text-[11px] text-gray-500">
                Exclude category hides products in that category and its subcategories. Only this category shows products assigned directly to the selected category, without its subcategories.
                {!draft.category && ' Choose a category to enable Category scope.'}
              </p>
              {Object.entries(props.errors || {}).map(([key, error]) => (
                <p key={key} role="alert" className="text-xs text-red-600">
                  {error}
                </p>
              ))}
            </form>
          </section>

          <section className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden" aria-busy={busy}>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-100">
              <h2 className="text-sm font-semibold text-gray-900">
                {Number(products.total || 0).toLocaleString()} {activeFilters ? 'matching' : ''} products
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Sort products"
                  value={initial.sort}
                  disabled={busy}
                  onChange={event => visit({ sort: event.target.value })}
                  className="rounded-lg border border-gray-200 px-2 py-2 text-xs"
                >
                  <option value="relevance">Best search match</option>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="updated">Recently updated</option>
                  <option value="name">Name: A–Z</option>
                  <option value="price_asc">Customer price: low to high</option>
                  <option value="price_desc">Customer price: high to low</option>
                  <option value="discount_desc">Highest discount %</option>
                  <option value="stock_asc">Stock: low to high</option>
                  <option value="stock_desc">Stock: high to low</option>
                </select>
                <label className="text-xs text-gray-500">
                  Rows{' '}
                  <select
                    aria-label="Products per page"
                    value={initial.per_page}
                    disabled={busy}
                    onChange={event => visit({ per_page: event.target.value })}
                    className="ml-1 rounded-lg border border-gray-200 px-2 py-2"
                  >
                    {[15, 30, 50, 100].map(size => (
                      <option key={size}>{size}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {canSelect && (
              <div className={`px-4 py-3 border-b border-gray-100 ${selectedRows.length ? 'bg-orange-50' : ''}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-gray-500">
                    <input
                      type="checkbox"
                      aria-label="Select products on this page"
                      disabled={busy}
                      checked={rows.length > 0 && selectedRows.length === rows.length}
                      onChange={event => setSelected(event.target.checked ? rows.map(product => product.id) : [])}
                    />
                    {selectedRows.length ? `${selectedRows.length} selected on this page` : 'Select products on this page'}
                  </label>
                  {selectedRows.length > 0 && (
                    <>
                      <select
                        aria-label="Product bulk action"
                        disabled={busy}
                        value={bulkAction}
                        onChange={event => {
                          setBulkAction(event.target.value);
                          if (event.target.value !== 'move_category') setBulkCategory('');
                        }}
                        className="rounded-lg border border-orange-200 bg-white px-2 py-2 text-xs"
                      >
                        <option value="">Choose action…</option>
                        {canEdit && (
                          <>
                            <option value="enable_sourcing">Enable sourcing</option>
                            <option value="disable_sourcing">Disable sourcing</option>
                            <option value="move_category">Move to category</option>
                            <option value="activate">Publish</option>
                            <option value="deactivate">Set to draft</option>
                            <option value="feature">Mark as Featured</option>
                            <option value="unfeature">Remove from Featured</option>
                            <option value="free_shipping_on">Enable free shipping</option>
                            <option value="free_shipping_off">Disable free shipping</option>
                            <option value="audit_images">Check image health</option>
                            <option value="mirror_images">Mirror external images</option>
                          </>
                        )}
                        {canDelete && <option value="delete">Delete</option>}
                      </select>
                      <button
                        disabled={!bulkAction || (bulkAction === 'move_category' && !bulkCategory) || busy}
                        onClick={bulk}
                        className="rounded-lg bg-orange-500 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        Apply to selected
                      </button>
                      <button type="button" disabled={busy} onClick={clearSelection} className="text-xs text-gray-500 ml-auto disabled:opacity-50">
                        Clear selection
                      </button>
                    </>
                  )}
                </div>
                {selectedRows.length > 0 && ['enable_sourcing', 'disable_sourcing'].includes(bulkAction) && (
                  <p className="mt-3 text-xs text-gray-600">
                    {bulkAction === 'enable_sourcing'
                      ? 'Selected products can be ordered at zero stock, and their stock quantities are hidden on the storefront.'
                      : 'Selected products return to their actual storefront availability.'}{' '}
                    Actual inventory and existing orders stay unchanged.
                  </p>
                )}
                {selectedRows.length > 0 && bulkAction === 'move_category' && (
                  <div className="mt-3 rounded-xl border border-orange-100 bg-white p-3 sm:p-4">
                    <div className="mb-3">
                      <p className="text-xs font-semibold text-slate-800">Choose the new destination</p>
                      <p className="mt-1 text-[11px] text-gray-500">
                        Works for manual products and supplier products already in this catalog. You can stop at any level. To skip products already sorted, filter by their source category with Only this category, or exclude a completed category before selecting products.
                      </p>
                    </div>
                    <CategoryPicker
                      categories={categories}
                      value={bulkCategory}
                      onChange={setBulkCategory}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2"
                    />
                  </div>
                )}
              </div>
            )}

            {!rows.length ? (
              <div className="py-14 text-center">
                <p className="text-sm font-semibold text-gray-600">No products match this view</p>
                <p className="text-xs text-gray-400 mt-2">Try another name or SKU, or reset the filters.</p>
              </div>
            ) : (
              <>
                <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 md:gap-4 md:p-4 divide-y md:divide-y-0 divide-gray-100">
                  {rows.map(product => (
                    <article
                      key={product.id}
                      className={`p-4 md:rounded-2xl md:border md:border-gray-100 md:shadow-sm space-y-4 ${
                        selected.includes(product.id) ? 'bg-orange-50/30 md:border-orange-200' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-3 min-w-0">
                          {canSelect && (
                            <input
                              type="checkbox"
                              disabled={busy}
                              aria-label={`Select product ${product.id}`}
                              checked={selected.includes(product.id)}
                              onChange={() => toggleSelect(product.id)}
                              className="mt-1 shrink-0"
                            />
                          )}
                          <ProductThumbnail product={product} />
                          {description(product)}
                        </div>
                        <div className="shrink-0">
                          <ProductVisibility product={product} canEdit={canEdit} onToggle={toggleVisibility} busy={busy} />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50/70 p-3">
                        <ProductPrice product={product} money={money} />
                        <ProductStock product={product} />
                      </div>
                      <div className="border-t border-gray-100 pt-3 flex flex-wrap justify-between items-center gap-3">
                        <p className="text-[10px] text-gray-400">Updated {product.updated_at || '—'}</p>
                        {actions(product)}
                      </div>
                    </article>
                  ))}
                </div>

                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-[10px] uppercase tracking-wide text-gray-400 bg-gray-50">
                      <tr>
                        {canSelect && <th className="w-10" />}
                        <th className="px-4 py-3 font-semibold text-left">Product</th>
                        <th className="px-4 py-3 font-semibold text-left">Customer price</th>
                        <th className="px-4 py-3 font-semibold text-left">Available stock</th>
                        <th className="px-4 py-3 font-semibold text-left">Visibility</th>
                        <th className="px-4 py-3 font-semibold text-left hidden xl:table-cell">Updated (Dhaka)</th>
                        <th className="px-4 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {rows.map(product => (
                        <tr key={product.id} className={`hover:bg-gray-50/50 ${selected.includes(product.id) ? 'bg-orange-50/30' : ''}`}>
                          {canSelect && (
                            <td className="pl-4 py-4 align-top">
                              <input
                                type="checkbox"
                                disabled={busy}
                                aria-label={`Select product ${product.id}`}
                                checked={selected.includes(product.id)}
                                onChange={() => toggleSelect(product.id)}
                              />
                            </td>
                          )}
                          <td className="px-4 py-4 max-w-sm align-top">
                            <div className="flex gap-3">
                              <ProductThumbnail product={product} />
                              {description(product)}
                            </div>
                          </td>
                          <td className="px-4 py-4 align-top min-w-36">
                            <ProductPrice product={product} money={money} />
                          </td>
                          <td className="px-4 py-4 align-top">
                            <ProductStock product={product} />
                          </td>
                          <td className="px-4 py-4 align-top">
                            <ProductVisibility product={product} canEdit={canEdit} onToggle={toggleVisibility} busy={busy} />
                          </td>
                          <td className="px-4 py-4 text-xs text-gray-400 align-top min-w-28 hidden xl:table-cell">
                            {product.updated_at || '—'}
                          </td>
                          <td className="px-4 py-4 align-top">{actions(product)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 p-4">
              <p className="text-xs text-gray-400">
                {products.from ? `${products.from}–${products.to} of ${Number(products.total).toLocaleString()}` : '0 results'}
              </p>
              <nav aria-label="Product pagination" className="flex flex-wrap gap-1">
                {(products.links || []).map((link, index) => (
                  <button
                    key={index}
                    disabled={!link.url || busy}
                    aria-current={link.active ? 'page' : undefined}
                    onClick={() => {
                      clearSelection();
                      router.get(link.url, {}, options);
                    }}
                    dangerouslySetInnerHTML={{ __html: link.label }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-40 ${
                      link.active ? 'bg-orange-500 text-white' : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                    }`}
                  />
                ))}
              </nav>
            </footer>
          </section>
        </div>
      </AdminLayout>
    </>
  );
}
