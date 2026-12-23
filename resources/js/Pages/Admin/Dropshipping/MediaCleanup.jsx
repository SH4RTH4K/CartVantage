import { Link, router } from '@inertiajs/react';
import { useState } from 'react';
import DropshippingSubpage from './Subpage';

function Stat({ label, value, note, tone = 'slate' }) {
  const tones = {
    slate: 'bg-slate-50 text-slate-900',
    blue: 'bg-blue-50 text-blue-900',
    emerald: 'bg-emerald-50 text-emerald-900',
    amber: 'bg-amber-50 text-amber-900',
  };

  return <div className={`rounded-2xl border border-gray-100 p-5 shadow-sm ${tones[tone]}`}>
    <p className="text-xs uppercase tracking-wider opacity-60">{label}</p>
    <p className="mt-2 text-3xl font-bold">{Number(value || 0).toLocaleString()}</p>
    <p className="mt-1 text-xs opacity-60">{note}</p>
  </div>;
}

export default function MediaCleanup({ audit = {}, orphan_scan = {}, capabilities = {} }) {
  const [busy, setBusy] = useState(false);
  const supplierProducts = Number(audit.supplier_products || 0);
  const supplierImages = Number(audit.supplier_image_references || 0);
  const externalImages = Number(audit.external_image_references || 0);
  const mirroredImages = Number(audit.mirrored_image_references || 0);
  const localImages = Number(audit.local_image_references || 0);
  const unlinkedImages = Number(audit.unlinked_image_references || 0);
  const orphanedCount = Number(orphan_scan.orphaned_count || 0);
  const orphanedFiles = orphan_scan.files || [];
  const missingMasterRefs = Number(orphan_scan.missing_master_refs || 0);
  const canExecute = capabilities?.can_execute ?? true;
  const canViewStorage = capabilities?.can_view_storage ?? true;
  const canViewSystemHealth = capabilities?.can_view_system_health ?? true;
  const canViewOptimized = capabilities?.can_view_optimized_images ?? true;

  const cleanupOrphans = () => {
    if (!canExecute || busy || orphanedCount === 0) return;
    const message = `Permanently delete up to ${Math.min(500, orphanedCount)} unreferenced supplier master file(s) from uploads/suppliers/? Referenced product images remain protected.`;
    const execute = () => {
      setBusy(true);
      router.post('/admin/dropshipping/media/cleanup-orphans', {}, {
        preserveScroll: true,
        onFinish: () => setBusy(false),
      });
    };
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(message, execute);
      return;
    }
    if (typeof window === 'undefined' || window.confirm(message)) {
      execute();
    }
  };

  return <DropshippingSubpage title="Media Cleanup" description="Review integration-owned supplier masters and external URLs before cleanup. Merchant-uploaded images stay reference-protected.">
    <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
      <div className="min-w-0">
        <strong className="block mb-1">Media audit completed</strong>
        Compact WebP supplier masters live cleanly in <code>uploads/suppliers/</code> ({Number(audit.supplier_masters_files || 0).toLocaleString()} files · {audit.supplier_masters_formatted || '0 B'}). Reference-counted lifecycle checks protect shared files when deleting products.
      </div>
      <div className="flex flex-wrap gap-2 min-w-0">
        <Link href="/admin/products?health=image_issues" className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700">
          Shortlist Image Issues →
        </Link>
        {canViewOptimized && (
          <Link href="/admin/system/optimized-images" className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-blue-900 border border-blue-200 hover:bg-blue-100/50">
            Open Optimized Cleanup
          </Link>
        )}
        {canViewStorage && (
          <Link href="/admin/dropshipping/storage" className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-blue-900 border border-blue-200 hover:bg-blue-100/50">
            Storage Usage
          </Link>
        )}
        {canViewSystemHealth && (
          <Link href="/admin/system-health" className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-blue-900 border border-blue-200 hover:bg-blue-100/50">
            System Health
          </Link>
        )}
      </div>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      <Link href="/admin/products?source=dropshipping" className="block transition hover:opacity-90">
        <Stat label="Imported products" value={supplierProducts} note="View dropshipping catalog →" tone="slate" />
      </Link>
      <Stat label="Supplier image refs" value={supplierImages} note="Total images on imported items" tone="blue" />
      <Stat label="Mirrored WebP masters" value={mirroredImages} note="Deduplicated in uploads/suppliers/" tone="emerald" />
      <Link href="/admin/products?source=dropshipping&image_status=external_unmirrored" className="block transition hover:opacity-90">
        <Stat label="Pending external URLs" value={externalImages} note={audit.mirror_enabled ? 'Shortlist pending URLs →' : 'External mirroring disabled'} tone={externalImages ? 'amber' : 'emerald'} />
      </Link>
    </div>

    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-bold text-gray-900">Unreferenced Supplier Master Scanner</h2>
          <p className="text-xs text-gray-500 mt-1">
            Physical files: {Number(orphan_scan.total_files ?? audit.supplier_masters_files ?? 0).toLocaleString()} ({orphan_scan.total_formatted || audit.supplier_masters_formatted || '0 B'}) · Unique DB master paths: {Number(orphan_scan.unique_mirrored_paths || 0).toLocaleString()}
            {missingMasterRefs > 0 ? ` · ${missingMasterRefs.toLocaleString()} DB refs missing from disk` : ''}
          </p>
        </div>
        {canExecute ? (
          <button
            type="button"
            disabled={busy || orphanedCount === 0}
            onClick={cleanupOrphans}
            className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40 shrink-0"
          >
            {orphanedCount > 0 ? `Clean Unreferenced Masters (${orphanedCount} · ${orphan_scan.orphaned_formatted || '0 B'})` : 'No Unreferenced Masters Found'}
          </button>
        ) : (
          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-500">Read-only view</span>
        )}
      </div>

      {orphanedFiles.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-gray-100">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-500 uppercase">
              <tr><th className="px-4 py-2.5 text-left">Filename</th><th className="px-4 py-2.5 text-right">Size</th><th className="px-4 py-2.5 text-right">Age</th><th className="px-4 py-2.5 text-right">Modified</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {orphanedFiles.slice(0, 25).map(file => (
                <tr key={file.filename}>
                  <td className="px-4 py-2 font-mono text-gray-700 break-all">{file.filename}</td>
                  <td className="px-4 py-2 text-right font-semibold text-gray-800 whitespace-nowrap">{file.formatted}</td>
                  <td className="px-4 py-2 text-right text-gray-500 whitespace-nowrap">{file.age_days}d</td>
                  <td className="px-4 py-2 text-right text-gray-400 whitespace-nowrap">{file.modified_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-emerald-700 bg-emerald-50 rounded-xl p-3">All physical files inside <code>public/uploads/suppliers/</code> are actively referenced by current products.</p>
      )}
    </section>

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-3">
        <h2 className="font-bold text-gray-900">Ownership breakdown</h2>
        {localImages === 0 ? (
          <p className="text-sm text-emerald-700 bg-emerald-50 rounded-xl p-3">Zero unverified merchant local files are attached to dropship-linked products.</p>
        ) : (
          <p className="text-sm text-amber-800 bg-amber-50 rounded-xl p-3">{localImages.toLocaleString()} custom local image references on imported products (kept protected from supplier cleanup).</p>
        )}
        {unlinkedImages > 0 && <p className="text-sm text-gray-500">{unlinkedImages.toLocaleString()} product image references belong to non-dropshipping products and are excluded from supplier cleanup.</p>}
      </section>

      <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h2 className="font-bold text-gray-900">Standard cleanup lifecycle</h2>
        <ol className="mt-3 space-y-3 text-sm text-gray-600">
          <li><strong className="text-gray-900">1. Compact Mirror:</strong> external URLs mirror once as &lt;=1280px SHA-256 WebP masters.</li>
          <li><strong className="text-gray-900">2. Ref-Safe Release:</strong> product deletion unlinks local files and WebP variants only when zero references remain.</li>
          <li><strong className="text-gray-900">3. Orphan Sweep:</strong> unused WebP cache variants move to private 30-day recovery trash.</li>
          <li><strong className="text-gray-900">4. Lean Backups:</strong> daily archives back up source masters cleanly without duplicating rebuildable cache.</li>
        </ol>
      </section>
    </div>
  </DropshippingSubpage>;
}
