import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { useEffect, useMemo, useRef, useState } from 'react';

const components = [
    { key: 'static_prefix', label: 'Static prefix', example: 'TL', description: 'Your optional store prefix.' },
    { key: 'category', label: 'Category code', example: 'MEN', description: 'The top-level category prefix.' },
    { key: 'subcategory', label: 'Subcategory code', example: 'SHIRT', description: 'The second-level category prefix.' },
    { key: 'subsubcategory', label: 'Sub-subcategory code', example: 'CASUAL', description: 'The third-level category prefix.' },
    { key: 'sequence', label: 'Sequence number', example: '000001', description: 'A unique, increasing store sequence.' },
    { key: 'local_id', label: 'Local product ID', example: '4582', description: 'The product ID in your store.' },
    { key: 'supplier_code', label: 'Supplier code', example: 'MGB', description: 'The code from supplier management.' },
    { key: 'supplier_product_id', label: 'Supplier product ID', example: '9900', description: 'The supplier reference used for sync.' },
    { key: 'supplier_sku', label: 'Supplier SKU', example: '12900', description: 'The supplier product code.' },
    { key: 'date', label: 'Creation month', example: '202610', description: 'The product creation date as YYYYMM.' },
    { key: 'suffix', label: 'Static suffix', example: 'BD', description: 'Your optional ending code.' },
];

const defaults = {
    enabled: false,
    components: ['category', 'sequence'],
    static_prefix: '',
    suffix: '',
    separator: '-',
    case: 'upper',
    sequence_start: 1,
    sequence_padding: 6,
    category_codes: {},
};
const control = 'mt-1.5 block w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-gray-50 disabled:text-gray-500';
const button = 'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';
const levelLabels = ['Category', 'Subcategory', 'Sub-subcategory'];
const levelComponents = ['category', 'subcategory', 'subsubcategory'];

function normalizedConfig(config) {
    return {
        ...defaults,
        ...config,
        components: Array.isArray(config?.components) ? [...config.components] : [...defaults.components],
        category_codes: { ...(config?.category_codes || {}) },
    };
}

function configsEqual(a, b) {
    return JSON.stringify(normalizedConfig(a)) === JSON.stringify(normalizedConfig(b));
}

function humanize(value) {
    return String(value || '').replaceAll('_', ' ').replace(/^./, first => first.toUpperCase());
}

function scopeLabel(value) {
    if (!value) return 'Configuration';
    if (value === 'future') return 'New products only';
    return String(value)
        .replaceAll(':', ' · ')
        .replace('unmanaged', 'Missing / unmanaged SKUs')
        .replace('missing', 'Missing SKUs')
        .replace('all', 'All products')
        .replace('filtered', 'Filtered')
        .replace('cat-', 'Category #');
}

function formatSummary(cfg) {
    if (!cfg || !Array.isArray(cfg.components)) return '—';
    const parts = cfg.components.join(cfg.separator ?? '-') || '—';
    const meta = [];
    if (cfg.case) meta.push(cfg.case === 'lower' ? 'lower' : 'UPPER');
    if (cfg.sequence_padding) meta.push(`${cfg.sequence_padding}d seq`);
    return meta.length ? `${parts} (${meta.join(', ')})` : parts;
}

function dateLabel(value) {
    const date = new Date(value);
    return value && !Number.isNaN(date.getTime()) ? date.toLocaleString() : '—';
}

function Field({ label, children, help }) {
    return (
        <label className="block text-sm font-semibold text-gray-700">
            {label}
            {children}
            {help && <span className="mt-1.5 block text-xs font-normal leading-5 text-gray-500">{help}</span>}
        </label>
    );
}

function KpiCard({ label, value, hint, accent = 'text-gray-900', onClick, href }) {
    const body = (
        <>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</p>
            <p className={`mt-1.5 text-xl font-bold sm:text-2xl ${accent}`}>{Number(value || 0).toLocaleString()}</p>
            {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
        </>
    );

    if (onClick) {
        return (
            <button
                type="button"
                onClick={onClick}
                className="rounded-2xl border border-gray-200 bg-white p-4 text-left shadow-sm transition hover:border-orange-300 hover:bg-orange-50/40"
            >
                {body}
            </button>
        );
    }

    if (href) {
        return (
            <Link
                href={href}
                className="block rounded-2xl border border-gray-200 bg-white p-4 text-left shadow-sm transition hover:border-orange-300 hover:bg-orange-50/40"
            >
                {body}
            </Link>
        );
    }

    return <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">{body}</div>;
}

export default function SkuConfiguration({
    config = {},
    categories = [],
    history = [],
    totals = {},
    next_sequence = 1,
    filters = {},
    canEdit = true,
    canExecute = true,
    canViewCategories = true,
    canViewProducts = true,
    canConfigureVariants = false,
}) {
    const { errors = {} } = usePage().props;
    const [data, setData] = useState(() => normalizedConfig(config));
    const initialTab = filters?.tab && (canExecute || filters.tab !== 'existing') ? filters.tab : 'format';
    const [tab, setTab] = useState(initialTab);

    // Prefix setup filters
    const [categorySearch, setCategorySearch] = useState(filters?.cq || '');
    const [categoryLevel, setCategoryLevel] = useState(filters?.clevel || 'all');
    const [categoryStatus, setCategoryStatus] = useState(filters?.cstatus || 'all');

    // Existing product update filters & preview state
    const [scope, setScope] = useState('missing');
    const [source, setSource] = useState('all');
    const [targetCategoryId, setTargetCategoryId] = useState('');
    const [targetSearch, setTargetSearch] = useState('');
    const [previewFilter, setPreviewFilter] = useState('');
    const [preview, setPreview] = useState(null);
    const [previewError, setPreviewError] = useState('');
    const [previewBusy, setPreviewBusy] = useState(false);
    const [saving, setSaving] = useState(false);
    const [applying, setApplying] = useState(false);
    const [confirmed, setConfirmed] = useState(false);

    // History search & run details modal state
    const [historySearch, setHistorySearch] = useState(filters?.hq || '');
    const [historyAction, setHistoryAction] = useState(filters?.haction || 'all');
    const [historyScope, setHistoryScope] = useState(filters?.hscope || 'all');
    const [historyDate, setHistoryDate] = useState(filters?.hdate || 'all');
    const [runModal, setRunModal] = useState(null);
    const [runSearch, setRunSearch] = useState('');
    const [runBusy, setRunBusy] = useState(false);
    const [runError, setRunError] = useState('');

    const previewVersion = useRef(0);

    useEffect(() => {
        setData(normalizedConfig(config));
        previewVersion.current += 1;
        setPreview(null);
        setConfirmed(false);
    }, [config]);

    useEffect(() => {
        if (!canExecute && tab === 'existing') {
            setTab('format');
        }
    }, [canExecute, tab]);

    const syncUrlQuery = nextParams => {
        if (typeof window === 'undefined' || !window.history?.replaceState) return;
        const url = new URL(window.location.href);
        Object.entries(nextParams).forEach(([key, val]) => {
            if (val === undefined || val === null || val === '' || val === 'all') {
                url.searchParams.delete(key);
            } else {
                url.searchParams.set(key, String(val));
            }
        });
        window.history.replaceState({}, '', url.toString());
    };

    const switchTab = nextTab => {
        setTab(nextTab);
        syncUrlQuery({ tab: nextTab });
    };

    const invalidatePreview = () => {
        previewVersion.current += 1;
        setPreview(null);
        setPreviewError('');
        setPreviewFilter('');
        setConfirmed(false);
    };

    const change = (key, value) => {
        if (!canEdit) return;
        invalidatePreview();
        setData(current => ({ ...current, [key]: value }));
    };

    const toggleComponent = key => {
        if (!canEdit) return;
        change('components', data.components.includes(key) ? data.components.filter(item => item !== key) : [...data.components, key]);
    };

    const moveComponent = (index, direction) => {
        if (!canEdit) return;
        const reordered = [...data.components];
        [reordered[index], reordered[index + direction]] = [reordered[index + direction], reordered[index]];
        change('components', reordered);
    };

    const isDirty = useMemo(() => !configsEqual(data, config), [data, config]);

    const categoryRows = useMemo(() => {
        const categoryMap = new Map(categories.map(category => [String(category.id), category]));
        const codeCounts = new Map();
        const prelim = categories.map(category => {
            let depth = 0;
            let parent = categoryMap.get(String(category.parent_id));
            const visited = new Set([String(category.id)]);
            const names = [category.name];
            while (parent && !visited.has(String(parent.id))) {
                visited.add(String(parent.id));
                names.unshift(parent.name);
                depth += 1;
                parent = categoryMap.get(String(parent.parent_id));
            }
            const requiredForLevel = depth < 3 && data.components.includes(levelComponents[depth]);
            const assignedCode = String(data.category_codes[category.id] || '').trim();
            if (assignedCode !== '') {
                const upperCode = assignedCode.toUpperCase();
                codeCounts.set(upperCode, (codeCounts.get(upperCode) || 0) + 1);
            }
            return {
                ...category,
                depth,
                pathLabel: Array.isArray(category.path) ? category.path.join(' / ') : category.path || names.join(' / '),
                requiredForLevel,
                assignedCode,
                hasCode: assignedCode !== '',
                isMissingRequired: requiredForLevel && assignedCode === '',
            };
        });
        return prelim.map(row => ({
            ...row,
            isDuplicateCode: row.hasCode && (codeCounts.get(row.assignedCode.toUpperCase()) || 0) > 1,
        }));
    }, [categories, data.components, data.category_codes]);

    const missingCodes = useMemo(() => categoryRows.filter(category => category.isMissingRequired).length, [categoryRows]);
    const duplicateCodes = useMemo(() => categoryRows.filter(category => category.isDuplicateCode).length, [categoryRows]);

    const example = data.components.map(key => {
        if (key === 'static_prefix' || key === 'suffix') return data[key];
        if (key === 'sequence') {
            return String(Math.max(Number(next_sequence) || 1, Number(data.sequence_start) || 1))
                .padStart(Math.min(12, Math.max(1, Number(data.sequence_padding) || 1)), '0');
        }
        if (key === 'date') {
            const now = new Date();
            return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
        }
        const levelIndex = levelComponents.indexOf(key);
        if (levelIndex !== -1) {
            const assigned = categoryRows.find(row => row.depth === levelIndex && row.assignedCode);
            if (assigned) return assigned.assignedCode;
        }
        return components.find(item => item.key === key)?.example || '';
    }).filter(Boolean).join(data.separator);
    const formattedExample = data.case === 'lower' ? example.toLowerCase() : example.toUpperCase();
    const hasSelectedComponent = data.components.length > 0;

    const visibleCategories = useMemo(() => {
        const tokens = categorySearch.toLowerCase().trim().split(/\s+/).filter(Boolean);
        return categoryRows.filter(category => {
            if (categoryLevel !== 'all' && category.depth !== Number(categoryLevel)) return false;
            if (categoryStatus === 'missing' && !category.isMissingRequired) return false;
            if (categoryStatus === 'assigned' && !category.hasCode) return false;
            if (categoryStatus === 'unused' && category.requiredForLevel) return false;
            if (categoryStatus === 'duplicate' && !category.isDuplicateCode) return false;
            if (!tokens.length) return true;
            const haystack = `${category.pathLabel} ${category.assignedCode} ${category.id}`.toLowerCase();
            return tokens.every(token => haystack.includes(token));
        });
    }, [categoryRows, categoryLevel, categoryStatus, categorySearch]);

    const save = event => {
        event.preventDefault();
        if (!canEdit) return;
        invalidatePreview();
        setSaving(true);
        router.patch('/admin/sku-configuration', { ...data, tab }, { preserveScroll: true, onFinish: () => setSaving(false) });
    };

    const requestPreview = async () => {
        if (!canExecute) return;
        invalidatePreview();
        const version = previewVersion.current;
        setPreviewBusy(true);
        try {
            const response = await fetch('/admin/sku-configuration/preview', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': document.querySelector('meta[name="csrf-token"]')?.content || '',
                },
                body: JSON.stringify({
                    config: data,
                    scope,
                    source,
                    category_id: targetCategoryId ? Number(targetCategoryId) : null,
                    q: targetSearch.trim() || null,
                }),
            });
            const body = await response.json().catch(() => null);
            if (response.redirected || (response.ok && !body?.token)) throw new Error('Your session expired. Refresh the page and try again.');
            if (!response.ok) {
                const details = body?.errors ? Object.values(body.errors).flat().join(' ') : '';
                throw new Error(details || body?.message || (response.status === 419 ? 'Your session expired. Refresh the page and try again.' : 'The SKU preview could not be prepared. Please try again.'));
            }
            if (previewVersion.current === version) setPreview(body);
        } catch (error) {
            if (previewVersion.current === version) setPreviewError(error.message || 'Unable to connect. Please try again.');
        } finally {
            setPreviewBusy(false);
        }
    };

    const apply = () => {
        if (!canExecute || !preview?.token || !confirmed || preview.errors?.length || !preview.changed_count || applying) return;
        setApplying(true);
        router.post('/admin/sku-configuration/apply', { token: preview.token, confirm: true }, {
            preserveScroll: true,
            onSuccess: invalidatePreview,
            onError: () => { setConfirmed(false); },
            onFinish: () => setApplying(false),
        });
    };

    const applyHistoryFilters = (overrides = {}) => {
        if (typeof router?.get !== 'function') return;
        const params = {
            tab: 'history',
            hq: (overrides.hq ?? historySearch).trim(),
            haction: overrides.haction ?? historyAction,
            hscope: overrides.hscope ?? historyScope,
            hdate: overrides.hdate ?? historyDate,
            cq: categorySearch.trim(),
            clevel: categoryLevel,
            cstatus: categoryStatus,
            page: overrides.page || 1,
        };
        const clean = Object.fromEntries(Object.entries(params).filter(([, val]) => val !== '' && val !== 'all' && !(val === 1 && cleanKey(val))));
        router.get('/admin/sku-configuration', clean, { preserveState: true, preserveScroll: true });
    };

    function cleanKey(val) {
        return val === 1;
    }

    const resetHistoryFilters = () => {
        setHistorySearch('');
        setHistoryAction('all');
        setHistoryScope('all');
        setHistoryDate('all');
        if (typeof router?.get === 'function') {
            router.get('/admin/sku-configuration', { tab: 'history' }, { preserveState: true, preserveScroll: true });
        }
    };

    const openRunDetails = async (runId, q = '', page = 1) => {
        setRunBusy(true);
        setRunError('');
        try {
            const qs = [q.trim() ? `q=${encodeURIComponent(q.trim())}` : '', page > 1 ? `page=${page}` : '']
                .filter(Boolean)
                .join('&');
            const response = await fetch(`/admin/sku-configuration/runs/${runId}${qs ? `?${qs}` : ''}`, {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            });
            const body = await response.json().catch(() => null);
            if (!response.ok || !body?.run) throw new Error(body?.message || 'Unable to load run details.');
            setRunModal(body);
        } catch (error) {
            setRunError(error.message || 'Unable to load run details.');
        } finally {
            setRunBusy(false);
        }
    };

    const historyItems = Array.isArray(history) ? history : (history?.data || []);
    const historyMeta = !Array.isArray(history) && history ? history : null;

    const filteredSamples = useMemo(() => {
        if (!preview?.samples?.length) return [];
        const needle = previewFilter.toLowerCase().trim();
        if (!needle) return preview.samples;
        return preview.samples.filter(s => `${s.id} ${s.name} ${s.old_sku || ''} ${s.new_sku}`.toLowerCase().includes(needle));
    }, [preview, previewFilter]);

    const filteredErrors = useMemo(() => {
        if (!preview?.errors?.length) return [];
        const needle = previewFilter.toLowerCase().trim();
        if (!needle) return preview.errors;
        return preview.errors.filter(e => `${e.id} ${e.name || ''} ${e.message}`.toLowerCase().includes(needle));
    }, [preview, previewFilter]);

    const navTabs = [
        ['format', 'SKU format & automation'],
        ['prefixes', 'Prefix setup'],
        ...(canExecute ? [['existing', 'Update existing products']] : []),
        ['history', 'Change history'],
    ];

    return (
        <AdminLayout title="SKU Configuration">
            <Head title="SKU Configuration" />
            <div className="mx-auto max-w-7xl space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-orange-600">Products & Stock</p>
                        <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900">SKU Configuration</h1>
                        <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-500">
                            Build your store SKU from independent components, manage category prefixes, and safely preview bulk updates to existing products.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {isDirty && (
                            <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                                Unsaved changes
                            </span>
                        )}
                        {!canEdit && !canExecute && (
                            <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                                Read-only view
                            </span>
                        )}
                        <span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${config.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-600'}`}>
                            Automatic generation {config.enabled ? 'enabled' : 'disabled'}
                        </span>
                        {canConfigureVariants && (
                            <Link href="/admin/variant-configuration" className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:border-orange-300">
                                Color &amp; Size Presets →
                            </Link>
                        )}
                    </div>
                </div>

                {!canEdit && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
                        You have view-only access to SKU configuration settings.{canExecute ? ' You can still preview and execute existing-product SKU updates.' : ''}
                    </div>
                )}

                {Object.keys(errors).length > 0 && (
                    <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                        <p className="font-semibold">Please check the following:</p>
                        <ul className="mt-2 list-inside list-disc space-y-1">
                            {Object.entries(errors).map(([key, message]) => <li key={key}>{message}</li>)}
                        </ul>
                    </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <KpiCard
                        label="Total Products"
                        value={totals.products || 0}
                        hint={`${Number(totals.manual || 0).toLocaleString()} manual · ${Number(totals.dropshipping || 0).toLocaleString()} dropship`}
                        href={canViewProducts ? '/admin/products' : undefined}
                    />
                    <KpiCard
                        label="Missing SKUs"
                        value={totals.missing || 0}
                        accent={(totals.missing || 0) > 0 ? 'text-amber-600' : 'text-emerald-600'}
                        hint={canExecute && (totals.missing || 0) > 0 ? 'Review & assign →' : 'Catalog coverage'}
                        onClick={canExecute ? () => { setScope('missing'); switchTab('existing'); } : undefined}
                    />
                    <KpiCard
                        label="Unmanaged SKUs"
                        value={totals.unmanaged ?? totals.missing ?? 0}
                        accent={(totals.unmanaged || 0) > 0 ? 'text-amber-600' : 'text-emerald-600'}
                        hint={canExecute && (totals.unmanaged || 0) > 0 ? 'Standardize SKUs →' : 'Custom or missing'}
                        onClick={canExecute ? () => { setScope('unmanaged'); switchTab('existing'); } : undefined}
                    />
                    <KpiCard label="SKU-Managed" value={totals.managed || 0} hint="Auto-generated / standardized" />
                    <KpiCard
                        label="Missing Prefixes"
                        value={missingCodes}
                        accent={missingCodes > 0 ? 'text-amber-600' : 'text-emerald-600'}
                        hint={missingCodes > 0 ? 'Fix required codes →' : 'All enabled levels ready'}
                        onClick={() => { setCategoryStatus('missing'); switchTab('prefixes'); }}
                    />
                    <KpiCard label="Next Sequence" value={next_sequence} hint="Monotonic store counter" />
                </div>

                <div className="border-b border-gray-200 pb-2 sm:pb-0">
                    <nav className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:gap-1" aria-label="SKU configuration sections">
                        {navTabs.map(([key, label]) => (
                            <button
                                key={key}
                                type="button"
                                onClick={() => switchTab(key)}
                                aria-current={tab === key ? 'page' : undefined}
                                className={`rounded-xl border px-3 py-2.5 text-center text-xs font-semibold transition sm:rounded-none sm:border-0 sm:border-b-2 sm:px-4 sm:py-3 sm:text-sm ${tab === key ? 'border-orange-500 bg-orange-50/70 text-orange-700 sm:bg-transparent' : 'border-gray-200 text-gray-600 hover:bg-gray-50 hover:text-gray-900 sm:border-transparent sm:text-gray-500 sm:hover:border-gray-300 sm:hover:bg-transparent'}`}
                            >
                                {label}
                            </button>
                        ))}
                    </nav>
                </div>

                <form onSubmit={save} className="space-y-6">
                    {(tab === 'format' || tab === 'prefixes') && (
                        <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                            <div className="flex flex-wrap items-center justify-between gap-4">
                                <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold uppercase tracking-widest text-gray-400">Example SKU</p>
                                    <p className="mt-2 break-all font-mono text-xl font-bold text-gray-900 sm:text-2xl">
                                        {formattedExample || 'Choose at least one component'}
                                    </p>
                                    <p className="mt-2 text-xs text-gray-500">
                                        Uses assigned category prefixes when available. Existing-product preview calculates exact SKUs per product.
                                    </p>
                                </div>
                                {canEdit && (
                                    <button disabled={saving || applying || !hasSelectedComponent} className={`${button} w-full bg-orange-500 text-white hover:bg-orange-600 sm:w-auto`}>
                                        {saving ? 'Saving…' : 'Save configuration'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {tab === 'format' && (
                        <>
                            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                                <h2 className="text-lg font-bold text-gray-900">Automatic SKUs for new products</h2>
                                <label className={`mt-4 flex items-start gap-3 rounded-xl border border-gray-200 p-4 ${canEdit ? 'cursor-pointer' : 'cursor-default bg-gray-50/70'}`}>
                                    <input
                                        type="checkbox"
                                        disabled={!canEdit}
                                        checked={Boolean(data.enabled)}
                                        onChange={event => change('enabled', event.target.checked)}
                                        className="mt-1 h-4 w-4 accent-orange-500"
                                    />
                                    <span>
                                        <span className="block text-sm font-semibold text-gray-900">Generate local SKUs automatically</span>
                                        <span className="mt-1 block text-sm leading-6 text-gray-500">
                                            Applies to new manual products and supplier imports. A SKU entered manually is kept. Saving this configuration does not change existing products.
                                        </span>
                                    </span>
                                </label>
                            </section>

                            <div className="grid gap-6 xl:grid-cols-2">
                                <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                                    <h2 className="text-lg font-bold text-gray-900">Choose independent components</h2>
                                    <p className="mt-1 text-sm text-gray-500">Use any combination, such as category code and sequence only.</p>
                                    <div className="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
                                        {components.map(component => (
                                            <label
                                                key={component.key}
                                                className={`flex gap-3 rounded-xl border p-3 ${canEdit ? 'cursor-pointer' : 'cursor-default'} ${data.components.includes(component.key) ? 'border-orange-200 bg-orange-50/60' : 'border-gray-100 hover:bg-gray-50'}`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    disabled={!canEdit}
                                                    checked={data.components.includes(component.key)}
                                                    onChange={() => toggleComponent(component.key)}
                                                    className="mt-1 h-4 w-4 shrink-0 accent-orange-500"
                                                />
                                                <span>
                                                    <span className="text-sm font-semibold text-gray-800">{component.label}</span>
                                                    <span className="mt-0.5 block text-xs leading-5 text-gray-500">{component.description}</span>
                                                </span>
                                            </label>
                                        ))}
                                    </div>
                                </section>

                                <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                                    <h2 className="text-lg font-bold text-gray-900">Order and format</h2>
                                    <p className="mt-1 text-sm text-gray-500">Move components to choose how the SKU reads.</p>
                                    <ol className="mt-5 space-y-2">
                                        {data.components.map((key, index) => (
                                            <li key={key} className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2">
                                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-500">
                                                    {index + 1}
                                                </span>
                                                <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-800">
                                                    {components.find(item => item.key === key)?.label || humanize(key)}
                                                </span>
                                                {canEdit && (
                                                    <div className="flex items-center gap-1">
                                                        <button
                                                            type="button"
                                                            aria-label={`Move ${humanize(key)} up`}
                                                            disabled={index === 0}
                                                            onClick={() => moveComponent(index, -1)}
                                                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-25"
                                                        >
                                                            ↑
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label={`Move ${humanize(key)} down`}
                                                            disabled={index === data.components.length - 1}
                                                            onClick={() => moveComponent(index, 1)}
                                                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 disabled:opacity-25"
                                                        >
                                                            ↓
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label={`Remove ${humanize(key)}`}
                                                            onClick={() => toggleComponent(key)}
                                                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600"
                                                        >
                                                            ×
                                                        </button>
                                                    </div>
                                                )}
                                            </li>
                                        ))}
                                    </ol>
                                    {!hasSelectedComponent && <p className="mt-3 text-sm text-red-600">Choose at least one component before saving.</p>}
                                    <div className="mt-6 grid gap-4 sm:grid-cols-2">
                                        <Field label="Static prefix" help="Letters and numbers only (max 12).">
                                            <input
                                                className={control}
                                                disabled={!canEdit}
                                                maxLength={12}
                                                value={data.static_prefix}
                                                onChange={event => change('static_prefix', event.target.value.replace(/[^A-Za-z0-9]/g, ''))}
                                                placeholder="TL"
                                            />
                                        </Field>
                                        <Field label="Static suffix" help="Letters and numbers only (max 12).">
                                            <input
                                                className={control}
                                                disabled={!canEdit}
                                                maxLength={12}
                                                value={data.suffix}
                                                onChange={event => change('suffix', event.target.value.replace(/[^A-Za-z0-9]/g, ''))}
                                                placeholder="BD"
                                            />
                                        </Field>
                                        <Field label="Separator">
                                            <select className={control} disabled={!canEdit} value={data.separator} onChange={event => change('separator', event.target.value)}>
                                                <option value="-">Hyphen (-)</option>
                                                <option value="_">Underscore (_)</option>
                                                <option value="">No separator</option>
                                            </select>
                                        </Field>
                                        <Field label="Letter case">
                                            <select className={control} disabled={!canEdit} value={data.case} onChange={event => change('case', event.target.value)}>
                                                <option value="upper">Uppercase</option>
                                                <option value="lower">Lowercase</option>
                                            </select>
                                        </Field>
                                        <Field label="Sequence starting number" help="The sequence never moves backward below the next available number.">
                                            <input
                                                className={control}
                                                disabled={!canEdit}
                                                type="number"
                                                min="1"
                                                step="1"
                                                value={data.sequence_start}
                                                onChange={event => change('sequence_start', event.target.value)}
                                            />
                                        </Field>
                                        <Field label="Sequence digits" help="6 digits produces 000001. Longer numbers are kept in full.">
                                            <input
                                                className={control}
                                                disabled={!canEdit}
                                                type="number"
                                                min="1"
                                                max="12"
                                                step="1"
                                                value={data.sequence_padding}
                                                onChange={event => change('sequence_padding', event.target.value)}
                                            />
                                        </Field>
                                    </div>
                                    <p className="mt-4 rounded-xl bg-gray-50 p-3 text-xs leading-5 text-gray-600">
                                        Next available sequence: <strong className="font-mono text-gray-900">{Number(next_sequence).toLocaleString()}</strong>. Sequence and local product ID help keep generated SKUs unique.
                                    </p>
                                </section>
                            </div>
                            <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-900">
                                Category prefixes are managed separately in{' '}
                                <button type="button" onClick={() => switchTab('prefixes')} className="font-semibold underline underline-offset-2">
                                    Prefix setup
                                </button>
                                . Supplier IDs and supplier SKUs keep their original values for synchronization. Variant offers use the local parent SKU with an option suffix; supplier variant references remain separate.
                            </div>
                        </>
                    )}

                    {tab === 'prefixes' && (
                        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                            <div className="p-5 sm:p-6">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <h2 className="text-lg font-bold text-gray-900">Category prefix setup</h2>
                                        <p className="mt-1 max-w-3xl text-sm leading-6 text-gray-500">
                                            Set an independent alphanumeric code (max 12 chars) for each category, subcategory, and sub-subcategory.
                                        </p>
                                    </div>
                                    {canViewCategories && (
                                        <Link href="/admin/categories" className="text-sm font-semibold text-orange-600 hover:text-orange-700">
                                            Manage categories →
                                        </Link>
                                    )}
                                </div>
                                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                    <div className="sm:col-span-2">
                                        <Field label="Search categories or codes">
                                            <input
                                                type="search"
                                                className={control}
                                                value={categorySearch}
                                                onChange={event => {
                                                    const value = event.target.value;
                                                    setCategorySearch(value);
                                                    syncUrlQuery({ tab: 'prefixes', cq: value });
                                                }}
                                                placeholder="Search category, path or prefix…"
                                            />
                                        </Field>
                                    </div>
                                    <Field label="Category level">
                                        <select
                                            className={control}
                                            value={categoryLevel}
                                            onChange={event => {
                                                const value = event.target.value;
                                                setCategoryLevel(value);
                                                syncUrlQuery({ tab: 'prefixes', clevel: value });
                                            }}
                                        >
                                            <option value="all">All levels</option>
                                            <option value="0">Category</option>
                                            <option value="1">Subcategory</option>
                                            <option value="2">Sub-subcategory</option>
                                        </select>
                                    </Field>
                                    <Field label="Prefix status">
                                        <select
                                            className={control}
                                            value={categoryStatus}
                                            onChange={event => {
                                                const value = event.target.value;
                                                setCategoryStatus(value);
                                                syncUrlQuery({ tab: 'prefixes', cstatus: value });
                                            }}
                                        >
                                            <option value="all">All statuses</option>
                                            <option value="missing">Missing required code ({missingCodes})</option>
                                            <option value="assigned">Code assigned</option>
                                            <option value="duplicate">Duplicate code ({duplicateCodes})</option>
                                            <option value="unused">Not used in format</option>
                                        </select>
                                    </Field>
                                </div>
                                {(categorySearch.trim() || categoryLevel !== 'all' || categoryStatus !== 'all') && (
                                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                                        {categorySearch.trim() && (
                                            <button
                                                type="button"
                                                onClick={() => { setCategorySearch(''); syncUrlQuery({ tab: 'prefixes', cq: '' }); }}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 font-medium text-orange-800 ring-1 ring-orange-200 hover:bg-orange-100"
                                            >
                                                Search: &ldquo;{categorySearch.trim()}&rdquo; <span aria-hidden="true">×</span>
                                            </button>
                                        )}
                                        {categoryLevel !== 'all' && (
                                            <button
                                                type="button"
                                                onClick={() => { setCategoryLevel('all'); syncUrlQuery({ tab: 'prefixes', clevel: 'all' }); }}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700 hover:bg-slate-200"
                                            >
                                                Level: {levelLabels[Number(categoryLevel)]} <span aria-hidden="true">×</span>
                                            </button>
                                        )}
                                        {categoryStatus !== 'all' && (
                                            <button
                                                type="button"
                                                onClick={() => { setCategoryStatus('all'); syncUrlQuery({ tab: 'prefixes', cstatus: 'all' }); }}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700 hover:bg-slate-200"
                                            >
                                                Status: {humanize(categoryStatus)} <span aria-hidden="true">×</span>
                                            </button>
                                        )}
                                    </div>
                                )}
                                <p className={`mt-4 rounded-xl p-3 text-sm leading-6 ${missingCodes || duplicateCodes ? 'bg-amber-50 text-amber-900' : 'bg-gray-50 text-gray-600'}`}>
                                    {missingCodes
                                        ? `${missingCodes} categories have no code for an enabled SKU component. Products using those categories cannot receive a generated SKU until the code is set.`
                                        : duplicateCodes
                                            ? `${duplicateCodes} categories share a duplicate prefix. Make prefixes distinct unless every SKU also contains a unique sequence or local ID.`
                                            : 'Codes are required only for hierarchy levels enabled in your SKU format. A missing required level or code blocks generation for that product.'}
                                </p>
                            </div>

                            <div className="max-h-[560px] overflow-y-auto border-t border-gray-100">
                                <div className="sticky top-0 z-10 hidden bg-gray-50 px-6 py-3 text-xs font-semibold uppercase tracking-wide text-gray-400 lg:grid lg:grid-cols-[minmax(0,1fr)_120px_130px_190px] lg:gap-4">
                                    <span>Category hierarchy</span>
                                    <span>Level</span>
                                    <span>Status</span>
                                    <span>Prefix / code</span>
                                </div>
                                <div className="divide-y divide-gray-100">
                                    {visibleCategories.map(category => (
                                        <div
                                            key={category.id}
                                            className="flex flex-col gap-3 px-5 py-4 lg:grid lg:grid-cols-[minmax(0,1fr)_120px_130px_190px] lg:items-center lg:gap-4 lg:px-6"
                                        >
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <p className="font-semibold text-gray-800">{category.name}</p>
                                                    {typeof category.products_count === 'number' && (
                                                        canViewProducts ? (
                                                            <Link
                                                                href={`/admin/products?category=${category.id}&category_scope=direct`}
                                                                className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 transition hover:bg-orange-50 hover:text-orange-700"
                                                            >
                                                                {category.products_count.toLocaleString()} {category.products_count === 1 ? 'product' : 'products'} →
                                                            </Link>
                                                        ) : (
                                                            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                                                                {category.products_count.toLocaleString()} {category.products_count === 1 ? 'product' : 'products'}
                                                            </span>
                                                        )
                                                    )}
                                                </div>
                                                <p className="mt-1 break-words text-xs leading-5 text-gray-500">{category.pathLabel}</p>
                                                <div className="mt-1.5 flex flex-wrap items-center gap-2 lg:hidden">
                                                    <span className="text-xs text-gray-400">{levelLabels[category.depth] || 'Nested category'}</span>
                                                    {category.isMissingRequired ? (
                                                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Required</span>
                                                    ) : category.isDuplicateCode ? (
                                                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Duplicate</span>
                                                    ) : category.hasCode ? (
                                                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Set</span>
                                                    ) : (
                                                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500">Optional</span>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="hidden text-sm text-gray-500 lg:block">
                                                {levelLabels[category.depth] || 'Nested category'}
                                            </div>
                                            <div className="hidden lg:block">
                                                {category.isMissingRequired ? (
                                                    <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">Required</span>
                                                ) : category.isDuplicateCode ? (
                                                    <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">Duplicate</span>
                                                ) : category.hasCode ? (
                                                    <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">Set</span>
                                                ) : (
                                                    <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-500">Optional</span>
                                                )}
                                            </div>
                                            <div>
                                                <input
                                                    aria-label={`Prefix for ${category.pathLabel}`}
                                                    disabled={!canEdit}
                                                    className="w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100 disabled:bg-gray-50 disabled:text-gray-500"
                                                    maxLength={12}
                                                    value={data.category_codes[category.id] || ''}
                                                    placeholder={['MEN', 'SHIRT', 'CASUAL'][category.depth] || 'CODE'}
                                                    onChange={event =>
                                                        change('category_codes', {
                                                            ...data.category_codes,
                                                            [category.id]: event.target.value.replace(/[^A-Za-z0-9]/g, ''),
                                                        })
                                                    }
                                                />
                                            </div>
                                        </div>
                                    ))}
                                    {visibleCategories.length === 0 && (
                                        <div className="px-6 py-12 text-center text-sm text-gray-500">
                                            {categories.length ? 'No categories match your filters.' : 'Create categories before assigning prefixes.'}
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-5 py-3 text-xs text-gray-500 sm:px-6">
                                <span>Showing {visibleCategories.length} of {categories.length} categories.</span>
                                {(categorySearch || categoryLevel !== 'all' || categoryStatus !== 'all') && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setCategorySearch('');
                                            setCategoryLevel('all');
                                            setCategoryStatus('all');
                                            syncUrlQuery({ tab: 'prefixes', cq: '', clevel: 'all', cstatus: 'all' });
                                        }}
                                        className="font-semibold text-orange-600 hover:text-orange-700"
                                    >
                                        Clear filters
                                    </button>
                                )}
                            </div>
                        </section>
                    )}

                    {tab === 'existing' && canExecute && (
                        <>
                            <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
                                <h2 className="text-lg font-bold text-gray-900">Preview before changing existing SKUs</h2>
                                <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-500">
                                    Target products by status, source, category subtree, or search query. Applying the preview saves the active configuration and updates the matched products together.
                                </p>
                                <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                    <Field label="Products to update">
                                        <select
                                            disabled={applying}
                                            className={control}
                                            value={scope}
                                            onChange={event => { invalidatePreview(); setScope(event.target.value); }}
                                        >
                                            <option value="missing">Only products missing a SKU ({Number(totals.missing || 0).toLocaleString()})</option>
                                            <option value="unmanaged">Missing or unmanaged SKUs ({Number(totals.unmanaged ?? totals.missing ?? 0).toLocaleString()})</option>
                                            <option value="all">All existing products ({Number(totals.products || 0).toLocaleString()})</option>
                                        </select>
                                    </Field>
                                    <Field label="Product source">
                                        <select
                                            disabled={applying}
                                            className={control}
                                            value={source}
                                            onChange={event => { invalidatePreview(); setSource(event.target.value); }}
                                        >
                                            <option value="all">All sources</option>
                                            <option value="manual">Manual products ({Number(totals.manual || 0).toLocaleString()})</option>
                                            <option value="dropshipping">Dropshipping imports ({Number(totals.dropshipping || 0).toLocaleString()})</option>
                                        </select>
                                    </Field>
                                    <Field label="Category filter">
                                        <select
                                            disabled={applying}
                                            className={control}
                                            value={targetCategoryId}
                                            onChange={event => { invalidatePreview(); setTargetCategoryId(event.target.value); }}
                                        >
                                            <option value="">All categories</option>
                                            {categoryRows.map(cat => (
                                                <option key={cat.id} value={cat.id}>
                                                    {cat.pathLabel}
                                                </option>
                                            ))}
                                        </select>
                                    </Field>
                                    <Field label="Search product / SKU">
                                        <input
                                            type="search"
                                            disabled={applying}
                                            className={control}
                                            value={targetSearch}
                                            onChange={event => { invalidatePreview(); setTargetSearch(event.target.value); }}
                                            placeholder="Name, SKU, #ID, supplier…"
                                        />
                                    </Field>
                                </div>
                                <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl bg-gray-50 p-4">
                                    <div className="min-w-0">
                                        <span className="text-xs font-bold uppercase tracking-wide text-gray-400">Current format example</span>
                                        <p className="mt-1 break-all font-mono text-lg font-semibold text-gray-900">{formattedExample || 'No components selected'}</p>
                                    </div>
                                    <button type="button" onClick={() => switchTab('format')} className="text-xs font-semibold text-orange-600 hover:text-orange-700">
                                        {canEdit ? 'Edit format →' : 'View format →'}
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    disabled={previewBusy || applying || !hasSelectedComponent}
                                    onClick={requestPreview}
                                    className={`${button} mt-5 w-full bg-gray-900 text-white hover:bg-gray-700 sm:w-auto`}
                                >
                                    {previewBusy ? 'Preparing preview…' : 'Preview SKU changes'}
                                </button>
                                {previewError && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{previewError}</p>}
                            </section>

                            {preview && (
                                <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm" aria-live="polite">
                                    <div className="p-5 sm:p-6">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <h2 className="text-lg font-bold text-gray-900">Review SKU changes</h2>
                                                {preview.samples?.length > 0 && preview.changed_count > preview.samples.length && (
                                                    <p className="mt-0.5 text-xs text-gray-500">
                                                        Showing first {preview.samples.length} of {Number(preview.changed_count || 0).toLocaleString()} proposed changes
                                                    </p>
                                                )}
                                            </div>
                                            {(preview.samples?.length > 0 || preview.errors?.length > 0) && (
                                                <input
                                                    type="search"
                                                    value={previewFilter}
                                                    onChange={event => setPreviewFilter(event.target.value)}
                                                    placeholder="Filter preview items…"
                                                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-100 sm:w-64"
                                                />
                                            )}
                                        </div>
                                        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                            {[
                                                ['Matched products', preview.total],
                                                ['SKUs to change', preview.changed_count],
                                                ['Issues to resolve', preview.total_errors ?? preview.errors?.length ?? 0],
                                            ].map(([label, value]) => (
                                                <div key={label} className="rounded-xl bg-gray-50 p-3">
                                                    <p className="text-xs text-gray-500">{label}</p>
                                                    <p className="mt-1 text-xl font-bold text-gray-900">{Number(value || 0).toLocaleString()}</p>
                                                </div>
                                            ))}
                                        </div>
                                        {preview.errors?.length > 0 && (
                                            <div role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-800">
                                                <p className="font-semibold">
                                                    Resolve these issues before applying{preview.total_errors > preview.errors.length ? ` (showing first ${preview.errors.length} of ${preview.total_errors})` : ''}.
                                                </p>
                                                <ul className="mt-2 max-h-64 list-inside list-disc space-y-2 overflow-y-auto">
                                                    {filteredErrors.map((error, index) => (
                                                        <li key={`${error.id}-${index}`}>
                                                            {canViewProducts && error.id ? (
                                                                <Link href={`/admin/products/${error.id}/edit`} className="font-semibold underline underline-offset-2 hover:text-red-900">
                                                                    {error.name || `Product #${error.id}`}:
                                                                </Link>
                                                            ) : (
                                                                <span className="font-semibold">{error.name || `Product #${error.id}`}:</span>
                                                            )}{' '}
                                                            {error.message}
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )}
                                        {!preview.changed_count && !preview.errors?.length && (
                                            <p className="mt-4 text-sm text-gray-500">No SKU changes are needed for these matched products.</p>
                                        )}
                                    </div>

                                    {preview.samples?.length > 0 && (
                                        <>
                                            <div className="divide-y divide-gray-100 border-t border-gray-100 md:hidden">
                                                {filteredSamples.map(sample => (
                                                    <div key={sample.id} className="space-y-2 p-4 text-sm">
                                                        {canViewProducts ? (
                                                            <Link href={`/admin/products/${sample.id}/edit`} className="font-semibold text-gray-800 hover:text-orange-600">
                                                                {sample.name}
                                                            </Link>
                                                        ) : (
                                                            <p className="font-semibold text-gray-800">{sample.name}</p>
                                                        )}
                                                        <p className="text-xs text-gray-400">Local ID: {sample.id}</p>
                                                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-gray-50 p-3">
                                                            <div>
                                                                <p className="text-[11px] uppercase text-gray-400">Current SKU</p>
                                                                <p className="mt-0.5 break-all font-mono text-xs text-gray-600">{sample.old_sku || 'Missing'}</p>
                                                            </div>
                                                            <div>
                                                                <p className="text-[11px] uppercase text-gray-400">Proposed SKU</p>
                                                                <p className="mt-0.5 break-all font-mono text-xs font-semibold text-gray-900">{sample.new_sku}</p>
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                            <div className="hidden overflow-x-auto border-t border-gray-100 md:block">
                                                <table className="w-full text-left text-sm">
                                                    <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-400">
                                                        <tr>
                                                            <th className="px-6 py-3 font-semibold">Product</th>
                                                            <th className="px-6 py-3 font-semibold">Current SKU</th>
                                                            <th className="px-6 py-3 font-semibold">Proposed SKU</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-gray-100">
                                                        {filteredSamples.map(sample => (
                                                            <tr key={sample.id}>
                                                                <td className="max-w-xs px-6 py-4 font-medium text-gray-800">
                                                                    {canViewProducts ? (
                                                                        <Link href={`/admin/products/${sample.id}/edit`} className="hover:text-orange-600">
                                                                            {sample.name}
                                                                        </Link>
                                                                    ) : (
                                                                        sample.name
                                                                    )}
                                                                    <span className="mt-1 block text-xs font-normal text-gray-400">Local ID: {sample.id}</span>
                                                                </td>
                                                                <td className="break-all px-6 py-4 font-mono text-gray-500">{sample.old_sku || 'Missing'}</td>
                                                                <td className="break-all px-6 py-4 font-mono font-semibold text-gray-900">{sample.new_sku}</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </>
                                    )}

                                    <div className="border-t border-gray-100 p-5 sm:p-6">
                                        <p className="text-xs leading-5 text-gray-500">
                                            Preview shows up to 30 sample changes; the server validates all matched products atomically. Editing format, prefixes, or filters invalidates this preview.
                                        </p>
                                        <label className="mt-4 flex items-start gap-3 text-sm leading-6 text-gray-700">
                                            <input
                                                type="checkbox"
                                                checked={confirmed}
                                                disabled={applying || Boolean(preview.errors?.length) || !preview.changed_count}
                                                onChange={event => setConfirmed(event.target.checked)}
                                                className="mt-1.5 h-4 w-4 shrink-0 accent-orange-500"
                                            />
                                            <span>
                                                I reviewed the preview and want to update {Number(preview.changed_count || 0).toLocaleString()} local SKUs and save this configuration.
                                            </span>
                                        </label>
                                        <button
                                            type="button"
                                            onClick={apply}
                                            disabled={!confirmed || !preview.token || Boolean(preview.errors?.length) || !preview.changed_count || applying}
                                            className={`${button} mt-4 w-full bg-orange-500 text-white hover:bg-orange-600 sm:w-auto`}
                                        >
                                            {applying ? 'Applying SKU changes…' : 'Save configuration & update SKUs'}
                                        </button>
                                    </div>
                                </section>
                            )}
                        </>
                    )}

                    {tab === 'history' && (
                        <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                            <div className="p-5 sm:p-6">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div>
                                        <h2 className="text-lg font-bold text-gray-900">Configuration and update history</h2>
                                        <p className="mt-1 text-sm text-gray-500">Search audit runs by admin, run #ID, product name, or old/new SKU.</p>
                                    </div>
                                    {historyMeta && (
                                        <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600">
                                            {Number(historyMeta.total || 0).toLocaleString()} runs
                                        </span>
                                    )}
                                </div>

                                <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1fr_auto]">
                                    <input
                                        type="search"
                                        aria-label="Search SKU history"
                                        className={control}
                                        value={historySearch}
                                        onChange={event => setHistorySearch(event.target.value)}
                                        onKeyDown={event => {
                                            if (event.key === 'Enter') {
                                                event.preventDefault();
                                                applyHistoryFilters();
                                            }
                                        }}
                                        placeholder="Actor, #run ID, product, category, or SKU…"
                                    />
                                    <select
                                        aria-label="History action"
                                        className={control}
                                        value={historyAction}
                                        onChange={event => {
                                            const value = event.target.value;
                                            setHistoryAction(value);
                                            applyHistoryFilters({ haction: value, page: 1 });
                                        }}
                                    >
                                        <option value="all">All actions</option>
                                        <option value="configuration_saved">Configuration saved</option>
                                        <option value="existing_updated">Existing updated</option>
                                    </select>
                                    <select
                                        aria-label="History scope"
                                        className={control}
                                        value={historyScope}
                                        onChange={event => {
                                            const value = event.target.value;
                                            setHistoryScope(value);
                                            applyHistoryFilters({ hscope: value, page: 1 });
                                        }}
                                    >
                                        <option value="all">All scopes</option>
                                        <option value="future">New products only</option>
                                        <option value="missing">Missing SKUs</option>
                                        <option value="unmanaged">Unmanaged SKUs</option>
                                        <option value="all_products">All existing products</option>
                                        <option value="filtered">Category / search targeted</option>
                                    </select>
                                    <select
                                        aria-label="History date range"
                                        className={control}
                                        value={historyDate}
                                        onChange={event => {
                                            const value = event.target.value;
                                            setHistoryDate(value);
                                            applyHistoryFilters({ hdate: value, page: 1 });
                                        }}
                                    >
                                        <option value="all">Any date</option>
                                        <option value="today">Today</option>
                                        <option value="7d">Last 7 days</option>
                                        <option value="30d">Last 30 days</option>
                                        <option value="older_30d">Older than 30 days</option>
                                    </select>
                                    <div className="mt-1.5 flex gap-2 sm:col-span-2 lg:col-span-1">
                                        <button
                                            type="button"
                                            onClick={() => applyHistoryFilters({ page: 1 })}
                                            className={`${button} flex-1 bg-gray-900 text-white hover:bg-gray-700 lg:flex-none`}
                                        >
                                            Filter
                                        </button>
                                        {(historySearch || historyAction !== 'all' || historyScope !== 'all' || historyDate !== 'all') && (
                                            <button
                                                type="button"
                                                onClick={resetHistoryFilters}
                                                className={`${button} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}
                                            >
                                                Reset
                                            </button>
                                        )}
                                    </div>
                                </div>
                                {(historySearch.trim() || historyAction !== 'all' || historyScope !== 'all' || historyDate !== 'all') && (
                                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                                        {historySearch.trim() && (
                                            <button
                                                type="button"
                                                onClick={() => { setHistorySearch(''); applyHistoryFilters({ hq: '', page: 1 }); }}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 font-medium text-orange-800 ring-1 ring-orange-200 hover:bg-orange-100"
                                            >
                                                Query: &ldquo;{historySearch.trim()}&rdquo; <span aria-hidden="true">×</span>
                                            </button>
                                        )}
                                        {historyAction !== 'all' && (
                                            <button
                                                type="button"
                                                onClick={() => { setHistoryAction('all'); applyHistoryFilters({ haction: 'all', page: 1 }); }}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700 hover:bg-slate-200"
                                            >
                                                Action: {humanize(historyAction)} <span aria-hidden="true">×</span>
                                            </button>
                                        )}
                                        {historyScope !== 'all' && (
                                            <button
                                                type="button"
                                                onClick={() => { setHistoryScope('all'); applyHistoryFilters({ hscope: 'all', page: 1 }); }}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700 hover:bg-slate-200"
                                            >
                                                Scope: {humanize(historyScope)} <span aria-hidden="true">×</span>
                                            </button>
                                        )}
                                        {historyDate !== 'all' && (
                                            <button
                                                type="button"
                                                onClick={() => { setHistoryDate('all'); applyHistoryFilters({ hdate: 'all', page: 1 }); }}
                                                className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700 hover:bg-slate-200"
                                            >
                                                Date: {historyDate === 'today' ? 'Today' : historyDate === '7d' ? 'Last 7 days' : historyDate === '30d' ? 'Last 30 days' : 'Older than 30 days'} <span aria-hidden="true">×</span>
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>

                            {runError && <p role="alert" className="mx-5 mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 sm:mx-6">{runError}</p>}

                            <div className="divide-y divide-gray-100 border-t border-gray-100 md:hidden">
                                {historyItems.map((entry, index) => (
                                    <div key={entry.id || index} className="space-y-2 p-4 text-sm">
                                        <div className="flex items-start justify-between gap-2">
                                            <div>
                                                <p className="font-semibold text-gray-800">{humanize(entry.action)}</p>
                                                <p className="text-xs text-gray-500">
                                                    #{entry.id} · {entry.actor_name || 'System'}
                                                </p>
                                            </div>
                                            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700">
                                                {Number(entry.changed_count || 0).toLocaleString()} SKUs
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                                            <span>{scopeLabel(entry.scope)}</span>
                                            <span>{dateLabel(entry.created_at)}</span>
                                        </div>
                                        {entry.id && (
                                            <button
                                                type="button"
                                                disabled={runBusy}
                                                onClick={() => { setRunSearch(''); openRunDetails(entry.id); }}
                                                className="inline-flex w-full items-center justify-center rounded-xl border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                                            >
                                                Inspect changes
                                            </button>
                                        )}
                                    </div>
                                ))}
                                {historyItems.length === 0 && (
                                    <div className="px-6 py-12 text-center text-sm text-gray-500">No SKU configuration changes match your search.</div>
                                )}
                            </div>

                            <div className="hidden overflow-x-auto border-t border-gray-100 md:block">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-400">
                                        <tr>
                                            <th className="px-6 py-3 font-semibold">Run & Action</th>
                                            <th className="px-6 py-3 font-semibold">Admin</th>
                                            <th className="px-6 py-3 font-semibold">Scope</th>
                                            <th className="px-6 py-3 font-semibold">SKUs changed</th>
                                            <th className="px-6 py-3 font-semibold">Date</th>
                                            <th className="px-6 py-3 text-right font-semibold">Audit</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {historyItems.map((entry, index) => (
                                            <tr key={entry.id || index}>
                                                <td className="px-6 py-4 font-medium text-gray-800">
                                                    <span>{humanize(entry.action)}</span>
                                                    {entry.id && <span className="ml-2 text-xs font-normal text-gray-400">#{entry.id}</span>}
                                                </td>
                                                <td className="px-6 py-4 text-gray-600">{entry.actor_name || 'System'}</td>
                                                <td className="px-6 py-4 text-gray-600">{scopeLabel(entry.scope)}</td>
                                                <td className="px-6 py-4 text-gray-600">{Number(entry.changed_count || 0).toLocaleString()}</td>
                                                <td className="whitespace-nowrap px-6 py-4 text-gray-500">{dateLabel(entry.created_at)}</td>
                                                <td className="px-6 py-4 text-right">
                                                    {entry.id && (
                                                        <button
                                                            type="button"
                                                            disabled={runBusy}
                                                            onClick={() => { setRunSearch(''); openRunDetails(entry.id); }}
                                                            className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                                                        >
                                                            Inspect
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                        {historyItems.length === 0 && (
                                            <tr>
                                                <td colSpan={6} className="px-6 py-12 text-center text-gray-500">
                                                    No SKU configuration changes have been recorded yet.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {historyMeta && historyMeta.last_page > 1 && (
                                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 px-5 py-3 text-xs text-gray-600 sm:px-6">
                                    <span>Page {historyMeta.current_page} of {historyMeta.last_page}</span>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            disabled={historyMeta.current_page <= 1}
                                            onClick={() => applyHistoryFilters({ page: historyMeta.current_page - 1 })}
                                            className="rounded-lg border border-gray-200 px-3 py-1.5 font-semibold disabled:opacity-40"
                                        >
                                            Previous
                                        </button>
                                        <button
                                            type="button"
                                            disabled={historyMeta.current_page >= historyMeta.last_page}
                                            onClick={() => applyHistoryFilters({ page: historyMeta.current_page + 1 })}
                                            className="rounded-lg border border-gray-200 px-3 py-1.5 font-semibold disabled:opacity-40"
                                        >
                                            Next
                                        </button>
                                    </div>
                                </div>
                            )}
                        </section>
                    )}
                    {canEdit && isDirty && (tab === 'format' || tab === 'prefixes') && (
                        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
                            <div className="text-xs sm:text-sm">
                                <span className="font-semibold text-amber-900">Unsaved configuration changes</span>
                                <span className="hidden text-gray-500 sm:inline"> · Saving updates future products only.</span>
                            </div>
                            <div className="flex w-full gap-2 sm:w-auto">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setData(normalizedConfig(config));
                                        invalidatePreview();
                                    }}
                                    className={`${button} flex-1 border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 sm:flex-none`}
                                >
                                    Discard
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving || applying || !hasSelectedComponent}
                                    className={`${button} flex-1 bg-orange-500 text-white hover:bg-orange-600 sm:flex-none`}
                                >
                                    {saving ? 'Saving…' : 'Save changes'}
                                </button>
                            </div>
                        </div>
                    )}
                </form>
            </div>

            {runModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
                    <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
                        <div className="flex items-start justify-between gap-4 border-b border-gray-100 p-5">
                            <div>
                                <p className="text-xs font-bold uppercase tracking-wider text-orange-600">Audit Run #{runModal.run.id}</p>
                                <h3 className="mt-1 text-lg font-bold text-gray-900">
                                    {humanize(runModal.run.action)} · {Number(runModal.run.changed_count || 0).toLocaleString()} SKUs changed
                                </h3>
                                <p className="mt-1 text-xs text-gray-500">
                                    By {runModal.run.actor_name || 'System'} · {scopeLabel(runModal.run.scope)} · {dateLabel(runModal.run.created_at)}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRunModal(null)}
                                className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-gray-500 hover:bg-gray-100"
                            >
                                Close
                            </button>
                        </div>

                        <div className="space-y-4 overflow-y-auto p-5">
                            {runModal.run.config_after && (
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div className="rounded-xl bg-gray-50 p-3 text-xs">
                                        <p className="font-semibold text-gray-500">Previous format</p>
                                        <p className="mt-1 break-all font-mono text-gray-700">
                                            {formatSummary(runModal.run.config_before)}
                                        </p>
                                    </div>
                                    <div className="rounded-xl bg-orange-50/70 p-3 text-xs">
                                        <p className="font-semibold text-orange-700">Saved format</p>
                                        <p className="mt-1 break-all font-mono text-gray-900">
                                            {formatSummary(runModal.run.config_after)}
                                        </p>
                                    </div>
                                </div>
                            )}

                            <div className="flex flex-wrap gap-2">
                                <input
                                    type="search"
                                    value={runSearch}
                                    onChange={event => setRunSearch(event.target.value)}
                                    onKeyDown={event => {
                                        if (event.key === 'Enter') {
                                            event.preventDefault();
                                            openRunDetails(runModal.run.id, runSearch, 1);
                                        }
                                    }}
                                    placeholder="Search product, category, or old/new SKU…"
                                    className="min-w-0 flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-orange-400"
                                />
                                <button
                                    type="button"
                                    disabled={runBusy}
                                    onClick={() => openRunDetails(runModal.run.id, runSearch, 1)}
                                    className="rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-700"
                                >
                                    Search
                                </button>
                                {runSearch.trim() !== '' && (
                                    <button
                                        type="button"
                                        disabled={runBusy}
                                        onClick={() => { setRunSearch(''); openRunDetails(runModal.run.id, '', 1); }}
                                        className="rounded-xl border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                                    >
                                        Reset
                                    </button>
                                )}
                            </div>

                            {runModal.items?.length > 0 ? (
                                <div className="divide-y divide-gray-100 rounded-xl border border-gray-200">
                                    {runModal.items.map(item => (
                                        <div key={item.id} className="flex flex-col gap-2 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                                            <div className="min-w-0">
                                                {canViewProducts && item.product_id ? (
                                                    <Link href={`/admin/products/${item.product_id}/edit`} className="block truncate font-semibold text-gray-800 hover:text-orange-600">
                                                        {item.product_name || `Product #${item.product_id}`}
                                                    </Link>
                                                ) : (
                                                    <p className="truncate font-semibold text-gray-800">{item.product_name || `Product #${item.product_id}`}</p>
                                                )}
                                                <p className="text-gray-400">
                                                    Product ID: #{item.product_id}{item.category_name ? ` · ${item.category_name}` : ''}
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2 font-mono">
                                                <span className="rounded bg-gray-100 px-2 py-0.5 text-gray-600">{item.old_sku || 'Missing'}</span>
                                                <span className="text-gray-400">→</span>
                                                <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">{item.new_sku}</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="rounded-xl bg-gray-50 p-4 text-center text-xs text-gray-500">
                                    {runModal.run.changed_count > 0 ? 'No matching SKU change items found.' : 'Configuration settings change only (no product SKUs modified).'}
                                </p>
                            )}

                            {runModal.pagination?.last_page > 1 && (
                                <div className="flex items-center justify-between text-xs text-gray-500">
                                    <span>
                                        Page {runModal.pagination.current_page} of {runModal.pagination.last_page} ({runModal.pagination.total} items)
                                    </span>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            disabled={runBusy || runModal.pagination.current_page <= 1}
                                            onClick={() => openRunDetails(runModal.run.id, runSearch, runModal.pagination.current_page - 1)}
                                            className="rounded-lg border border-gray-200 px-3 py-1.5 font-semibold disabled:opacity-40"
                                        >
                                            Previous
                                        </button>
                                        <button
                                            type="button"
                                            disabled={runBusy || runModal.pagination.current_page >= runModal.pagination.last_page}
                                            onClick={() => openRunDetails(runModal.run.id, runSearch, runModal.pagination.current_page + 1)}
                                            className="rounded-lg border border-gray-200 px-3 py-1.5 font-semibold disabled:opacity-40"
                                        >
                                            Next
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </AdminLayout>
    );
}
