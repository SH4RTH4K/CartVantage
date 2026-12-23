import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';

export default function OptimizedImagesTrash({
  batches = [],
  trash_retention_days = 30,
  capabilities = { can_restore: true, can_purge: true },
}) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [confirmPurgeAll, setConfirmPurgeAll] = useState(false);
  const [purgeProgress, setPurgeProgress] = useState(null);
  const [purgeError, setPurgeError] = useState('');
  const [expandedBatches, setExpandedBatches] = useState(() => {
    const initial = {};
    if (batches.length <= 3) {
      batches.forEach(batch => {
        const count = Number(batch.file_count ?? batch.files?.length ?? 0);
        if (count <= 25) initial[batch.id] = 50;
      });
    }
    return initial;
  });
  const canRestore = capabilities?.can_restore ?? true;
  const canPurge = capabilities?.can_purge ?? true;

  const totalFiles = batches.reduce((sum, b) => sum + Number(b.file_count ?? b.files?.length ?? 0), 0);
  const totalBytes = batches.reduce((sum, b) => sum + Number(b.bytes ?? 0), 0);

  const post = (path, data = {}) => {
    setBusy(true);
    router.post(path, data, { preserveScroll: true, onFinish: () => setBusy(false) });
  };

  const confirmWith = (message, action) => {
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(message, action);
      return;
    }
    if (typeof window === 'undefined' || window.confirm(message)) {
      action();
    }
  };

  const restore = file => {
    if (!canRestore) return;
    confirmWith(`Restore ${file.filename} to the optimized image directory?`, () => {
      post('/admin/system/recovery-trash/restore', { batch: file.batch, filename: file.filename });
    });
  };

  const purge = () => {
    if (!canPurge) return;
    confirmWith(`Permanently remove all recovery batches older than ${trash_retention_days} days? This cannot be undone.`, () => {
      post('/admin/system/recovery-trash/purge');
    });
  };

  const executePurgeAll = async () => {
    if (!canPurge || busy || batches.length === 0) return;
    setConfirmPurgeAll(false);
    setPurgeError('');

    if (typeof fetch !== 'function') {
      post('/admin/system/recovery-trash/purge-all');
      return;
    }

    const csrf = typeof document !== 'undefined'
      ? (document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '')
      : '';

    setBusy(true);
    let totalPurged = 0;
    let freedBytes = 0;
    let remaining = batches.length;
    setPurgeProgress({ purged: 0, remaining, formatted: '0 B' });

    try {
      while (remaining > 0) {
        const response = await fetch('/admin/system/recovery-trash/purge-all', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}),
          },
          body: JSON.stringify({ batch_limit: 5 }),
        });

        if (!response.ok) {
          throw new Error(`Server returned HTTP ${response.status} while purging trash.`);
        }

        const data = await response.json();
        const stepPurged = Number(data?.purged || 0);
        totalPurged += stepPurged;
        freedBytes += Number(data?.bytes || 0);
        remaining = Number(data?.remaining ?? 0);
        setPurgeProgress({ purged: totalPurged, remaining, formatted: formatBytes(freedBytes) });

        if (stepPurged === 0 || remaining <= 0) {
          break;
        }
      }

      setPurgeProgress(null);
      router.reload({ preserveScroll: true });
    } catch (error) {
      setPurgeError(error?.message || 'Failed while purging recovery trash. Try refreshing the page.');
      setPurgeProgress(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminLayout title="Recovery Trash">
      <Head title="Recovery Trash" />
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-500">System Storage</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Recovery Trash</h2>
            <p className="mt-1 text-sm text-slate-500">Privately held optimized images can be previewed and restored for {trash_retention_days} days.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/admin/system/optimized-images" className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              Optimized Images
            </Link>
            <Link href="/admin/system-health" className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              System Health
            </Link>
            {canPurge && (
              <>
                <button type="button" onClick={purge} disabled={busy || !batches.some(batch => batch.expired)} className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40">Purge expired</button>
                <button type="button" onClick={() => setConfirmPurgeAll(true)} disabled={busy || batches.length === 0} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40">
                  {purgeProgress ? `Purging… (${purgeProgress.remaining} left)` : 'Purge all now'}
                </button>
              </>
            )}
          </div>
        </div>

        {purgeProgress && (
          <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <strong>Purging recovery trash in safe chunks…</strong> Cleared {purgeProgress.purged} batch(es) ({purgeProgress.formatted} freed), {purgeProgress.remaining} batch(es) remaining.
          </div>
        )}

        {purgeError && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {purgeError}
          </div>
        )}

        {batches.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">Recovery batches</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">{batches.length.toLocaleString()}</p>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">Quarantined files</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">{totalFiles.toLocaleString()}</p>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <p className="text-xs uppercase tracking-wide text-slate-400">Total quarantined size</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900">{formatBytes(totalBytes)}</p>
            </div>
          </div>
        )}

        {batches.map(batch => {
          const batchCount = Number(batch.file_count ?? batch.files?.length ?? 0);
          const visibleLimit = expandedBatches[batch.id] || 0;
          const isExpanded = visibleLimit > 0;
          const visibleFiles = isExpanded ? (batch.files || []).slice(0, visibleLimit) : [];
          return (
            <section key={batch.id} className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center">
                <div>
                  <h3 className="font-bold text-slate-900">Recovery batch <code className="text-xs font-medium text-slate-500">{batch.id}</code></h3>
                  <p className="mt-1 text-xs text-slate-500">{batchCount} file(s) · {batch.formatted} · Created {formatDate(batch.created_at)} · {batch.expired ? 'Expired' : `Expires ${formatDate(batch.expires_at)}`}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {batchCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setExpandedBatches(current => ({ ...current, [batch.id]: isExpanded ? 0 : 50 }))}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {isExpanded ? 'Hide files' : `Show files (${batchCount})`}
                    </button>
                  )}
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${batch.expired ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{batch.expired ? 'Expired' : `${Math.max(0, trash_retention_days - batch.age_days)} days remaining`}</span>
                </div>
              </div>
              {isExpanded && (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">File</th><th className="px-5 py-3">Size</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleFiles.map(file => {
                          const item = { ...file, batch: batch.id };
                          return <tr key={file.filename} className="hover:bg-slate-50/70"><td className="px-5 py-3"><button type="button" onClick={() => setPreview(item)} className="flex items-center gap-3 text-left"><img src={file.preview_url} alt="" loading="lazy" className="h-12 w-12 rounded-lg border border-slate-200 bg-slate-50 object-contain p-0.5" /><span className="font-mono text-xs text-slate-700">{file.filename}</span></button></td><td className="px-5 py-3 text-slate-600">{file.formatted}</td><td className="px-5 py-3 text-right">{canRestore && <button type="button" onClick={() => restore(item)} disabled={busy || batch.expired} className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40">Restore</button>}</td></tr>;
                        })}
                      </tbody>
                    </table>
                  </div>
                  {(batch.files || []).length > visibleLimit && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => setExpandedBatches(current => ({ ...current, [batch.id]: visibleLimit + 100 }))}
                        className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Show more ({visibleLimit} of {batch.files.length} shown)
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          );
        })}

        {!batches.length && <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center text-sm text-emerald-600 shadow-sm">Recovery Trash is empty.</div>}
      </div>

      {confirmPurgeAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-label="Purge recovery trash" onClick={() => !busy && setConfirmPurgeAll(false)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4" onClick={event => event.stopPropagation()}>
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-red-600">Permanent Deletion</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">Purge all {batches.length.toLocaleString()} recovery batch(es)?</h3>
              <p className="mt-1 text-xs text-slate-600">This permanently removes {totalFiles.toLocaleString()} quarantined file(s) ({formatBytes(totalBytes)}) in safe server chunks so the browser never freezes. This cannot be undone.</p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" disabled={busy} onClick={() => setConfirmPurgeAll(false)} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" disabled={busy} onClick={executePurgeAll} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Confirm purge all</button>
            </div>
          </div>
        </div>
      )}

      {preview && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4" role="dialog" aria-modal="true" aria-label="Recovery image preview" onClick={() => setPreview(null)}><div className="relative max-h-[90vh] w-full max-w-4xl rounded-2xl bg-white p-3 shadow-2xl" onClick={event => event.stopPropagation()}><button type="button" onClick={() => setPreview(null)} className="absolute right-3 top-3 z-10 rounded-full bg-slate-900/80 px-3 py-1.5 text-sm font-semibold text-white">Close</button><img src={preview.preview_url} alt={preview.filename} className="max-h-[78vh] w-full rounded-xl object-contain" /><p className="px-2 pb-1 pt-3 text-center font-mono text-xs text-slate-500">{preview.filename}</p></div></div>}
    </AdminLayout>
  );
}

function formatBytes(bytes) {
  let amount = Number(bytes || 0);
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  while (amount >= 1024 && idx < units.length - 1) {
    amount /= 1024;
    idx++;
  }
  return `${amount.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
