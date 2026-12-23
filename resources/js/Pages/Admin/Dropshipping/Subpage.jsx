import AdminLayout from '@/Layouts/AdminLayout';
import { Head, usePage } from '@inertiajs/react';

export default function DropshippingSubpage({ title, description, children, supplier: contextSupplier, connectionPending = false }) {
  const { props = {}, url = '' } = usePage();
  const supplierId = contextSupplier !== undefined ? contextSupplier?.id : props.selected_supplier_id || props.filters?.supplier_id;
  const suppliers = props.suppliers || props.sync_suppliers || [];
  const supplier = contextSupplier !== undefined ? contextSupplier : suppliers.find(item => Number(item.id) === Number(supplierId));
  const href = path => connectionPending ? `${path}${supplierId && path.endsWith('/settings') ? `?connect_supplier_id=${supplierId}` : ''}` : `${path}${supplierId ? `?supplier_id=${supplierId}` : ''}`;
  const currentPath = url.split('?')[0];
  return (
    <>
      <Head title={`${title} · Dropshipping`} />
      <AdminLayout title={title || 'Dropshipping'}>
        <div className="space-y-5">
          <div className="rounded-2xl border border-gray-100 bg-white p-3 shadow-sm sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <a href={href('/admin/dropshipping')} className="font-semibold text-gray-700 hover:text-orange-600">← Dropshipping overview</a>
                <a href="/admin/dropshipping/media" className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${currentPath === '/admin/dropshipping/media' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>Media cleanup</a>
                <a href="/admin/dropshipping/storage" className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${currentPath === '/admin/dropshipping/storage' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>Storage usage</a>
              </div>
              {supplier && <span className="rounded-lg bg-orange-50 px-3 py-1 font-semibold text-orange-800">{supplier.name}</span>}
            </div>
            <nav aria-label="Dropshipping workflow" className="mt-3 flex flex-wrap gap-2 pb-1">{[['Connection', '/admin/dropshipping/settings'], ['Prices', '/admin/dropshipping/pricing'], ['Categories', '/admin/dropshipping/categories'], ['Supplier products', '/admin/dropshipping/products'], ['Imported products', '/admin/dropshipping/imported']].map(([label, path]) => connectionPending && !path.endsWith('/settings') ? <span key={path} aria-disabled="true" title="Save the supplier connection first" className="shrink-0 rounded-lg bg-gray-50 px-3 py-2 text-xs font-semibold text-gray-400">{label}</span> : <a key={path} href={href(path)} aria-current={currentPath === path ? 'page' : undefined} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold ${currentPath === path ? 'bg-orange-500 text-white' : 'bg-gray-50 text-gray-600 hover:bg-orange-50'}`}>{label}</a>)}</nav>
            {connectionPending && <p className="mt-2 text-xs text-gray-500">Save this supplier's API connection to continue to prices and products.</p>}
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">{title}</h1>
            <p className="text-sm text-gray-400 mt-0.5">{description}</p>
          </div>
          {children}
        </div>
      </AdminLayout>
    </>
  );
}
