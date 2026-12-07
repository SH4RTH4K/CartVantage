import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useState } from 'react';
import { buttonClass, formatDate, inputClass, labels, Pagination, Status, ToggleSupplier } from './Shared';

function Info({ title, fields, supplier }) {
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
      <h2 className="font-bold text-gray-900">{title}</h2>
      <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map(([key, label]) => (
          <div key={key}>
            <dt className="text-xs text-gray-500">{label}</dt>
            <dd className="mt-1 whitespace-pre-line break-words text-sm text-gray-800">{supplier[key] || '—'}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default function SupplierShow({
  supplier,
  metrics = {},
  products = {},
  history = {},
  audits = {},
  filters = {},
  canManage = false,
  canViewProducts = false,
  canViewReports = true,
  canViewStockHistory = true,
  canManageDropshipping = false,
}) {
  const [pq, setPq] = useState(filters?.pq || '');
  const [psource, setPsource] = useState(filters?.psource || '');
  const [hq, setHq] = useState(filters?.hq || '');

  const applySectionFilters = (next = {}, hash = '') => {
    const merged = {
      pq: next.pq ?? pq,
      psource: next.psource ?? psource,
      hq: next.hq ?? hq,
    };
    const cleaned = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== '' && value != null));
    router.get(`/admin/suppliers/${supplier.id}${hash}`, cleaned, { preserveState: true, preserveScroll: true, replace: true });
  };

  const productRows = products.data || [];
  const historyRows = history.data || [];
  const auditRows = audits.data || [];

  return (
    <>
      <Head title={supplier.name} />
      <AdminLayout title="">
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <a href="/admin/suppliers" className="text-sm text-gray-500 hover:text-orange-600">
                ← All suppliers
              </a>
              <h1 className="mt-2 text-xl font-bold text-gray-900">{supplier.name}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-gray-500">
                <span>
                  {supplier.supplier_code} · {labels[supplier.supplier_type] || supplier.supplier_type}
                </span>
                <Status active={supplier.is_active} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href="#inventory-history" className={buttonClass}>
                Inventory history
              </a>
              {canViewReports && (
                <a href={`/admin/suppliers/report?supplier_id=${supplier.id}`} className={buttonClass}>
                  Supplier report
                </a>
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

          {supplier.integration && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blue-50 px-5 py-4 text-sm text-blue-800">
              <span>Integration: {supplier.integration}</span>
              {canManageDropshipping && (
                <div className="flex flex-wrap gap-4">
                  <a href={`/admin/dropshipping/settings?supplier_id=${supplier.id}`} className="font-semibold underline">
                    Connection settings
                  </a>
                  <a href={`/admin/dropshipping?supplier_id=${supplier.id}`} className="font-semibold underline">
                    Open dropshipping & products →
                  </a>
                </div>
              )}
            </div>
          )}

          {!supplier.integration && supplier.supplier_type === 'dropshipping' && (
            <section className="rounded-2xl border border-orange-100 bg-orange-50 px-5 py-4 text-sm text-orange-900">
              <h2 className="font-bold">Dropshipping connection</h2>
              <p className="mt-2">
                Manual dropshipping works without an API. Choosing the Dropshipping supplier type does not connect an API. Connect a supported supplier API for automatic product and stock updates.
              </p>
              {!supplier.is_active ? (
                <p className="mt-3 font-medium">Activate this supplier before setting up an API connection.</p>
              ) : canManageDropshipping ? (
                <a
                  href={`/admin/dropshipping/settings?connect_supplier_id=${supplier.id}`}
                  className="mt-3 inline-flex rounded-xl bg-orange-500 px-4 py-2.5 font-semibold text-white hover:bg-orange-600"
                >
                  Set up API connection
                </a>
              ) : (
                <p className="mt-3">An administrator with Dropshipping access can set up the API connection.</p>
              )}
            </section>
          )}

          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              ['products', 'Linked products'],
              ['manual', 'Manual products'],
              ['dropshipping', 'Dropshipping products'],
              ['other', 'Other products'],
              ['inventory_references', 'Inventory references'],
            ].map(([key, label], index) => (
              <div
                key={key}
                className={`rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5 ${index === 4 ? 'col-span-2 sm:col-span-1' : ''}`}
              >
                <p className="text-xs text-gray-500">{label}</p>
                <p className="mt-2 text-xl font-bold text-gray-900">{Number(metrics[key] || 0).toLocaleString()}</p>
              </div>
            ))}
          </section>

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Info
              title="Contact details"
              supplier={supplier}
              fields={[
                ['contact_person', 'Contact person'],
                ['mobile', 'Mobile number'],
                ['whatsapp', 'WhatsApp number'],
                ['email', 'Email address'],
                ['website', 'Website'],
              ]}
            />
            <Info
              title="Business address"
              supplier={supplier}
              fields={[
                ['business_address', 'Address'],
                ['city', 'City'],
                ['district', 'District'],
                ['division', 'Division'],
                ['country', 'Country'],
              ]}
            />
            <Info
              title="Business information"
              supplier={supplier}
              fields={[
                ['business_name', 'Business/company name'],
                ['trade_license', 'Trade license'],
                ['tax_vat_bin', 'Tax / VAT / BIN'],
                ['payment_terms', 'Payment terms'],
                ['notes', 'Notes'],
              ]}
            />
            <Info
              title="Record information"
              supplier={{ ...supplier, created_at: formatDate(supplier.created_at), updated_at: formatDate(supplier.updated_at) }}
              fields={[
                ['id', 'Supplier ID'],
                ['created_at', 'Created at'],
                ['created_by', 'Created by'],
                ['updated_at', 'Updated at'],
                ['updated_by', 'Last updated by'],
              ]}
            />
          </div>

          <section id="products" className="scroll-mt-8 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="space-y-3 border-b border-gray-100 px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-gray-900">Associated products</h2>
                {canViewProducts && (
                  <a href={`/admin/products?supplier=${supplier.id}`} className="text-sm font-semibold text-orange-600 hover:underline">
                    Open product list →
                  </a>
                )}
              </div>
              <form
                onSubmit={event => {
                  event.preventDefault();
                  applySectionFilters({ pq, psource }, '#products');
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="search"
                  value={pq}
                  onChange={event => setPq(event.target.value)}
                  placeholder="Filter products by name, SKU, category, or #ID…"
                  className={inputClass}
                />
                <select
                  value={psource}
                  onChange={event => {
                    const value = event.target.value;
                    setPsource(value);
                    applySectionFilters({ psource: value }, '#products');
                  }}
                  className={`bg-white sm:w-44 ${inputClass}`}
                >
                  <option value="">All sources</option>
                  <option value="manual">Manual</option>
                  <option value="dropshipping">Dropshipping</option>
                  <option value="other">Other</option>
                </select>
                <button className="rounded-xl bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800">
                  Filter
                </button>
                {(pq || psource) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPq('');
                      setPsource('');
                      applySectionFilters({ pq: '', psource: '' }, '#products');
                    }}
                    className={buttonClass}
                  >
                    Reset
                  </button>
                )}
              </form>
            </div>

            <div className="overflow-x-auto">
              <div className="hidden bg-gray-50 px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400 lg:grid lg:grid-cols-[minmax(180px,2fr)_140px_140px_110px_130px] lg:gap-4">
                <span>Product</span>
                <span>SKU</span>
                <span>Category</span>
                <span>Source</span>
                <span>Stock</span>
              </div>
              <div className="divide-y divide-gray-100 text-sm">
                {productRows.map(product => (
                  <div key={product.id} className="flex flex-col gap-2 p-4 lg:grid lg:grid-cols-[minmax(180px,2fr)_140px_140px_110px_130px] lg:items-center lg:gap-4 lg:px-5">
                    <div className="font-medium text-gray-800">
                      {canViewProducts ? (
                        <a href={`/admin/products/${product.id}/edit`} className="hover:text-orange-600 hover:underline">
                          {product.name}
                        </a>
                      ) : (
                        product.name
                      )}
                    </div>
                    <div className="font-mono text-xs text-gray-500">{product.sku || '—'}</div>
                    <div className="text-xs text-gray-500 lg:text-sm">{product.category || '—'}</div>
                    <div className="capitalize text-xs text-gray-500 lg:text-sm">{product.source_type || 'manual'}</div>
                    <div className="text-gray-700">
                      <span className="font-semibold">{product.stock_quantity}</span>
                      <span className="ml-2 text-xs text-gray-400 lg:ml-0 lg:mt-0.5 lg:block">
                        {product.source_type === 'dropshipping' ? 'Supplier availability' : 'Local inventory'}
                      </span>
                    </div>
                  </div>
                ))}
                {!productRows.length && <div className="px-5 py-10 text-center text-gray-400">No linked products match these filters.</div>}
              </div>
            </div>
            <Pagination page={products} />
          </section>

          <section id="inventory-history" className="scroll-mt-8 overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="space-y-3 border-b border-gray-100 px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-bold text-gray-900">Inventory history</h2>
                  <p className="mt-1 text-xs text-gray-500">
                    Opening stock, stock adjustments, order reservations and releases retain their supplier reference. API availability changes remain in sync history.
                  </p>
                </div>
                {canViewStockHistory && (
                  <a href={`/admin/inventory/history?supplier=${supplier.id}`} className="text-xs font-semibold text-orange-600 hover:underline">
                    Full stock history →
                  </a>
                )}
              </div>
              <form
                onSubmit={event => {
                  event.preventDefault();
                  applySectionFilters({ hq }, '#inventory-history');
                }}
                className="flex flex-col gap-2 sm:flex-row"
              >
                <input
                  type="search"
                  value={hq}
                  onChange={event => setHq(event.target.value)}
                  placeholder="Filter movements by product, SKU, actor, movement, reference, or reason…"
                  className={inputClass}
                />
                <button className="rounded-xl bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800">
                  Filter
                </button>
                {hq && (
                  <button
                    type="button"
                    onClick={() => {
                      setHq('');
                      applySectionFilters({ hq: '' }, '#inventory-history');
                    }}
                    className={buttonClass}
                  >
                    Reset
                  </button>
                )}
              </form>
            </div>

            <div className="overflow-x-auto">
              <div className="hidden bg-gray-50 px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-400 xl:grid xl:min-w-[880px] xl:grid-cols-[150px_minmax(150px,1.5fr)_130px_65px_65px_65px_minmax(150px,1.4fr)] xl:gap-3">
                <span>Date / actor</span>
                <span>Product</span>
                <span>Movement</span>
                <span>Before</span>
                <span>Change</span>
                <span>After</span>
                <span>Reason / reference</span>
              </div>
              <div className="divide-y divide-gray-100 text-sm xl:min-w-[880px]">
                {historyRows.map(item => (
                  <div key={item.id} className="flex flex-col gap-2 p-4 xl:grid xl:grid-cols-[150px_minmax(150px,1.5fr)_130px_65px_65px_65px_minmax(150px,1.4fr)] xl:items-center xl:gap-3 xl:px-5">
                    <div className="text-xs text-gray-500">
                      <span>{formatDate(item.created_at)}</span>
                      <span className="ml-2 xl:ml-0 xl:mt-1 xl:block">{item.performed_by || '—'}</span>
                    </div>
                    <div className="min-w-0">
                      {canViewProducts && item.product_id ? (
                        <a href={`/admin/products/${item.product_id}/edit`} className="font-medium text-gray-800 hover:text-orange-600 hover:underline">
                          {item.product_name}
                        </a>
                      ) : (
                        <p className="font-medium text-gray-800">{item.product_name}</p>
                      )}
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-gray-400">
                        <span>{item.sku || '—'}</span>
                        {canViewStockHistory && item.product_id && (
                          <a href={`/admin/inventory/${item.product_id}/history`} className="font-sans text-[11px] font-semibold text-orange-600 hover:underline">
                            History →
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="capitalize text-xs text-gray-600 xl:text-sm">
                      {(item.movement_type || item.operation).replaceAll('_', ' ')}
                      <span className="ml-2 text-xs text-gray-400 xl:ml-0 xl:mt-0.5 xl:block">
                        {item.stock_scope === 'supplier' ? 'Supplier availability' : 'Local inventory'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-gray-50 p-2 text-xs xl:contents xl:bg-transparent xl:p-0 xl:text-sm">
                      <div>
                        <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Before</span>
                        <span>{item.stock_before}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-gray-400 xl:hidden">Change</span>
                        <span className="font-semibold">{item.change > 0 ? '+' : ''}{item.change}</span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase text-gray-400 xl:hidden">After</span>
                        <span>{item.stock_after}</span>
                      </div>
                    </div>
                    <div className="text-xs text-gray-500">
                      <span>{item.reason}</span>
                      <span className="mt-0.5 block font-mono">{item.reference || '—'}</span>
                    </div>
                  </div>
                ))}
                {!historyRows.length && <div className="px-5 py-10 text-center text-gray-400">No inventory movements recorded for this supplier.</div>}
              </div>
            </div>
            <Pagination page={history} />
          </section>

          <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-5 py-4">
              <h2 className="font-bold text-gray-900">Supplier change history</h2>
            </div>
            <div className="divide-y divide-gray-100">
              {auditRows.map(item => (
                <div key={item.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-4 text-sm">
                  <div>
                    <p className="font-medium capitalize text-gray-800">{item.event.replaceAll('_', ' ')}</p>
                    <p className="mt-1 text-xs text-gray-500">
                      {item.actor || 'System'} · {item.changed_fields.join(', ') || 'No business fields changed'}
                    </p>
                  </div>
                  <time className="text-xs text-gray-400">{formatDate(item.created_at)}</time>
                </div>
              ))}
              {!auditRows.length && <p className="px-5 py-8 text-center text-sm text-gray-400">No supplier changes recorded yet.</p>}
            </div>
            <Pagination page={audits} />
          </section>
        </div>
      </AdminLayout>
    </>
  );
}
