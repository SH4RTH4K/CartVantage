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
  filters = {},
  capabilities = { can_delete: true, can_execute: true, can_view_trash: true },
}) {
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [searchText, setSearchText] = useState(filters.q || '');
  const [minKb, setMinKb] = useState(String(filters.min_kb || ''));
  const [minAgeDays, setMinAgeDays] = useState(String(filters.min_age_days || ''));

  const orphanedFiles = files.filter(file => (file.status || 'orphaned') === 'orphaned');
  const currentPage = pagination.current_page || 1;
  const lastPage = pagination.last_page || 1;
  const perPage = pagination.per_page || 50;
  const pageNumbers = getPageNumbers(currentPage, lastPage);

  const canDelete = capabilities?.can_delete ?? true;
  const canExecute = capabilities?.can_execute ?? true;
  const canViewTrash = capabilities?.can_view_trash ?? true;

  const toggle = filename => setSelected(current => current.includes(filename)
    ? current.filter(item => item !== filename)
    : [...current, filename]);

  const toggleAll = event => setSelected(event.target.checked ? orphanedFiles.map(file => file.filename) : []);

  const deleteFiles = filenames => {
    if (!canDelete) return;
    setBusy(true);
    router.post('/admin/system/optimized-images/delete', { filenames }, {
      preserveScroll: true,
      onFinish: () => setBusy(false),
      onSuccess: () => setSelected([]),
    });
  };

  const deleteSelected = () => {
    if (!canDelete || !selected.length || !window.confirm(`Move ${selected.length} orphaned optimized image(s) to recovery trash? They can be recovered for ${trash_retention_days} days before permanent removal.`)) return;
    deleteFiles(selected);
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
            <label className="text-xs font-semibold text-slate-500 sr-only" htmlFor="optimized-images-limit">Show per page</label>
            <select id="optimized-images-limit" value={perPage} onChange={event => goToPage(1, Number(event.target.value))} disabled={busy} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">
              {[25, 50, 100, 250, 500].map(limit => <option key={limit} value={limit}>{limit} per page</option>)}
            </select>
            <button type="button" onClick={() => goToPage(currentPage)} disabled={busy} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">Rescan</button>
          </div>
        </div>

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
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-bold text-slate-900">Orphaned files</h3>
              <p className="mt-1 text-xs text-slate-500">Only orphaned files are shown and eligible for deletion. Current referenced variants stay protected. Directory: <code>{directory}</code>.</p>
            </div>
            {canDelete && (
              <button type="button" onClick={deleteSelected} disabled={!selected.length || busy} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40">Move to recovery trash ({selected.length})</button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-14 px-5 py-3">SL</th>
                  <th className="w-10 px-5 py-3">{canDelete && <input type="checkbox" aria-label="Select all orphaned files" checked={orphanedFiles.length > 0 && selected.length === orphanedFiles.length} onChange={toggleAll} />}</th>
                  <th className="px-5 py-3">File</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Size</th>
                  <th className="px-5 py-3">Age</th>
                  <th className="px-5 py-3">Modified</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orphanedFiles.map((file, index) => (
                  <tr key={file.filename} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 text-xs font-semibold text-slate-400">{((currentPage - 1) * perPage) + index + 1}</td>
                    <td className="px-5 py-3">{canDelete && <input type="checkbox" checked={selected.includes(file.filename)} onChange={() => toggle(file.filename)} aria-label={`Select ${file.filename}`} />}</td>
                    <td className="px-5 py-3">
                      <button type="button" onClick={() => setPreview(file)} className="group flex items-center gap-3 text-left" aria-label={`Preview ${file.filename}`}>
                        <img src={`/uploads/optimized/${file.filename}`} alt="" loading="lazy" decoding="async" className="h-12 w-12 rounded-lg border border-slate-200 bg-slate-50 object-contain p-0.5 transition group-hover:border-orange-300" />
                        <span><p className="font-mono text-xs text-slate-700 group-hover:text-orange-600">{file.filename}</p><p className="mt-1 text-[11px] text-slate-400">{file.path}</p></span>
                      </button>
                    </td>
                    <td className="px-5 py-3"><span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold capitalize text-amber-700">{file.status || 'orphaned'}</span></td>
                    <td className="px-5 py-3 text-slate-600">{file.formatted}</td>
                    <td className="px-5 py-3 text-slate-600">{file.age_days} day{file.age_days === 1 ? '' : 's'}</td>
                    <td className="px-5 py-3 text-xs text-slate-500">{file.modified_at}</td>
                    <td className="px-5 py-3 text-right">{canDelete && <button type="button" onClick={() => { if (window.confirm(`Move this orphaned optimized image to recovery trash? It can be recovered for ${trash_retention_days} days before permanent removal.`)) deleteFiles([file.filename]); }} disabled={busy} className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50">Move to trash</button>}</td>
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
