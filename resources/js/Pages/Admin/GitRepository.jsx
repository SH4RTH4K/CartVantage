import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import { useState } from 'react';

const buttonClass = 'inline-flex items-center justify-center rounded-xl px-3.5 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';

function shortCommit(value) {
  return value ? String(value).slice(0, 12) : '—';
}

function dateValue(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function StatusPill({ value }) {
  const styles = {
    'Up to date': 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    'Update Available': 'bg-blue-50 text-blue-700 ring-blue-200',
    'Local Changes Detected': 'bg-amber-50 text-amber-800 ring-amber-200',
    'Diverged Branch': 'bg-rose-50 text-rose-700 ring-rose-200',
    'Branch Not Found': 'bg-rose-50 text-rose-700 ring-rose-200',
    Disabled: 'bg-slate-100 text-slate-600 ring-slate-200',
    Completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  };
  return <span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold ring-1 ${styles[value] || styles.Disabled}`}>{value || 'Unknown'}</span>;
}

function ActionButton({ children, tone = 'dark', ...props }) {
  const tones = {
    dark: 'bg-slate-900 text-white hover:bg-slate-700',
    orange: 'bg-orange-500 text-white hover:bg-orange-600',
    blue: 'bg-blue-600 text-white hover:bg-blue-700',
    light: 'bg-slate-100 text-slate-700 hover:bg-slate-200',
    danger: 'bg-rose-50 text-rose-700 hover:bg-rose-100',
  };
  return <button type="button" className={`${buttonClass} ${tones[tone]}`} {...props}>{children}</button>;
}

function ErrorText({ children }) {
  return children ? <p className="mt-1 text-xs font-medium text-rose-600">{children}</p> : null;
}

export default function GitRepository({
  settings = {},
  status = null,
  error = null,
  history = [],
  gitStorage = {},
  capabilities = {},
}) {
  const { props } = usePage();
  const [busy, setBusy] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');

  const canEdit = capabilities?.can_edit ?? true;
  const canExecute = capabilities?.can_execute ?? true;
  const canViewSystemHealth = capabilities?.can_view_system_health ?? true;

  const form = useForm({
    enabled: Boolean(settings.enabled),
    repository_type: settings.repository_type || 'public',
    repository_url: settings.repository_url || 'https://github.com/SH4RTH4K/CartVantage.git',
    branch: settings.branch || 'main',
    remote_name: settings.remote_name || 'origin',
    authentication: settings.authentication || 'none',
    secret: '',
    run_migrations: settings.run_migrations !== false,
    clear_cache: settings.clear_cache !== false,
    health_check: settings.health_check !== false,
  });

  const confirmAndRun = (method, path, data = {}, message = null) => {
    if (!canExecute) return;
    const execute = () => {
      setBusy(true);
      router[method](path, data, { preserveScroll: true, onFinish: () => setBusy(false) });
    };
    if (!message) {
      execute();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(message, execute);
      return;
    }
    if (typeof window === 'undefined' || window.confirm(message)) {
      execute();
    }
  };

  const submitSettings = (event) => {
    event.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    form.post('/admin/system/git-repository', { preserveScroll: true, onFinish: () => setBusy(false) });
  };

  const privateRepository = form.data.repository_type === 'private';
  const currentStatus = status?.status || (settings.enabled ? 'Not checked' : 'Disabled');
  const recoveryBranches = gitStorage?.recovery_branches || [];
  const canPullLatest = canExecute && settings.enabled && currentStatus === 'Update Available';
  const flashStatus = props.flash?.status;
  const flashError = props.flash?.error;
  const filteredHistory = historyQuery.trim()
    ? history.filter(item => `${item.commit_subject || ''} ${item.deployed_commit || ''} ${item.target_commit || ''} ${item.status || ''}`.toLowerCase().includes(historyQuery.trim().toLowerCase()))
    : history;

  return (
    <AdminLayout title="Git Repository">
      <Head title="Git Repository" />

      <div className="mx-auto max-w-7xl space-y-5">
        <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-orange-900 p-6 text-white shadow-xl shadow-slate-200 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-[0.24em] text-orange-300">System / Deployment</p>
              <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Git Repository</h1>
              <p className="mt-3 text-sm leading-6 text-slate-300">Connect this cPanel installation to GitHub, review incoming commits, and deploy source updates cleanly without creating disk-consuming backups.</p>
              <span className="mt-3 inline-flex items-center rounded-full border border-emerald-400/30 bg-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-100">
                Source-only deploy (no pre-deploy backup created)
              </span>
            </div>
            <div className="flex flex-wrap gap-3">
              {gitStorage?.exists && (
                <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-300">.git footprint</p>
                  <p className="mt-1 text-lg font-bold">{gitStorage.formatted || '0 B'}</p>
                  <p className="text-[11px] text-slate-300">Pack: {gitStorage.pack_formatted || '0 B'}</p>
                </div>
              )}
              <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-300">Current state</p>
                <div className="mt-2"><StatusPill value={currentStatus} /></div>
              </div>
            </div>
          </div>
        </section>

        {(gitStorage?.low_space_warning || gitStorage?.quota_percent >= 90) && (
          <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span>
              <strong>Low free disk headroom:</strong> {gitStorage.free_formatted || 'Quota near limit'}{gitStorage.quota_percent ? ` (${gitStorage.quota_percent}% used)` : ''}. Verify free space before pulling large bundles or pack updates.
            </span>
            {canViewSystemHealth && (
              <Link href="/admin/system-health" className="shrink-0 font-semibold underline">Manage Disk & Cache →</Link>
            )}
          </div>
        )}

        {(flashStatus || flashError || error) && (
          <div className={`rounded-2xl border p-4 text-sm ${flashError || error ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
            {flashError || error || flashStatus}
          </div>
        )}

        {!canEdit && !canExecute && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600">
            Read-only access: repository configuration and deployment triggers require Git edit/execute permissions.
          </div>
        )}

        <section className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-orange-500">Connection</p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">Repository settings</h2>
              <p className="mt-1 text-sm text-slate-500">Saving enabled settings automatically connects an uploaded cPanel installation to the configured repository without overwriting its files.</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${form.data.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{form.data.enabled ? 'Integration enabled' : 'Integration disabled'}</span>
          </div>

          <form onSubmit={submitSettings} className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <label className="text-xs font-bold text-slate-600">Integration
                <select disabled={!canEdit} value={form.data.enabled ? '1' : '0'} onChange={event => form.setData('enabled', event.target.value === '1')} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50">
                  <option value="0">Off</option><option value="1">On</option>
                </select>
              </label>
              <label className="text-xs font-bold text-slate-600">Repository type
                <select disabled={!canEdit} value={form.data.repository_type} onChange={event => form.setData('repository_type', event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50">
                  <option value="public">Public</option><option value="private">Private</option>
                </select>
              </label>
              <label className="text-xs font-bold text-slate-600">Branch
                <input disabled={!canEdit} value={form.data.branch} onChange={event => form.setData('branch', event.target.value)} required className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50" />
                <ErrorText>{form.errors.branch}</ErrorText>
              </label>
              <label className="text-xs font-bold text-slate-600">Remote name
                <input disabled={!canEdit} value={form.data.remote_name} onChange={event => form.setData('remote_name', event.target.value)} required className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50" />
              </label>
            </div>

            <label className="block text-xs font-bold text-slate-600">GitHub repository URL
              <input disabled={!canEdit} value={form.data.repository_url} onChange={event => form.setData('repository_url', event.target.value)} required placeholder="https://github.com/company/project.git" className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50" />
              <span className="mt-1 block text-xs font-normal text-slate-400">Use the repository URL configured in the deployed checkout. This page never pushes changes to GitHub.</span>
              <ErrorText>{form.errors.repository_url}</ErrorText>
            </label>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-xs font-bold text-slate-600">Authentication
                <select disabled={!canEdit} value={form.data.authentication} onChange={event => form.setData('authentication', event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50">
                  <option value="none">None (public repository)</option><option value="ssh">SSH deploy key</option><option value="pat">Personal access token</option>
                </select>
                <ErrorText>{form.errors.authentication}</ErrorText>
              </label>
              <label className="text-xs font-bold text-slate-600">{privateRepository ? 'Private credential' : 'Replace credential'}
                <input disabled={!canEdit} type="password" value={form.data.secret} onChange={event => form.setData('secret', event.target.value)} autoComplete="new-password" placeholder={settings.has_secret ? 'Leave blank to keep the saved credential' : 'Only required for private repositories'} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal text-slate-800 outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-slate-50" />
                <span className="mt-1 block text-xs font-normal text-slate-400">Encrypted at rest and never displayed after saving.</span>
                <ErrorText>{form.errors.secret}</ErrorText>
              </label>
            </div>

            <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-4 text-sm text-slate-700">
              {[['run_migrations', 'Run migrations after deployment'], ['clear_cache', 'Clear and rebuild application cache'], ['health_check', 'Run a database health check']].map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"><input disabled={!canEdit} type="checkbox" checked={Boolean(form.data[key])} onChange={event => form.setData(key, event.target.checked)} />{label}</label>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              {canEdit && <button type="submit" disabled={busy || form.processing} className={`${buttonClass} bg-orange-500 text-white hover:bg-orange-600`}>{form.processing ? 'Saving…' : 'Save settings'}</button>}
              {canExecute && form.data.enabled && <ActionButton tone="light" disabled={busy} onClick={() => confirmAndRun('post', '/admin/system/git-repository/test')}>Test connection</ActionButton>}
            </div>
          </form>
        </section>

        <section className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div><p className="text-xs font-bold uppercase tracking-widest text-orange-500">Safe workflow</p><h2 className="mt-1 text-xl font-bold text-slate-900">Review before deployment</h2><p className="mt-1 text-sm text-slate-500">Fetch first, inspect the commit list, then fast-forward source files and prune stale caches (no backup archive is created).</p></div>
            <div className="flex flex-wrap items-center gap-3">
              {status?.local && <div className="text-left sm:text-right text-xs text-slate-500"><p>Local <code className="font-semibold text-slate-800">{shortCommit(status.local)}</code></p><p>Remote <code className="font-semibold text-slate-800">{shortCommit(status.remote)}</code></p></div>}
              {canExecute && gitStorage?.exists && (
                <div className="flex flex-wrap gap-2">
                  <ActionButton
                    tone="light"
                    disabled={busy || Boolean(gitStorage?.low_space_warning)}
                    onClick={() => confirmAndRun('post', '/admin/system/git-repository/optimize', {}, 'Compact Git object packs (`git gc --prune=now`) cleanly using verified free disk headroom?')}
                  >
                    Optimize .git pack
                  </ActionButton>
                  {recoveryBranches.length > 0 && (
                    <ActionButton
                      tone="danger"
                      disabled={busy}
                      onClick={() => confirmAndRun('post', '/admin/system/git-repository/prune-recovery', {}, `Delete ${recoveryBranches.length} deployment-recovery branch(es) from .git?`)}
                    >
                      Prune recovery branches ({recoveryBranches.length})
                    </ActionButton>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="mt-5 grid gap-3 md:grid-cols-3">
            {[
              ['01', 'Check for updates', 'Fetch GitHub and review commits without changing application files.', canExecute ? 'Check GitHub' : null, 'post', '/admin/system/git-repository/check', 'blue'],
              ['02', 'Review server state', status?.status === 'Local Changes Detected' ? 'Tracked changes are blocking deployment.' : 'Only tracked changes block the safe deployment path; uploads and runtime files are kept.', null, null, null, null],
              ['03', 'Deploy reviewed update', 'Fast-forward source code, run migrations/cache prune, and log deployment (no backup created).', canExecute && status?.status === 'Update Available' ? 'Deploy update' : null, 'post', '/admin/system/git-repository/deploy', 'orange'],
            ].map(([number, title, description, label, method, path, tone]) => (
              <div key={number} className={`rounded-2xl border p-4 ${number === '02' && status?.status === 'Local Changes Detected' ? 'border-amber-200 bg-amber-50' : 'border-slate-100 bg-slate-50/70'}`}>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">{number}</span>
                <h3 className="mt-3 font-bold text-slate-900">{title}</h3>
                <p className="mt-1 min-h-10 text-sm leading-5 text-slate-500">{description}</p>
                {label && <ActionButton tone={tone} disabled={busy || !settings.enabled} onClick={() => confirmAndRun(method, path)}>{label}</ActionButton>}
                {!label && number === '02' && canExecute && status?.status === 'Local Changes Detected' && <ActionButton tone="danger" disabled={busy} onClick={() => confirmAndRun('post', '/admin/system/git-repository/discard-and-deploy', { confirmation: 'DISCARD LOCAL CHANGES' }, 'This discards tracked server changes and deploys the GitHub update without creating a backup archive. Untracked uploads are kept. Continue?')}>Discard tracked &amp; deploy</ActionButton>}
              </div>
            ))}
          </div>

          {status?.commits?.length > 0 && (
            <div className="mt-5 rounded-2xl border border-slate-100 overflow-hidden">
              <div className="xl:hidden divide-y divide-slate-100">
                {status.commits.map(commit => (
                  <div key={`mc-${commit.hash}`} className="p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <code className="rounded bg-slate-100 px-2 py-0.5 text-xs">{commit.short}</code>
                      <span className="text-[11px] text-slate-400">{dateValue(commit.date)}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-800 break-words">{commit.subject}</p>
                    <p className="text-xs text-slate-500">{commit.author}</p>
                  </div>
                ))}
              </div>
              <div className="hidden xl:block overflow-x-auto">
                <table className="w-full text-left text-sm"><thead className="bg-slate-50 text-[10px] uppercase tracking-widest text-slate-400"><tr><th className="px-4 py-3">Commit</th><th className="px-4 py-3">Subject</th><th className="px-4 py-3">Author</th><th className="px-4 py-3">Date</th></tr></thead><tbody className="divide-y divide-slate-100">{status.commits.map(commit => <tr key={commit.hash}><td className="px-4 py-3 whitespace-nowrap"><code className="rounded bg-slate-100 px-2 py-1 text-xs">{commit.short}</code></td><td className="px-4 py-3 font-medium text-slate-700">{commit.subject}</td><td className="px-4 py-3 text-slate-500 whitespace-nowrap">{commit.author}</td><td className="px-4 py-3 text-slate-500 whitespace-nowrap">{dateValue(commit.date)}</td></tr>)}</tbody></table>
              </div>
            </div>
          )}

          {status?.local_commits?.length > 0 && <div className="mt-5 overflow-hidden rounded-2xl border border-rose-200">
            <div className="flex flex-col justify-between gap-3 bg-rose-50 p-4 sm:flex-row sm:items-center">
              <div><h3 className="font-bold text-rose-900">Server-only commits</h3><p className="mt-1 text-xs text-rose-800">These commits are not on GitHub. Recovery saves them on a local backup branch before synchronizing this branch.</p></div>
              {canExecute && status.status === 'Diverged Branch' && <ActionButton tone="danger" disabled={busy || !settings.enabled} onClick={() => confirmAndRun('post', '/admin/system/git-repository/reset-to-remote', { confirmation: 'RESET TO GITHUB' }, 'This moves the server branch to GitHub and keeps the current server-only history on a local recovery branch. Continue?')}>Recover branch history</ActionButton>}
              {canExecute && status.status === 'Local Changes Detected' && <ActionButton tone="danger" disabled={busy || !settings.enabled} onClick={() => confirmAndRun('post', '/admin/system/git-repository/reset-to-remote', { confirmation: 'RESET TO GITHUB AND DISCARD LOCAL CHANGES' }, 'This discards tracked server edits and moves the server branch to GitHub. Server-only commits are saved on a local recovery branch; untracked files are kept. Continue?')}>Discard edits & recover</ActionButton>}
            </div>
            <div className="xl:hidden divide-y divide-slate-100 bg-white">
              {status.local_commits.map(commit => (
                <div key={`ml-${commit.hash}`} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <code className="rounded bg-slate-100 px-2 py-0.5 text-xs">{commit.short}</code>
                    <span className="text-[11px] text-slate-400">{dateValue(commit.date)}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-800 break-words">{commit.subject}</p>
                  <p className="text-xs text-slate-500">{commit.author}</p>
                </div>
              ))}
            </div>
            <div className="hidden xl:block overflow-x-auto bg-white">
              <table className="w-full text-left text-sm"><thead className="text-[10px] uppercase tracking-widest text-slate-400"><tr><th className="px-4 py-3">Commit</th><th className="px-4 py-3">Subject</th><th className="px-4 py-3">Author</th><th className="px-4 py-3">Date</th></tr></thead><tbody className="divide-y divide-slate-100">{status.local_commits.map(commit => <tr key={commit.hash}><td className="px-4 py-3 whitespace-nowrap"><code className="rounded bg-slate-100 px-2 py-1 text-xs">{commit.short}</code></td><td className="px-4 py-3 font-medium text-slate-700">{commit.subject}</td><td className="px-4 py-3 text-slate-500 whitespace-nowrap">{commit.author}</td><td className="px-4 py-3 text-slate-500 whitespace-nowrap">{dateValue(commit.date)}</td></tr>)}</tbody></table>
            </div>
          </div>}

          {status?.local_changes?.length > 0 && <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4"><h3 className="font-bold text-amber-900">Tracked server changes</h3><ul className="mt-2 space-y-1 font-mono text-xs text-amber-800 break-all">{status.local_changes.map(change => <li key={change}>{change}</li>)}</ul><p className="mt-3 text-xs text-amber-800">Untracked files are preserved. The discard action resets tracked files only.</p></div>}
        </section>

        <section className="rounded-3xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div><p className="text-xs font-bold uppercase tracking-widest text-orange-500">Audit trail</p><h2 className="mt-1 text-xl font-bold text-slate-900">Deployment history</h2></div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Filter deployment history"
                value={historyQuery}
                onChange={e => setHistoryQuery(e.target.value)}
                placeholder="Search commit or message..."
                className="rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-300"
              />
              {canExecute && settings.enabled && <ActionButton tone="light" disabled={!canPullLatest || busy} onClick={() => confirmAndRun('post', '/admin/system/git-repository/pull', {}, 'Pull the latest fast-forward update now (source-only, no backup)?')}>Pull latest</ActionButton>}
            </div>
          </div>

          {/* Mobile, tablet & 1024px laptop cards (<1280px) */}
          <div className="mt-4 xl:hidden divide-y divide-slate-100 rounded-2xl border border-slate-100">
            {filteredHistory.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-400">No deployments match the current filter.</p>
            ) : filteredHistory.map(item => (
              <div key={`mh-${item.id}`} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-slate-400">{dateValue(item.completed_at || item.started_at)}</p>
                    <p className="mt-1 font-medium text-sm text-slate-800 break-words">{item.commit_subject || `${item.commits_applied || 0} commit(s)`}</p>
                  </div>
                  <StatusPill value={item.status === 'success' ? 'Completed' : item.status} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded bg-slate-100 px-2 py-0.5">{shortCommit(item.deployed_commit || item.target_commit)}</code>
                    <span>Migration: {item.migration_status || '—'} · Health: {item.health_status || '—'}</span>
                  </div>
                  {canExecute && item.status === 'success' && !item.rollback_of && (
                    <ActionButton tone="light" disabled={busy} onClick={() => confirmAndRun('post', `/admin/system/git-repository/rollback/${item.id}`, {}, 'Roll back source to the previous recorded commit and clear caches (no database backup or migration rollback)?')}>Rollback</ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 hidden xl:block overflow-x-auto"><table className="w-full text-left text-sm"><thead className="border-b border-slate-100 text-[10px] uppercase tracking-widest text-slate-400"><tr><th className="px-3 py-3 whitespace-nowrap">Date</th><th className="px-3 py-3">Change</th><th className="px-3 py-3 whitespace-nowrap">Commit</th><th className="px-3 py-3 whitespace-nowrap">Checks</th><th className="px-3 py-3 whitespace-nowrap">Status</th><th className="px-3 py-3 text-right whitespace-nowrap">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{filteredHistory.length === 0 ? <tr><td colSpan="6" className="px-3 py-10 text-center text-sm text-slate-400">No deployments recorded yet.</td></tr> : filteredHistory.map(item => <tr key={item.id}><td className="px-3 py-3 text-slate-500 text-xs whitespace-nowrap">{dateValue(item.completed_at || item.started_at)}</td><td className="max-w-[260px] px-3 py-3 font-medium text-slate-700 break-words">{item.commit_subject || `${item.commits_applied || 0} commit(s)`}</td><td className="px-3 py-3 whitespace-nowrap"><code className="text-xs text-slate-500">{shortCommit(item.deployed_commit || item.target_commit)}</code></td><td className="px-3 py-3 text-xs text-slate-500 whitespace-nowrap">Migration: {item.migration_status || '—'}<br />Health: {item.health_status || '—'}</td><td className="px-3 py-3 whitespace-nowrap"><StatusPill value={item.status === 'success' ? 'Completed' : item.status} /></td><td className="px-3 py-3 text-right whitespace-nowrap">{canExecute && item.status === 'success' && !item.rollback_of && <ActionButton tone="light" disabled={busy} onClick={() => confirmAndRun('post', `/admin/system/git-repository/rollback/${item.id}`, {}, 'Roll back source to the previous recorded commit and clear caches (no database backup or migration rollback)?')}>Rollback</ActionButton>}</td></tr>)}</tbody></table></div>
          <p className="mt-4 text-xs leading-5 text-slate-400">Rollback moves the server branch to the previous recorded commit and clears caches without creating a GitHub-diverging commit or restoring/creating database backups. Review migrations manually after any rollback.</p>
        </section>
      </div>
    </AdminLayout>
  );
}
