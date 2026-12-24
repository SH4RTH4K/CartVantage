import { useEffect, useMemo, useState } from 'react';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import AdminLayout from '@/Layouts/AdminLayout';

const inputClass = 'w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-400';
const checkboxClass = 'w-4 h-4 rounded accent-orange-500 text-orange-500 focus:ring-orange-400 disabled:opacity-50';

function previewDestinationLabel(rule, globalConfig, scope) {
  const mode = rule?.code === 503 && !['reload', 'custom'].includes(rule?.target_mode)
    ? 'reload'
    : (rule?.target_mode || 'home');
  const isAdminScope = scope === 'admin' && Boolean(globalConfig?.admin_stay_in_portal);

  if (mode === 'reload') return 'Current page refresh (GET reload)';
  if (mode === 'login') return isAdminScope ? '/admin/login' : '/login';
  if (mode === 'shop') return isAdminScope ? '/admin' : '/shop';
  if (mode === 'previous') return isAdminScope ? 'Referring /admin page (fallback /admin)' : 'Referring page (fallback /)';
  if (mode === 'custom') return rule?.custom_url || (isAdminScope ? '/admin' : '/');
  return isAdminScope ? '/admin (Admin Dashboard)' : '/ (Storefront Home)';
}

export default function ErrorRedirects({
  config = {},
  defaults = {},
  statusOrder = [404, 401, 403, 405, 419, 429, 500, 503],
  targetOptions = [],
  canEdit = false,
  canViewSettings = false,
  canViewSystemHealth = false,
  storeContact = {},
}) {
  const { props } = usePage();
  const flash = props.flash || {};
  const pageErrors = props.errors || {};

  const { data, setData, put, processing, errors, isDirty } = useForm({
    global: config?.global || defaults?.global || {},
    rules: config?.rules || defaults?.rules || {},
  });

  useEffect(() => {
    setData({
      global: config?.global || defaults?.global || {},
      rules: config?.rules || defaults?.rules || {},
    });
  }, [config]);

  const [groupFilter, setGroupFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewCode, setPreviewCode] = useState(404);
  const [previewScope, setPreviewScope] = useState('storefront');
  const [resetting, setResetting] = useState(false);

  const orderedCodes = useMemo(
    () => (Array.isArray(statusOrder) && statusOrder.length > 0 ? statusOrder : [404, 401, 403, 405, 419, 429, 500, 503]),
    [statusOrder],
  );

  const activeRedirectCount = useMemo(
    () => orderedCodes.filter((code) => Boolean(data.rules?.[String(code)]?.enabled)).length,
    [orderedCodes, data.rules],
  );

  const filteredCodes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return orderedCodes.filter((code) => {
      const rule = data.rules?.[String(code)] || {};
      if (groupFilter === '4xx' && rule.group !== '4xx') return false;
      if (groupFilter === '5xx' && rule.group !== '5xx') return false;
      if (groupFilter === 'enabled' && !rule.enabled) return false;
      if (!query) return true;
      const haystack = `${code} ${rule.label || ''} ${rule.trigger_hint || ''} ${rule.title || ''} ${rule.target_mode || ''}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [orderedCodes, data.rules, groupFilter, searchQuery]);

  const updateGlobal = (key, value) => {
    setData('global', {
      ...(data.global || {}),
      [key]: value,
    });
  };

  const updateRule = (code, key, value) => {
    const codeKey = String(code);
    const current = data.rules?.[codeKey] || defaults?.rules?.[codeKey] || {};
    setData('rules', {
      ...(data.rules || {}),
      [codeKey]: {
        ...current,
        [key]: value,
      },
    });
  };

  const submit = (e) => {
    e.preventDefault();
    if (!canEdit || processing) return;
    put('/admin/settings/error-redirects', {
      preserveScroll: true,
    });
  };

  const performReset = () => {
    if (!canEdit || resetting) return;
    setResetting(true);
    router.post('/admin/settings/error-redirects/reset', {}, {
      preserveScroll: true,
      onFinish: () => setResetting(false),
    });
  };

  const handleReset = () => {
    if (!canEdit || resetting) return;
    const message = 'Restore all error pages and smart redirect rules to factory defaults?';
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm({
        title: 'Reset Error Redirect Rules',
        message,
        confirmText: 'Reset Defaults',
        confirmColor: 'bg-orange-500 hover:bg-orange-600 text-white',
        onConfirm: performReset,
      });
      return;
    }
    performReset();
  };

  const activePreviewRule = data.rules?.[String(previewCode)] || defaults?.rules?.['404'] || {};
  const resolvedPreviewTarget = previewDestinationLabel(activePreviewRule, data.global, previewScope);
  const errorKeysCount = Object.keys(errors || {}).length;
  const testingModeError = pageErrors?.testing_mode;
  const rule404 = data.rules?.['404'] || {};

  return (
    <AdminLayout title="Error Pages & Redirects">
      <Head title="Error Pages & Redirects" />

      <div className="mx-auto max-w-7xl space-y-5 pb-20">
        {/* Header & Cross Links */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-orange-500">System &amp; Storefront Resilience</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">Error Pages &amp; Smart Redirects</h2>
            <p className="mt-1 text-sm text-slate-500">
              Control HTTP error recovery pages (404, 401, 403, 405, 419, 429, 500, 503), smart countdown redirects, Admin portal isolation, and SEO safety headers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canViewSettings && (
              <Link
                href="/admin/settings?tab=theme"
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Template &amp; 404 Settings ↗
              </Link>
            )}
            {canViewSystemHealth && (
              <Link
                href="/admin/system-health"
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                System Health ↗
              </Link>
            )}
          </div>
        </div>

        {!canEdit && (
          <div className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-3 flex items-center justify-between gap-2 text-xs text-gray-700">
            <span>Read-only access — saving or resetting error redirect rules requires edit permission.</span>
            <span className="px-2.5 py-0.5 rounded-full bg-white border border-gray-200 font-semibold shrink-0">Read-only view</span>
          </div>
        )}

        {flash?.status && (
          <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            {flash.status}
          </div>
        )}

        {testingModeError && (
          <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
            {testingModeError}
          </div>
        )}

        {errorKeysCount > 0 && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            Please review {errorKeysCount} highlighted validation field{errorKeysCount === 1 ? '' : 's'} below before saving.
          </div>
        )}

        {/* KPI Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Managed Error Rules</p>
            <p className="mt-1 text-2xl font-extrabold text-gray-900">{orderedCodes.length}</p>
            <p className="mt-0.5 text-xs text-gray-500">HTTP 4xx &amp; 5xx coverage</p>
          </div>
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Auto-Redirect Active</p>
            <p className="mt-1 text-2xl font-extrabold text-orange-600">{activeRedirectCount} / {orderedCodes.length}</p>
            <p className="mt-0.5 text-xs text-gray-500">WCAG Pause-on-Interaction</p>
          </div>
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">404 Home Delay</p>
            <p className="mt-1 text-2xl font-extrabold text-gray-900">
              {rule404.enabled && Number(rule404.delay_seconds) > 0 ? `${rule404.delay_seconds}s` : 'Off'}
            </p>
            <p className="mt-0.5 text-xs text-gray-500">Synced with Theme tab</p>
          </div>
          <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">Admin Portal Isolation</p>
            <p className="mt-1 text-lg sm:text-xl font-extrabold text-emerald-700">
              {data.global?.admin_stay_in_portal ? 'Stay in /admin' : 'Shared Storefront'}
            </p>
            <p className="mt-0.5 text-xs text-gray-500">Keeps staff errors in portal</p>
          </div>
        </section>

        <form onSubmit={submit} className="space-y-5">
          {/* Global Behavior Card */}
          <section className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-6 shadow-sm space-y-4">
            <div>
              <h3 className="text-base font-bold text-gray-900">Global Error Recovery &amp; Portal Safety</h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Every managed response retains true HTTP status codes, <code>X-Robots-Tag: noindex, nofollow</code>, CSP/HSTS headers, and prevents Inertia SPA iframe error modals.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <label className="flex items-start gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 cursor-pointer">
                <input
                  id="global-admin-stay"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={!!data.global?.admin_stay_in_portal}
                  onChange={e => updateGlobal('admin_stay_in_portal', e.target.checked)}
                  className={`${checkboxClass} mt-0.5`}
                />
                <span>
                  <span className="block text-sm font-semibold text-gray-800">Keep Admin &amp; Staff inside /admin portal</span>
                  <span className="block text-xs text-gray-500 mt-0.5">Routes <code>/admin/*</code> errors cleanly back to Admin Dashboard or Admin Login instead of public Home.</span>
                </span>
              </label>

              <label className="flex items-start gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 cursor-pointer">
                <input
                  id="global-show-search"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={!!data.global?.show_search_on_errors}
                  onChange={e => updateGlobal('show_search_on_errors', e.target.checked)}
                  className={`${checkboxClass} mt-0.5`}
                />
                <span>
                  <span className="block text-sm font-semibold text-gray-800">Show inline store search on 404 / 405 pages</span>
                  <span className="block text-xs text-gray-500 mt-0.5">Pre-fills cleaned slug keywords on storefront broken links and submits to <code>/shop?q=...</code>.</span>
                </span>
              </label>

              <label className="flex items-start gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 cursor-pointer">
                <input
                  id="global-show-suggestions"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={!!data.global?.show_suggestions_on_404}
                  onChange={e => updateGlobal('show_suggestions_on_404', e.target.checked)}
                  className={`${checkboxClass} mt-0.5`}
                />
                <span>
                  <span className="block text-sm font-semibold text-gray-800">Show similar products &amp; categories on 404</span>
                  <span className="block text-xs text-gray-500 mt-0.5">Recommends up to 4 active in-stock/orderable alternatives for broken product links.</span>
                </span>
              </label>

              <label className="flex items-start gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 cursor-pointer">
                <input
                  id="global-show-support"
                  type="checkbox"
                  disabled={!canEdit}
                  checked={!!data.global?.show_support_cta}
                  onChange={e => updateGlobal('show_support_cta', e.target.checked)}
                  className={`${checkboxClass} mt-0.5`}
                />
                <span>
                  <span className="block text-sm font-semibold text-gray-800">Show customer support CTA on error pages</span>
                  <span className="block text-xs text-gray-500 mt-0.5">
                    Links visitors to <code>/contact</code>{storeContact?.phone ? ` (${storeContact.phone})` : ''}.
                  </span>
                </span>
              </label>
            </div>
          </section>

          {/* Interactive Live Preview */}
          <section className="rounded-2xl border border-gray-200 bg-slate-900 text-white p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-orange-400">Live Behavior Preview</p>
                <h3 className="text-sm font-bold text-white mt-0.5">
                  HTTP {previewCode} • {activePreviewRule.label}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewScope('storefront')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${previewScope === 'storefront' ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-300'}`}
                >
                  Storefront View
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewScope('admin')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${previewScope === 'admin' ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-300'}`}
                >
                  Admin Portal View
                </button>
              </div>
            </div>
            <div className="rounded-xl bg-white text-slate-900 p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-orange-50 text-orange-700 border border-orange-200">
                  {previewCode} • Error
                </span>
                <span className="text-xs text-slate-500">
                  {activePreviewRule.enabled && Number(activePreviewRule.delay_seconds) > 0
                    ? `Countdown: ${activePreviewRule.delay_seconds}s → ${resolvedPreviewTarget}`
                    : `Auto-redirect disabled — manual CTA goes to ${resolvedPreviewTarget}`}
                </span>
              </div>
              <p className="text-base font-bold text-slate-900">{activePreviewRule.title}</p>
              <p className="text-xs text-slate-600">{activePreviewRule.message}</p>
            </div>
          </section>

          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white rounded-2xl border border-gray-100 p-3.5 shadow-sm">
            <div className="flex flex-wrap gap-1.5">
              {[
                ['all', `All (${orderedCodes.length})`],
                ['4xx', 'Client 4xx'],
                ['5xx', 'Server 5xx'],
                ['enabled', `Auto-Redirect On (${activeRedirectCount})`],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setGroupFilter(id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    groupFilter === id
                      ? 'bg-orange-50 border-orange-300 text-orange-700'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              type="search"
              aria-label="Filter error rules"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search code or message (e.g. 419, timeout, 503)..."
              className="w-full sm:w-72 border border-gray-200 rounded-xl px-3.5 py-2 text-xs bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
            />
          </div>

          {/* Per-Code Rules Grid */}
          <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {filteredCodes.map((code) => {
              const codeKey = String(code);
              const rule = data.rules?.[codeKey] || defaults?.rules?.[codeKey] || {};
              const availableOptions = code === 503
                ? targetOptions.filter(opt => opt.value === 'reload' || opt.value === 'custom')
                : targetOptions;
              const customUrlError = errors[`rules.${codeKey}.custom_url`];
              const delayError = errors[`rules.${codeKey}.delay_seconds`];
              const titleError = errors[`rules.${codeKey}.title`];
              const messageError = errors[`rules.${codeKey}.message`];
              const ctaError = errors[`rules.${codeKey}.cta_label`];

              return (
                <article
                  key={code}
                  className={`rounded-2xl border bg-white p-4 sm:p-5 shadow-sm space-y-4 ${
                    previewCode === code ? 'border-orange-300 ring-1 ring-orange-200' : 'border-gray-100'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                          rule.group === '5xx' ? 'bg-red-50 text-red-700' : 'bg-orange-50 text-orange-700'
                        }`}>
                          HTTP {code}
                        </span>
                        <h4 className="text-sm font-bold text-gray-900">{rule.label}</h4>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">{rule.trigger_hint}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewCode(code)}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-gray-200 text-gray-600 hover:bg-gray-50 shrink-0"
                    >
                      Preview
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-gray-100">
                    <label htmlFor={`rule-${code}-enabled`} className="flex items-start gap-2.5 cursor-pointer pt-1">
                      <input
                        id={`rule-${code}-enabled`}
                        type="checkbox"
                        disabled={!canEdit}
                        checked={!!rule.enabled}
                        onChange={e => updateRule(code, 'enabled', e.target.checked)}
                        className={`${checkboxClass} mt-0.5`}
                      />
                      <span>
                        <span className="block text-sm font-semibold text-gray-800">Enable smart countdown</span>
                        <span className="block text-[11px] text-gray-500">Auto-act when countdown finishes</span>
                      </span>
                    </label>

                    <div>
                      <label htmlFor={`rule-${code}-delay`} className="block text-xs font-semibold text-gray-700 mb-1">
                        Delay (seconds, 0–30)
                      </label>
                      <input
                        id={`rule-${code}-delay`}
                        type="number"
                        min="0"
                        max="30"
                        disabled={!canEdit || !rule.enabled}
                        value={rule.delay_seconds ?? 0}
                        onChange={e => updateRule(code, 'delay_seconds', e.target.value === '' ? '' : Number(e.target.value))}
                        className={inputClass}
                      />
                      {delayError && <p className="mt-1 text-xs text-red-600">{delayError}</p>}
                    </div>

                    <div className={rule.target_mode === 'custom' ? '' : 'sm:col-span-2'}>
                      <label htmlFor={`rule-${code}-mode`} className="block text-xs font-semibold text-gray-700 mb-1">
                        Redirect / Recovery Action
                      </label>
                      <select
                        id={`rule-${code}-mode`}
                        disabled={!canEdit}
                        value={rule.target_mode || 'home'}
                        onChange={e => updateRule(code, 'target_mode', e.target.value)}
                        className={inputClass}
                      >
                        {availableOptions.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      {code === 503 && (
                        <p className="mt-1 text-[11px] text-amber-700">
                          Maintenance mode only permits Refresh or Custom status URL to prevent infinite redirect loops.
                        </p>
                      )}
                    </div>

                    {rule.target_mode === 'custom' && (
                      <div>
                        <label htmlFor={`rule-${code}-custom`} className="block text-xs font-semibold text-gray-700 mb-1">
                          Custom Internal Path
                        </label>
                        <input
                          id={`rule-${code}-custom`}
                          type="text"
                          disabled={!canEdit}
                          placeholder="/shop"
                          value={rule.custom_url || ''}
                          onChange={e => updateRule(code, 'custom_url', e.target.value)}
                          className={inputClass}
                        />
                        {customUrlError && <p className="mt-1 text-xs text-red-600">{customUrlError}</p>}
                      </div>
                    )}

                    <div>
                      <label htmlFor={`rule-${code}-title`} className="block text-xs font-semibold text-gray-700 mb-1">
                        Headline Title
                      </label>
                      <input
                        id={`rule-${code}-title`}
                        type="text"
                        maxLength={140}
                        disabled={!canEdit}
                        value={rule.title || ''}
                        onChange={e => updateRule(code, 'title', e.target.value)}
                        className={inputClass}
                      />
                      {titleError && <p className="mt-1 text-xs text-red-600">{titleError}</p>}
                    </div>

                    <div>
                      <label htmlFor={`rule-${code}-cta`} className="block text-xs font-semibold text-gray-700 mb-1">
                        Primary Button Text
                      </label>
                      <input
                        id={`rule-${code}-cta`}
                        type="text"
                        maxLength={60}
                        disabled={!canEdit}
                        value={rule.cta_label || ''}
                        onChange={e => updateRule(code, 'cta_label', e.target.value)}
                        className={inputClass}
                      />
                      {ctaError && <p className="mt-1 text-xs text-red-600">{ctaError}</p>}
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor={`rule-${code}-message`} className="block text-xs font-semibold text-gray-700 mb-1">
                        Helper Message
                      </label>
                      <textarea
                        id={`rule-${code}-message`}
                        rows={2}
                        maxLength={400}
                        disabled={!canEdit}
                        value={rule.message || ''}
                        onChange={e => updateRule(code, 'message', e.target.value)}
                        className={inputClass}
                      />
                      {messageError && <p className="mt-1 text-xs text-red-600">{messageError}</p>}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>

          {canEdit && (
            <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white/95 backdrop-blur px-4 py-3 shadow-lg">
              <div className="text-xs text-gray-600">
                {isDirty ? (
                  <span className="font-semibold text-orange-700">Unsaved error rule changes pending.</span>
                ) : (
                  <span>All changes saved across Storefront &amp; Admin error handlers.</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={resetting || processing}
                  onClick={handleReset}
                  className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  {resetting ? 'Resetting...' : 'Reset Defaults'}
                </button>
                <button
                  type="submit"
                  disabled={processing || resetting}
                  className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-orange-500 hover:bg-orange-600 text-white shadow-sm disabled:opacity-50"
                >
                  {processing ? 'Saving...' : 'Save Error Rules'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </AdminLayout>
  );
}
