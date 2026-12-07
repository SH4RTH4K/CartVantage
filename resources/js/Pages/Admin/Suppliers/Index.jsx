import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { buttonClass, labels, Pagination, Status, SupplierFilters, ToggleSupplier } from './Shared';

function KpiCard({ label, value, hint, accent = 'text-gray-900', onClick }) {
  const content = (
    <>
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <p className={`mt-1.5 text-xl font-bold sm:text-2xl ${accent}`}>{Number(value || 0).toLocaleString()}</p>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="rounded-2xl border border-gray-100 bg-white p-4 text-left shadow-sm transition hover:border-orange-300 hover:bg-orange-50/40"
      >
        {content}
      </button>
    );
  }

  return <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">{content}</div>;
}

export default function SupplierIndex({
  suppliers = {},
  filters = {},
  types = [],
  cities = [],
  summary = null,
  canAdd = false,
  canManage = false,
  canViewProducts = false,
  canViewReports = true,
  canManageDropshipping = false,
}) {
  const rows = suppliers.data || [];
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    setSelectedIds([]);
  }, [suppliers.current_page, filters.q, filters.type, filters.status, filters.integration, filters.products, filters.city, filters.sort, filters.per_page]);

  const toggleSelect = id => {
    setSelectedIds(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]));
  };

  const toggleAll = () => {
    setSelectedIds(selectedIds.length === rows.length ? [] : rows.map(row => row.id));
  };

  const runBulk = bulkAction => {
    if (!canManage || selectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    router.post('/admin/suppliers/bulk', { bulk_action: bulkAction, ids: selectedIds }, {
      preserveScroll: true,
      onSuccess: () => setSelectedIds([]),
      onFinish: () => setBulkBusy(false),
    });
  };

  const quickFilter = next => {
    const cleaned = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== '' && value != null));
    router.get('/admin/suppliers', cleaned, { preserveState: true, replace: true });
  };

  const desktopCols = canManage
    ? 'xl:grid-cols-[32px_96px_minmax(150px,1.4fr)_100px_120px_125px_72px_82px_minmax(190px,1.4fr)]'
    : 'xl:grid-cols-[96px_minmax(150px,1.4fr)_100px_120px_125px_72px_82px_minmax(150px,1.1fr)]';
  const hasActiveFilters = Boolean(
    filters.q || filters.type || filters.status || filters.integration || filters.products || filters.city || (filters.sort && filters.sort !== 'name_asc'),
  );

  return (
    <>
      <Head title="Suppliers" />
      <AdminLayout title="">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Suppliers</h1>
              <p className="mt-1 text-sm text-gray-500">Manage local, wholesale, manufacturer and dropshipping suppliers.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canViewReports && (
                <a href="/admin/suppliers/report" className={buttonClass}>
                  Supplier reports
                </a>
              )}
              {canAdd && (
                <a href="/admin/suppliers/create" className="inline-flex items-center justify-center rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600">
                  Add Supplier
                </a>
              )}
            </div>
          </div>

          {summary && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <KpiCard label="All Suppliers" value={summary.total} hint="Reset filters" onClick={() => quickFilter({})} />
              <KpiCard label="Active" value={summary.active} accent="text-emerald-600" hint="Available for assignment" onClick={() => quickFilter({ status: 'active' })} />
              <KpiCard label="Inactive" value={summary.inactive} accent={summary.inactive > 0 ? 'text-amber-600' : 'text-gray-500'} hint="Assignment blocked" onClick={() => quickFilter({ status: 'inactive' })} />
              <KpiCard label="Dropshipping" value={summary.dropshipping} hint="Dropship vendor type" onClick={() => quickFilter({ type: 'dropshipping' })} />
              <KpiCard label="API Connected" value={summary.connected} accent="text-blue-600" hint="Live API driver" onClick={() => quickFilter({ integration: 'connected' })} />
              <KpiCard label="With Products" value={summary.with_products} hint={`${Number(summary.linked_products || 0).toLocaleString()} linked products`} onClick={() => quickFilter({ products: 'with_products' })} />
            </div>
          )}

          <SupplierFilters filters={filters} types={types} cities={cities} />

          {canManage && selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm">
              <span className="font-semibold text-orange-900">{selectedIds.length} supplier(s) selected</span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => runBulk('activate')}
                  className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Activate selected
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => runBulk('deactivate')}
                  className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  Deactivate selected
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 ring-1 ring-gray-200 hover:bg-gray-50"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-4 sm:px-5">
              <div>
                <h2 className="font-bold text-gray-900">All Suppliers</h2>
                <p className="mt-1 text-xs text-gray-500">{Number(suppliers.total || 0).toLocaleString()} supplier(s)</p>
              </div>
              {canManage && rows.length > 0 && (
                <label className="flex items-center gap-2 text-xs font-medium text-gray-600 xl:hidden">
                  <input
                    type="checkbox"
                    checked={rows.length > 0 && selectedIds.length === rows.length}
                    onChange={toggleAll}
                    className="h-4 w-4 accent-orange-500"
                  />
                  Select all on page
                </label>
              )}
            </div>

            <div className="overflow-x-auto">
              <div className={`hidden bg-gray-50 px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400 xl:grid xl:min-w-[1040px] xl:items-center xl:gap-3 ${desktopCols}`}>
                {canManage && (
                  <div>
                    <input
                      type="checkbox"
                      aria-label="Select all suppliers"
                      checked={rows.length > 0 && selectedIds.length === rows.length}
                      onChange={toggleAll}
                      className="h-4 w-4 accent-orange-500"
                    />
                  </div>
                )}
                <span>Code</span>
                <span>Supplier</span>
                <span>Type</span>
                <span>Contact</span>
                <span>Mobile</span>
                <span>Products</span>
                <span>Status</span>
                <span>Actions</span>
              </div>

              <div className="divide-y divide-gray-100 xl:min-w-[1040px]">
                {rows.map(supplier => (
                  <div key={supplier.id} className={`flex flex-col gap-3 p-4 xl:grid xl:items-center xl:gap-3 xl:px-5 xl:py-4 ${desktopCols}`}>
                    {canManage && (
                      <div className="hidden xl:block">
                        <input
                          type="checkbox"
                          aria-label={`Select ${supplier.name}`}
                          checked={selectedIds.includes(supplier.id)}
                          onChange={() => toggleSelect(supplier.id)}
                          className="h-4 w-4 accent-orange-500"
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 xl:block">
                      <div className="flex items-center gap-2">
                        {canManage && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${supplier.name} card`}
                            checked={selectedIds.includes(supplier.id)}
                            onChange={() => toggleSelect(supplier.id)}
                            className="h-4 w-4 accent-orange-500 xl:hidden"
                          />
                        )}
                        <span className="font-mono text-xs font-semibold text-gray-500">{supplier.supplier_code}</span>
                      </div>
                      <div className="xl:hidden">
                        <Status active={supplier.is_active} />
                      </div>
                    </div>

                    <div className="min-w-0">
                      <a href={`/admin/suppliers/${supplier.id}`} className="font-semibold text-gray-800 hover:text-orange-600">
                        {supplier.name}
                      </a>
                      {(supplier.business_name || supplier.city) && (
                        <p className="mt-0.5 truncate text-xs text-gray-500">
                          {[supplier.business_name, supplier.city].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {supplier.integration ? (
                        <p className="mt-1 text-xs font-medium text-blue-600">Integration: {supplier.integration}</p>
                      ) : (
                        supplier.supplier_type === 'dropshipping' && (
                          <p className="mt-1 text-xs text-gray-500">Manual dropshipping · API not connected</p>
                        )
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600 xl:contents xl:text-sm">
                      <span className="xl:text-gray-600">{labels[supplier.supplier_type] || supplier.supplier_type}</span>
                      <span className="xl:truncate xl:text-gray-600">{supplier.contact_person || '—'}</span>
                      <div className="whitespace-nowrap xl:text-gray-600">
                        {supplier.mobile ? (
                          <a href={`tel:${supplier.mobile}`} className="font-medium text-gray-700 hover:text-orange-600 hover:underline">
                            {supplier.mobile}
                          </a>
                        ) : (
                          '—'
                        )}
                        {supplier.whatsapp && supplier.whatsapp !== supplier.mobile && (
                          <span className="ml-2 text-xs text-emerald-700 xl:ml-0 xl:block">WA: {supplier.whatsapp}</span>
                        )}
                      </div>
                      <span>
                        <span className="text-gray-400 xl:hidden">Products: </span>
                        <a href={`/admin/suppliers/${supplier.id}#products`} className="font-semibold text-orange-600 hover:underline">
                          {supplier.products_count}
                        </a>
                      </span>
                    </div>

                    <div className="hidden xl:block">
                      <Status active={supplier.is_active} />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <a href={`/admin/suppliers/${supplier.id}`} className={buttonClass}>
                        View
                      </a>
                      <a href={`/admin/suppliers/${supplier.id}#products`} className={buttonClass}>
                        Products
                      </a>
                      {canViewProducts && supplier.products_count > 0 && (
                        <a href={`/admin/products?supplier=${supplier.id}`} className={buttonClass}>
                          Catalog
                        </a>
                      )}
                      {canManageDropshipping && (
                        supplier.integration ? (
                          <a href={`/admin/dropshipping/settings?supplier_id=${supplier.id}`} className={buttonClass}>
                            Connection settings
                          </a>
                        ) : (
                          supplier.is_active && supplier.supplier_type === 'dropshipping' && (
                            <a href={`/admin/dropshipping/settings?connect_supplier_id=${supplier.id}`} className={buttonClass}>
                              Set up API connection
                            </a>
                          )
                        )
                      )}
                      {canManage && (
                        <>
                          <a href={`/admin/suppliers/${supplier.id}/edit`} className={buttonClass}>
                            Edit
                          </a>
                          <ToggleSupplier supplier={supplier} />
                        </>
                      )}
                    </div>
                  </div>
                ))}

                {!rows.length && (
                  <div className="space-y-3 px-5 py-12 text-center text-sm text-gray-500">
                    <p>{hasActiveFilters ? 'No suppliers match your current search or filters.' : 'No suppliers found yet.'}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {hasActiveFilters && (
                        <a href="/admin/suppliers" className={buttonClass}>
                          Reset filters
                        </a>
                      )}
                      {canAdd && (
                        <a
                          href={(() => {
                            const params = new URLSearchParams();
                            if (filters.type) params.set('type', filters.type);
                            if (filters.q) params.set('name', filters.q);
                            const qs = params.toString();
                            return `/admin/suppliers/create${qs ? `?${qs}` : ''}`;
                          })()}
                          className="inline-flex items-center justify-center rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600"
                        >
                          Add Supplier
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <Pagination page={suppliers} />
          </section>
        </div>
      </AdminLayout>
    </>
  );
}
