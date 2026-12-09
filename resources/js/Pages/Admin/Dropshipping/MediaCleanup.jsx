import { Link } from '@inertiajs/react';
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

export default function MediaCleanup({ audit = {} }) {
  const supplierProducts = Number(audit.supplier_products || 0);
  const supplierImages = Number(audit.supplier_image_references || 0);
  const externalImages = Number(audit.external_image_references || 0);
  const mirroredImages = Number(audit.mirrored_image_references || 0);
  const localImages = Number(audit.local_image_references || 0);
  const unlinkedImages = Number(audit.unlinked_image_references || 0);

  return <DropshippingSubpage title="Media Cleanup" description="Review integration-owned supplier masters and external URLs before cleanup. Merchant-uploaded images stay reference-protected.">
    <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div>
        <strong className="block mb-1">Media audit completed</strong>
        Compact WebP supplier masters live cleanly in <code>uploads/suppliers/</code> ({Number(audit.supplier_masters_files || 0).toLocaleString()} files · {audit.supplier_masters_formatted || '0 B'}). Reference-counted lifecycle checks protect shared files when deleting products.
      </div>
      <div className="flex flex-wrap gap-2 shrink-0">
        <Link href="/admin/products?health=image_issues" className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700">
          Shortlist Image Issues →
        </Link>
        <Link href="/admin/system/optimized-images" className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-blue-900 border border-blue-200 hover:bg-blue-100/50">
          Open Optimized Cleanup
        </Link>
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
