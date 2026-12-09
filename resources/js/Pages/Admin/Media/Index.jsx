import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { useEffect, useMemo, useState } from 'react';
import { fileToBase64, imageUrl } from '@/lib/utils';

const positionOptions = [
  ['top-left', 'Top - Left'], ['top-center', 'Top - Center'], ['top-right', 'Top - Right'],
  ['center-left', 'Center - Left'], ['center-center', 'Center - Center'], ['center-right', 'Center - Right'],
  ['bottom-left', 'Bottom - Left'], ['bottom-center', 'Bottom - Center'], ['bottom-right', 'Bottom - Right'],
];

const sourceOriginStyles = {
  mirrored_supplier: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  remote_supplier_url: 'bg-amber-50 text-amber-800 border-amber-200',
  remote_external: 'bg-amber-50 text-amber-800 border-amber-200',
  product_override: 'bg-blue-50 text-blue-700 border-blue-200',
  product_upload: 'bg-slate-100 text-slate-700 border-slate-200',
  library_upload: 'bg-purple-50 text-purple-700 border-purple-200',
  media_upload: 'bg-slate-100 text-slate-700 border-slate-200',
};

function KpiCard({ label, value, hint, active = false, tone = 'text-gray-900', onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl border p-3.5 text-left shadow-sm transition ${
        active
          ? 'border-orange-400 bg-orange-50/70 ring-2 ring-orange-200'
          : 'border-gray-100 bg-white hover:border-orange-200 hover:bg-orange-50/30'
      }`}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-1 text-xl font-bold ${tone}`}>{Number(value || 0).toLocaleString()}</p>
      {hint && <p className="mt-0.5 text-[11px] text-gray-500 truncate">{hint}</p>}
    </button>
  );
}

/* ─── Image card ─────────────────────────────────────────────────── */
function ImageCard({
  image,
  selectedOrder,
  inspected,
  canDelete,
  onSelect,
  onInspect,
  onDelete,
  onCopyUrl,
  onMoveEarlier,
  onMoveLater,
}) {
  const [imgBroken, setImgBroken] = useState(false);
  const src = imageUrl(image.path, image.alt || image.product?.name);
  const selected = selectedOrder > 0;
  const serverBroken = ['empty', 'missing_file', 'remote_error', 'unsupported'].includes(image.health_status);
  const isBroken = imgBroken || serverBroken;
  const isExternal = /^https?:\/\//i.test(String(image.path || ''));
  const bannerUsage = image.banner_usage || [];
  const heroUsage = bannerUsage.filter(usage => usage.placement === 'hero');
  const heroSideUsage = bannerUsage.filter(usage => usage.placement === 'hero_side');
  const middleUsage = bannerUsage.filter(usage => usage.placement === 'middle');
  const categoryCount = (image.category_usage || []).length;
  const variantCount = (image.variant_usage || []).length;
  const sharedCount = (image.shared_products || []).length;
  const sourceBadgeClass = sourceOriginStyles[image.source_origin] || sourceOriginStyles.media_upload;

  const usageBadge = (usage, label, activeClass) => (
    <span className={`${usage.is_active ? activeClass : 'bg-gray-700'} max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm`}>
      {label} #{usage.position}{!usage.is_active ? ' · HIDDEN' : ''}
    </span>
  );

  return (
    <div
      className={`group relative flex flex-col rounded-2xl overflow-hidden border-2 bg-white transition-all cursor-pointer ${
        inspected
          ? 'border-indigo-500 ring-2 ring-indigo-200 shadow-md'
          : selected
            ? 'border-orange-400 ring-2 ring-orange-200'
            : 'border-gray-100 hover:border-gray-300 shadow-2xs'
      }`}
      onClick={() => {
        onSelect(image);
        onInspect(image);
      }}
    >
      <div className="aspect-square bg-gray-50 relative flex items-center justify-center overflow-hidden">
        {!imgBroken ? (
          <img
            src={src}
            alt={image.alt || image.product?.name || 'Media image'}
            onError={() => setImgBroken(true)}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="text-center px-2 text-xs font-semibold text-red-600">
            Broken / Missing
          </div>
        )}

        {/* Health, source & storefront usage badges */}
        <div className="absolute top-2 left-2 flex max-w-[calc(100%-3.2rem)] flex-col items-start gap-1">
          {isBroken && (
            <span title={image.health_error || 'Image missing or failed'} className="rounded-md bg-red-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">BROKEN</span>
          )}
          {!isBroken && isExternal && (
            <span className="rounded-md bg-amber-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">EXTERNAL URL</span>
          )}
          {image.is_primary && (
            <span className="rounded-md bg-orange-500 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">PRIMARY</span>
          )}
          {heroUsage.slice(0, 1).map(usage => (
            <span key={usage.id}>{usageBadge(usage, 'HERO', 'bg-indigo-600')}</span>
          ))}
          {heroSideUsage.slice(0, 1).map(usage => (
            <span key={usage.id}>{usageBadge(usage, 'SIDE PROMO', 'bg-sky-600')}</span>
          ))}
          {middleUsage.slice(0, 1).map(usage => (
            <span key={usage.id}>{usageBadge(usage, 'MIDDLE', 'bg-emerald-600')}</span>
          ))}
          {variantCount > 0 && (
            <span className="rounded-md bg-violet-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">
              {variantCount} VARIANT{variantCount > 1 ? 'S' : ''}
            </span>
          )}
          {categoryCount > 0 && (
            <span className="rounded-md bg-teal-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm">
              CATEGORY
            </span>
          )}
        </div>

        {/* Selection order checkbox */}
        <div className={`absolute top-2 right-2 transition-opacity ${selected ? 'opacity-100' : 'opacity-80 sm:opacity-0 sm:group-hover:opacity-100'}`}>
          <div className={`h-6 w-6 rounded-full border-2 flex items-center justify-center shadow-xs ${selected ? 'bg-orange-500 border-orange-500' : 'bg-white/95 border-gray-300'}`}>
            {selected && <span className="text-[10px] leading-none font-extrabold text-white">{selectedOrder}</span>}
          </div>
        </div>

        {/* Slider order controls */}
        {selected && (
          <div className="absolute top-10 right-2 flex overflow-hidden rounded-lg border border-white/80 bg-white shadow-sm">
            <button
              type="button"
              disabled={selectedOrder === 1}
              onClick={e => { e.stopPropagation(); onMoveEarlier(image.id); }}
              className="grid h-6 w-6 place-items-center text-gray-600 hover:bg-gray-100 disabled:cursor-not-allowed disabled:text-gray-300"
              title="Move earlier in slider"
              aria-label="Move earlier in slider"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m18 15-6-6-6 6" /></svg>
            </button>
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onMoveLater(image.id); }}
              className="grid h-6 w-6 place-items-center border-l border-gray-100 text-gray-600 hover:bg-gray-100"
              title="Move later in slider"
              aria-label="Move later in slider"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="m6 9 6 6 6-6" /></svg>
            </button>
          </div>
        )}
      </div>

      {/* Always-visible compact attribution & touch-friendly actions */}
      <div className="flex flex-1 flex-col justify-between gap-1.5 border-t border-gray-100 p-2.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-gray-900">
            {image.product ? image.product.name : (bannerUsage.length ? bannerUsage[0].title : 'Unassigned Upload')}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <span className={`inline-block max-w-full truncate rounded border px-1.5 py-0.5 text-[10px] font-semibold ${sourceBadgeClass}`}>
              {image.source_label || 'Library Upload'}
            </span>
            {image.product?.sku && (
              <span className="truncate rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[10px] text-gray-600">
                {`#${image.product.sku}`}
              </span>
            )}
            {sharedCount > 0 && (
              <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                +{sharedCount} shared
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-1 pt-1 border-t border-gray-50">
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onInspect(image, true); }}
            aria-label={`Inspect image ${image.id}`}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Inspect
          </button>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={e => { e.stopPropagation(); onCopyUrl(image, src); }}
              aria-label={`Copy URL for image ${image.id}`}
              title="Copy URL"
              className="grid h-7 w-7 place-items-center rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
              </svg>
            </button>
            {canDelete && (
              <button
                type="button"
                onClick={e => { e.stopPropagation(); onDelete(image); }}
                aria-label={`Delete image ${image.id}`}
                title="Delete"
                className="grid h-7 w-7 place-items-center rounded-lg bg-red-50 text-red-600 hover:bg-red-500 hover:text-white transition-colors"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Selected Image Details / Usage Inspector ───────────────────── */
function MediaInspectorPanel({
  image,
  canDelete,
  canViewProducts,
  canViewBanners,
  canViewCategories,
  canViewDropshipping,
  canViewSettings,
  onCopyUrl,
  onDelete,
  onClose,
}) {
  if (!image) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-6 text-center shadow-sm">
        <p className="text-sm font-semibold text-gray-800">Select any image to inspect</p>
        <p className="mt-1 text-xs text-gray-500">
          Click a tile or press <strong>Inspect</strong> to view its source origin, linked product &amp; SKU, supplier details, and every banner, variant, category, or branding setting using it.
        </p>
      </div>
    );
  }

  const src = imageUrl(image.path, image.alt || image.product?.name);
  const bannerUsage = image.banner_usage || [];
  const categoryUsage = image.category_usage || [];
  const variantUsage = image.variant_usage || [];
  const settingUsage = image.setting_usage || [];
  const sharedProducts = image.shared_products || [];
  const isBroken = ['empty', 'missing_file', 'remote_error', 'unsupported'].includes(image.health_status);
  const sourceBadgeClass = sourceOriginStyles[image.source_origin] || sourceOriginStyles.media_upload;

  return (
    <div className="rounded-2xl border border-gray-200 bg-white shadow-sm overflow-hidden" data-inspector-image-id={image.id}>
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/70 px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Image #{image.id} Details</p>
          <p className="truncate text-sm font-bold text-gray-900">{image.alt || image.product?.name || 'Untitled Media'}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close image inspector"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-gray-500 hover:bg-gray-200/70 hover:text-gray-900"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>

      <div className="p-4 space-y-4">
        <div className="aspect-square max-h-64 w-full overflow-hidden rounded-xl border border-gray-100 bg-gray-50 flex items-center justify-center">
          <img src={src} alt={image.alt || 'Media preview'} className="h-full w-full object-contain" />
        </div>

        {/* Source & File Info */}
        <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold uppercase tracking-wide text-gray-400">Source Origin</span>
            <span className={`rounded-md border px-2 py-0.5 font-semibold ${sourceBadgeClass}`}>
              {image.source_label || 'Library Upload'}
            </span>
          </div>
          {image.supplier_name && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500">Supplier:</span>
              <span className="font-semibold text-gray-900">
                {image.supplier_name}{image.supplier_code ? ` (${image.supplier_code})` : ''}
              </span>
            </div>
          )}
          {image.source_host && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500">Origin Host:</span>
              <span className="font-mono text-gray-700">{image.source_host}</span>
            </div>
          )}
          <div>
            <span className="text-gray-500 block mb-0.5">Storage / URL Path:</span>
            <p className="break-all font-mono text-[11px] text-gray-700 bg-white rounded-lg border border-gray-200 px-2 py-1">{image.path}</p>
          </div>
          {image.source_url && image.source_url !== image.path && (
            <div>
              <span className="text-gray-500 block mb-0.5">Original Supplier Source URL:</span>
              <p className="break-all font-mono text-[11px] text-gray-600 bg-white rounded-lg border border-gray-200 px-2 py-1">{image.source_url}</p>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-gray-500">Health:</span>
            <span className={`font-semibold ${isBroken ? 'text-red-600' : 'text-emerald-700'}`}>
              {isBroken ? `Broken (${image.health_status})` : (image.health_status || 'pending').toUpperCase()}
            </span>
          </div>
          {image.health_error && (
            <p className="rounded-lg bg-red-50 px-2 py-1.5 text-[11px] font-medium text-red-700">{image.health_error}</p>
          )}
        </div>

        {/* Attached Primary Product */}
        <div className="rounded-xl border border-gray-100 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-gray-400">Primary Product</span>
            {image.product && (
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${image.product.is_published ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>
                {image.product.is_published ? 'Published' : 'Draft'}
              </span>
            )}
          </div>
          {image.product ? (
            <div className="space-y-1.5 text-xs">
              {canViewProducts ? (
                <Link href={`/admin/products/${image.product.id}/edit`} className="block font-bold text-orange-600 hover:underline text-sm">
                  {image.product.name} →
                </Link>
              ) : (
                <p className="font-bold text-gray-900 text-sm">{image.product.name}</p>
              )}
              <div className="flex flex-wrap gap-2 text-gray-600">
                <span>SKU: <strong className="font-mono text-gray-900">{image.product.sku || '—'}</strong></span>
                <span>•</span>
                <span>Role: <strong>{image.is_primary ? 'Primary Image' : `Gallery #${Number(image.position || 0) + 1}`}</strong></span>
                <span>•</span>
                <span>Stock: <strong>{Number(image.product.stock_quantity || 0)}</strong></span>
              </div>
              {image.product.category_name && (
                <p className="text-gray-500">Category: <span className="font-medium text-gray-800">{image.product.category_name}</span></p>
              )}
              {image.product.source_type === 'dropshipping' && canViewDropshipping && (
                <Link href="/admin/dropshipping/imported" className="inline-block text-[11px] font-semibold text-blue-600 hover:underline">
                  View in Dropshipping Imported Products →
                </Link>
              )}
            </div>
          ) : (
            <p className="text-xs text-gray-500">Not attached directly to any product (uploaded standalone via Media Library).</p>
          )}
        </div>

        {/* Cross-Module Usage Summary */}
        <div className="rounded-xl border border-gray-100 p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold uppercase tracking-wide text-gray-400">Used Across Storefront</span>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-700">
              {Number(image.total_references || 0)} ref{Number(image.total_references || 0) === 1 ? '' : 's'}
            </span>
          </div>

          {sharedProducts.length > 0 && (
            <div>
              <p className="font-semibold text-gray-700 mb-1">Also Attached to Products ({sharedProducts.length})</p>
              <ul className="space-y-1">
                {sharedProducts.map(sp => (
                  <li key={sp.image_id} className="flex items-center justify-between gap-2 text-[11px]">
                    {canViewProducts ? (
                      <Link href={`/admin/products/${sp.product_id}/edit`} className="truncate font-medium text-orange-600 hover:underline">
                        {sp.name || `Product #${sp.product_id}`}
                      </Link>
                    ) : (
                      <span className="truncate font-medium text-gray-800">{sp.name || `Product #${sp.product_id}`}</span>
                    )}
                    {sp.sku && <span className="shrink-0 font-mono text-gray-400">#{sp.sku}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {variantUsage.length > 0 && (
            <div>
              <p className="font-semibold text-gray-700 mb-1">Variant Swatches ({variantUsage.length})</p>
              <ul className="space-y-1">
                {variantUsage.map(v => (
                  <li key={v.id} className="flex items-center justify-between gap-2 text-[11px]">
                    {canViewProducts ? (
                      <Link href={`/admin/products/${v.product_id}/edit`} className="truncate font-medium text-violet-700 hover:underline">
                        {v.product_name || `Product #${v.product_id}`} ({v.type}: {v.value})
                      </Link>
                    ) : (
                      <span className="truncate font-medium text-gray-800">{v.product_name || `Product #${v.product_id}`} ({v.type}: {v.value})</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {bannerUsage.length > 0 && (
            <div>
              <p className="font-semibold text-gray-700 mb-1">Homepage Banners ({bannerUsage.length})</p>
              <ul className="space-y-1">
                {bannerUsage.map(b => (
                  <li key={b.id} className="flex items-center justify-between gap-2 text-[11px]">
                    {canViewBanners ? (
                      <Link href={`/admin/banners?q=${encodeURIComponent(`#${b.id}`)}`} className="truncate font-medium text-indigo-700 hover:underline">
                        {b.placement} #{b.position}: {b.title}
                      </Link>
                    ) : (
                      <span className="truncate font-medium text-gray-800">{b.placement} #{b.position}: {b.title}</span>
                    )}
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${b.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                      {b.is_active ? 'Active' : 'Hidden'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {categoryUsage.length > 0 && (
            <div>
              <p className="font-semibold text-gray-700 mb-1">Categories ({categoryUsage.length})</p>
              <ul className="space-y-1">
                {categoryUsage.map(cat => (
                  <li key={cat.id} className="text-[11px]">
                    {canViewCategories ? (
                      <Link href={`/admin/categories/${cat.id}/edit`} className="font-medium text-teal-700 hover:underline">
                        {cat.name} →
                      </Link>
                    ) : (
                      <span className="font-medium text-gray-800">{cat.name}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {settingUsage.length > 0 && (
            <div>
              <p className="font-semibold text-gray-700 mb-1">Store Branding Settings</p>
              <ul className="space-y-1">
                {settingUsage.map(s => (
                  <li key={s.key} className="text-[11px]">
                    {canViewSettings ? (
                      <Link href="/admin/settings" className="font-medium text-orange-600 hover:underline">
                        {s.label} →
                      </Link>
                    ) : (
                      <span className="font-medium text-gray-800">{s.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {sharedProducts.length === 0 && variantUsage.length === 0 && bannerUsage.length === 0 && categoryUsage.length === 0 && settingUsage.length === 0 && (
            <p className="text-[11px] text-gray-400">No duplicate product links, variant swatches, banners, categories, or store settings point to this file.</p>
          )}
        </div>

        {/* Quick Inspector Actions */}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => onCopyUrl(image, src)}
            className="flex-1 min-h-10 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            Copy Image URL
          </button>
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-10 items-center justify-center rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            Open File ↗
          </a>
          {canDelete && (
            <button
              type="button"
              onClick={() => onDelete(image)}
              className="min-h-10 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Main page ──────────────────────────────────────────────────── */
export default function MediaIndex({
  images = { data: [], links: [] },
  q = '',
  filter = 'all',
  sourceFilter = 'all',
  usageFilter = 'all',
  categories = [],
  categoryOptions = [],
  summary = null,
  category = '',
  productStatus = 'all',
  bannerUsageFilter = 'all',
  stockOperator = 'any',
  stockValue = '',
  perPage = 24,
  total = 0,
  canAdd = false,
  canDelete = false,
  canExecute = false,
  canViewProducts = false,
  canViewBanners = false,
  canViewCategories = false,
  canViewDropshipping = false,
  canViewSettings = false,
}) {
  const { flash, errors: pageErrors } = usePage()?.props || {};
  const [search, setSearch] = useState(q || '');
  const [activeFilter, setActiveFilter] = useState(filter);
  const [activeSource, setActiveSource] = useState(sourceFilter);
  const [activeUsage, setActiveUsage] = useState(usageFilter);
  const [categoryFilter, setCategoryFilter] = useState(category ? String(category) : '');
  const [activeProductStatus, setActiveProductStatus] = useState(productStatus);
  const [activeBannerUsage, setActiveBannerUsage] = useState(bannerUsageFilter);
  const [activeStockOperator, setActiveStockOperator] = useState(stockOperator);
  const [activeStockValue, setActiveStockValue] = useState(stockValue ?? '');
  const [rowsPerPage, setRowsPerPage] = useState(String(perPage));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [inspectedId, setInspectedId] = useState(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [textPosition, setTextPosition] = useState('center-left');
  const [imagePosition, setImagePosition] = useState('center-center');
  const [imageOrientation, setImageOrientation] = useState('landscape');

  const items = images?.data || [];
  const inspectedImage = useMemo(() => items.find(item => item.id === inspectedId) || null, [items, inspectedId]);
  const selectOptions = categoryOptions.length > 0 ? categoryOptions : categories;

  useEffect(() => {
    setSearch(q || '');
    setActiveFilter(filter || 'all');
    setActiveSource(sourceFilter || 'all');
    setActiveUsage(usageFilter || 'all');
    setCategoryFilter(category ? String(category) : '');
    setActiveProductStatus(productStatus || 'all');
    setActiveBannerUsage(bannerUsageFilter || 'all');
    setActiveStockOperator(stockOperator || 'any');
    setActiveStockValue(stockValue ?? '');
    setRowsPerPage(String(perPage || 24));
  }, [q, filter, sourceFilter, usageFilter, category, productStatus, bannerUsageFilter, stockOperator, stockValue, perPage]);

  useEffect(() => {
    if (!mobileInspectorOpen || typeof window === 'undefined') return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileInspectorOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileInspectorOpen]);

  const visitMedia = (overrides = {}) => {
    const params = {
      q: search,
      filter: activeFilter,
      source: activeSource,
      usage: activeUsage,
      category: categoryFilter,
      status: activeProductStatus,
      banner_usage: activeBannerUsage,
      stock_operator: activeStockOperator,
      stock_value: activeStockValue,
      per_page: rowsPerPage,
      ...overrides,
    };
    router.get('/admin/media', params, { preserveState: true });
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setFiltersOpen(false);
    visitMedia();
  };

  const clearFilters = () => {
    setSearch('');
    setActiveFilter('all');
    setActiveSource('all');
    setActiveUsage('all');
    setCategoryFilter('');
    setActiveProductStatus('all');
    setActiveBannerUsage('all');
    setActiveStockOperator('any');
    setActiveStockValue('');
    setRowsPerPage('24');
    router.get('/admin/media', {}, { preserveState: true });
  };

  const handleUpload = async (e) => {
    if (!canAdd) return;
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 8 * 1024 * 1024) {
      setNotice({ type: 'error', text: 'File is too large. Maximum allowed upload size is 8MB.' });
      e.target.value = null;
      return;
    }

    try {
      const b64 = await fileToBase64(file);
      const data = new FormData();
      data.append('image_b64', b64);
      data.append('image_name', file.name || 'media.jpg');

      router.post('/admin/media', data, {
        preserveScroll: true,
        forceFormData: true,
        onSuccess: () => {
          setNotice({ type: 'status', text: 'Image uploaded successfully.' });
          e.target.value = null;
        },
        onError: (errors) => {
          setNotice({ type: 'error', text: errors.image || errors.file || 'Failed to upload image.' });
          e.target.value = null;
        },
      });
    } catch (err) {
      console.error(err);
      setNotice({ type: 'error', text: 'Failed to read image file.' });
      e.target.value = null;
    }
  };

  const copyImageUrl = async (image, resolvedSrc) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const fullUrl = String(resolvedSrc || '').startsWith('http') ? resolvedSrc : `${origin}${resolvedSrc}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl);
      }
      setNotice({ type: 'status', text: `Copied URL for image #${image.id} to clipboard.` });
    } catch {
      setNotice({ type: 'status', text: `Image #${image.id} URL: ${fullUrl}` });
    }
  };

  const handleInspect = (image, openSheet = false) => {
    setInspectedId(image.id);
    if (openSheet) setMobileInspectorOpen(true);
  };

  const toggleSelect = (image) => setSelected(prev => (
    prev.includes(image.id) ? prev.filter(id => id !== image.id) : [...prev, image.id]
  ));

  const selectAll = () => setSelected(items.map(image => image.id));
  const clearSelect = () => setSelected([]);

  const moveSelected = (id, direction) => setSelected(prev => {
    const index = prev.indexOf(id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= prev.length) return prev;
    const next = [...prev];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    return next;
  });

  const handleDelete = (image) => {
    if (!canDelete) return;
    const refWarning = Number(image.total_references || 0) > 0
      ? ` Currently referenced ${image.total_references} time(s) across products/storefront.`
      : '';
    const runDelete = () => router.delete(`/admin/media/${image.id}`, {
      preserveScroll: true,
      onSuccess: () => {
        setSelected(prev => prev.filter(id => id !== image.id));
        if (inspectedId === image.id) {
          setInspectedId(null);
          setMobileInspectorOpen(false);
        }
      },
    });
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(`Delete image #${image.id}?${refWarning} This cannot be undone.`, runDelete);
    } else {
      runDelete();
    }
  };

  const handleBulkDelete = () => {
    if (!canDelete || selected.length === 0) return;
    const runBulk = () => router.post('/admin/media/bulk-delete', { ids: selected }, {
      preserveScroll: true,
      onSuccess: () => {
        if (selected.includes(inspectedId)) {
          setInspectedId(null);
          setMobileInspectorOpen(false);
        }
        setSelected([]);
      },
    });
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(`Delete ${selected.length} selected image(s)? Active banner-linked images will be preserved.`, runBulk);
    } else {
      runBulk();
    }
  };

  const createBanners = (placement) => {
    if (!canExecute || selected.length === 0) return;

    const selectedImages = selected
      .map(id => items.find(image => image.id === id))
      .filter(Boolean);
    const seenProducts = new Set();
    const eligibleImages = [];
    let skippedBannerCount = 0;
    let skippedDuplicateProductCount = 0;

    selectedImages.forEach((image) => {
      if ((image.banner_usage || []).some(usage => usage.placement === placement)) {
        skippedBannerCount++;
        return;
      }
      const key = String(image.product?.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
      if (key && seenProducts.has(key)) {
        skippedDuplicateProductCount++;
        return;
      }
      if (key) seenProducts.add(key);
      eligibleImages.push(image);
    });

    const placementLabels = { hero: 'Hero Slider', hero_side: 'Hero Side Promo', middle: 'Middle Banner' };
    const placementLabel = placementLabels[placement] || 'Banner';

    if (eligibleImages.length === 0) {
      setNotice({ type: 'error', text: `All selected images are already in ${placementLabel}.` });
      return;
    }

    const totalSkipped = skippedBannerCount + skippedDuplicateProductCount;
    const skippedNote = totalSkipped > 0
      ? ` ${totalSkipped} image(s) already added or from duplicate products will be skipped.`
      : '';
    const submitBanners = () => router.post('/admin/media/banners', {
      image_ids: eligibleImages.map(image => image.id),
      placement,
      style: 'brand',
      text_position: textPosition,
      image_position: imagePosition,
      image_orientation: imageOrientation,
    });

    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(
        `Create ${eligibleImages.length} ${placementLabel}(s) from selected media?${skippedNote}`,
        submitBanners,
      );
    } else {
      submitBanners();
    }
  };

  const activeChips = [];
  if (q) activeChips.push({ key: 'q', label: `Search: "${q}"`, clear: () => { setSearch(''); visitMedia({ q: '' }); } });
  if (filter && filter !== 'all') activeChips.push({ key: 'filter', label: `Type: ${filter}`, clear: () => { setActiveFilter('all'); visitMedia({ filter: 'all' }); } });
  if (sourceFilter && sourceFilter !== 'all') activeChips.push({ key: 'source', label: `Source: ${sourceFilter}`, clear: () => { setActiveSource('all'); visitMedia({ source: 'all' }); } });
  if (usageFilter && usageFilter !== 'all') activeChips.push({ key: 'usage', label: `Usage: ${usageFilter}`, clear: () => { setActiveUsage('all'); visitMedia({ usage: 'all' }); } });
  if (category) {
    const matchedCat = selectOptions.find(c => String(c.id) === String(category));
    activeChips.push({ key: 'category', label: `Category: ${matchedCat?.label || matchedCat?.name || category}`, clear: () => { setCategoryFilter(''); visitMedia({ category: '' }); } });
  }
  if (productStatus && productStatus !== 'all') activeChips.push({ key: 'status', label: `Product: ${productStatus}`, clear: () => { setActiveProductStatus('all'); visitMedia({ status: 'all' }); } });
  if (bannerUsageFilter && bannerUsageFilter !== 'all') activeChips.push({ key: 'banner', label: `Banner: ${bannerUsageFilter}`, clear: () => { setActiveBannerUsage('all'); visitMedia({ banner_usage: 'all' }); } });
  if (stockOperator && stockOperator !== 'any') activeChips.push({ key: 'stock', label: `Stock: ${stockOperator}${stockValue !== '' ? ` ${stockValue}` : ''}`, clear: () => { setActiveStockOperator('any'); setActiveStockValue(''); visitMedia({ stock_operator: 'any', stock_value: '' }); } });

  const errorBanner = pageErrors?.testing_mode || pageErrors?.image || pageErrors?.ids || pageErrors?.image_ids || (notice?.type === 'error' ? notice.text : null);
  const statusBanner = (notice?.type === 'status' ? notice.text : null) || flash?.status;

  return (
    <>
      <Head title="Media Manager" />
      <AdminLayout title="">
        <div className="space-y-4">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Media Manager</h1>
              <p className="text-sm text-gray-500 mt-0.5">
                {Number(total || 0).toLocaleString()} images tracked with product, source &amp; storefront usage attribution
              </p>
            </div>
            {canAdd && (
              <label className="cursor-pointer w-fit px-4 py-2 text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 rounded-xl transition-colors flex items-center gap-1.5 shadow-sm shadow-orange-200">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                </svg>
                Upload Image (Max 8MB)
                <input type="file" className="hidden" accept="image/*" onChange={handleUpload} />
              </label>
            )}
          </div>

          {/* Alerts */}
          {errorBanner && (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700">
              <span>{errorBanner}</span>
              <button type="button" onClick={() => setNotice(null)} className="text-xs font-bold underline">Dismiss</button>
            </div>
          )}
          {statusBanner && (
            <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-700">
              <span>{statusBanner}</span>
              <button type="button" onClick={() => setNotice(null)} className="text-xs font-bold underline">Dismiss</button>
            </div>
          )}

          {/* Clickable KPI Strip */}
          {summary && (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
              <KpiCard label="Total Media" value={summary.total} hint="All library rows" active={activeFilter === 'all' && activeSource === 'all' && activeUsage === 'all'} onClick={clearFilters} />
              <KpiCard label="Product Media" value={summary.assigned} hint="Attached to products" tone="text-orange-600" active={activeUsage === 'product'} onClick={() => { setActiveUsage('product'); visitMedia({ usage: 'product', source: 'all', filter: 'all' }); }} />
              <KpiCard label="Unassigned" value={summary.unassigned} hint="Zero product/slot refs" tone="text-purple-700" active={activeUsage === 'unassigned'} onClick={() => { setActiveUsage('unassigned'); visitMedia({ usage: 'unassigned', source: 'all', filter: 'all' }); }} />
              <KpiCard label="Dropship / Mirrored" value={summary.dropship_or_mirrored} hint="Supplier masters & URLs" tone="text-blue-700" active={activeSource === 'dropshipping'} onClick={() => { setActiveSource('dropshipping'); visitMedia({ source: 'dropshipping', usage: 'all', filter: 'all' }); }} />
              <KpiCard label="In Banners" value={summary.in_banners} hint="Active or hidden slides" tone="text-indigo-700" active={activeUsage === 'banner'} onClick={() => { setActiveUsage('banner'); visitMedia({ usage: 'banner', source: 'all', filter: 'all' }); }} />
              <KpiCard label="Broken / Missing" value={summary.issues} hint="Needs image audit" tone={summary.issues > 0 ? 'text-red-600' : 'text-emerald-700'} active={activeFilter === 'broken'} onClick={() => { setActiveFilter('broken'); visitMedia({ filter: 'broken', source: 'all', usage: 'all' }); }} />
            </div>
          )}

          {/* Toolbar */}
          <form onSubmit={handleSearch} className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="min-w-[200px] flex-1">
                <span className="mb-1 block text-xs font-semibold text-gray-600">Search media, SKU, supplier, or usage</span>
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Product name, SKU, #ID, path, supplier, banner, or alt"
                  className="w-full rounded-xl border border-gray-200 px-3.5 py-2 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-orange-300"
                />
              </label>
              <button
                type="button"
                onClick={() => setFiltersOpen(open => !open)}
                className="lg:hidden rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-100"
              >
                Filters{activeChips.length > 0 ? ` (${activeChips.length})` : ''}
              </button>
              <button type="submit" className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600">
                Apply filters
              </button>
              {activeChips.length > 0 && (
                <button type="button" onClick={clearFilters} className="rounded-xl bg-gray-100 px-3.5 py-2 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-200">
                  Clear
                </button>
              )}
            </div>

            <div className={`${filtersOpen ? 'grid' : 'hidden'} lg:grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2.5 pt-1`}>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Source origin</span>
                <select value={activeSource} onChange={e => setActiveSource(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700">
                  <option value="all">All sources</option>
                  <option value="manual">Manual catalog uploads</option>
                  <option value="dropshipping">Dropshipping products</option>
                  <option value="mirrored">Mirrored supplier masters</option>
                  <option value="external">External remote URLs</option>
                  <option value="unattached">Media library only</option>
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Where used</span>
                <select value={activeUsage} onChange={e => setActiveUsage(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700">
                  <option value="all">All usage</option>
                  <option value="unassigned">Unassigned (unused)</option>
                  <option value="product">Attached to product</option>
                  <option value="variant">Variant swatches</option>
                  <option value="banner">Homepage banners</option>
                  <option value="category">Categories</option>
                  <option value="shared">Shared by 2+ rows</option>
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Image health / role</span>
                <select value={activeFilter} onChange={e => setActiveFilter(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700">
                  <option value="all">All images</option>
                  <option value="primary">Primary only</option>
                  <option value="broken">Broken / Missing</option>
                  <option value="external">External URLs</option>
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Category</span>
                <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700">
                  <option value="">All categories</option>
                  {selectOptions.map(item => <option key={item.id} value={item.id}>{item.label || item.name}</option>)}
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Product status</span>
                <select value={activeProductStatus} onChange={e => setActiveProductStatus(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700">
                  <option value="all">All statuses</option>
                  <option value="published">Published</option>
                  <option value="unpublished">Unpublished</option>
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Banner slot</span>
                <select value={activeBannerUsage} onChange={e => setActiveBannerUsage(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700">
                  <option value="all">All banner usage</option>
                  <option value="hero">Hero Slider</option>
                  <option value="hero_side">Hero Side Promo</option>
                  <option value="middle">Middle Banner</option>
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Stock filter</span>
                <div className="flex gap-1">
                  <select value={activeStockOperator} onChange={e => setActiveStockOperator(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-2 py-2 text-xs text-gray-700">
                    <option value="any">Any stock</option>
                    <option value="in_stock">In stock</option>
                    <option value="out_of_stock">Out of stock</option>
                    <option value="gt">&gt;</option>
                    <option value="gte">&ge;</option>
                    <option value="eq">=</option>
                    <option value="lte">&le;</option>
                    <option value="lt">&lt;</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    aria-label="Stock value"
                    value={activeStockValue}
                    onChange={e => setActiveStockValue(e.target.value)}
                    disabled={!['gt', 'gte', 'eq', 'lte', 'lt'].includes(activeStockOperator)}
                    placeholder="Qty"
                    className="w-16 rounded-xl border border-gray-200 px-2 py-2 text-xs disabled:bg-gray-50 disabled:text-gray-400"
                  />
                </div>
              </label>
              <label>
                <span className="mb-1 block text-[11px] font-semibold text-gray-500">Rows per page</span>
                <select value={rowsPerPage} onChange={e => setRowsPerPage(e.target.value)} className="w-full rounded-xl border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-700">
                  <option value="24">24</option>
                  <option value="48">48</option>
                  <option value="100">100</option>
                </select>
              </label>
            </div>

            {activeChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-gray-100">
                {activeChips.map(chip => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={chip.clear}
                    className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                  >
                    <span>{chip.label}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
          </form>

          {/* Selection & Banner Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-2xs">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {selected.length > 0 ? (
                <>
                  <span className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-1.5 font-semibold text-orange-700">
                    {selected.length} selected
                  </span>
                  {inspectedImage && (
                    <button
                      type="button"
                      onClick={() => setMobileInspectorOpen(true)}
                      className="lg:hidden rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700"
                    >
                      Inspect #{inspectedImage.id}
                    </button>
                  )}
                  <button type="button" onClick={clearSelect} className="rounded-xl bg-gray-100 px-3 py-1.5 font-semibold text-gray-600 hover:bg-gray-200">
                    Clear selection
                  </button>
                </>
              ) : (
                <button type="button" onClick={selectAll} className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 font-semibold text-gray-700 hover:bg-gray-50">
                  Select all on page
                </button>
              )}
            </div>

            {selected.length > 0 && (canDelete || canExecute) && (
              <div className="flex flex-wrap items-center gap-2">
                {canExecute && (
                  <>
                    <label className="flex items-center gap-1 rounded-xl border border-indigo-100 bg-indigo-50/50 px-2.5 py-1.5 text-xs font-medium text-indigo-800">
                      Text
                      <select value={textPosition} onChange={event => setTextPosition(event.target.value)} className="bg-transparent font-semibold outline-none">
                        {positionOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-1 rounded-xl border border-indigo-100 bg-indigo-50/50 px-2.5 py-1.5 text-xs font-medium text-indigo-800">
                      Focus
                      <select value={imagePosition} onChange={event => setImagePosition(event.target.value)} className="bg-transparent font-semibold outline-none">
                        {positionOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                    </label>
                    <label className="flex items-center gap-1 rounded-xl border border-indigo-100 bg-indigo-50/50 px-2.5 py-1.5 text-xs font-medium text-indigo-800">
                      Orientation
                      <select value={imageOrientation} onChange={event => setImageOrientation(event.target.value)} className="bg-transparent font-semibold outline-none">
                        <option value="landscape">Landscape</option>
                        <option value="portrait">Portrait</option>
                        <option value="square">Square</option>
                      </select>
                    </label>
                    <button type="button" onClick={() => createBanners('hero')} className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl">
                      Make Hero Slide{selected.length > 1 ? 'r' : ''}
                    </button>
                    <button type="button" onClick={() => createBanners('hero_side')} className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl">
                      Make Side Promo{selected.length > 1 ? 's' : ''}
                    </button>
                    <button type="button" onClick={() => createBanners('middle')} className="px-3 py-1.5 text-xs font-semibold text-orange-700 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-xl">
                      Make Middle Banner{selected.length > 1 ? 's' : ''}
                    </button>
                  </>
                )}
                {canDelete && (
                  <button type="button" onClick={handleBulkDelete} className="px-3 py-1.5 text-xs font-semibold text-white bg-red-500 hover:bg-red-600 rounded-xl">
                    Delete selected
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Main Grid + Desktop Sticky Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
            <div className="space-y-4 min-w-0">
              {items.length === 0 ? (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm py-20 flex flex-col items-center gap-3 text-gray-400">
                  <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="opacity-30">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <path d="M21 15l-5-5L5 21" />
                  </svg>
                  <p className="text-sm font-medium text-gray-600">No matching media images found</p>
                  {activeChips.length > 0 && (
                    <button type="button" onClick={clearFilters} className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-600">
                      Reset filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                  {items.map(image => (
                    <ImageCard
                      key={image.id}
                      image={image}
                      selectedOrder={selected.indexOf(image.id) + 1}
                      inspected={inspectedId === image.id}
                      canDelete={canDelete}
                      onSelect={toggleSelect}
                      onInspect={handleInspect}
                      onDelete={handleDelete}
                      onCopyUrl={copyImageUrl}
                      onMoveEarlier={id => moveSelected(id, -1)}
                      onMoveLater={id => moveSelected(id, 1)}
                    />
                  ))}
                </div>
              )}

              {images.links && images.links.length > 3 && (
                <div className="flex flex-wrap gap-1.5 items-center justify-center pt-2">
                  {images.links.map((link, i) => (
                    link.url ? (
                      <button
                        type="button"
                        key={i}
                        onClick={() => router.get(link.url)}
                        className={`min-w-[36px] h-9 px-3 rounded-xl text-sm font-medium transition-colors ${link.active ? 'bg-orange-500 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                        dangerouslySetInnerHTML={{ __html: link.label }}
                      />
                    ) : (
                      <span
                        key={i}
                        className="min-w-[36px] h-9 px-3 flex items-center justify-center text-sm text-gray-300"
                        dangerouslySetInnerHTML={{ __html: link.label }}
                      />
                    )
                  ))}
                </div>
              )}
            </div>

            <aside className="hidden lg:block lg:sticky lg:top-20">
              <MediaInspectorPanel
                image={inspectedImage}
                canDelete={canDelete}
                canViewProducts={canViewProducts}
                canViewBanners={canViewBanners}
                canViewCategories={canViewCategories}
                canViewDropshipping={canViewDropshipping}
                canViewSettings={canViewSettings}
                onCopyUrl={copyImageUrl}
                onDelete={handleDelete}
                onClose={() => setInspectedId(null)}
              />
            </aside>
          </div>
        </div>

        {/* Tablet & Mobile Inspector Sheet */}
        {mobileInspectorOpen && inspectedImage && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label={`Image ${inspectedImage.id} details`}
            onClick={() => setMobileInspectorOpen(false)}
          >
            <div className="max-h-[90vh] w-full sm:max-w-lg overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white" onClick={e => e.stopPropagation()}>
              <MediaInspectorPanel
                image={inspectedImage}
                canDelete={canDelete}
                canViewProducts={canViewProducts}
                canViewBanners={canViewBanners}
                canViewCategories={canViewCategories}
                canViewDropshipping={canViewDropshipping}
                canViewSettings={canViewSettings}
                onCopyUrl={copyImageUrl}
                onDelete={handleDelete}
                onClose={() => setMobileInspectorOpen(false)}
              />
            </div>
          </div>
        )}
      </AdminLayout>
    </>
  );
}
