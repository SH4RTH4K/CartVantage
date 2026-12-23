import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';

const checks = [
  ['database', 'Database', 'Connection to the configured database'],
  ['storage', 'Storage', 'Runtime directories and log access'],
  ['php', 'PHP runtime', 'Required PHP version'],
  ['laravel', 'Laravel', 'Framework version'],
  ['disk', 'Project storage', 'Files and folders inside this Laravel project'],
  ['environment', 'Environment', 'Production-safe debug configuration'],
];

const buttonClass = 'inline-flex items-center justify-center rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50';

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let amount = bytes;
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024;
    index += 1;
  }
  return `${amount.toFixed(index ? 1 : 0)} ${units[index]}`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function StatusIcon({ ok }) {
  return ok ? (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">✓</span>
  ) : (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600">!</span>
  );
}

function ActionButton({ children, onClick, tone = 'slate', disabled = false, type = 'button' }) {
  const tones = {
    slate: 'bg-slate-900 text-white hover:bg-slate-700',
    blue: 'bg-blue-600 text-white hover:bg-blue-700',
    emerald: 'bg-emerald-600 text-white hover:bg-emerald-700',
    amber: 'bg-amber-100 text-amber-800 hover:bg-amber-200',
    red: 'bg-red-50 text-red-700 hover:bg-red-100',
  };
  return <button type={type} className={`${buttonClass} ${tones[tone]}`} onClick={onClick} disabled={disabled}>{children}</button>;
}

export default function SystemHealth({
  health = {},
  migrations = {},
  databaseCache = {},
  fileCache = {},
  databaseStorage = {},
  logStats = {},
  strayArtifacts = {},
  quotaSettings = {},
  backups = [],
  unregisteredBackups = [],
  backupRetentionDays = 14,
  backupScheduleEnabled = true,
  capabilities = {},
}) {
  const [busy, setBusy] = useState(false);
  const [backupQuery, setBackupQuery] = useState('');
  const [backupStatus, setBackupStatus] = useState('all');
  const [diskQuotaMb, setDiskQuotaMb] = useState(String(quotaSettings.disk_quota_mb ?? ''));
  const [dbQuotaMb, setDbQuotaMb] = useState(String(quotaSettings.db_quota_mb ?? ''));

  const databaseFile = useRef(null);
  const mediaFile = useRef(null);
  const fullFile = useRef(null);
  const workerBusy = useRef(false);

  const canExecute = capabilities?.can_execute ?? true;
  const canAddBackup = capabilities?.can_add_backup ?? true;
  const canViewBackups = capabilities?.can_view_backups ?? true;
  const canDeleteBackup = capabilities?.can_delete_backup ?? true;
  const canRestoreBackup = capabilities?.can_restore_backup ?? true;
  const canViewOptimized = capabilities?.can_view_optimized ?? true;
  const canViewTrash = capabilities?.can_view_trash ?? true;
  const canViewGit = capabilities?.can_view_git ?? false;
  const canViewDropshippingStorage = capabilities?.can_view_dropshipping_storage ?? false;

  const hasPendingBackup = backups.some(backup => ['queued', 'creating'].includes(backup.status));

  useEffect(() => {
    setDiskQuotaMb(String(quotaSettings.disk_quota_mb ?? ''));
    setDbQuotaMb(String(quotaSettings.db_quota_mb ?? ''));
  }, [quotaSettings.disk_quota_mb, quotaSettings.db_quota_mb]);

  useEffect(() => {
    if (!hasPendingBackup || !canAddBackup) return undefined;
    const processQueuedBackup = async () => {
      if (workerBusy.current) return;
      workerBusy.current = true;
      try {
        await fetch('/admin/system-health/backups/process-next', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.content || '',
          },
        });
      } catch (error) {
        // Retry on the next poll after a transient request failure.
      } finally {
        workerBusy.current = false;
        router.reload({ only: ['backups'], preserveScroll: true });
      }
    };
    processQueuedBackup();
    const interval = window.setInterval(processQueuedBackup, 5000);
    return () => window.clearInterval(interval);
  }, [hasPendingBackup, canAddBackup]);

  const post = (path, data = {}) => {
    setBusy(true);
    router.post(path, data, { preserveScroll: true, onFinish: () => setBusy(false) });
  };

  const confirmPost = (message, path, data = {}) => {
    const execute = () => post(path, data);
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(message, execute);
      return;
    }
    if (typeof window === 'undefined' || window.confirm(message)) {
      execute();
    }
  };

  const restore = (event, field, inputRef, path, message) => {
    event.preventDefault();
    if (!canRestoreBackup) return;
    const file = inputRef.current?.files?.[0];
    if (!file) return;

    const execute = () => {
      const form = new FormData();
      form.append(field, file);
      setBusy(true);
      router.post(path, form, {
        forceFormData: true,
        preserveScroll: true,
        onFinish: () => {
          setBusy(false);
          if (inputRef.current) inputRef.current.value = '';
        },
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

  const saveQuotaLimits = (event) => {
    event.preventDefault();
    if (!canExecute) return;
    post('/admin/system-health/quota-settings', {
      disk_quota_mb: diskQuotaMb.trim() === '' ? null : Number(diskQuotaMb),
      db_quota_mb: dbQuotaMb.trim() === '' ? null : Number(dbQuotaMb),
    });
  };

  const filteredBackups = backups.filter((backup) => {
    const q = backupQuery.trim().toLowerCase();
    const matchesQ = !q || `${backup.filename || ''} ${backup.created_by || ''} ${backup.error || ''}`.toLowerCase().includes(q);
    const matchesStatus = backupStatus === 'all' || backup.status === backupStatus;
    return matchesQ && matchesStatus;
  });

  const responsiveArtifact = strayArtifacts?.responsive_check || {};
  const dbTables = databaseStorage?.tables || [];

  return (
    <AdminLayout title="System Health">
      <Head title="System Health" />

      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-500">Operations</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">System health &amp; backups</h2>
            <p className="mt-1 text-sm text-slate-500">Live quota, cache, database footprint, and recovery tools for this store.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canViewOptimized && (
              <Link href="/admin/system/optimized-images" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Optimized Images
              </Link>
            )}
            {canViewTrash && (
              <Link href="/admin/system/recovery-trash" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Recovery Trash
              </Link>
            )}
            {canViewDropshippingStorage && (
              <Link href="/admin/dropshipping/storage" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Dropshipping Storage
              </Link>
            )}
            {canViewGit && (
              <Link href="/admin/system/git-repository" className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                Git Repository
              </Link>
            )}
            <span className="text-xs text-slate-400">Retention: {backupRetentionDays} days</span>
          </div>
        </div>

        {(health?.disk?.low_space_warning || health?.disk?.quota_exceeded) && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>
              <strong>Low free disk space:</strong> {health.disk.free_formatted || '0 B'} available (recommended minimum {health.disk.minimum_free_formatted}).
              {health.disk.quota_limit_formatted ? ` Quota used: ${health.disk.account_used_formatted} / ${health.disk.quota_limit_formatted} (${health.disk.quota_percent}%).` : ''}
              {' '}Clear expired cache, untracked backups, or orphaned images before creating new archives.
            </span>
            {canViewOptimized && (
              <Link href="/admin/system/optimized-images" className="shrink-0 font-semibold underline">Manage Optimized Images →</Link>
            )}
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {checks.map(([key, label, description]) => {
            const item = health[key] || { ok: false, message: 'Unavailable' };
            return (
              <div key={key} className="flex items-start gap-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
                <StatusIcon ok={item.ok} />
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-slate-900">{label}</h3>
                  <p className="mt-1 break-words text-sm text-slate-500">{item.message}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{description}</p>
                  {key === 'disk' && Number(item.quota_limit_bytes || 0) > 0 && (
                    <div className="mt-2">
                      <div className="flex justify-between text-[11px] font-semibold text-slate-600 mb-1">
                        <span>Account quota ({item.quota_percent}%)</span>
                        <span>{item.account_used_formatted} / {item.quota_limit_formatted}</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${item.quota_percent >= 95 ? 'bg-red-500' : item.quota_percent >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.min(100, Number(item.quota_percent || 0))}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {key === 'disk' && item.breakdown?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      {item.breakdown.map(folder => <span key={folder.path}>{folder.label}: {folder.formatted} ({Number(folder.files || 0).toLocaleString()} files)</span>)}
                    </div>
                  )}
                  {key === 'disk' && (canViewOptimized || canViewTrash) && (
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] font-semibold text-orange-600">
                      {canViewOptimized && <Link href="/admin/system/optimized-images" className="hover:underline">Optimized Cache Cleanup</Link>}
                      {canViewTrash && <Link href="/admin/system/recovery-trash" className="hover:underline">Recovery Trash</Link>}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </section>

        {/* Cache Governance: File Cache + Database Cache side by side */}
        <section className="grid gap-5 xl:grid-cols-2">
          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-slate-900">Filesystem cache management</h3>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${fileCache.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      {fileCache.active ? 'Active page store' : 'Standby store'}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    Inspect and prune expired HTML page-cache entries in <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{fileCache.path || 'storage/framework/cache/data'}</code>.
                  </p>
                </div>
                {canExecute && fileCache.available && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <ActionButton
                      tone="amber"
                      disabled={busy || Number(fileCache.expired_files || 0) === 0}
                      onClick={() => confirmPost('Remove all expired file-cache entries while keeping active pages cached?', '/admin/system-health/file-cache/prune-expired')}
                    >
                      Prune expired
                    </ActionButton>
                    <ActionButton
                      tone="red"
                      disabled={busy || Number(fileCache.total_files || 0) === 0}
                      onClick={() => confirmPost('Delete all file-cache entries under storage/framework/cache/data? Pages will rebuild on demand.', '/admin/system-health/file-cache/clear')}
                    >
                      Clear file cache
                    </ActionButton>
                  </div>
                )}
              </div>

              {fileCache.available ? (
                <div className="mt-4 grid gap-3 grid-cols-2 sm:grid-cols-4">
                  {[
                    ['Cache size', fileCache.size_formatted || '0 B'],
                    ['Total files', Number(fileCache.total_files || 0).toLocaleString()],
                    ['Expired files', Number(fileCache.expired_files || 0).toLocaleString()],
                    ['Active files', Number(fileCache.active_files || 0).toLocaleString()],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
                      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-500">{fileCache.message || 'No file cache entries present.'}</div>
              )}
            </div>
            {fileCache.available && (
              <div className={`mt-4 rounded-xl p-3 text-xs ${Number(fileCache.expired_files || 0) > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                {fileCache.message} Expired files are pruned daily at 03:20 (<code>storefront:prune-file-cache</code>).
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-slate-900">Database cache management</h3>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${databaseCache.active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      {databaseCache.active ? 'Active store' : 'Inactive store'}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    Monitor and remove temporary rows from <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{databaseCache.table || 'cache'}</code>. Orders, products, customers, sessions and queue jobs are not stored here.
                  </p>
                </div>
                {canExecute && databaseCache.available && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <ActionButton
                      tone="amber"
                      disabled={busy || Number(databaseCache.expired_rows || 0) === 0}
                      onClick={() => confirmPost('Remove all expired database cache rows? Store data, sessions and queue jobs will not be affected.', '/admin/system-health/cache/prune-expired')}
                    >
                      Remove expired
                    </ActionButton>
                    <ActionButton
                      tone="red"
                      disabled={busy || Number(databaseCache.total_rows || 0) === 0}
                      onClick={() => confirmPost('Empty the temporary database cache table and release its allocated space? The first storefront requests may be slower while cache rebuilds.', '/admin/system-health/cache/clear')}
                    >
                      Empty cache table
                    </ActionButton>
                  </div>
                )}
              </div>

              {databaseCache.available ? (
                <div className="mt-4 grid gap-3 grid-cols-2 sm:grid-cols-4">
                  {[
                    ['Allocated size', databaseCache.allocated_formatted || formatBytes(databaseCache.allocated_bytes)],
                    ['Total rows', Number(databaseCache.total_rows || 0).toLocaleString()],
                    ['Expired rows', Number(databaseCache.expired_rows || 0).toLocaleString()],
                    ['Active rows', Number(databaseCache.active_rows || 0).toLocaleString()],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl bg-slate-50 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
                      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{databaseCache.message || 'Database cache information is unavailable.'}</div>
              )}
            </div>
            {databaseCache.available && (
              <div className={`mt-4 rounded-xl p-3 text-xs ${Number(databaseCache.expired_rows || 0) > 0 ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                {databaseCache.message} Expired rows are also removed automatically every day at 03:15.
              </div>
            )}
          </div>
        </section>

        {/* Quota Thresholds, Application Logs & Leftover Artifacts */}
        <section className="grid gap-5 lg:grid-cols-3">
          <form onSubmit={saveQuotaLimits} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm space-y-3">
            <div>
              <h3 className="font-bold text-slate-900">Hosting quota thresholds</h3>
              <p className="mt-1 text-xs text-slate-500">Set your cPanel account &amp; MySQL quota ceilings (MB) so alerts fire accurately instead of showing host OS space.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-600">
                Disk Quota (MB)
                <input
                  type="number"
                  min="0"
                  disabled={!canExecute || busy}
                  value={diskQuotaMb}
                  onChange={e => setDiskQuotaMb(e.target.value)}
                  placeholder="e.g. 2048"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 disabled:bg-slate-50"
                />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                DB Quota (MB)
                <input
                  type="number"
                  min="0"
                  disabled={!canExecute || busy}
                  value={dbQuotaMb}
                  onChange={e => setDbQuotaMb(e.target.value)}
                  placeholder="e.g. 64"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 disabled:bg-slate-50"
                />
              </label>
            </div>
            {canExecute && (
              <ActionButton type="submit" disabled={busy}>Save thresholds</ActionButton>
            )}
          </form>

          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900">Application logs</h3>
                  <p className="mt-1 text-xs text-slate-500">Channel: <code>{logStats.channel || 'stack'}</code> · {logStats.file_count || 0} file(s)</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">{logStats.total_formatted || '0 B'}</span>
              </div>
              {logStats.files?.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-slate-500">
                  {logStats.files.slice(0, 3).map(file => (
                    <li key={file.name} className="flex justify-between gap-2">
                      <span className="truncate font-mono">{file.name}</span>
                      <span className="shrink-0 font-semibold text-slate-700">{file.formatted}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {canExecute && (
              <div>
                <ActionButton
                  tone="amber"
                  disabled={busy || Number(logStats.total_bytes || 0) === 0}
                  onClick={() => confirmPost('Truncate active .log files in storage/logs? Log files stay writable.', '/admin/system-health/logs/truncate')}
                >
                  Truncate logs
                </ActionButton>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900">Docroot debug artifacts</h3>
                  <p className="mt-1 text-xs text-slate-500">Detects leftover screenshot folders such as <code>.responsive-check/</code>.</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${responsiveArtifact.exists ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>
                  {responsiveArtifact.exists ? responsiveArtifact.formatted : 'Clean'}
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                {responsiveArtifact.exists
                  ? `${Number(responsiveArtifact.files || 0).toLocaleString()} leftover file(s) in .responsive-check/ can be removed safely.`
                  : 'No leftover debug screenshot directories detected.'}
              </p>
            </div>
            {canExecute && responsiveArtifact.exists && (
              <div>
                <ActionButton
                  tone="red"
                  disabled={busy}
                  onClick={() => confirmPost('Permanently delete the leftover .responsive-check folder?', '/admin/system-health/artifacts/clean')}
                >
                  Delete .responsive-check
                </ActionButton>
              </div>
            )}
          </div>
        </section>

        {/* Database Table Size Breakdown */}
        {databaseStorage?.available && (
          <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="font-bold text-slate-900">Database table footprint</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Database: <code>{databaseStorage.database_name || 'default'}</code> ({databaseStorage.driver}) · Total allocated: <strong>{databaseStorage.total_formatted}</strong>
                  {databaseStorage.quota_limit_formatted ? ` / ${databaseStorage.quota_limit_formatted} (${databaseStorage.quota_percent}%)` : ''}
                </p>
              </div>
              {databaseStorage.quota_exceeded && (
                <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">Database quota exceeded</span>
              )}
            </div>

            {dbTables.length > 0 && (
              <>
                <div className="lg:hidden divide-y divide-slate-100 rounded-xl border border-slate-100">
                  {dbTables.map(table => (
                    <div key={`mdb-${table.name}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                      <span className="font-mono text-slate-700 break-all">{table.name}</span>
                      <span className="shrink-0 text-slate-500">{Number(table.rows || 0).toLocaleString()} rows · <strong className="text-slate-800">{table.formatted}</strong></span>
                    </div>
                  ))}
                </div>
                <div className="hidden lg:block overflow-x-auto rounded-xl border border-slate-100">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase tracking-wide text-slate-500">
                      <tr><th className="px-4 py-2.5">Table</th><th className="px-4 py-2.5 text-right">Rows</th><th className="px-4 py-2.5 text-right">Data + Index</th><th className="px-4 py-2.5 text-right">Total</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dbTables.map(table => (
                        <tr key={table.name}>
                          <td className="px-4 py-2 font-mono text-slate-700">{table.name}</td>
                          <td className="px-4 py-2 text-right text-slate-500">{Number(table.rows || 0).toLocaleString()}</td>
                          <td className="px-4 py-2 text-right text-slate-500">{table.data_bytes + table.index_bytes > 0 ? formatBytes(table.data_bytes + table.index_bytes) : '—'}</td>
                          <td className="px-4 py-2 text-right font-semibold text-slate-800">{table.formatted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-bold text-slate-900">Database migrations</h3>
              <p className={`mt-1 text-sm ${migrations.ok ? 'text-emerald-600' : 'text-amber-600'}`}>{migrations.message || 'Unable to check migrations.'}</p>
            </div>
            {canExecute && !migrations.ok && (
              <ActionButton tone="amber" disabled={busy} onClick={() => confirmPost('Run all pending database migrations now?', '/admin/system-health/migrations/run')}>
                Run pending migrations
              </ActionButton>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
            <span className="rounded-full bg-slate-100 px-3 py-1">Applied: {migrations.ran ?? 0}</span>
            <span className="rounded-full bg-slate-100 px-3 py-1">Total: {migrations.total ?? 0}</span>
            {(migrations.pending || []).length > 0 && <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-700">Pending: {migrations.pending.length}</span>}
          </div>
          {(migrations.pending || []).length > 0 && (
            <div className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{migrations.pending.join(', ')}</div>
          )}
        </section>

        <div className="grid gap-5 xl:grid-cols-[1.25fr_.75fr]">
          <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900">Create backups</h3>
                <p className="mt-1 text-sm text-slate-500">Backups are stored privately outside the public web root. Rebuildable cache, session, and queue tables are excluded to keep the archive small.</p>
              </div>
              {canAddBackup && (
                <div className="flex flex-wrap sm:flex-nowrap gap-2 shrink-0">
                  <ActionButton disabled={busy} onClick={() => post('/admin/system-health/backup')}>Database</ActionButton>
                  <ActionButton tone="blue" disabled={busy} onClick={() => post('/admin/system-health/media-backup')}>Media</ActionButton>
                  <ActionButton tone="emerald" disabled={busy} onClick={() => post('/admin/system-health/full-backup')}>Full</ActionButton>
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-slate-400">Database is the lightweight recovery copy. Full combines the database with uploaded media and can be larger. Backups run in the background, so this page will not time out.</p>

            {canRestoreBackup ? (
              <div className="mt-5 space-y-4 border-t border-slate-100 pt-5">
                <RestoreForm label="Restore database" accept=".sql.gz,application/gzip" inputRef={databaseFile} field="backup" busy={busy} onSubmit={(event) => restore(event, 'backup', databaseFile, '/admin/system-health/restore', 'This replaces the current database. Continue?')} />
                <RestoreForm label="Restore media" accept=".tar.gz,application/gzip" inputRef={mediaFile} field="media_backup" busy={busy} onSubmit={(event) => restore(event, 'media_backup', mediaFile, '/admin/system-health/media-restore', 'This overwrites matching uploaded media files. Continue?')} />
                <RestoreForm label="Restore full backup" accept=".tar.gz,application/gzip" inputRef={fullFile} field="full_backup" busy={busy} onSubmit={(event) => restore(event, 'full_backup', fullFile, '/admin/system-health/full-restore', 'This replaces the database and uploaded media. Continue?')} />
              </div>
            ) : (
              <p className="mt-4 text-xs font-semibold text-slate-400 border-t border-slate-100 pt-4">Backup restore requires Backup Execute permission.</p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h3 className="font-bold text-slate-900">Maintenance</h3>
            <p className="mt-1 text-sm text-slate-500">Use after code, design, or configuration changes.</p>
            {canExecute ? (
              <ActionButton tone="amber" disabled={busy} onClick={() => confirmPost('Clear application caches and rebuild compiled views?', '/admin/system-health/clear-cache')}>
                Clear &amp; rebuild caches
              </ActionButton>
            ) : (
              <p className="mt-2 text-xs font-semibold text-slate-400">Read-only access: cache clear &amp; maintenance actions disabled.</p>
            )}
            <div className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>
                  <strong>Automatic daily backup (02:00):</strong>{' '}
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${backupScheduleEnabled ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'}`}>
                    {backupScheduleEnabled ? 'Enabled' : 'Paused'}
                  </span>
                </p>
                {canExecute && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => confirmPost(
                      backupScheduleEnabled
                        ? 'Pause automatic daily 02:00 database backups to conserve disk quota?'
                        : 'Enable automatic daily 02:00 database backups?',
                      '/admin/system-health/backup-schedule',
                      { enabled: !backupScheduleEnabled }
                    )}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    {backupScheduleEnabled ? 'Pause daily backups' : 'Enable daily backups'}
                  </button>
                )}
              </div>
              <p className="mt-1"><strong>Scheduler:</strong> run <code className="rounded bg-white px-1.5 py-0.5 text-xs">php artisan schedule:run</code> every minute.</p>
              <p className="mt-1"><strong>Backup worker:</strong> this page automatically processes queued backups while it is open. A server queue worker is still recommended for unattended backups.</p>
              <p className="mt-3 text-xs text-slate-500">Git source deployments skip backups by default. Database and full restores create a safety backup first.</p>
            </div>
          </section>
        </div>

        {/* Unregistered / Interrupted Backup Files on Disk */}
        {unregisteredBackups.length > 0 && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="font-bold text-amber-950">Unregistered / interrupted backup files on disk</h3>
                <p className="text-xs text-amber-800 mt-0.5">
                  Found {unregisteredBackups.length} archive or interrupted <code>.tar</code> staging file(s) in <code>storage/app/private/backups</code> not tracked in Backup History.
                </p>
              </div>
              {canDeleteBackup && (
                <ActionButton
                  tone="red"
                  disabled={busy}
                  onClick={() => confirmPost('Delete all unregistered archives and stale interrupted .tar files older than 2 hours from storage/app/private/backups?', '/admin/system-health/backups/unregistered/purge')}
                >
                  Purge all unregistered
                </ActionButton>
              )}
            </div>
            <div className="divide-y divide-amber-200/70 rounded-xl border border-amber-200 bg-white">
              {unregisteredBackups.map(file => (
                <div key={file.filename} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-slate-800 break-all">{file.filename}</span>
                      {file.is_incomplete_tar && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">Interrupted .tar</span>}
                    </div>
                    <p className="text-slate-500 mt-0.5">{formatBytes(file.size_bytes)} · Modified {file.modified_at} ({file.age_hours}h ago)</p>
                  </div>
                  {canDeleteBackup && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => confirmPost(`Delete unregistered file ${file.filename}?`, '/admin/system-health/backups/unregistered/delete', { filename: file.filename })}
                      className="self-start sm:self-center rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 shrink-0"
                    >
                      Delete file
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center">
            <h3 className="font-bold text-slate-900">Backup history</h3>
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                aria-label="Filter backup history"
                value={backupQuery}
                onChange={e => setBackupQuery(e.target.value)}
                placeholder="Search filename..."
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-300"
              />
              <select
                aria-label="Filter backup status"
                value={backupStatus}
                onChange={e => setBackupStatus(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-300"
              >
                <option value="all">All statuses</option>
                <option value="completed">Completed</option>
                <option value="queued">Queued</option>
                <option value="creating">Creating</option>
                <option value="failed">Failed</option>
              </select>
            </div>
          </div>

          {/* Mobile & tablet cards (<1024px) */}
          <div className="lg:hidden divide-y divide-slate-100">
            {filteredBackups.map((backup) => (
              <div key={`mb-${backup.id}`} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm text-slate-800 break-all">{backup.filename}</p>
                    <p className="text-xs text-slate-400">By {backup.created_by || 'scheduler'} · {formatDate(backup.created_at)}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${backup.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : backup.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{backup.status}</span>
                </div>
                {backup.error && <p className="text-xs text-red-600 break-words">{backup.error}</p>}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs font-semibold text-slate-600">{formatBytes(backup.size_bytes)}</span>
                  <div className="flex gap-2">
                    {canViewBackups && backup.status === 'completed' && (
                      <a className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100" href={`/admin/system-health/backups/${backup.id}/download`}>Download</a>
                    )}
                    {canDeleteBackup && (
                      <button type="button" className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100" onClick={() => confirmPost('Permanently delete this backup file?', `/admin/system-health/backups/${backup.id}/delete`)}>Delete</button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {filteredBackups.length === 0 && <div className="px-5 py-8 text-center text-sm text-slate-400">No backups exist yet.</div>}
          </div>

          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Backup</th><th className="px-5 py-3 whitespace-nowrap">Size</th><th className="px-5 py-3 whitespace-nowrap">Status</th><th className="px-5 py-3 whitespace-nowrap">Created</th><th className="px-5 py-3 text-right whitespace-nowrap">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBackups.map((backup) => (
                  <tr key={backup.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 min-w-0 max-w-[340px]"><p className="font-semibold text-slate-800 break-all">{backup.filename}</p><p className="text-xs text-slate-400">By {backup.created_by || 'scheduler'}</p>{backup.error && <p className="mt-1 max-w-md text-xs text-red-600">{backup.error}</p>}</td>
                    <td className="px-5 py-3 text-slate-600 whitespace-nowrap">{formatBytes(backup.size_bytes)}</td>
                    <td className="px-5 py-3 whitespace-nowrap"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${backup.status === 'completed' ? 'bg-emerald-100 text-emerald-700' : backup.status === 'failed' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{backup.status}</span></td>
                    <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">{formatDate(backup.created_at)}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap"><div className="flex justify-end gap-2">{canViewBackups && backup.status === 'completed' && <a className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100" href={`/admin/system-health/backups/${backup.id}/download`}>Download</a>}{canDeleteBackup && <button type="button" className="rounded-lg bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100" onClick={() => confirmPost('Permanently delete this backup file?', `/admin/system-health/backups/${backup.id}/delete`)}>Delete</button>}</div></td>
                  </tr>
                ))}
                {filteredBackups.length === 0 && <tr><td colSpan="5" className="px-5 py-10 text-center text-sm text-slate-400">No backups exist yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}

function RestoreForm({ label, accept, inputRef, field, busy, onSubmit }) {
  return <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-semibold text-slate-800">{label}</p><p className="text-xs text-slate-400">Generated {field === 'backup' ? '.sql.gz' : '.tar.gz'} files only.</p></div><div className="flex flex-wrap gap-2"><input ref={inputRef} type="file" name={field} accept={accept} required className="max-w-full text-xs text-slate-500 file:mr-2 file:rounded-lg file:border-0 file:bg-slate-100 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700" /><button type="submit" disabled={busy} className={`${buttonClass} bg-amber-100 text-amber-800 hover:bg-amber-200`}>Restore</button></div></form>;
}
