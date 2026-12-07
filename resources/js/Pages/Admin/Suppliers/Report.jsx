import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { buttonClass, labels, Pagination, Status, SupplierFilters } from './Shared';

function SummaryCard({ label, value, hint, accent = 'text-gray-900', onClick }) {
  const body = (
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
        {body}
      </button>
    );
  }

  return <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">{body}</div>;
}

export default function SupplierReport({
  suppliers = {},
  reportSummary = null,
  filters = {},
  types = [],
  cities = [],
  supplierOptions = [],
  canExport = true,
  canViewSuppliers = true,
  canViewProducts = true,
  canViewStockHistory = true,
}) {
  const rows = suppliers.data || [];
  const exportQuery = new URLSearchParams(
    Object.fromEntries(Object.entries({ ...filters, format: 'csv' }).filter(([, value]) => value !== '' && value != null)),
  );
  const dateRangeLabel = filters.date_from || filters.date_to
    ? `${filters.date_from || 'Start'} → ${filters.date_to || 'Today'}`
    : 'All recorded history';

  const quickFilter = next => {
    const cleaned = Object.fromEntries(
      Object.entries(next).filter(([key, value]) => value !== '' && value != null && !(key === 'sort' && value === 'name_asc') && !(key === 'per_page' && Number(value) === 25)),
    );
    router.get('/admin/suppliers/report', cleaned, { preserveState: true, replace: true });
  };

  const historyLink = supplierId => {
    if (canViewStockHistory) {
      const qs = new URLSearchParams(
        Object.fromEntries(
          Object.entries({
            supplier: supplierId,
            date_from: filters.date_from || '',
            date_to: filters.date_to || '',
          }).filter(([, value]) => value !== '' && value != null),
        ),
      );
      return `/admin/inventory/history?${qs}`;
    }
    if (canViewSuppliers) {
      return `/admin/suppliers/${supplierId}#inventory-history`;
    }
    return null;
  };

  const hasActiveFilters = Boolean(
    filters.q || filters.supplier_id || filters.type || filters.status || filters.integration || filters.products
    || filters.inventory_activity || filters.city || filters.date_from || filters.date_to
    || (filters.sort && filters.sort !== 'name_asc'),
  );

  return (
    <>
      <Head title="Supplier Reports" />
      <AdminLayout title="">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Supplier reports</h1>
              <p className="mt-1 text-sm text-gray-500">Product ownership, stock units, stockouts, and recorded inventory movements by supplier.</p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              {!canExport && (
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  View-only report
                </span>
              )}
              {canViewSuppliers && (
                <a href="/admin/suppliers" className={`${buttonClass} flex-1 sm:flex-none`}>
                  All suppliers
                </a>
              )}
              {canExport && (
                <a
                  href={`/admin/suppliers/report?${exportQuery}`}
                  className="inline-flex flex-1 items-center justify-center rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 sm:flex-none"
                >
                  Export CSV
                </a>
              )}
            </div>
          </div>

          {reportSummary && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <SummaryCard label="Matching Suppliers" value={reportSummary.suppliers} hint="Click to reset filters" onClick={() => quickFilter({})} />
              <SummaryCard label="Linked Products" value={reportSummary.products} hint={`${Number(reportSummary.manual || 0).toLocaleString()} manual · ${Number(reportSummary.other || 0).toLocaleString()} other`} onClick={() => quickFilter({ ...filters, products: 'with_products' })} />
              <SummaryCard label="Out of Stock" value={reportSummary.out_of_stock || 0} accent={(reportSummary.out_of_stock || 0) > 0 ? 'text-amber-600' : 'text-emerald-600'} hint="Sort by restock need" onClick={() => quickFilter({ ...filters, sort: 'out_of_stock_desc' })} />
              <SummaryCard label="Dropshipping" value={reportSummary.dropshipping} accent="text-blue-600" hint="Filter dropship type" onClick={() => quickFilter({ ...filters, type: 'dropshipping' })} />
              <SummaryCard
                label="Stock Units"
                value={reportSummary.stock_units}
                hint={reportSummary.sourced_stock_units ? `+${Number(reportSummary.sourced_stock_units).toLocaleString()} sourced` : 'Local + supplier stock'}
                onClick={() => quickFilter({ ...filters, sort: 'stock_desc' })}
              />
              <SummaryCard
                label="Inventory Refs"
                value={reportSummary.inventory_references}
                accent="text-orange-600"
                hint={reportSummary.units_in || reportSummary.units_out ? `+${Number(reportSummary.units_in || 0).toLocaleString()} in / -${Number(reportSummary.units_out || 0).toLocaleString()} out` : dateRangeLabel}
                onClick={() => quickFilter({ ...filters, inventory_activity: 'with_refs' })}
              />
            </div>
          )}

          <SupplierFilters filters={filters} types={types} cities={cities} action="/admin/suppliers/report" supplierOptions={supplierOptions} />

          <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-4 py-4 sm:px-5">
              <p className="text-sm text-gray-500">
                {Number(suppliers.total || 0).toLocaleString()} matching supplier(s). Inventory references and unit volume cover {dateRangeLabel}.
              </p>
            </div>

            <div className="overflow-x-auto">
              <div className="hidden bg-gray-50 px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400 xl:grid xl:min-w-[1080px] xl:grid-cols-[minmax(170px,1.5fr)_125px_75px_65px_85px_75px_85px_100px_115px] xl:gap-3">
                <span>Supplier</span>
                <span>Type / status</span>
                <span>Products</span>
                <span>Manual</span>
                <span>Dropship</span>
                <span>Out stock</span>
                <span>Stock units</span>
                <span>Inventory refs</span>
                <span>Units in / out</span>
              </div>

              <div className="divide-y divide-gray-100 text-sm xl:min-w-[1080px]">
                {rows.map(supplier => {
                  const refsHref = historyLink(supplier.id);
                  return (
                    <div
                      key={supplier.id}
                      className="flex flex-col gap-3 p-4 xl:grid xl:grid-cols-[minmax(170px,1.5fr)_125px_75px_65px_85px_75px_85px_100px_115px] xl:items-center xl:gap-3 xl:px-5"
                    >
                      <div className="flex items-start justify-between gap-2 xl:block">
                        <div className="min-w-0">
                          {canViewSuppliers ? (
                            <a href={`/admin/suppliers/${supplier.id}`} className="font-semibold text-gray-800 hover:text-orange-600">
                              {supplier.name}
                            </a>
                          ) : (
                            <span className="font-semibold text-gray-800">{supplier.name}</span>
                          )}
                          <p className="mt-1 font-mono text-xs text-gray-400">
                            {supplier.supplier_code}
                            {supplier.city ? ` · ${supplier.city}` : ''}
                          </p>
                        </div>
                        <div className="xl:hidden">
                          <Status active={supplier.is_active} />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-gray-600 xl:block xl:text-sm">
                        <span className="xl:mb-1.5 xl:block">{labels[supplier.supplier_type] || supplier.supplier_type}</span>
                        <div className="hidden xl:block">
                          <Status active={supplier.is_active} />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-xl bg-gray-50 p-3 text-center text-xs sm:grid-cols-4 xl:contents xl:bg-transparent xl:p-0 xl:text-left xl:text-sm">
                        <div>
                          <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Products</span>
                          {canViewProducts ? (
                            <a href={`/admin/products?supplier=${supplier.id}`} className="font-semibold text-gray-900 hover:text-orange-600 hover:underline">
                              {supplier.products_count}
                            </a>
                          ) : (
                            <span className="font-semibold text-gray-900">{supplier.products_count}</span>
                          )}
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Manual</span>
                          <span>{supplier.manual_products_count}</span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Dropship</span>
                          <span>{supplier.dropshipping_products_count}</span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Out of stock</span>
                          {canViewProducts && (supplier.out_of_stock_count || 0) > 0 ? (
                            <a href={`/admin/products?supplier=${supplier.id}&stock=out`} className="font-semibold text-amber-600 hover:underline">
                              {supplier.out_of_stock_count}
                            </a>
                          ) : (
                            <span className={(supplier.out_of_stock_count || 0) > 0 ? 'font-semibold text-amber-600' : 'text-gray-500'}>
                              {supplier.out_of_stock_count || 0}
                            </span>
                          )}
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Stock units</span>
                          <span className="font-medium text-gray-800">{Number(supplier.stock_units || 0).toLocaleString()}</span>
                          {(supplier.sourced_stock_units || 0) > 0 && (
                            <span className="block text-[11px] text-gray-400">+{Number(supplier.sourced_stock_units).toLocaleString()} src</span>
                          )}
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Inventory refs</span>
                          {refsHref ? (
                            <a href={refsHref} className="font-semibold text-orange-600 hover:underline">
                              {supplier.inventory_references_count}
                            </a>
                          ) : (
                            <span className="font-semibold text-gray-700">{supplier.inventory_references_count}</span>
                          )}
                        </div>
                        <div className="col-span-2 sm:col-span-2 xl:col-span-1">
                          <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Units in / out</span>
                          <span className="font-mono text-xs text-emerald-700">+{Number(supplier.units_in || 0).toLocaleString()}</span>
                          <span className="mx-1 text-gray-300">/</span>
                          <span className="font-mono text-xs text-rose-600">-{Number(supplier.units_out || 0).toLocaleString()}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {!rows.length && (
                  <div className="space-y-3 px-5 py-12 text-center text-sm text-gray-500">
                    <p>No suppliers match these filters.</p>
                    {hasActiveFilters && (
                      <a href="/admin/suppliers/report" className={buttonClass}>
                        Reset filters
                      </a>
                    )}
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
