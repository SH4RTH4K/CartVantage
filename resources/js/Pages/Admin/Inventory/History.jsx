import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

const movementLabels = {
  opening: 'Opening stock',
  stock_in: 'Stock in / Receive',
  stock_out: 'Stock out',
  adjustment: 'Adjustment',
  return_in: 'Return in',
  damaged: 'Damaged / Lost',
  sync_resume: 'Resume supplier sync',
  add: 'Stock in',
  remove: 'Stock out',
  set: 'Adjustment',
};

const inputClass = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-200';

function cleanParams(params) {
  return Object.fromEntries(
    Object.entries(params).filter(([key, value]) => {
      if (value === '' || value == null) return false;
      if (key === 'order' && value === 'newest') return false;
      if (key === 'per_page' && Number(value) === 25) return false;
      return true;
    })
  );
}

function dhakaDate(daysOffset = 0) {
  const date = new Date(Date.now() + 6 * 3600 * 1000 + daysOffset * 86400 * 1000);
  return date.toISOString().slice(0, 10);
}

function DeltaPill({ item }) {
  const change = Number(item.change || 0);
  const tone = change > 0 ? 'bg-emerald-50 text-emerald-700' : change < 0 ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${tone}`}>
      {`${change > 0 ? '+' : ''}${change} units`}
    </span>
  );
}

function MovementLinks({ item, canEditProduct, canViewInventory, canViewOrders, onFilterProduct }) {
  return (
    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px]">
      {canEditProduct && item.product_id && (
        <a href={`/admin/products/${item.product_id}/edit`} className="text-orange-600 hover:underline font-medium">
          Edit product
        </a>
      )}
      {canViewInventory && (item.sku || item.product_name) && (
        <a
          href={`/admin/inventory?q=${encodeURIComponent(item.sku || item.product_name)}`}
          className="text-gray-500 hover:text-gray-800 hover:underline"
        >
          View stock
        </a>
      )}
      {item.product_id && (
        <button type="button" onClick={() => onFilterProduct(item.product_id)} className="text-blue-600 hover:underline">
          Only this product
        </button>
      )}
      {canViewOrders && item.order_id && (
        <a href={`/admin/orders/${item.order_id}`} className="text-indigo-600 hover:underline font-medium">
          {`Order ${item.order_number} ↗`}
        </a>
      )}
    </div>
  );
}

export default function StockHistory({
  movements,
  suppliers = [],
  actors = [],
  summary = {},
  q = '',
  supplier = '',
  stock_scope = '',
  movement_type = '',
  direction = '',
  sync_paused = '',
  actor = '',
  product_id = '',
  date_from = '',
  date_to = '',
  order = 'newest',
  per_page = 25,
  can_export = true,
  can_view_inventory = true,
  can_edit_product = false,
  can_view_orders = false,
}) {
  const applied = {
    q,
    supplier: supplier || '',
    stock_scope,
    movement_type,
    direction,
    sync_paused: sync_paused ? '1' : '',
    actor: actor || '',
    product_id: product_id || '',
    date_from,
    date_to,
    order: order || 'newest',
    per_page: per_page || 25,
  };

  const [filters, setFilters] = useState(applied);
  const [busy, setBusy] = useState(false);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);

  useEffect(() => {
    setFilters(applied);
  }, [q, supplier, stock_scope, movement_type, direction, sync_paused, actor, product_id, date_from, date_to, order, per_page]);

  const rows = movements?.data || [];
  const visit = (overrides = {}) => {
    const parameters = cleanParams({ ...applied, ...filters, ...overrides });
    router.get('/admin/inventory/history', parameters, {
      preserveState: true,
      preserveScroll: true,
      onStart: () => setBusy(true),
      onFinish: () => setBusy(false),
    });
  };

  const exportUrl = '/admin/inventory/history/export?' + new URLSearchParams(cleanParams(applied)).toString();
  const activeChipKeys = [
    'q', 'supplier', 'stock_scope', 'movement_type', 'direction', 'sync_paused', 'actor', 'product_id', 'date_from', 'date_to',
  ].filter(key => applied[key] !== '' && applied[key] != null);
  const isFiltered = activeChipKeys.length > 0;

  const supplierName = id => {
    const match = suppliers.find(s => String(s.id) === String(id));
    return match ? match.name : `#${id}`;
  };
  const actorName = id => {
    const match = actors.find(a => String(a.id) === String(id));
    return match ? match.name : `User #${id}`;
  };
  const chipText = key => {
    const val = applied[key];
    switch (key) {
      case 'q': return `Search: "${val}"`;
      case 'supplier': return `Supplier: ${supplierName(val)}`;
      case 'stock_scope': return `Ownership: ${val}`;
      case 'movement_type': return `Type: ${movementLabels[val] || val}`;
      case 'direction': return `Direction: ${val === 'in' ? 'Additions (+)' : val === 'out' ? 'Deductions (-)' : 'Neutral (0)'}`;
      case 'sync_paused': return 'Supplier sync paused';
      case 'actor': return `Staff: ${actorName(val)}`;
      case 'product_id': return `Product #${val}`;
      case 'date_from': return `From: ${val}`;
      case 'date_to': return `To: ${val}`;
      default: return `${key}: ${val}`;
    }
  };

  const kpiCards = [
    {
      label: 'Movements',
      value: summary.total ?? movements?.total ?? 0,
      color: 'text-slate-900',
      onClick: () => visit({ direction: '', sync_paused: '' }),
      active: !direction && !sync_paused,
    },
    {
      label: 'Units added',
      value: `+${Number(summary.units_in || 0).toLocaleString()}`,
      color: 'text-emerald-700',
      onClick: () => visit({ direction: direction === 'in' ? '' : 'in' }),
      active: direction === 'in',
    },
    {
      label: 'Units removed',
      value: `-${Number(summary.units_out || 0).toLocaleString()}`,
      color: 'text-red-700',
      onClick: () => visit({ direction: direction === 'out' ? '' : 'out' }),
      active: direction === 'out',
    },
    {
      label: 'Net delta',
      value: `${Number(summary.net_change || 0) > 0 ? '+' : ''}${Number(summary.net_change || 0).toLocaleString()}`,
      color: Number(summary.net_change || 0) < 0 ? 'text-red-700' : 'text-slate-900',
      onClick: () => visit({ direction: '' }),
      active: false,
    },
    {
      label: 'Sync paused events',
      value: Number(summary.sync_paused || 0).toLocaleString(),
      color: 'text-blue-700',
      onClick: () => visit({ sync_paused: sync_paused ? '' : '1' }),
      active: !!sync_paused,
    },
  ];

  const today = dhakaDate(0);
  const weekAgo = dhakaDate(-6);

  return (
    <>
      <Head title="Stock History" />
      <AdminLayout title="Stock History">
        <div className="max-w-[1600px] space-y-5">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-orange-600 font-semibold mb-1">Catalog operations</p>
              <h1 className="text-2xl font-bold text-slate-900">Stock movement history</h1>
              <p className="mt-1 text-sm text-gray-500">
                Opening stock, admin movements, and order reservations retain the supplier recorded at the time. API availability updates remain in Dropshipping sync history.
              </p>
            </div>
            <div className="flex flex-wrap shrink-0 gap-2">
              {can_view_inventory && (
                <a href="/admin/inventory" className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50">
                  Inventory
                </a>
              )}
              {can_export && (
                <a href={exportUrl} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800">
                  Export CSV
                </a>
              )}
            </div>
          </header>

          <nav aria-label="Movement summary" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {kpiCards.map(card => (
              <button
                key={card.label}
                type="button"
                disabled={busy}
                onClick={card.onClick}
                aria-pressed={card.active}
                className={`text-left rounded-2xl border bg-white p-4 shadow-sm transition hover:shadow-md disabled:opacity-50 ${
                  card.active ? 'border-orange-300 ring-1 ring-orange-100' : 'border-gray-100'
                }`}
              >
                <p className="text-xs font-semibold text-gray-500">{card.label}</p>
                <p className={`mt-2 text-2xl font-bold tabular-nums ${card.color}`}>
                  {typeof card.value === 'number' ? card.value.toLocaleString() : card.value}
                </p>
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
                  <span className="sr-only">Search stock movements</span>
                  <input
                    type="search"
                    maxLength={200}
                    value={filters.q}
                    onChange={event => setFilters(current => ({ ...current, q: event.target.value }))}
                    placeholder="Product, SKU, reference, reason, actor, supplier, or #ID"
                    className={inputClass}
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFiltersMobile(open => !open)}
                    className="md:hidden rounded-xl border border-gray-200 bg-gray-50 px-3.5 py-2.5 text-sm font-medium text-gray-700"
                  >
                    {showFiltersMobile ? 'Hide filters' : `Filters${activeChipKeys.filter(k => k !== 'q').length ? ` (${activeChipKeys.filter(k => k !== 'q').length})` : ''}`}
                  </button>
                  <button disabled={busy} className="flex-1 sm:flex-none rounded-xl bg-orange-500 hover:bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                    {busy ? 'Loading…' : 'Apply filters'}
                  </button>
                  {isFiltered && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => router.get('/admin/inventory/history')}
                      className="px-3 py-2.5 text-sm text-gray-500 hover:text-gray-900"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className={`${showFiltersMobile ? 'grid' : 'hidden md:grid'} grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3`}>
                <label className="text-xs font-medium text-gray-500">
                  Supplier at movement
                  <select
                    aria-label="Supplier at movement"
                    value={filters.supplier}
                    onChange={event => setFilters(current => ({ ...current, supplier: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  >
                    <option value="">All suppliers</option>
                    {suppliers.map(item => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.supplier_code ? ` (${item.supplier_code})` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Stock ownership
                  <select
                    aria-label="Stock ownership"
                    value={filters.stock_scope}
                    onChange={event => setFilters(current => ({ ...current, stock_scope: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  >
                    <option value="">All stock ownership</option>
                    <option value="local">Local warehouse stock</option>
                    <option value="supplier">Supplier-managed availability</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Movement type
                  <select
                    aria-label="Movement type"
                    value={filters.movement_type}
                    onChange={event => setFilters(current => ({ ...current, movement_type: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  >
                    <option value="">All movements</option>
                    {Object.entries(movementLabels)
                      .filter(([key]) => !['add', 'remove', 'set'].includes(key))
                      .map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Change direction
                  <select
                    aria-label="Change direction"
                    value={filters.direction}
                    onChange={event => setFilters(current => ({ ...current, direction: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  >
                    <option value="">All changes</option>
                    <option value="in">Additions (+)</option>
                    <option value="out">Deductions (-)</option>
                    <option value="neutral">No balance change (0)</option>
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Performed by
                  <select
                    aria-label="Performed by"
                    value={filters.actor}
                    onChange={event => setFilters(current => ({ ...current, actor: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  >
                    <option value="">All staff & system</option>
                    {actors.map(member => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-gray-500">
                  From date (Dhaka)
                  <input
                    type="date"
                    aria-label="From date"
                    value={filters.date_from}
                    onChange={event => setFilters(current => ({ ...current, date_from: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  />
                </label>
                <label className="text-xs font-medium text-gray-500">
                  To date (Dhaka)
                  <input
                    type="date"
                    aria-label="To date"
                    value={filters.date_to}
                    onChange={event => setFilters(current => ({ ...current, date_to: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  />
                </label>
                <label className="text-xs font-medium text-gray-500">
                  Supplier sync status
                  <select
                    aria-label="Supplier sync status"
                    value={filters.sync_paused}
                    onChange={event => setFilters(current => ({ ...current, sync_paused: event.target.value }))}
                    className={`${inputClass} mt-1.5`}
                  >
                    <option value="">All records</option>
                    <option value="1">Sync paused only</option>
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
                      <span>{chipText(key)}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 text-xs">
                <p className="text-gray-400">Multi-word search matches product name, SKU, reference, reason, actor, supplier, or #ID.</p>
                <div className="flex flex-wrap items-center gap-3 font-semibold">
                  <button type="button" onClick={() => visit({ date_from: today, date_to: today })} className="text-orange-600 hover:underline">
                    Today →
                  </button>
                  <button type="button" onClick={() => visit({ date_from: weekAgo, date_to: today })} className="text-slate-700 hover:underline">
                    Last 7 days →
                  </button>
                  <button type="button" onClick={() => visit({ direction: 'out' })} className="text-red-700 hover:underline">
                    Stock deductions →
                  </button>
                </div>
              </div>
            </form>
          </section>

          <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm" aria-busy={busy}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-4 sm:px-5 py-4">
              <h2 className="font-semibold text-gray-800">{Number(movements?.total || 0).toLocaleString()} recorded movements</h2>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Sort movements"
                  disabled={busy}
                  value={applied.order}
                  onChange={event => visit({ order: event.target.value })}
                  className="rounded-lg border border-gray-200 px-2 py-2 text-xs"
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="largest_gain">Largest addition first</option>
                  <option value="largest_drop">Largest deduction first</option>
                </select>
                <label className="text-xs text-gray-500">Rows <select
                    aria-label="Movements per page"
                    disabled={busy}
                    value={applied.per_page}
                    onChange={event => visit({ per_page: event.target.value })}
                    className="ml-1 rounded-lg border border-gray-200 px-2 py-2"
                  >
                    <option>25</option>
                    <option>50</option>
                    <option>100</option>
                  </select>
                </label>
              </div>
            </div>

            {!rows.length ? (
              <div className="px-5 py-12 text-center text-sm text-gray-400">No matching stock movements.</div>
            ) : (
              <>
                {/* Mobile & Tablet Cards */}
                <div className="lg:hidden grid grid-cols-1 md:grid-cols-2 md:gap-4 md:p-4 divide-y md:divide-y-0 divide-gray-100">
                  {rows.map(item => (
                    <article key={item.id} className="p-4 md:rounded-2xl md:border md:border-gray-100 md:shadow-sm bg-white space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-800 leading-snug">{item.product_name}</p>
                          <p className="mt-1 text-xs text-gray-400">
                            {item.sku || 'No SKU'} · #{item.id}
                          </p>
                          <MovementLinks
                            item={item}
                            canEditProduct={can_edit_product}
                            canViewInventory={can_view_inventory}
                            canViewOrders={can_view_orders}
                            onFilterProduct={pid => visit({ product_id: pid })}
                          />
                        </div>
                        <DeltaPill item={item} />
                      </div>

                      <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50/70 p-3 text-xs">
                        <div>
                          <p className="text-gray-400">Balance</p>
                          <p className="font-semibold text-slate-800 mt-0.5 tabular-nums">
                            {item.before} → {item.after}
                          </p>
                          <p className="text-[11px] text-gray-500 mt-1">
                            {movementLabels[item.movement_type || item.operation] || item.operation}
                          </p>
                        </div>
                        <div>
                          <p className="text-gray-400">Supplier & scope</p>
                          <p className="font-medium text-gray-700 mt-0.5">{item.supplier || 'Own inventory'}</p>
                          <p className="text-[11px] text-gray-500 mt-1">
                            {item.stock_scope === 'supplier' ? 'Supplier availability' : 'Local inventory'}
                          </p>
                        </div>
                      </div>

                      <div className="text-xs space-y-1">
                        <p className="font-medium text-gray-700">{item.reference || 'No reference'}</p>
                        <p className="text-gray-500">{item.reason}</p>
                        {item.supplier_sync_paused && (
                          <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                            Supplier stock sync paused
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-gray-400 border-t border-gray-100 pt-2">
                        {item.actor} · {item.created_at} (Dhaka)
                      </p>
                    </article>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-left text-xs text-gray-500">
                      <tr>
                        {['Product', 'Supplier', 'Movement', 'Stock balance', 'Reference / Reason', 'Performed by'].map(label => (
                          <th key={label} className="px-4 py-3 font-semibold">
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {rows.map(item => (
                        <tr key={item.id} className="hover:bg-gray-50/50">
                          <td className="px-4 py-4 align-top max-w-xs">
                            <p className="font-semibold text-gray-800">{item.product_name}</p>
                            <p className="mt-1 text-xs text-gray-400">
                              {item.sku || 'No SKU'} · #{item.id}
                            </p>
                            <MovementLinks
                              item={item}
                              canEditProduct={can_edit_product}
                              canViewInventory={can_view_inventory}
                              canViewOrders={can_view_orders}
                              onFilterProduct={pid => visit({ product_id: pid })}
                            />
                          </td>
                          <td className="px-4 py-4 align-top">
                            <p className="text-gray-700">{item.supplier || 'Own inventory / No supplier'}</p>
                            {item.supplier_code && <p className="mt-1 text-xs text-gray-400">{item.supplier_code}</p>}
                          </td>
                          <td className="px-4 py-4 align-top">
                            <p className="font-medium text-gray-700">{movementLabels[item.movement_type || item.operation] || item.operation}</p>
                            <p className="mt-1 text-xs text-gray-400">
                              {item.stock_scope === 'supplier' ? 'Supplier availability' : 'Local inventory'}
                            </p>
                            {item.supplier_sync_paused && (
                              <span className="mt-1.5 inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                                Supplier sync paused
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-4 align-top tabular-nums whitespace-nowrap">
                            <p className="font-semibold text-gray-800">
                              {item.before} → {item.after}
                            </p>
                            <div className="mt-1.5">
                              <DeltaPill item={item} />
                            </div>
                          </td>
                          <td className="max-w-xs px-4 py-4 align-top">
                            <p className="font-medium text-gray-700">{item.reference || 'No reference'}</p>
                            <p className="mt-1 text-xs text-gray-500">{item.reason}</p>
                          </td>
                          <td className="px-4 py-4 align-top text-xs text-gray-500 whitespace-nowrap">
                            <p className="font-medium text-gray-700">{item.actor}</p>
                            <p className="mt-1">{item.created_at} (Dhaka)</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 p-4">
              <p className="text-xs text-gray-400">{movements?.from ? `${movements.from}–${movements.to} of ${movements.total}` : '0 results'}</p>
              <nav aria-label="Stock history pagination" className="flex flex-wrap gap-1">
                {(movements?.links || []).map((link, index) => (
                  <button
                    key={index}
                    disabled={!link.url || busy}
                    aria-current={link.active ? 'page' : undefined}
                    onClick={() => router.get(link.url, {}, { preserveScroll: true })}
                    className={`rounded-lg px-3 py-1.5 text-xs disabled:opacity-40 ${
                      link.active ? 'bg-orange-500 font-semibold text-white' : 'border border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                    dangerouslySetInnerHTML={{ __html: link.label }}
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
