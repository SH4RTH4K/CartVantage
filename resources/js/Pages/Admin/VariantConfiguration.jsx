import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router, usePage } from '@inertiajs/react';
import React, { useMemo, useState } from 'react';

const STARTER_SIZE_PACKS = [
  { label: 'Apparel (S–3XL)', values: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'] },
  { label: 'Waist / Shoes (28–44)', values: ['28', '30', '32', '34', '36', '38', '40', '42', '44'] },
  { label: 'Kids Ages', values: ['1-2 Years', '3-4 Years', '5-6 Years', '7-8 Years', '9-10 Years', '11-12 Years'] },
  { label: 'Pack / Volume', values: ['Free Size', '250g', '500g', '1kg', '100ml', '250ml', '500ml'] },
];

const inputClass =
  'w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-400';

function normalizeHex(raw) {
  const cleaned = String(raw || '').trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(cleaned)) return cleaned.toLowerCase();
  if (/^[0-9A-Fa-f]{6}$/.test(cleaned)) return `#${cleaned.toLowerCase()}`;
  return '#000000';
}

export default function VariantConfiguration({
  presets = { colors: [], sizes: [], custom_templates: [] },
  defaults = { colors: [], sizes: [], custom_templates: [] },
  usage = { colors: {}, sizes: {}, custom_types: [], total_variants: 0, variable_products: 0 },
  canEdit = false,
  canViewProducts = false,
  canAddProducts = false,
  canViewSkuConfig = false,
  canViewVariationMapping = false,
  canViewSettings = false,
}) {
  const { errors = {}, flash = {} } = usePage().props || {};

  const [colors, setColors] = useState(() => (Array.isArray(presets?.colors) ? presets.colors : []));
  const [sizes, setSizes] = useState(() => (Array.isArray(presets?.sizes) ? presets.sizes : []));
  const [customTemplates, setCustomTemplates] = useState(() =>
    Array.isArray(presets?.custom_templates) ? presets.custom_templates : []
  );

  const [colorSearch, setColorSearch] = useState('');
  const [newColorName, setNewColorName] = useState('');
  const [newColorHex, setNewColorHex] = useState('#1d4ed8');
  const [newSizeInput, setNewSizeInput] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateOptions, setNewTemplateOptions] = useState('');
  const [localError, setLocalError] = useState('');
  const [saving, setSaving] = useState(false);

  const savedSnapshot = useMemo(
    () =>
      JSON.stringify({
        colors: presets?.colors || [],
        sizes: presets?.sizes || [],
        custom_templates: presets?.custom_templates || [],
      }),
    [presets]
  );
  const currentSnapshot = useMemo(
    () => JSON.stringify({ colors, sizes, custom_templates: customTemplates }),
    [colors, sizes, customTemplates]
  );
  const isDirty = savedSnapshot !== currentSnapshot;

  const filteredColors = useMemo(() => {
    const q = colorSearch.trim().toLowerCase();
    return colors
      .map((color, idx) => ({ ...color, _idx: idx }))
      .filter(c => !q || String(c.name || '').toLowerCase().includes(q) || String(c.hex || '').toLowerCase().includes(q));
  }, [colors, colorSearch]);

  const addColorPreset = e => {
    e?.preventDefault?.();
    if (!canEdit) return;
    const name = newColorName.trim();
    if (!name) {
      setLocalError('Enter a color name before adding.');
      return;
    }
    if (colors.some(c => String(c.name || '').toLowerCase() === name.toLowerCase())) {
      setLocalError(`Color "${name}" is already in your preset list.`);
      return;
    }
    setLocalError('');
    setColors(prev => [...prev, { name: name.slice(0, 60), hex: normalizeHex(newColorHex) }]);
    setNewColorName('');
  };

  const updateColor = (index, patch) => {
    if (!canEdit) return;
    setColors(prev => prev.map((c, idx) => (idx === index ? { ...c, ...patch } : c)));
  };

  const moveColor = (index, direction) => {
    if (!canEdit) return;
    const target = index + direction;
    if (target < 0 || target >= colors.length) return;
    setColors(prev => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const addSizesFromString = raw => {
    if (!canEdit) return;
    const entries = String(raw || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    if (!entries.length) return;
    setLocalError('');
    setSizes(prev => {
      const existing = new Set(prev.map(v => String(v).toLowerCase()));
      const additions = [];
      for (const item of entries) {
        const truncated = item.slice(0, 60);
        if (!existing.has(truncated.toLowerCase())) {
          existing.add(truncated.toLowerCase());
          additions.push(truncated);
        }
      }
      return [...prev, ...additions].slice(0, 120);
    });
  };

  const addSizeSubmit = e => {
    e?.preventDefault?.();
    addSizesFromString(newSizeInput);
    setNewSizeInput('');
  };

  const moveSize = (index, direction) => {
    if (!canEdit) return;
    const target = index + direction;
    if (target < 0 || target >= sizes.length) return;
    setSizes(prev => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const addTemplate = e => {
    e?.preventDefault?.();
    if (!canEdit) return;
    const name = newTemplateName.trim();
    if (!name) {
      setLocalError('Enter a Custom Variant group name (e.g. Material, Storage).');
      return;
    }
    if (customTemplates.some(t => String(t.name || '').toLowerCase() === name.toLowerCase())) {
      setLocalError(`Template "${name}" already exists.`);
      return;
    }
    const opts = [];
    const seen = new Set();
    for (const part of newTemplateOptions.split(',').map(v => v.trim()).filter(Boolean)) {
      const key = part.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        opts.push(part.slice(0, 60));
      }
    }
    setLocalError('');
    setCustomTemplates(prev => [...prev, { name: name.slice(0, 60), options: opts.slice(0, 60) }].slice(0, 30));
    setNewTemplateName('');
    setNewTemplateOptions('');
  };

  const saveAll = e => {
    e?.preventDefault?.();
    if (!canEdit || saving) return;
    setLocalError('');
    setSaving(true);
    router.put(
      '/admin/variant-configuration',
      {
        colors: colors.map(c => ({ name: String(c.name || '').trim(), hex: normalizeHex(c.hex) })),
        sizes: sizes.map(s => String(s || '').trim()).filter(Boolean),
        custom_templates: customTemplates.map(t => ({
          name: String(t.name || '').trim(),
          options: (Array.isArray(t.options) ? t.options : []).map(o => String(o || '').trim()).filter(Boolean),
        })),
      },
      {
        preserveScroll: true,
        onFinish: () => setSaving(false),
      }
    );
  };

  const restoreAllDefaults = () => {
    if (!canEdit || saving) return;
    const doReset = () => {
      setSaving(true);
      router.put(
        '/admin/variant-configuration',
        { reset_defaults: true },
        {
          preserveScroll: true,
          onSuccess: page => {
            const nextPresets = page?.props?.presets;
            if (nextPresets) {
              setColors(nextPresets.colors || defaults.colors || []);
              setSizes(nextPresets.sizes || defaults.sizes || []);
              setCustomTemplates(nextPresets.custom_templates || []);
            }
          },
          onFinish: () => setSaving(false),
        }
      );
    };
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm('Restore Color & Size Variant presets to system defaults?', doReset);
    } else {
      doReset();
    }
  };

  const errorEntries = Object.entries(errors || {});

  return (
    <AdminLayout title="Color & Size Variants Configuration">
      <Head title="Color & Size Variants Configuration" />
      <form onSubmit={saveAll} className="mx-auto max-w-7xl space-y-6 pb-20 lg:pb-6">
        <header className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-widest text-orange-600">Products &amp; Stock</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900">
              Color &amp; Size Variants (কালার ও সাইজ অপশন)
            </h1>
            <p className="mt-1.5 max-w-3xl text-sm text-gray-500">
              Manage global quick-add Color swatches, Size chips, and Custom Variant group templates shown in Add / Edit Product.
              Per-product stock, pricing delta, and variant images are edited inside each product.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isDirty && (
              <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                Unsaved changes
              </span>
            )}
            {!canEdit && (
              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">
                Read-only view
              </span>
            )}
            {canViewProducts && (
              <Link
                href="/admin/products?type=variable"
                className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:border-orange-300"
              >
                Variable products →
              </Link>
            )}
            {canAddProducts && (
              <Link
                href="/admin/products/create"
                className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:border-orange-300"
              >
                + Add Product
              </Link>
            )}
            {canViewSkuConfig && (
              <Link
                href="/admin/sku-configuration"
                className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:border-orange-300"
              >
                SKU Configuration
              </Link>
            )}
            {canViewVariationMapping && (
              <Link
                href="/admin/dropshipping/variations"
                className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:border-orange-300"
              >
                Variation Mapping
              </Link>
            )}
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="hidden lg:inline-flex items-center justify-center rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save Presets'}
              </button>
            )}
          </div>
        </header>

        {flash?.status && (
          <div role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
            {flash.status}
          </div>
        )}

        {(localError || errorEntries.length > 0) && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 space-y-1">
            {localError && <p className="font-semibold">{localError}</p>}
            {errorEntries.map(([field, msg]) => (
              <p key={field}>{Array.isArray(msg) ? msg[0] : msg}</p>
            ))}
          </div>
        )}

        {!canEdit && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:text-sm text-slate-700">
            You have view-only permission (<code>variant_configuration.view</code>). Ask a Super Admin for <code>variant_configuration.edit</code> to modify global presets.
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Color Presets</p>
            <p className="mt-1.5 text-2xl font-bold text-gray-900 tabular-nums">{colors.length}</p>
            <p className="mt-1 text-xs text-gray-500">কালার অপশন Quick-Add chips</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Size Presets</p>
            <p className="mt-1.5 text-2xl font-bold text-gray-900 tabular-nums">{sizes.length}</p>
            <p className="mt-1 text-xs text-gray-500">সাইজ অপশন Quick-Add chips</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Custom Templates</p>
            <p className="mt-1.5 text-2xl font-bold text-gray-900 tabular-nums">{customTemplates.length}</p>
            <p className="mt-1 text-xs text-gray-500">Reusable attribute groups</p>
          </div>
          <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Catalog Options</p>
            <p className="mt-1.5 text-2xl font-bold text-orange-600 tabular-nums">{Number(usage?.total_variants || 0).toLocaleString()}</p>
            <p className="mt-1 text-xs text-gray-500">Across {Number(usage?.variable_products || 0).toLocaleString()} variable products</p>
          </div>
        </div>

        {/* 1. Color Variants (কালার অপশন) */}
        <section className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div>
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500 shrink-0" />
                Color Variants (কালার অপশন) Presets
              </h2>
              <p className="mt-0.5 text-xs text-gray-500">
                Configure standardized color names and hex swatches shown across Product Create / Edit quick-add chips.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Filter color presets"
                value={colorSearch}
                onChange={e => setColorSearch(e.target.value)}
                placeholder="Filter colors..."
                className="w-full sm:w-44 rounded-xl border border-gray-200 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-300"
              />
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setColors(defaults.colors || [])}
                  className="rounded-xl border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:border-orange-300 cursor-pointer"
                >
                  Load default colors
                </button>
              )}
            </div>
          </div>

          {canEdit && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 rounded-xl border border-gray-100 bg-gray-50/70 p-3">
              <div className="flex items-center gap-2.5 shrink-0">
                <label className="block">
                  <span className="block text-[11px] font-semibold text-gray-600 mb-1">Swatch</span>
                  <input
                    type="color"
                    aria-label="New color swatch"
                    value={normalizeHex(newColorHex)}
                    onChange={e => setNewColorHex(e.target.value)}
                    className="h-9 w-11 rounded-lg border border-gray-200 bg-white p-0.5 cursor-pointer"
                  />
                </label>
                <label className="block w-28">
                  <span className="block text-[11px] font-semibold text-gray-600 mb-1">Hex code</span>
                  <input
                    type="text"
                    aria-label="New color hex code"
                    value={newColorHex}
                    onChange={e => setNewColorHex(e.target.value)}
                    placeholder="#1d4ed8"
                    className={`${inputClass} font-mono text-xs py-2`}
                  />
                </label>
              </div>
              <label className="flex-1 block">
                <span className="block text-[11px] font-semibold text-gray-600 mb-1">Color label (e.g. Royal Blue, Maroon, Olive)</span>
                <input
                  type="text"
                  aria-label="New color label"
                  value={newColorName}
                  onChange={e => setNewColorName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addColorPreset();
                    }
                  }}
                  placeholder="Enter color name..."
                  className={inputClass}
                />
              </label>
              <button
                type="button"
                onClick={addColorPreset}
                className="rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800 shrink-0 cursor-pointer"
              >
                + Add Color Preset
              </button>
            </div>
          )}

          {filteredColors.length === 0 ? (
            <p className="rounded-xl border border-dashed border-gray-200 py-6 text-center text-xs text-gray-400">
              No matching color presets. Add one above or load defaults.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredColors.map(color => {
                const usedCount = Number(usage?.colors?.[String(color.name || '').trim().toLowerCase()] || 0);
                return (
                  <div
                    key={`${color._idx}-${color.name}`}
                    className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white p-2.5 shadow-2xs"
                  >
                    <input
                      type="color"
                      aria-label={`Color picker for ${color.name || 'preset'}`}
                      disabled={!canEdit}
                      value={normalizeHex(color.hex)}
                      onChange={e => updateColor(color._idx, { hex: e.target.value })}
                      className="h-9 w-9 shrink-0 rounded-lg border border-gray-200 p-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <input
                        type="text"
                        aria-label={`Color name for ${color.name || color._idx}`}
                        disabled={!canEdit}
                        value={color.name}
                        onChange={e => updateColor(color._idx, { name: e.target.value })}
                        className="w-full rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50"
                      />
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-gray-400">
                        <span className="font-mono uppercase">{normalizeHex(color.hex)}</span>
                        {usedCount > 0 && (
                          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                            {usedCount} product(s)
                          </span>
                        )}
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveColor(color._idx, -1)}
                          disabled={color._idx === 0}
                          aria-label={`Move ${color.name} up`}
                          className="h-7 w-7 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 cursor-pointer"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          onClick={() => moveColor(color._idx, 1)}
                          disabled={color._idx === colors.length - 1}
                          aria-label={`Move ${color.name} down`}
                          className="h-7 w-7 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 cursor-pointer"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          onClick={() => setColors(prev => prev.filter((_, idx) => idx !== color._idx))}
                          aria-label={`Remove color ${color.name}`}
                          className="h-7 w-7 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. Size Variants (সাইজ অপশন) */}
        <section className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div>
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-500 shrink-0" />
                Size Variants (সাইজ অপশন) Presets
              </h2>
              <p className="mt-0.5 text-xs text-gray-500">
                Add apparel sizes, numeric waist/shoe sizes, kids ages, or pack sizes for one-click Quick Add in Product Edit.
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => setSizes(defaults.sizes || [])}
                className="self-start sm:self-auto rounded-xl border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:border-orange-300 cursor-pointer"
              >
                Load default sizes
              </button>
            )}
          </div>

          {canEdit && (
            <div className="space-y-3 rounded-xl border border-gray-100 bg-gray-50/70 p-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  aria-label="New size values"
                  value={newSizeInput}
                  onChange={e => setNewSizeInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addSizeSubmit();
                    }
                  }}
                  placeholder="Add size(s) comma-separated (e.g. XS, 44, Free Size, 500ml)"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={addSizeSubmit}
                  className="rounded-xl bg-gray-900 px-4 py-2 text-xs font-semibold text-white hover:bg-gray-800 shrink-0 cursor-pointer"
                >
                  + Add Size(s)
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-gray-500 mr-1">Starter packs:</span>
                {STARTER_SIZE_PACKS.map(pack => (
                  <button
                    key={pack.label}
                    type="button"
                    onClick={() => addSizesFromString(pack.values.join(', '))}
                    className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:border-blue-400 hover:text-blue-700 cursor-pointer"
                  >
                    + {pack.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {sizes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-gray-200 py-6 text-center text-xs text-gray-400">
              No size presets configured. Add sizes or choose a starter pack above.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {sizes.map((sz, idx) => {
                const usedCount = Number(usage?.sizes?.[String(sz || '').trim().toLowerCase()] || 0);
                return (
                  <div
                    key={`${idx}-${sz}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white pl-3 pr-1.5 py-1.5 shadow-2xs"
                  >
                    <span className="text-xs font-bold text-gray-800">{sz}</span>
                    {usedCount > 0 && (
                      <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                        {usedCount}
                      </span>
                    )}
                    {canEdit && (
                      <span className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => moveSize(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Move size ${sz} left`}
                          className="h-6 w-6 rounded text-[11px] text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 cursor-pointer"
                        >
                          ←
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSize(idx, 1)}
                          disabled={idx === sizes.length - 1}
                          aria-label={`Move size ${sz} right`}
                          className="h-6 w-6 rounded text-[11px] text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 cursor-pointer"
                        >
                          →
                        </button>
                        <button
                          type="button"
                          onClick={() => setSizes(prev => prev.filter((_, i) => i !== idx))}
                          aria-label={`Remove size ${sz}`}
                          className="h-6 w-6 rounded text-xs font-bold text-gray-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 3. Custom Variant Templates */}
        <section className="rounded-2xl border border-gray-100 bg-white p-4 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-4">
            <div>
              <h2 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-purple-500 shrink-0" />
                Custom Variant Group Templates (Storage, Material, Weight, Pack)
              </h2>
              <p className="mt-0.5 text-xs text-gray-500">
                Save reusable non-Color/non-Size option groups so staff can insert an entire attribute group on products in 1 click.
              </p>
            </div>
            {canViewSettings && (
              <Link
                href="/admin/settings?tab=theme"
                className="text-xs font-semibold text-orange-600 hover:underline shrink-0"
              >
                Theme Display Settings →
              </Link>
            )}
          </div>

          {canEdit && (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_auto] gap-2.5 rounded-xl border border-purple-100 bg-purple-50/40 p-3">
              <input
                type="text"
                aria-label="Template group name"
                value={newTemplateName}
                onChange={e => setNewTemplateName(e.target.value)}
                placeholder="Group name (e.g. Storage, Weight, Material)"
                className={inputClass}
              />
              <input
                type="text"
                aria-label="Template option values"
                value={newTemplateOptions}
                onChange={e => setNewTemplateOptions(e.target.value)}
                placeholder="Default options comma-separated (e.g. 64GB, 128GB, 256GB)"
                className={inputClass}
              />
              <button
                type="button"
                onClick={addTemplate}
                className="rounded-xl bg-purple-700 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-800 cursor-pointer"
              >
                + Add Template
              </button>
            </div>
          )}

          {customTemplates.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {customTemplates.map((template, tIdx) => (
                <div key={`${tIdx}-${template.name}`} className="rounded-xl border border-purple-100 bg-purple-50/20 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      aria-label={`Template ${template.name} name`}
                      disabled={!canEdit}
                      value={template.name}
                      onChange={e =>
                        setCustomTemplates(prev =>
                          prev.map((item, idx) => (idx === tIdx ? { ...item, name: e.target.value } : item))
                        )
                      }
                      className="rounded-lg border border-purple-200 bg-white px-2.5 py-1 text-xs font-bold text-purple-950 focus:outline-none focus:ring-2 focus:ring-purple-300 disabled:bg-gray-50"
                    />
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setCustomTemplates(prev => prev.filter((_, idx) => idx !== tIdx))}
                        aria-label={`Delete template ${template.name}`}
                        className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    aria-label={`Template ${template.name} options`}
                    disabled={!canEdit}
                    value={(template.options || []).join(', ')}
                    onChange={e => {
                      const opts = e.target.value.split(',').map(v => v.trim()).filter(Boolean);
                      setCustomTemplates(prev =>
                        prev.map((item, idx) => (idx === tIdx ? { ...item, options: opts } : item))
                      );
                    }}
                    placeholder="Comma-separated options..."
                    className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-purple-300 disabled:bg-gray-50"
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-gray-400">No custom group templates added yet.</p>
          )}

          {Array.isArray(usage?.custom_types) && usage.custom_types.length > 0 && (
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-3 text-xs text-gray-600 flex flex-wrap items-center gap-2">
              <span className="font-semibold text-gray-700">Active custom groups in catalog:</span>
              {usage.custom_types.map(ct => (
                <span key={ct.type} className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-[11px] font-medium">
                  {ct.type} ({ct.products_count} product(s))
                </span>
              ))}
            </div>
          )}
        </section>

        {canEdit && (
          <div className="hidden lg:flex items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <button
              type="button"
              onClick={restoreAllDefaults}
              disabled={saving}
              className="rounded-xl border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:border-red-300 hover:text-red-700 cursor-pointer"
            >
              Restore All System Defaults
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-orange-500 px-6 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save Color & Size Presets'}
            </button>
          </div>
        )}

        {/* Mobile / Tablet Sticky Action Bar */}
        {canEdit && (
          <div className="lg:hidden fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 backdrop-blur px-4 py-3 flex items-center gap-2 shadow-lg">
            <button
              type="button"
              onClick={restoreAllDefaults}
              disabled={saving}
              className="rounded-xl border border-gray-200 px-3 py-2.5 text-xs font-semibold text-gray-700"
            >
              Defaults
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-xl bg-orange-500 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save Presets'}
            </button>
          </div>
        )}
      </form>
    </AdminLayout>
  );
}
