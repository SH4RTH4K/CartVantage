import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router, usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';

const LEVEL_NAMES = {
  1: 'Category',
  2: 'Subcategory',
  3: 'Sub-subcategory',
};

const controlClass = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-gray-50 disabled:text-gray-500';
const buttonClass = 'inline-flex items-center justify-center rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50';

function cleanFilterParams(params) {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== '' && value != null)
  );
}

function VisibilityPill({ category }) {
  if (!category.is_active) {
    return (
      <span className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">
        Inactive
      </span>
    );
  }
  if (!category.show_in_menu) {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
        Hidden in Menus
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
      Visible
    </span>
  );
}

function SummaryCard({ label, value, hint, accent = 'text-gray-900', className = '', onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-sm transition hover:border-orange-300 hover:bg-orange-50/40 ${className}`}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-1.5 text-xl font-bold sm:text-2xl ${accent}`}>{Number(value || 0).toLocaleString()}</p>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </button>
  );
}

export default function CategoryOrdering({
  categories = [],
  allCategories = [],
  roots = [],
  filters = {},
  summary = null,
  canEdit = false,
  canViewSettings = false,
  canViewCategories = false,
  canEditCategories = false,
  canViewProducts = false,
}) {
  const { errors = {} } = usePage().props || {};
  const sourcePool = allCategories.length > 0 ? allCategories : categories;
  const serverSignature = sourcePool.map(c => `${c.id}:${Number(c.menu_order ?? 0)}`).join('|');

  const [draftMap, setDraftMap] = useState(() =>
    Object.fromEntries(sourcePool.map(c => [c.id, Number(c.menu_order ?? 0)]))
  );
  const [search, setSearch] = useState(filters?.q || '');
  const [rootId, setRootId] = useState(filters?.root_id ? String(filters.root_id) : '');
  const [depth, setDepth] = useState(filters?.depth ? String(filters.depth) : '');
  const [visibility, setVisibility] = useState(filters?.visibility || '');
  const [showPreview, setShowPreview] = useState(false);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    setDraftMap(Object.fromEntries(sourcePool.map(c => [c.id, Number(c.menu_order ?? 0)])));
  }, [serverSignature]);

  useEffect(() => {
    setSearch(filters?.q || '');
    setRootId(filters?.root_id ? String(filters.root_id) : '');
    setDepth(filters?.depth ? String(filters.depth) : '');
    setVisibility(filters?.visibility || '');
  }, [filters?.q, filters?.root_id, filters?.depth, filters?.visibility]);

  const modifiedEntries = sourcePool
    .map(c => ({ id: c.id, menu_order: Number(draftMap[c.id] ?? c.menu_order ?? 0), original: Number(c.menu_order ?? 0) }))
    .filter(item => item.menu_order !== item.original);

  const changedCount = modifiedEntries.length;

  const getPriority = category => Number(draftMap[category.id] ?? category.menu_order ?? 0);

  const siblingsFor = category => sourcePool
    .filter(item => Number(item.parent_id ?? 0) === Number(category.parent_id ?? 0))
    .sort((a, b) => (getPriority(a) - getPriority(b)) || String(a.name).localeCompare(String(b.name)));

  const handlePositionChange = (id, value) => {
    if (!canEdit) return;
    const parsed = Math.max(0, Number.parseInt(value, 10) || 0);
    setDraftMap(prev => ({ ...prev, [id]: parsed }));
  };

  const moveSibling = (category, direction) => {
    if (!canEdit) return;
    const siblings = siblingsFor(category);
    const idx = siblings.findIndex(item => item.id === category.id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= siblings.length) return;

    const normalized = {};
    const priorities = siblings.map(item => getPriority(item));
    const hasDuplicates = new Set(priorities).size !== priorities.length;
    siblings.forEach((item, index) => {
      normalized[item.id] = hasDuplicates ? (index + 1) * 10 : priorities[index];
    });

    const currentItem = siblings[idx];
    const swapItem = siblings[targetIdx];
    const tmp = normalized[currentItem.id];
    normalized[currentItem.id] = normalized[swapItem.id];
    normalized[swapItem.id] = tmp;

    setDraftMap(prev => ({ ...prev, ...normalized }));
  };

  const autoSpaceVisible = () => {
    if (!canEdit) return;
    const parentGroups = new Set(categories.map(c => Number(c.parent_id ?? 0)));
    const updates = {};
    parentGroups.forEach(parentKey => {
      const siblings = sourcePool
        .filter(item => Number(item.parent_id ?? 0) === parentKey)
        .sort((a, b) => (getPriority(a) - getPriority(b)) || String(a.name).localeCompare(String(b.name)));
      siblings.forEach((item, idx) => {
        updates[item.id] = (idx + 1) * 10;
      });
    });
    setDraftMap(prev => ({ ...prev, ...updates }));
  };

  const discardChanges = () => {
    setDraftMap(Object.fromEntries(sourcePool.map(c => [c.id, Number(c.menu_order ?? 0)])));
  };

  const applyFilters = (overrides = {}) => {
    const next = cleanFilterParams({
      q: (overrides.q ?? search).trim(),
      root_id: overrides.root_id ?? rootId,
      depth: overrides.depth ?? depth,
      visibility: overrides.visibility ?? visibility,
    });
    router.get('/admin/categories/ordering', next, { preserveState: true, preserveScroll: true, replace: true });
  };

  const resetFilters = () => {
    setSearch('');
    setRootId('');
    setDepth('');
    setVisibility('');
    router.get('/admin/categories/ordering', {}, { preserveState: true, preserveScroll: true, replace: true });
  };

  const submit = event => {
    event.preventDefault();
    if (!canEdit || processing || changedCount === 0) return;
    setProcessing(true);
    router.post(
      '/admin/categories/ordering',
      {
        order: modifiedEntries.map(({ id, menu_order }) => ({ id, menu_order })),
        filters: cleanFilterParams({ q: search.trim(), root_id: rootId, depth, visibility }),
      },
      {
        preserveScroll: true,
        onFinish: () => setProcessing(false),
      }
    );
  };

  const previewRoots = sourcePool
    .filter(c => c.depth === 1 && c.is_active && c.show_in_menu)
    .sort((a, b) => (getPriority(a) - getPriority(b)) || String(a.name).localeCompare(String(b.name)));

  const previewChildren = parentId => sourcePool
    .filter(c => Number(c.parent_id ?? 0) === Number(parentId) && c.is_active && c.show_in_menu)
    .sort((a, b) => (getPriority(a) - getPriority(b)) || String(a.name).localeCompare(String(b.name)));

  const hasActiveFilters = Boolean(filters?.q || filters?.root_id || filters?.depth || filters?.visibility);

  const filterChips = [
    filters?.q ? { key: 'q', label: `Search: "${filters.q}"` } : null,
    filters?.root_id
      ? { key: 'root_id', label: `Branch: ${roots.find(r => String(r.id) === String(filters.root_id))?.name || `#${filters.root_id}`}` }
      : null,
    filters?.depth ? { key: 'depth', label: `Level: ${LEVEL_NAMES[Number(filters.depth)] || filters.depth}` } : null,
    filters?.visibility
      ? { key: 'visibility', label: `Visibility: ${filters.visibility === 'visible' ? 'Visible' : filters.visibility === 'hidden_menu' ? 'Hidden in menus' : 'Inactive'}` }
      : null,
  ].filter(Boolean);

  return (
    <>
      <Head title="Menu Ordering" />
      <AdminLayout title="Menu Ordering">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {canViewCategories && (
                <a href="/admin/categories" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M19 12H5M12 5l-7 7 7 7" />
                  </svg>
                  Back to Categories
                </a>
              )}
              <h1 className="mt-1 text-xl font-bold text-gray-900">Navbar & Menu Ordering</h1>
              <p className="mt-1 text-sm text-gray-500">
                Lower priority numbers appear first across the Top Navbar, Featured Categories, Homepage Bottom Category Sections, Footer Categories, Shop Sidebar, and Search Suggestions. Reorder by number or sibling arrows.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!canEdit && (
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  Read-only view
                </span>
              )}
              {canViewSettings && (
                <>
                  <a href="/admin/settings?tab=homepage" className={buttonClass}>Homepage Sections</a>
                  <a href="/admin/settings?tab=theme" className={buttonClass}>Footer &amp; Theme</a>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowPreview(open => !open)}
                className={buttonClass}
              >
                {showPreview ? 'Hide menu preview' : 'Preview navbar order'}
              </button>
              {canEdit && (
                <button
                  type="button"
                  disabled={processing || categories.length === 0}
                  onClick={autoSpaceVisible}
                  className={buttonClass}
                >
                  Auto-space (10, 20…)
                </button>
              )}
            </div>
          </div>

          {!canEdit && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
              You have view-only access to menu ordering (`menu_ordering.view`). Priority controls are disabled.
            </div>
          )}

          {Object.keys(errors).length > 0 && (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              <p className="font-semibold">Unable to save category ordering:</p>
              <ul className="mt-1 list-inside list-disc space-y-1">
                {Object.entries(errors).map(([key, msg]) => (
                  <li key={key}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          {summary && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <SummaryCard label="Total Categories" value={summary.total} hint="Reset filters" onClick={resetFilters} />
              <SummaryCard label="Menu Visible" value={summary.visible} accent="text-emerald-600" hint="Active & shown" onClick={() => applyFilters({ visibility: 'visible' })} />
              <SummaryCard label="Top-Level Roots" value={summary.roots} hint="Primary navbar links" onClick={() => applyFilters({ depth: '1' })} />
              <SummaryCard label="Hidden in Menus" value={summary.hidden_menu} accent="text-amber-600" hint="Active, excluded from nav" onClick={() => applyFilters({ visibility: 'hidden_menu' })} />
              <SummaryCard label="Inactive" value={summary.inactive} accent="text-red-600" hint="Hidden storefront-wide" className="col-span-2 sm:col-span-1" onClick={() => applyFilters({ visibility: 'inactive' })} />
            </div>
          )}

          {showPreview && (
            <section className="rounded-2xl border border-orange-100 bg-orange-50/40 p-4 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-gray-900">Live Storefront Navbar Preview</h2>
                  <p className="text-xs text-gray-500">Active & visible categories ordered by your current draft priorities.</p>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-gray-600 ring-1 ring-orange-200">
                  {previewRoots.length} top-level item{previewRoots.length === 1 ? '' : 's'}
                </span>
              </div>
              {previewRoots.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {previewRoots.map(root => {
                    const kids = previewChildren(root.id);
                    return (
                      <div key={root.id} className="rounded-xl border border-orange-200 bg-white px-3 py-2 text-xs">
                        <div className="flex items-center gap-1.5 font-semibold text-gray-800">
                          <span className="font-mono text-[11px] text-orange-600">#{getPriority(root)}</span>
                          <span>{root.name}</span>
                        </div>
                        {kids.length > 0 && (
                          <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-gray-500">
                            {kids.map(kid => (
                              <span key={kid.id} className="rounded bg-gray-100 px-1.5 py-0.5">
                                {kid.name} ({getPriority(kid)})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-xs text-gray-500">No active categories are currently marked visible in menus.</p>
              )}
            </section>
          )}

          <div className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_auto]">
              <input
                type="search"
                aria-label="Search categories to order"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyFilters();
                  }
                }}
                placeholder="Search category, path, slug, or #ID…"
                className={controlClass}
              />
              <select
                aria-label="Filter by branch"
                value={rootId}
                onChange={e => {
                  const val = e.target.value;
                  setRootId(val);
                  applyFilters({ root_id: val });
                }}
                className={controlClass}
              >
                <option value="">All branches</option>
                {roots.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
              <select
                aria-label="Filter by level"
                value={depth}
                onChange={e => {
                  const val = e.target.value;
                  setDepth(val);
                  applyFilters({ depth: val });
                }}
                className={controlClass}
              >
                <option value="">All levels</option>
                <option value="1">Category (Root)</option>
                <option value="2">Subcategory</option>
                <option value="3">Sub-subcategory</option>
              </select>
              <select
                aria-label="Filter by menu visibility"
                value={visibility}
                onChange={e => {
                  const val = e.target.value;
                  setVisibility(val);
                  applyFilters({ visibility: val });
                }}
                className={controlClass}
              >
                <option value="">All statuses</option>
                <option value="visible">Visible in menu</option>
                <option value="hidden_menu">Hidden in menus</option>
                <option value="inactive">Inactive</option>
              </select>
              <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
                <button
                  type="button"
                  onClick={() => applyFilters()}
                  className="flex-1 rounded-xl bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 lg:flex-none"
                >
                  Filter
                </button>
                {hasActiveFilters && (
                  <button type="button" onClick={resetFilters} className={buttonClass}>
                    Reset
                  </button>
                )}
              </div>
            </div>

            {filterChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {filterChips.map(chip => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => {
                      const next = { q: filters?.q || '', root_id: filters?.root_id || '', depth: filters?.depth || '', visibility: filters?.visibility || '', [chip.key]: '' };
                      applyFilters(next);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100"
                  >
                    <span>{chip.label}</span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={submit} className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/50 px-4 py-3 sm:px-5">
                <p className="text-xs font-medium text-gray-500">
                  Showing {categories.length} of {sourcePool.length} categories
                  {changedCount > 0 ? ` · ${changedCount} unsaved priority change${changedCount === 1 ? '' : 's'}` : ''}
                </p>
                {canEdit && changedCount > 0 && (
                  <button type="button" onClick={discardChanges} className="text-xs font-semibold text-gray-600 hover:text-gray-900">
                    Discard changes
                  </button>
                )}
              </div>

              <div className="divide-y divide-gray-100 md:hidden">
                {categories.map(category => {
                  const currentVal = getPriority(category);
                  const isChanged = currentVal !== Number(category.menu_order ?? 0);
                  const siblings = siblingsFor(category);
                  const siblingIdx = siblings.findIndex(item => item.id === category.id);
                  return (
                    <div key={category.id} className={`space-y-3 p-4 ${isChanged ? 'bg-orange-50/30' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-600">
                              {LEVEL_NAMES[category.depth] || `L${category.depth || 1}`}
                            </span>
                            <VisibilityPill category={category} />
                          </div>
                          <p className="mt-1.5 font-semibold text-gray-900">{category.name}</p>
                          {category.label && category.label !== category.name && (
                            <p className="text-xs text-gray-500">{category.label}</p>
                          )}
                        </div>
                        {typeof category.products_count === 'number' && (
                          canViewProducts ? (
                            <a href={`/admin/products?category=${category.id}`} className="shrink-0 rounded-lg bg-gray-100 px-2 py-1 text-xs font-medium text-gray-700 hover:text-orange-600">
                              {category.products_count} prod →
                            </a>
                          ) : (
                            <span className="shrink-0 rounded-lg bg-gray-100 px-2 py-1 text-xs text-gray-500">
                              {category.products_count} prod
                            </span>
                          )
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {canEdit && (
                          <button
                            type="button"
                            aria-label={`Move ${category.name} up`}
                            disabled={siblingIdx <= 0}
                            onClick={() => moveSibling(category, -1)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-30"
                          >
                            ↑
                          </button>
                        )}
                        <input
                          type="number"
                          min="0"
                          disabled={!canEdit}
                          aria-label={`Priority for ${category.name}`}
                          value={currentVal}
                          onChange={e => handlePositionChange(category.id, e.target.value)}
                          className="h-10 flex-1 rounded-xl border border-gray-200 px-3 text-sm font-semibold text-gray-900 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-gray-50 disabled:text-gray-500"
                        />
                        {canEdit && (
                          <button
                            type="button"
                            aria-label={`Move ${category.name} down`}
                            disabled={siblingIdx < 0 || siblingIdx >= siblings.length - 1}
                            onClick={() => moveSibling(category, 1)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-gray-200 bg-white text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-30"
                          >
                            ↓
                          </button>
                        )}
                      </div>

                      {(canEditCategories || category.is_active) && (
                        <div className="flex flex-wrap gap-2 text-xs">
                          {canEditCategories && (
                            <a href={`/admin/categories/${category.id}/edit`} className="font-semibold text-gray-700 hover:text-orange-600">
                              Edit category
                            </a>
                          )}
                          {category.is_active && category.slug && (
                            <a href={`/category/${category.slug}`} target="_blank" rel="noreferrer" className="font-semibold text-gray-500 hover:text-orange-600">
                              Storefront ↗
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                {categories.length === 0 && (
                  <div className="space-y-2 px-5 py-12 text-center text-sm text-gray-500">
                    <p>No categories match these filters.</p>
                    {hasActiveFilters && (
                      <button type="button" onClick={resetFilters} className={buttonClass}>
                        Reset filters
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 bg-white">
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Priority</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Category Hierarchy</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Products</th>
                      <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400">Status</th>
                      <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-400">Links</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {categories.map(category => {
                      const currentVal = getPriority(category);
                      const isChanged = currentVal !== Number(category.menu_order ?? 0);
                      const siblings = siblingsFor(category);
                      const siblingIdx = siblings.findIndex(item => item.id === category.id);
                      const indentPx = Math.max(0, Number(category.depth ?? 1) - 1) * 18;

                      return (
                        <tr key={category.id} className={`transition-colors hover:bg-gray-50/50 ${isChanged ? 'bg-orange-50/30' : ''}`}>
                          <td className="w-48 px-5 py-3">
                            <div className="flex items-center gap-1.5">
                              {canEdit && (
                                <button
                                  type="button"
                                  aria-label={`Move ${category.name} up`}
                                  disabled={siblingIdx <= 0}
                                  onClick={() => moveSibling(category, -1)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-30"
                                >
                                  ↑
                                </button>
                              )}
                              <input
                                type="number"
                                min="0"
                                disabled={!canEdit}
                                aria-label={`Priority for ${category.name}`}
                                value={currentVal}
                                onChange={e => handlePositionChange(category.id, e.target.value)}
                                className="w-20 rounded-lg border border-gray-200 px-2.5 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-500"
                              />
                              {canEdit && (
                                <button
                                  type="button"
                                  aria-label={`Move ${category.name} down`}
                                  disabled={siblingIdx < 0 || siblingIdx >= siblings.length - 1}
                                  onClick={() => moveSibling(category, 1)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white text-xs font-bold text-gray-600 hover:bg-gray-50 disabled:opacity-30"
                                >
                                  ↓
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            <div style={{ paddingLeft: `${indentPx}px` }}>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-gray-800">{category.name}</span>
                                <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-500">
                                  {LEVEL_NAMES[category.depth] || 'Category'}
                                </span>
                              </div>
                              {category.label && category.label !== category.name && (
                                <p className="mt-0.5 text-xs text-gray-400">{category.label}</p>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-gray-600">
                            {typeof category.products_count === 'number' ? (
                              canViewProducts ? (
                                <a href={`/admin/products?category=${category.id}`} className="font-medium text-orange-600 hover:underline">
                                  {category.products_count}
                                </a>
                              ) : (
                                <span>{category.products_count}</span>
                              )
                            ) : '—'}
                          </td>
                          <td className="px-5 py-3">
                            <VisibilityPill category={category} />
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="flex justify-end gap-2 text-xs">
                              {canEditCategories && (
                                <a href={`/admin/categories/${category.id}/edit`} className="font-semibold text-gray-700 hover:text-orange-600">
                                  Edit
                                </a>
                              )}
                              {category.is_active && category.slug && (
                                <a href={`/category/${category.slug}`} target="_blank" rel="noreferrer" className="font-semibold text-gray-500 hover:text-orange-600">
                                  View ↗
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {categories.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-5 py-12 text-center text-gray-500">
                          No categories match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50 px-5 py-4">
                  <span className="text-xs text-gray-500">
                    {changedCount > 0 ? `${changedCount} category priority change(s) ready to save.` : 'Edit a priority or use ↑ / ↓ to reorder siblings.'}
                  </span>
                  <div className="flex w-full gap-2 sm:w-auto">
                    {changedCount > 0 && (
                      <button type="button" onClick={discardChanges} className={`${buttonClass} flex-1 sm:flex-none`}>
                        Discard
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={processing || changedCount === 0}
                      className="flex-1 rounded-xl bg-orange-500 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
                    >
                      {processing ? 'Saving…' : 'Save Ordering'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {canEdit && changedCount > 0 && (
              <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur md:hidden">
                <span className="text-xs font-semibold text-amber-900">{changedCount} unsaved change(s)</span>
                <div className="flex gap-2">
                  <button type="button" onClick={discardChanges} className={`${buttonClass} px-3 py-1.5 text-xs`}>
                    Discard
                  </button>
                  <button
                    type="submit"
                    disabled={processing}
                    className="rounded-xl bg-orange-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                  >
                    {processing ? 'Saving…' : 'Save Ordering'}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      </AdminLayout>
    </>
  );
}
