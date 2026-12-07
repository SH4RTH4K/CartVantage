import { router } from '@inertiajs/react';
import { useState } from 'react';

export const labels = { local: 'Local', wholesale: 'Wholesale', manufacturer: 'Manufacturer', dropshipping: 'Dropshipping', other: 'Other' };
export const sortLabels = {
  name_asc: 'Name (A–Z)',
  name_desc: 'Name (Z–A)',
  products_desc: 'Most products',
  products_asc: 'Fewest products',
  stock_desc: 'Highest stock units',
  dropshipping_desc: 'Most dropshipping',
  inventory_refs_desc: 'Most inventory refs',
  out_of_stock_desc: 'Most out-of-stock',
  units_in_desc: 'Most units received',
  newest: 'Newest first',
  code: 'Supplier code',
};
export const indexSorts = ['name_asc', 'name_desc', 'products_desc', 'products_asc', 'newest', 'code'];
export const inputClass = 'w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100';
export const buttonClass = 'inline-flex items-center justify-center rounded-xl bg-gray-100 px-3.5 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-200';
export const formatDate = value => (value ? new Date(value).toLocaleString() : '—');

export function Pagination({ page }) {
  if (!page?.links || page.last_page <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex flex-wrap items-center gap-2 border-t border-gray-100 px-4 py-4 sm:px-5">
      <span className="mr-2 text-xs text-gray-500">
        {page.from}–{page.to} of {page.total}
      </span>
      {page.links.map((link, index) => (
        <button
          key={index}
          type="button"
          disabled={!link.url}
          onClick={() => router.get(link.url, {}, { preserveState: true, preserveScroll: true, replace: true })}
          aria-current={link.active ? 'page' : undefined}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium ${link.active ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} disabled:opacity-40`}
          dangerouslySetInnerHTML={{ __html: link.label }}
        />
      ))}
    </nav>
  );
}

export function Status({ active }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${active ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

export function ConfirmModal({ open, title, message, confirmLabel = 'Confirm', busy = false, onConfirm, onCancel }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl sm:p-6">
        <h3 className="text-base font-bold text-gray-900">{title}</h3>
        <p className="mt-2 text-sm leading-6 text-gray-600">{message}</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className={buttonClass}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex items-center justify-center rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToggleSupplier({ supplier, className = buttonClass }) {
  const [processing, setProcessing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const proceed = () => {
    router.patch(`/admin/suppliers/${supplier.id}/toggle`, {}, {
      preserveScroll: true,
      onStart: () => setProcessing(true),
      onFinish: () => {
        setProcessing(false);
        setConfirmOpen(false);
      },
    });
  };

  return (
    <>
      <button
        type="button"
        className={`${className} disabled:opacity-50`}
        disabled={processing}
        onClick={() => (supplier.is_active ? setConfirmOpen(true) : proceed())}
      >
        {supplier.is_active ? 'Deactivate' : 'Activate'}
      </button>
      <ConfirmModal
        open={confirmOpen}
        title={`Deactivate ${supplier.name}?`}
        message="Existing product links and inventory history are preserved. New product assignments will be blocked while this supplier is inactive."
        confirmLabel="Deactivate supplier"
        busy={processing}
        onConfirm={proceed}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  );
}

export function SupplierFilters({ filters = {}, types = [], cities = [], action = '/admin/suppliers', supplierOptions }) {
  const isReport = Boolean(supplierOptions);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const availableSorts = isReport ? Object.keys(sortLabels) : indexSorts;
  const activeFilterCount = [
    filters.type,
    filters.status,
    filters.integration,
    filters.products,
    filters.inventory_activity,
    filters.city,
    filters.date_from,
    filters.date_to,
    filters.supplier_id,
    filters.sort && filters.sort !== 'name_asc' ? filters.sort : '',
  ].filter(Boolean).length;

  const navigate = nextParams => {
    const cleaned = Object.fromEntries(
      Object.entries(nextParams).filter(([key, value]) => value !== '' && value != null && !(key === 'sort' && value === 'name_asc') && !(key === 'per_page' && Number(value) === 25)),
    );
    router.get(action, cleaned, { preserveState: true, replace: true });
  };

  const applyDatePreset = preset => {
    const today = new Date();
    const iso = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const to = iso(today);
    let from = to;
    if (preset === '7d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      from = iso(start);
    } else if (preset === '30d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      from = iso(start);
    } else if (preset === 'month') {
      from = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
    }
    navigate({ ...filters, date_from: from, date_to: to });
  };

  const submit = event => {
    event.preventDefault();
    navigate(Object.fromEntries(new FormData(event.currentTarget)));
  };

  const clearSingle = key => {
    navigate({ ...filters, [key]: '' });
  };

  const selectedSupplier = filters.supplier_id && Array.isArray(supplierOptions)
    ? supplierOptions.find(s => String(s.id) === String(filters.supplier_id))
    : null;

  const chips = [
    filters.q ? { key: 'q', label: `Search: "${filters.q}"` } : null,
    filters.supplier_id
      ? {
          key: 'supplier_id',
          label: selectedSupplier
            ? `Supplier: ${selectedSupplier.name}${selectedSupplier.supplier_code ? ` (${selectedSupplier.supplier_code})` : ''}`
            : `Supplier #${filters.supplier_id}`,
        }
      : null,
    filters.type ? { key: 'type', label: `Type: ${labels[filters.type] || filters.type}` } : null,
    filters.status ? { key: 'status', label: `Status: ${filters.status}` } : null,
    filters.integration ? { key: 'integration', label: `API: ${filters.integration === 'connected' ? 'Connected' : 'Manual only'}` } : null,
    filters.products ? { key: 'products', label: `Products: ${filters.products === 'with_products' ? 'Has products' : 'No products'}` } : null,
    filters.inventory_activity ? { key: 'inventory_activity', label: `Movements: ${filters.inventory_activity === 'with_refs' ? 'Has activity' : 'No activity'}` } : null,
    filters.city ? { key: 'city', label: `Location: ${filters.city}` } : null,
    filters.date_from ? { key: 'date_from', label: `From: ${filters.date_from}` } : null,
    filters.date_to ? { key: 'date_to', label: `To: ${filters.date_to}` } : null,
    filters.sort && filters.sort !== 'name_asc' ? { key: 'sort', label: `Sort: ${sortLabels[filters.sort] || filters.sort}` } : null,
  ].filter(Boolean);

  const filterKey = JSON.stringify({
    q: filters.q || '',
    type: filters.type || '',
    status: filters.status || '',
    integration: filters.integration || '',
    products: filters.products || '',
    inventory_activity: filters.inventory_activity || '',
    city: filters.city || '',
    date_from: filters.date_from || '',
    date_to: filters.date_to || '',
    sort: filters.sort || 'name_asc',
    per_page: Number(filters.per_page || 25),
    supplier_id: filters.supplier_id || '',
  });

  return (
    <form key={filterKey} onSubmit={submit} className="space-y-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block flex-1 text-xs font-medium text-gray-600">
          Search
          <input
            name="q"
            type="search"
            defaultValue={filters.q || ''}
            placeholder="Name, code, business, contact, phone, email, city, address, terms, #ID"
            className={`mt-1 ${inputClass}`}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFiltersOpen(open => !open)}
            className="inline-flex items-center justify-center rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 sm:hidden"
          >
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>
          <button className="flex-1 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 sm:flex-none">
            Search
          </button>
          <a href={action} className={`${buttonClass} py-2.5`}>
            Reset
          </a>
        </div>
      </div>

      <div className={`${filtersOpen ? 'grid' : 'hidden sm:grid'} grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
        {supplierOptions && (
          <label className="text-xs font-medium text-gray-600">
            Supplier
            <select name="supplier_id" defaultValue={filters.supplier_id || ''} className={`mt-1 bg-white ${inputClass}`}>
              <option value="">All suppliers</option>
              {supplierOptions.map(supplier => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name} {supplier.supplier_code ? `(${supplier.supplier_code})` : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-xs font-medium text-gray-600">
          Type
          <select name="type" defaultValue={filters.type || ''} className={`mt-1 bg-white ${inputClass}`}>
            <option value="">All types</option>
            {types.map(type => (
              <option key={type} value={type}>
                {labels[type] || type}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Status
          <select name="status" defaultValue={filters.status || ''} className={`mt-1 bg-white ${inputClass}`}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Integration
          <select name="integration" defaultValue={filters.integration || ''} className={`mt-1 bg-white ${inputClass}`}>
            <option value="">All integrations</option>
            <option value="connected">API connected</option>
            <option value="manual">Manual / no API</option>
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Linked products
          <select name="products" defaultValue={filters.products || ''} className={`mt-1 bg-white ${inputClass}`}>
            <option value="">All counts</option>
            <option value="with_products">Has products</option>
            <option value="empty">No products</option>
          </select>
        </label>
        <label className="text-xs font-medium text-gray-600">
          Location / city
          {cities.length > 0 ? (
            <select name="city" defaultValue={filters.city || ''} className={`mt-1 bg-white ${inputClass}`}>
              <option value="">All locations</option>
              {cities.map(city => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          ) : (
            <input name="city" defaultValue={filters.city || ''} placeholder="City or district" className={`mt-1 ${inputClass}`} />
          )}
        </label>
        {isReport && (
          <>
            <label className="text-xs font-medium text-gray-600">
              Inventory activity
              <select name="inventory_activity" defaultValue={filters.inventory_activity || ''} className={`mt-1 bg-white ${inputClass}`}>
                <option value="">All activity</option>
                <option value="with_refs">Has movements</option>
                <option value="without_refs">No movements</option>
              </select>
            </label>
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-gray-600">
                  From date
                  <input name="date_from" type="date" defaultValue={filters.date_from || ''} className={`mt-1 ${inputClass}`} />
                </label>
                <label className="text-xs font-medium text-gray-600">
                  To date
                  <input name="date_to" type="date" defaultValue={filters.date_to || ''} className={`mt-1 ${inputClass}`} />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {[['7d', 'Last 7d'], ['30d', 'Last 30d'], ['month', 'This month']].map(([key, text]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyDatePreset(key)}
                    className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-0.5 font-medium text-gray-600 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700"
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        <label className="text-xs font-medium text-gray-600">
          Sort & rows
          <div className="mt-1 flex gap-2">
            <select name="sort" defaultValue={filters.sort || 'name_asc'} className={`flex-1 bg-white ${inputClass}`}>
              {availableSorts.map(key => (
                <option key={key} value={key}>
                  {sortLabels[key]}
                </option>
              ))}
            </select>
            <select name="per_page" defaultValue={String(filters.per_page || 25)} aria-label="Rows per page" className={`w-20 bg-white ${inputClass}`}>
              {[15, 25, 50, 100].map(size => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
        </label>
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {chips.map(chip => (
            <button
              key={chip.key}
              type="button"
              onClick={() => clearSingle(chip.key)}
              className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100"
            >
              <span>{chip.label}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
    </form>
  );
}
