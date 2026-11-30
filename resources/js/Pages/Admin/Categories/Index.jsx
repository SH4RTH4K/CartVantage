import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import CategoryIcon from '@/Components/Storefront/CategoryIcon';

const EMPTY_FILTERS = {
  q: '',
  depth: '',
  status: '',
  menu: '',
  products: '',
  root_id: '',
  sort: 'tree',
};

const LEVEL_NAMES = {
  1: 'Category',
  2: 'Subcategory',
  3: 'Sub-subcategory',
};

function cleanParams(params) {
  return Object.fromEntries(
    Object.entries(params).filter(([key, value]) => {
      if (value === '' || value == null) return false;
      if (key === 'sort' && value === 'tree') return false;
      return true;
    })
  );
}

function CategoryAvatar({ category }) {
  if (category.image) {
    return (
      <img
        src={category.image_url || (category.image.startsWith('http') ? category.image : `/${category.image}`)}
        alt=""
        width="40"
        height="40"
        loading="lazy"
        decoding="async"
        className="h-10 w-10 rounded-xl object-cover shrink-0 border border-gray-100"
      />
    );
  }

  return (
    <div className="h-10 w-10 rounded-xl bg-orange-50 text-orange-500 shrink-0 flex items-center justify-center border border-orange-100">
      <CategoryIcon icon={category.icon} name={category.name} className="h-6 w-6" />
    </div>
  );
}

function CategoryStatusControl({ category, canEdit, busy, onToggle }) {
  const pill = `inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-full ${
    category.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
  }`;
  const label = category.is_active ? 'Active' : 'Hidden';

  return canEdit ? (
    <button
      type="button"
      disabled={busy}
      onClick={() => onToggle(category)}
      aria-label={`${category.is_active ? 'Hide' : 'Activate'} ${category.name}`}
      className={`${pill} hover:opacity-80 disabled:opacity-50 cursor-pointer`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </button>
  ) : (
    <span className={pill}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function CategoryActions({ category, canAdd, canEdit, canDelete, busy, onDelete }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      {category.is_active && (
        <a
          href={`/category/${category.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="px-2 py-1 text-xs text-gray-500 hover:text-orange-600 rounded-lg border border-gray-200"
        >
          View ↗
        </a>
      )}
      {canEdit && (
        <a
          href={`/admin/categories/${category.id}/edit`}
          className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-medium transition-colors"
        >
          Edit
        </a>
      )}
      {canAdd && category.depth < 3 && (
        <a
          href={`/admin/categories/create?parent_id=${category.id}`}
          className="px-2.5 py-1 text-xs bg-orange-50 hover:bg-orange-100 text-orange-700 rounded-lg font-medium"
        >
          Add child
        </a>
      )}
      {canDelete && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onDelete(category)}
          className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors disabled:opacity-50"
        >
          Delete
        </button>
      )}
    </div>
  );
}

export default function CategoriesIndex({
  categories = [],
  roots = [],
  filters = {},
  summary = {},
  canAdd = false,
  canEdit = false,
  canDelete = false,
  canReorder = false,
  canViewProducts = false,
}) {
  const applied = { ...EMPTY_FILTERS, ...filters };
  const [draft, setDraft] = useState(applied);
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');
  const [deleteModal, setDeleteModal] = useState(null);
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);

  const canSelect = canEdit || canDelete;
  const resultIds = categories.map(c => c.id).join(',');

  useEffect(() => {
    setDraft({ ...EMPTY_FILTERS, ...filters });
  }, [filters.q, filters.depth, filters.status, filters.menu, filters.products, filters.root_id, filters.sort]);

  useEffect(() => {
    setSelected([]);
    setBulkAction('');
  }, [resultIds]);

  const visit = (overrides = {}) => {
    setSelected([]);
    setActionError('');
    router.get('/admin/categories', cleanParams({ ...applied, ...draft, ...overrides }), {
      preserveState: true,
      preserveScroll: true,
      onStart: () => setBusy(true),
      onFinish: () => setBusy(false),
    });
  };

  const toggleSelect = id => setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const toggleAll = e => setSelected(e.target.checked ? categories.map(c => c.id) : []);

  const toggleCategoryStatus = category => {
    setActionError('');
    router.patch(
      `/admin/categories/${category.id}/toggle`,
      { is_active: !category.is_active },
      {
        preserveState: true,
        preserveScroll: true,
        onStart: () => setBusy(true),
        onFinish: () => setBusy(false),
        onError: errors => setActionError(Object.values(errors)[0] || 'Could not update status.'),
      }
    );
  };

  const handleBulk = () => {
    setActionError('');
    if (!bulkAction || selected.length === 0 || busy) return;
    if (bulkAction === 'delete') {
      setDeleteModal({ type: 'bulk' });
      return;
    }
    router.post(
      '/admin/categories/bulk',
      { ids: selected, bulk_action: bulkAction },
      {
        preserveScroll: true,
        onStart: () => setBusy(true),
        onFinish: () => setBusy(false),
        onSuccess: () => {
          setSelected([]);
          setBulkAction('');
        },
        onError: errors => setActionError(Object.values(errors)[0] || 'Bulk action failed.'),
      }
    );
  };

  const executeDelete = () => {
    setActionError('');
    if (!deleteModal || busy) return;
    const opts = {
      preserveScroll: true,
      onStart: () => setBusy(true),
      onFinish: () => setBusy(false),
      onError: errors => {
        setDeleteModal(null);
        setActionError(Object.values(errors)[0] || 'Could not delete this category.');
      },
    };

    if (deleteModal.type === 'bulk') {
      router.post('/admin/categories/bulk', { ids: selected, bulk_action: 'delete' }, {
        ...opts,
        onSuccess: () => {
          setSelected([]);
          setBulkAction('');
          setDeleteModal(null);
        },
      });
    } else {
      router.delete(`/admin/categories/${deleteModal.category.id}`, {
        ...opts,
        onSuccess: () => setDeleteModal(null),
      });
    }
  };

  const activeChipKeys = ['q', 'depth', 'root_id', 'status', 'menu', 'products'].filter(
    key => applied[key] !== '' && applied[key] != null
  );
  const isFiltered = activeChipKeys.length > 0;
  const rootName = id => roots.find(r => String(r.id) === String(id))?.name || `#${id}`;
  const chipLabel = key => {
    const val = applied[key];
    switch (key) {
      case 'q': return `Search: "${val}"`;
      case 'depth': return `Level: ${LEVEL_NAMES[val] || `Level ${val}`}`;
      case 'root_id': return `Branch: ${rootName(val)}`;
      case 'status': return `Status: ${val}`;
      case 'menu': return `Menu: ${val === 'in_menu' ? 'In menu' : 'Outside menu'}`;
      case 'products': return `Products: ${val === 'empty' ? 'Empty (0)' : 'Has products'}`;
      default: return `${key}: ${val}`;
    }
  };

  const kpis = [
    {
      label: 'All categories',
      value: summary.total ?? categories.length,
      color: 'text-slate-900',
      active: !applied.depth && !applied.status && !applied.products,
      onClick: () => visit({ depth: '', status: '', products: '' }),
    },
    {
      label: 'Top-level',
      value: summary.roots ?? categories.filter(c => (c.depth || 1) === 1).length,
      color: 'text-orange-600',
      active: String(applied.depth) === '1',
      onClick: () => visit({ depth: String(applied.depth) === '1' ? '' : '1' }),
    },
    {
      label: 'Active',
      value: summary.active ?? categories.filter(c => c.is_active).length,
      color: 'text-emerald-700',
      active: applied.status === 'active',
      onClick: () => visit({ status: applied.status === 'active' ? '' : 'active' }),
    },
    {
      label: 'Hidden',
      value: summary.hidden ?? categories.filter(c => !c.is_active).length,
      color: 'text-slate-600',
      active: applied.status === 'hidden',
      onClick: () => visit({ status: applied.status === 'hidden' ? '' : 'hidden' }),
    },
    {
      label: 'Empty (0 products)',
      value: summary.empty ?? categories.filter(c => Number(c.products_count || 0) === 0).length,
      color: 'text-amber-700',
      active: applied.products === 'empty',
      onClick: () => visit({ products: applied.products === 'empty' ? '' : 'empty' }),
    },
  ];

  const inputClass = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-200';

  return (
    <>
      <Head title="Categories" />
      <AdminLayout title="Categories">
        <div className="space-y-5 max-w-[1600px]">
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-orange-600 font-semibold mb-1">Catalog structure</p>
              <h1 className="text-2xl font-bold text-slate-900">Category hierarchy</h1>
              <p className="mt-1 text-sm text-gray-500">Category → Subcategory → Sub-subcategory. Products may be assigned at any level.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canReorder && (
                <a href="/admin/categories/ordering" className="px-4 py-2.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold rounded-xl transition-colors">
                  Menu Ordering
                </a>
              )}
              {canAdd && (
                <a href="/admin/categories/create" className="px-4 py-2.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold rounded-xl transition-colors flex items-center gap-2">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  Add Category
                </a>
              )}
            </div>
          </header>

          <nav aria-label="Category summary" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {kpis.map(kpi => (
              <button
                key={kpi.label}
                type="button"
                disabled={busy}
                onClick={kpi.onClick}
                aria-pressed={kpi.active}
                className={`text-left rounded-2xl border bg-white p-4 shadow-sm transition hover:shadow-md disabled:opacity-50 ${
                  kpi.active ? 'border-orange-300 ring-1 ring-orange-100' : 'border-gray-100'
                }`}
              >
                <p className="text-xs font-semibold text-gray-500">{kpi.label}</p>
                <p className={`mt-2 text-2xl font-bold tabular-nums ${kpi.color}`}>{Number(kpi.value || 0).toLocaleString()}</p>
              </button>
            ))}
          </nav>

          <section className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-5 shadow-sm">
            <form
              onSubmit={event => {
                event.preventDefault();
                visit();
              }}
              className="space-y-4"
            >
              <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
                <label className="flex-1">
                  <span className="sr-only">Search categories</span>
                  <input
                    type="search"
                    maxLength={200}
                    value={draft.q}
                    onChange={e => setDraft(c => ({ ...c, q: e.target.value }))}
                    placeholder="Search category name, path, slug, keywords, or #ID…"
                    className={inputClass}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFiltersMobile(open => !open)}
                    className="md:hidden rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm font-medium text-gray-700"
                  >
                    {showFiltersMobile ? 'Hide filters' : `Filters${activeChipKeys.filter(k => k !== 'q').length ? ` (${activeChipKeys.filter(k => k !== 'q').length})` : ''}`}
                  </button>
                  <button disabled={busy} className="flex-1 sm:flex-none rounded-xl bg-slate-900 hover:bg-slate-800 px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">
                    {busy ? 'Loading…' : 'Apply filters'}
                  </button>
                  {isFiltered && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => router.get('/admin/categories')}
                      className="px-3 py-2 text-sm text-gray-500 hover:text-gray-900"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className={`${showFiltersMobile ? 'grid' : 'hidden md:grid'} grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3`}>
                <label className="text-xs font-medium text-gray-500">
                  Level
                  <select aria-label="Category level filter" value={draft.depth} onChange={e => setDraft(c => ({ ...c, depth: e.target.value }))} className={`${inputClass} mt-1.5`}>
                    <option value="">All levels</option>
                    <option value="1">Category (Level 1)</option>
                    <option value="2">Subcategory (Level 2)</option>
                    <option value="3">Sub-subcategory (Level 3)</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Root branch
                  <select aria-label="Root branch filter" value={draft.root_id} onChange={e => setDraft(c => ({ ...c, root_id: e.target.value }))} className={`${inputClass} mt-1.5`}>
                    <option value="">All branches</option>
                    {roots.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Visibility
                  <select aria-label="Visibility filter" value={draft.status} onChange={e => setDraft(c => ({ ...c, status: e.target.value }))} className={`${inputClass} mt-1.5`}>
                    <option value="">All visibility</option>
                    <option value="active">Active</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Menu status
                  <select aria-label="Menu status filter" value={draft.menu} onChange={e => setDraft(c => ({ ...c, menu: e.target.value }))} className={`${inputClass} mt-1.5`}>
                    <option value="">All menu states</option>
                    <option value="in_menu">Shown in menu</option>
                    <option value="outside_menu">Outside menu</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Products assigned
                  <select aria-label="Products filter" value={draft.products} onChange={e => setDraft(c => ({ ...c, products: e.target.value }))} className={`${inputClass} mt-1.5`}>
                    <option value="">Any product count</option>
                    <option value="non_empty">Has products</option>
                    <option value="empty">Empty (0 products)</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Sort order
                  <select aria-label="Sort categories" value={applied.sort} onChange={e => visit({ sort: e.target.value })} className={`${inputClass} mt-1.5`}>
                    <option value="tree">Hierarchy tree</option>
                    <option value="name">Name: A–Z</option>
                    <option value="products_desc">Most products</option>
                    <option value="products_asc">Fewest products</option>
                    <option value="position">Menu priority</option>
                  </select>
                </label>
              </div>

              {activeChipKeys.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeChipKeys.map(key => (
                    <button
                      key={key}
                      type="button"
                      disabled={busy}
                      onClick={() => visit({ [key]: '' })}
                      className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-800 hover:bg-orange-100"
                    >
                      <span>{chipLabel(key)}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}
            </form>
          </section>

          {actionError && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {actionError}
            </p>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden" aria-busy={busy}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-gray-100">
              <p className="text-sm font-semibold text-gray-800">
                {categories.length} {isFiltered ? 'matching' : ''} {categories.length === 1 ? 'category' : 'categories'}
              </p>
              {canSelect && selected.length > 0 && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-semibold text-orange-700">{selected.length} selected</span>
                  <select
                    aria-label="Category bulk action"
                    value={bulkAction}
                    onChange={e => setBulkAction(e.target.value)}
                    className="border border-orange-200 rounded-xl px-3 py-1.5 text-xs bg-white focus:outline-none"
                  >
                    <option value="">Choose action…</option>
                    {canEdit && (
                      <>
                        <option value="activate">Activate</option>
                        <option value="deactivate">Deactivate</option>
                        <option value="show_in_menu">Show in menu</option>
                        <option value="hide_from_menu">Hide from menus</option>
                      </>
                    )}
                    {canDelete && <option value="delete">Delete</option>}
                  </select>
                  <button
                    type="button"
                    onClick={handleBulk}
                    disabled={!bulkAction || busy}
                    className="px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold rounded-xl"
                  >
                    Apply
                  </button>
                  <button type="button" onClick={() => setSelected([])} className="text-xs text-gray-500 hover:text-gray-800">
                    Clear
                  </button>
                </div>
              )}
            </div>

            {categories.length === 0 ? (
              <div className="px-5 py-14 text-center text-gray-400 text-sm">No categories found.</div>
            ) : (
              <>
                {/* Mobile & Tablet Cards */}
                <div className="lg:hidden">
                  {canSelect && (
                    <div className="px-4 py-2.5 border-b border-gray-100 bg-gray-50/70 flex items-center justify-between text-xs text-gray-600">
                      <label className="flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          aria-label="Select all categories mobile"
                          onChange={toggleAll}
                          checked={selected.length === categories.length && categories.length > 0}
                          className="h-4 w-4 accent-orange-500"
                        />
                        Select all ({categories.length})
                      </label>
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 md:gap-4 md:p-4 divide-y md:divide-y-0 divide-gray-100">
                    {categories.map(category => (
                      <article
                        key={category.id}
                        className={`p-4 md:rounded-2xl md:border md:border-gray-100 md:shadow-sm space-y-3 ${
                          selected.includes(category.id) ? 'bg-orange-50/30 md:border-orange-200' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-3 min-w-0">
                            {canSelect && (
                              <input
                                type="checkbox"
                                aria-label={`Mobile select ${category.name}`}
                                checked={selected.includes(category.id)}
                                onChange={() => toggleSelect(category.id)}
                                className="mt-1 h-4 w-4 accent-orange-500 shrink-0"
                              />
                            )}
                            <CategoryAvatar category={category} />
                            <div className="min-w-0">
                              <p className="font-semibold text-gray-800 truncate">{category.name}</p>
                              <p className="text-xs text-gray-500 mt-0.5">{LEVEL_NAMES[category.depth || 1] || `Level ${category.depth}`}</p>
                              {category.depth > 1 && <p className="text-[11px] text-gray-400 truncate mt-0.5">{category.label}</p>}
                              <p className="text-[11px] font-mono text-gray-400 truncate mt-0.5">/{category.slug}</p>
                            </div>
                          </div>
                          <CategoryStatusControl category={category} canEdit={canEdit} busy={busy} onToggle={toggleCategoryStatus} />
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50/70 p-2.5 text-xs">
                          <div>
                            <p className="text-gray-400 text-[10px]">Products</p>
                            {canViewProducts ? (
                              <a href={`/admin/products?category=${category.id}`} className="font-semibold text-orange-600 hover:underline">
                                {category.products_count ?? 0} items
                              </a>
                            ) : (
                              <p className="font-semibold text-gray-700">{category.products_count ?? 0}</p>
                            )}
                          </div>
                          <div>
                            <p className="text-gray-400 text-[10px]">Menu</p>
                            <p className="font-medium text-gray-700">{category.show_in_menu ? 'In menu' : 'Outside'}</p>
                          </div>
                          <div>
                            <p className="text-gray-400 text-[10px]">Priority</p>
                            <p className="font-medium text-gray-700">{category.menu_order ?? category.position ?? 0}</p>
                          </div>
                        </div>

                        {category.has_seo === false && (
                          <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                            Missing SEO
                          </span>
                        )}

                        <div className="border-t border-gray-100 pt-2.5">
                          <CategoryActions
                            category={category}
                            canAdd={canAdd}
                            canEdit={canEdit}
                            canDelete={canDelete}
                            busy={busy}
                            onDelete={c => setDeleteModal({ type: 'single', category: c })}
                          />
                        </div>
                      </article>
                    ))}
                  </div>
                </div>

                {/* Desktop Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50/50">
                        {canSelect && (
                          <th className="px-4 py-3 w-10">
                            <input
                              type="checkbox"
                              aria-label="Select all categories"
                              onChange={toggleAll}
                              checked={selected.length === categories.length && categories.length > 0}
                              className="h-4 w-4 accent-orange-500"
                            />
                          </th>
                        )}
                        <th className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left">Category</th>
                        <th className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left">Parent</th>
                        <th className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left hidden xl:table-cell">Slug</th>
                        <th className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left">Products</th>
                        <th className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left">Position</th>
                        <th className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left">Status</th>
                        <th className="px-4 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {categories.map(category => (
                        <tr key={category.id} className={`hover:bg-gray-50/50 transition-colors ${selected.includes(category.id) ? 'bg-orange-50/30' : ''}`}>
                          {canSelect && (
                            <td className="px-4 py-3.5">
                              <input
                                type="checkbox"
                                aria-label={`Select ${category.name}`}
                                checked={selected.includes(category.id)}
                                onChange={() => toggleSelect(category.id)}
                                className="h-4 w-4 accent-orange-500"
                              />
                            </td>
                          )}
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                              <CategoryAvatar category={category} />
                              <div style={{ paddingLeft: `${Math.max(0, (category.depth || 1) - 1) * 12}px` }}>
                                <div className="flex items-center gap-1.5">
                                  <span className="font-semibold text-gray-800">{category.name}</span>
                                  {category.has_seo === false && (
                                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                      No SEO
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-xs text-gray-500">{LEVEL_NAMES[category.depth || 1] || `Level ${category.depth}`}</p>
                                {category.depth > 1 && <p className="mt-0.5 text-xs text-gray-400">{category.label}</p>}
                                <p className="mt-0.5 text-[11px] font-mono text-gray-400 xl:hidden">/{category.slug}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-gray-500 font-medium text-xs">
                            {category.parent ? <span className="px-2 py-1 bg-gray-100 rounded-md">{category.parent.name}</span> : <span className="text-gray-400">—</span>}
                          </td>
                          <td className="px-4 py-3.5 text-gray-500 font-mono text-xs hidden xl:table-cell">{category.slug}</td>
                          <td className="px-4 py-3.5 text-gray-600 tabular-nums">
                            {canViewProducts ? (
                              <a href={`/admin/products?category=${category.id}`} className="font-semibold text-orange-600 hover:underline">
                                {category.products_count ?? 0}
                              </a>
                            ) : (
                              category.products_count ?? 0
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-gray-500 tabular-nums">{category.menu_order ?? category.position ?? 0}</td>
                          <td className="px-4 py-3.5">
                            <CategoryStatusControl category={category} canEdit={canEdit} busy={busy} onToggle={toggleCategoryStatus} />
                            <p className="mt-1 text-xs text-gray-500">{category.show_in_menu ? 'In menu' : 'Outside menu'}</p>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <CategoryActions
                              category={category}
                              canAdd={canAdd}
                              canEdit={canEdit}
                              canDelete={canDelete}
                              busy={busy}
                              onDelete={c => setDeleteModal({ type: 'single', category: c })}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      </AdminLayout>

      {deleteModal && canDelete && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 transition-all">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 overflow-hidden relative" role="dialog" aria-modal="true">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
              <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <h3 className="text-xl font-bold text-gray-900 mb-2">Are you sure?</h3>
            <p className="text-gray-500 text-sm mb-6">
              {deleteModal.type === 'bulk'
                ? `You are about to permanently delete ${selected.length} categories.`
                : `You are about to permanently delete "${deleteModal.category.name}".`}
              <br />
              This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3 mt-6">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteModal(null)}
                className="px-5 py-2.5 text-sm font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={executeDelete}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors disabled:opacity-50"
              >
                {busy ? 'Deleting…' : 'Yes, delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
