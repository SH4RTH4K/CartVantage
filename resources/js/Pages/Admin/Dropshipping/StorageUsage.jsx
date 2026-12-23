import { Link } from '@inertiajs/react';
import DropshippingSubpage from './Subpage';

export default function StorageUsage({
  suppliers = [],
  products = 0,
  variants = 0,
  categories = 0,
  disk = {},
  database_storage = {},
  database_overview = {},
  capabilities = {},
}) {
  const mirrorEnabled = disk.mirror_enabled ?? true;
  const canViewMediaCleanup = capabilities?.can_view_media_cleanup ?? true;
  const canViewSystemHealth = capabilities?.can_view_system_health ?? true;
  const canViewOptimizedImages = capabilities?.can_view_optimized_images ?? true;
  const dropshipTables = database_storage?.tables || [];
  const overallTables = database_overview?.tables || [];

  return <DropshippingSubpage title="Storage Usage" description="Disk footprint of mirrored supplier WebP masters, storefront cache variants, and integration metadata tables.">
    <div className="flex flex-wrap gap-2">
      {canViewMediaCleanup && (
        <Link href="/admin/dropshipping/media" className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800">
          Open Media Cleanup →
        </Link>
      )}
      {canViewOptimizedImages && (
        <Link href="/admin/system/optimized-images" className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          Optimized Cache Cleanup
        </Link>
      )}
      {canViewSystemHealth && (
        <Link href="/admin/system-health" className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          System Health & Quota
        </Link>
      )}
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {[
        ['Supplier Masters', disk.supplier_masters_formatted || '0 B', `${Number(disk.supplier_masters_files || 0).toLocaleString()} WebP files (uploads/suppliers/)`],
        ['Optimized Cache', disk.optimized_cache_formatted || '0 B', `${Number(disk.optimized_cache_files || 0).toLocaleString()} cached variants`],
        ['Merchant Uploads', disk.merchant_uploads_formatted || '0 B', `${Number(disk.merchant_uploads_files || 0).toLocaleString()} merchant files`],
        ['Auto-Mirror Mode', mirrorEnabled ? 'Compact WebP' : 'External Only', mirrorEnabled ? '<=1280px deduplicated masters' : 'Remote URLs on demand'],
      ].map(([label, value, sub]) => (
        <div key={label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <p className="text-xs uppercase tracking-wider text-gray-400">{label}</p>
          <p className="text-2xl font-bold text-gray-900 mt-2">{value}</p>
          <p className="text-xs text-gray-500 mt-1">{sub}</p>
        </div>
      ))}
    </div>

    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {[
        ['Supplier Products', products],
        ['Supplier Variants', variants],
        ['Supplier Categories', categories],
        ['Suppliers', suppliers.length],
      ].map(([label, value]) => (
        <div key={label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
          <p className="text-xs uppercase tracking-wider text-gray-400">{label}</p>
          <p className="text-3xl font-bold text-gray-900 mt-2">{Number(value || 0).toLocaleString()}</p>
        </div>
      ))}
    </div>

    {(dropshipTables.length > 0 || overallTables.length > 0) && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-2">
            <h2 className="font-bold text-gray-900">Integration Metadata Tables</h2>
            {database_storage?.driver === 'mysql' && <span className="text-xs font-semibold text-gray-500">Total DB: {database_overview?.total_formatted || '0 B'}</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr><th className="px-4 py-2.5 text-left">Table</th><th className="px-4 py-2.5 text-right">Rows</th><th className="px-4 py-2.5 text-right">Size</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {dropshipTables.map(row => (
                  <tr key={row.name}>
                    <td className="px-4 py-2.5 font-mono text-xs text-gray-700 break-all">{row.name}</td>
                    <td className="px-4 py-2.5 text-right text-xs text-gray-500">{Number(row.rows || 0).toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-xs font-semibold text-gray-800">{row.formatted || '—'}</td>
                  </tr>
                ))}
                {dropshipTables.length === 0 && (
                  <tr><td colSpan="3" className="px-4 py-6 text-center text-xs text-gray-400">No integration table stats available.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between gap-2">
            <h2 className="font-bold text-gray-900">Largest Database Tables</h2>
            {database_overview?.quota_limit_formatted && (
              <span className={`text-xs font-semibold ${database_overview?.quota_exceeded ? 'text-red-600' : 'text-gray-500'}`}>
                {database_overview.total_formatted} / {database_overview.quota_limit_formatted} ({database_overview.quota_percent}%)
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr><th className="px-4 py-2.5 text-left">Table</th><th className="px-4 py-2.5 text-right">Rows</th><th className="px-4 py-2.5 text-right">Size</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {overallTables.map(row => (
                  <tr key={row.name}>
                    <td className="px-4 py-2.5 font-mono text-xs text-gray-700 break-all">{row.name}</td>
                    <td className="px-4 py-2.5 text-right text-xs text-gray-500">{Number(row.rows || 0).toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-right text-xs font-semibold text-gray-800">{row.formatted || '—'}</td>
                  </tr>
                ))}
                {overallTables.length === 0 && (
                  <tr><td colSpan="3" className="px-4 py-6 text-center text-xs text-gray-400">No table statistics available.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    )}

    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-x-auto">
      <div className="px-5 py-4 border-b border-gray-100">
        <h2 className="font-bold text-gray-900">Supplier storage breakdown</h2>
      </div>
      <table className="w-full text-sm">
        <tbody className="divide-y divide-gray-50">
          {suppliers.map(supplier => (
            <tr key={supplier.id}>
              <td className="px-5 py-3 font-semibold text-gray-700">
                <a href={`/admin/dropshipping/products?supplier_id=${supplier.id}`} className="hover:text-orange-600 hover:underline">{supplier.name}</a>
              </td>
              <td className="px-5 py-3 text-xs text-gray-500">{Number(supplier.products_count || 0).toLocaleString()} products · {Number(supplier.categories_count || 0).toLocaleString()} categories</td>
            </tr>
          ))}
          {suppliers.length === 0 && (
            <tr><td className="px-5 py-8 text-center text-sm text-gray-400">No suppliers configured.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  </DropshippingSubpage>;
}
