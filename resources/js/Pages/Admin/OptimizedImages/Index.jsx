import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router } from '@inertiajs/react';
import { useState } from 'react';

export default function OptimizedImagesIndex({
  files = [],
  orphaned_count = 0,
  orphaned_formatted = '0 B',
  protected_count = 0,
  directory = 'public/uploads/optimized',
  trash_retention_days = 30,
  pagination = {},
  cache_summary = {},
  disk_warning = {},
  filters = {},
  capabilities = { can_delete: true, can_skip_trash: true, can_execute: true, can_view_trash: true, can_view_system_health: true },
}) {
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [deleteDialog, setDeleteDialog] = useState(null);
  const [searchText, setSearchText] = useState(filters.q || '');
  const [minKb, setMinKb] = useState(String(filters.min_kb || ''));
  const [minAgeDays, setMinAgeDays] = useState(String(filters.min_age_days || ''));

  const orphanedFiles = files.filter(file => (file.status || 'orphaned') === 'orphaned');
  const currentPage = pagination.current_page || 1;
  const lastPage = pagination.last_page || 1;
  const perPage = pagination.per_page || 50;
  const pageNumbers = getPageNumbers(currentPage, lastPage);

  const canDelete = capabilities?.can_delete ?? true;
  const canSkipTrash = Boolean(canDelete && (capabilities?.can_skip_trash ?? false));
  const canExecute = capabilities?.can_execute ?? true;
  const canViewTrash = capabilities?.can_view_trash ?? true;
  const canViewSystemHealth = capabilities?.can_view_system_health ?? true;

  const toggle = filename => setSelected(current => current.includes(filename)
    ? current.filter(item => item !== filename)
    : [...current, filename]);

  const toggleAll = event => setSelected(event.target.checked ? orphanedFiles.map(file => file.filename) : []);

  const submitDelete = (filenames, skipTrash = false) => {
    if (!canDelete || !filenames.length) return;
    const useSkipTrash = Boolean(skipTrash && canSkipTrash);
    setBusy(true);
    router.post('/admin/system/optimized-images/delete', { filenames, skip_trash: useSkipTrash }, {
      preserveScroll: true,
      onFinish: () => setBusy(false),
      onSuccess: () => {
        setDeleteDialog(null);
        setSelected(current => current.filter(item => !filenames.includes(item)));
      },
    });
  };

  const openDeleteModal = (filenames, skipTrash = false) => {
    if (!canDelete || !filenames.length) return;
    setDeleteDialog({
      filenames,
      skipTrash: Boolean(skipTrash && canSkipTrash),
    });
  };

  const runPrewarm = () => {
    if (!canExecute) return;
    setBusy(true);
    router.post('/admin/system/optimized-images/prewarm', {}, {
      preserveScroll: true,
      onFinish: () => setBusy(false),
    });
  };

  const goToPage = (page, limit = perPage, overrideFilters = null) => {
    const active = overrideFilters || { q: searchText, min_kb: minKb, min_age_days: minAgeDays };
    const params = { page, per_page: limit };
    if (String(active.q || '').trim()) params.q = String(active.q).trim();
    if (Number(active.min_kb) > 0) params.min_kb = Number(active.min_kb);
    if (Number(active.min_age_days) > 0) params.min_age_days = Number(active.min_age_days);

    setBusy(true);
    router.get('/admin/system/optimized-images', params, {
      preserveState: true,
      preserveScroll: true,
      onSuccess: () => setSelected([]),
      onFinish: () => setBusy(false),
    });
  };

  const applyFilters = (e) => {
    e.preventDefault();
    goToPage(1, perPage, { q: searchText, min_kb: minKb, min_age_days: minAgeDays });
  };

  const resetFilters = () => {
    setSearchText('');
    setMinKb('');
    setMinAgeDays('');
    goToPage(1, perPage, { q: '', min_kb: '', min_age_days: '' });
  };

  return (
    <AdminLayout title="Optimized Images">
      <Head title="Optimized Images" />
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-500">System Storage</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Optimized image cleanup</h2>
            <p className="mt-1 text-sm text-slate-500">Review generated WebP files no longer referenced by a current product, category, banner, or logo. Removed files stay in private recovery trash for {trash_retention_days} days.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExecute && (
              <button type="button" onClick={runPrewarm} disabled={busy} className="rounded-xl bg-orange-500 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50">
                Warm Missing Variants
              </button>
            )}
            {canViewTrash && (
              <Link href="/admin/system/recovery-trash" className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Recovery Trash
              </Link>
            )}
            {canViewSystemHealth && (
              <Link href="/admin/system-health" className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                System Health
              </Link>
            )}
            <label className="text-xs font-semibold text-slate-500 sr-only" htmlFor="optimized-images-limit">Show per page</label>
            <select id="optimized-images-limit" value={perPage} onChange={event => goToPage(1, Number(event.target.value))} disabled={busy} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">
              {[25, 50, 100, 250, 500].map(limit => <option key={limit} value={limit}>{limit} per page</option>)}
            </select>
            <button type="button" onClick={() => goToPage(currentPage)} disabled={busy} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">Rescan</button>
          </div>
        </div>

        {(disk_warning?.low_space_warning || disk_warning?.quota_exceeded) && (
          <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>
              <strong>Storage quota warning:</strong> Free space is tight ({disk_warning.free_formatted || 'low'}). Avoid running <em>Warm Missing Variants</em> until you purge orphaned files, backups, or cache.
            </span>
            {canViewSystemHealth && (
              <Link href="/admin/system-health" className="shrink-0 font-semibold underline">Open System Health →</Link>
            )}
          </div>
        )}

        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Orphaned files" value={orphaned_count.toLocaleString()} />
          <Stat label="Orphaned size" value={orphaned_formatted} />
          <Stat label="Protected current variants" value={protected_count.toLocaleString()} />
          <Stat label="Total WebP cache" value={`${Number(cache_summary.total_files || 0).toLocaleString()} (${cache_summary.total_formatted || '0 B'})`} />
        </div>

        <form onSubmit={applyFilters} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1" htmlFor="opt-search-q">Filename hash</label>
            <input id="opt-search-q" type="search" value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Search hash..." className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1" htmlFor="opt-min-kb">Min size (KB)</label>
            <input id="opt-min-kb" type="number" min="0" value={minKb} onChange={e => setMinKb(e.target.value)} placeholder="Any size" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1" htmlFor="opt-min-age">Min age (days)</label>
            <input id="opt-min-age" type="number" min="0" value={minAgeDays} onChange={e => setMinAgeDays(e.target.value)} placeholder="Any age" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300" />
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="flex-1 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">Filter</button>
            <button type="button" onClick={resetFilters} disabled={busy} className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50">Reset</button>
          </div>
        </form>

        <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 lg:flex-row lg:items-center">
            <div>
              <h3 className="font-bold text-slate-900">Orphaned files</h3>
              <p className="mt-1 text-xs text-slate-500">Only orphaned files are shown and eligible for deletion. Current referenced variants stay protected. Directory: <code>{directory}</code>.</p>
            </div>
            {canDelete && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openDeleteModal(selected, false)}
                  disabled={!selected.length || busy}
                  className="rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Move to recovery trash ({selected.length})
                </button>
                {canSkipTrash && (
                  <button
                    type="button"
                    onClick={() => openDeleteModal(selected, true)}
                    disabled={!selected.length || busy}
                    className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Skip trash &amp; delete ({selected.length})
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Mobile, tablet & 1024px laptop card view (<1280px) */}
          <div className="xl:hidden divide-y divide-slate-100">
            {canDelete && orphanedFiles.length > 0 && (
              <div className="flex items-center justify-between bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label="Select all orphaned files mobile"
                    checked={orphanedFiles.length > 0 && selected.length === orphanedFiles.length}
                    onChange={toggleAll}
                  />
                  <span>Select all on page ({orphanedFiles.length})</span>
                </label>
                <span>{selected.length} selected</span>
              </div>
            )}
            {orphanedFiles.map((file, index) => (
              <div key={`m-${file.filename}`} className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  {canDelete && (
                    <input
                      type="checkbox"
                      checked={selected.includes(file.filename)}
                      onChange={() => toggle(file.filename)}
                      aria-label={`Select ${file.filename}`}
                      className="mt-1"
                    />
                  )}
                  <button type="button" onClick={() => setPreview(file)} className="flex flex-1 min-w-0 items-center gap-3 text-left">
                    <img src={`/uploads/optimized/${file.filename}`} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-contain p-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold text-slate-400">#{((currentPage - 1) * perPage) + index + 1} · {file.formatted} · {file.age_days}d</p>
                      <p className="truncate font-mono text-xs text-slate-700">{file.filename}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{file.modified_at}</p>
                    </div>
                  </button>
                </div>
                {canDelete && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openDeleteModal([file.filename], false)}
                      disabled={busy}
                      className="flex-1 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Move to trash
                    </button>
                    {canSkipTrash && (
                      <button
                        type="button"
                        onClick={() => openDeleteModal([file.filename], true)}
                        disabled={busy}
                        className="flex-1 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        Skip trash
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {!orphanedFiles.length && (
              <div className="px-4 py-10 text-center text-sm text-emerald-600">No orphaned optimized images match the current filter.</div>
            )}
          </div>

          <div className="hidden xl:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-12 px-4 py-3">SL</th>
                  <th className="w-10 px-4 py-3">{canDelete && <input type="checkbox" aria-label="Select all orphaned files" checked={orphanedFiles.length > 0 && selected.length === orphanedFiles.length} onChange={toggleAll} />}</th>
                  <th className="px-4 py-3">File</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 whitespace-nowrap">Size</th>
                  <th className="px-4 py-3 whitespace-nowrap">Age</th>
                  <th className="px-4 py-3 whitespace-nowrap hidden xl:table-cell">Modified</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orphanedFiles.map((file, index) => (
                  <tr key={file.filename} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs font-semibold text-slate-400">{((currentPage - 1) * perPage) + index + 1}</td>
                    <td className="px-4 py-3">{canDelete && <input type="checkbox" checked={selected.includes(file.filename)} onChange={() => toggle(file.filename)} aria-label={`Select ${file.filename}`} />}</td>
                    <td className="px-4 py-3 min-w-0 max-w-[230px] xl:max-w-[320px]">
                      <button type="button" onClick={() => setPreview(file)} className="group flex w-full min-w-0 items-center gap-3 text-left" aria-label={`Preview ${file.filename}`}>
                        <img src={`/uploads/optimized/${file.filename}`} alt="" loading="lazy" decoding="async" className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-contain p-0.5 transition group-hover:border-orange-300" />
                        <span className="min-w-0 flex-1">
                          <p title={file.filename} className="truncate font-mono text-xs text-slate-700 group-hover:text-orange-600">{file.filename}</p>
                          <p title={file.path} className="mt-0.5 truncate text-[11px] text-slate-400">{file.path}</p>
                        </span>
                      </button>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap"><span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold capitalize text-amber-700">{file.status || 'orphaned'}</span></td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{file.formatted}</td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{file.age_days} day{file.age_days === 1 ? '' : 's'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap hidden xl:table-cell">{file.modified_at}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {canDelete && (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDeleteModal([file.filename], false)}
                            disabled={busy}
                            className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                          >
                            Move to trash
                          </button>
                          {canSkipTrash && (
                            <button
                              type="button"
                              onClick={() => openDeleteModal([file.filename], true)}
                              disabled={busy}
                              className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                            >
                              Skip trash
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!orphanedFiles.length && <tr><td colSpan="8" className="px-5 py-12 text-center text-sm text-emerald-600">No orphaned optimized images match the current filter.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col justify-between gap-3 border-t border-slate-100 px-5 py-4 text-sm sm:flex-row sm:items-center">
            <p className="text-xs text-slate-500">Showing {pagination.from || 0}–{pagination.to || 0} of {pagination.total ?? orphaned_count} orphaned files</p>
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" onClick={() => goToPage(currentPage - 1)} disabled={busy || currentPage <= 1} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
              {pageNumbers.map((page, index) => page === 'ellipsis'
                ? <span key={`ellipsis-${index}`} className="px-1 text-slate-400">…</span>
                : <button key={page} type="button" onClick={() => goToPage(page)} disabled={busy || page === currentPage} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${page === currentPage ? 'bg-orange-500 text-white' : 'border border-slate-200 text-slate-600 hover:bg-slate-50'} disabled:cursor-default`}>{page}</button>)}
              <button type="button" onClick={() => goToPage(currentPage + 1)} disabled={busy || currentPage >= lastPage} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
            </div>
          </div>
        </section>
      </div>

      {deleteDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-label="Delete orphaned images" onClick={() => !busy && setDeleteDialog(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4" onClick={event => event.stopPropagation()}>
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-orange-500">Choose Removal Method</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">
                Delete {deleteDialog.filenames.length} orphaned image{deleteDialog.filenames.length === 1 ? '' : 's'}?
              </h3>
              <p className="mt-1 text-xs text-slate-500">Referenced storefront variants remain protected and are never touched.</p>
            </div>

            <div className="space-y-2.5">
              <label className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition ${!deleteDialog.skipTrash ? 'border-amber-500 bg-amber-50/70' : 'border-slate-200 hover:bg-slate-50'}`}>
                <input
                  type="radio"
                  name="delete_mode"
                  checked={!deleteDialog.skipTrash}
                  onChange={() => setDeleteDialog(current => ({ ...current, skipTrash: false }))}
                  className="mt-0.5 text-amber-600 focus:ring-amber-500"
                />
                <div className="text-sm">
                  <span className="block font-semibold text-slate-900">Move to Recovery Trash ({trash_retention_days} days)</span>
                  <span className="block text-xs text-slate-600 mt-0.5">Safe option: files stay recoverable in private trash before permanent expiry.</span>
                </div>
              </label>

              {canSkipTrash && (
                <label className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer transition ${deleteDialog.skipTrash ? 'border-red-500 bg-red-50/70' : 'border-slate-200 hover:bg-slate-50'}`}>
                  <input
                    type="radio"
                    name="delete_mode"
                    checked={Boolean(deleteDialog.skipTrash)}
                    onChange={() => setDeleteDialog(current => ({ ...current, skipTrash: true }))}
                    className="mt-0.5 text-red-600 focus:ring-red-500"
                  />
                  <div className="text-sm">
                    <span className="block font-semibold text-red-900">Skip Recovery Trash (Delete permanently)</span>
                    <span className="block text-xs text-red-700 mt-0.5">Immediate disk recovery: unlinks file(s) permanently right away without recovery backup.</span>
                  </div>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteDialog(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => submitDelete(deleteDialog.filenames, deleteDialog.skipTrash)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${deleteDialog.skipTrash ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'}`}
              >
                {deleteDialog.skipTrash ? 'Delete permanently (Skip trash)' : 'Move to recovery trash'}
              </button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setPreview(null)}>
          <div className="relative max-h-[90vh] w-full max-w-4xl rounded-2xl bg-white p-3 shadow-2xl" onClick={event => event.stopPropagation()}>
            <button type="button" onClick={() => setPreview(null)} className="absolute right-3 top-3 z-10 rounded-full bg-slate-900/80 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-900" aria-label="Close image preview">Close</button>
            <img src={`/uploads/optimized/${preview.filename}`} alt={preview.filename} className="max-h-[78vh] w-full rounded-xl object-contain" />
            <p className="px-2 pb-1 pt-3 text-center font-mono text-xs text-slate-500">{preview.filename}</p>
          </div>
        </div>
      )}
    </AdminLayout>
  );
}

function getPageNumbers(current, last) {
  if (last <= 7) return Array.from({ length: last }, (_, index) => index + 1);

  const pages = new Set([1, last, current - 1, current, current + 1]);
  const ordered = [...pages].filter(page => page > 0 && page <= last).sort((a, b) => a - b);
  const result = [];

  ordered.forEach((page, index) => {
    if (index > 0 && page - ordered[index - 1] > 1) result.push('ellipsis');
    result.push(page);
  });

  return result;
}

function Stat({ label, value }) {
  return <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"><p className="text-xs uppercase tracking-wide text-slate-400">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{value}</p></div>;
}
