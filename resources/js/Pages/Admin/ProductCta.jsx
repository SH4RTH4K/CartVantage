import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm } from '@inertiajs/react';
import { useEffect, useState } from 'react';

const inputClass = "w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 transition-all disabled:bg-gray-50 disabled:text-gray-500";

const DEFAULT_SETTINGS = {
  product_page_cod_enabled: true,
  product_page_cod_text: 'ক্যাশ অন ডেলিভারিতে অর্ডার করুন',
  product_page_cod_bg_color: '#16a34a',
  product_page_cod_text_color: '#ffffff',
  product_page_whatsapp_enabled: true,
  product_page_whatsapp_text: 'WhatsApp Order',
  product_page_whatsapp_number: '+8801923443872',
  product_page_whatsapp_bg_color: '#25D366',
  product_page_whatsapp_text_color: '#ffffff',
  product_page_call_enabled: true,
  product_page_call_text: 'Call For Order',
  product_page_call_number: '01923443872',
  product_page_call_bg_color: '#294294',
  product_page_call_text_color: '#ffffff',
  product_page_add_cart_text: 'ADD TO CART',
  product_page_add_cart_bg_color: '#f15a24',
  product_page_add_cart_text_color: '#ffffff',
  product_page_buy_text: 'ORDER NOW',
  product_page_buy_bg_color: '#0b1c21',
  product_page_buy_text_color: '#ffffff',
  product_card_bg_color: '#FFFFFF',
  product_card_text_color: '#111827',
  product_card_btn_bg_color: '#f15a24',
  product_card_btn_text_color: '#ffffff',
  product_card_buy_text: 'Order Now',
  product_card_options_text: 'Order Now',
  product_cta_action: 'checkout',
  product_card_show_add_to_cart: true,
  product_card_add_cart_text: 'Add to Cart',
  product_card_add_cart_bg_color: '#0b1c21',
  product_card_add_cart_text_color: '#ffffff',
  product_card_add_cart_behavior: 'toast_badge',
  product_card_show_order_now: true,
  product_card_order_now_mode: 'quick_cod',
  product_card_show_details: true,
  product_card_details_text: 'Details',
  product_card_details_bg_color: '#f8fafc',
  product_card_details_text_color: '#334155',
};

const SECTION_TABS = [
  { key: 'all', label: 'All Sections' },
  { key: 'cod', label: 'COD Button' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'call', label: 'Call Order' },
  { key: 'cart_buy', label: 'Add & Buy' },
  { key: 'card', label: 'Product Card' },
];

function confirmAction(message, callback) {
  if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
    window.showConfirm(message, callback);
    return;
  }
  callback();
}

function buildInitialData(settings) {
  return {
    product_page_cod_enabled: settings.product_page_cod_enabled ?? DEFAULT_SETTINGS.product_page_cod_enabled,
    product_page_cod_text: settings.product_page_cod_text || DEFAULT_SETTINGS.product_page_cod_text,
    product_page_cod_bg_color: settings.product_page_cod_bg_color || DEFAULT_SETTINGS.product_page_cod_bg_color,
    product_page_cod_text_color: settings.product_page_cod_text_color || DEFAULT_SETTINGS.product_page_cod_text_color,

    product_page_whatsapp_enabled: settings.product_page_whatsapp_enabled ?? DEFAULT_SETTINGS.product_page_whatsapp_enabled,
    product_page_whatsapp_text: settings.product_page_whatsapp_text || DEFAULT_SETTINGS.product_page_whatsapp_text,
    product_page_whatsapp_number: settings.product_page_whatsapp_number ?? DEFAULT_SETTINGS.product_page_whatsapp_number,
    product_page_whatsapp_bg_color: settings.product_page_whatsapp_bg_color || DEFAULT_SETTINGS.product_page_whatsapp_bg_color,
    product_page_whatsapp_text_color: settings.product_page_whatsapp_text_color || DEFAULT_SETTINGS.product_page_whatsapp_text_color,

    product_page_call_enabled: settings.product_page_call_enabled ?? DEFAULT_SETTINGS.product_page_call_enabled,
    product_page_call_text: settings.product_page_call_text || DEFAULT_SETTINGS.product_page_call_text,
    product_page_call_number: settings.product_page_call_number ?? DEFAULT_SETTINGS.product_page_call_number,
    product_page_call_bg_color: settings.product_page_call_bg_color || DEFAULT_SETTINGS.product_page_call_bg_color,
    product_page_call_text_color: settings.product_page_call_text_color || DEFAULT_SETTINGS.product_page_call_text_color,

    product_page_add_cart_text: settings.product_page_add_cart_text || DEFAULT_SETTINGS.product_page_add_cart_text,
    product_page_add_cart_bg_color: settings.product_page_add_cart_bg_color || DEFAULT_SETTINGS.product_page_add_cart_bg_color,
    product_page_add_cart_text_color: settings.product_page_add_cart_text_color || DEFAULT_SETTINGS.product_page_add_cart_text_color,
    product_page_buy_text: settings.product_page_buy_text || DEFAULT_SETTINGS.product_page_buy_text,
    product_page_buy_bg_color: settings.product_page_buy_bg_color || DEFAULT_SETTINGS.product_page_buy_bg_color,
    product_page_buy_text_color: settings.product_page_buy_text_color || DEFAULT_SETTINGS.product_page_buy_text_color,

    product_card_bg_color: settings.product_card_bg_color || DEFAULT_SETTINGS.product_card_bg_color,
    product_card_text_color: settings.product_card_text_color || DEFAULT_SETTINGS.product_card_text_color,
    product_card_btn_bg_color: settings.product_card_btn_bg_color || DEFAULT_SETTINGS.product_card_btn_bg_color,
    product_card_btn_text_color: settings.product_card_btn_text_color || DEFAULT_SETTINGS.product_card_btn_text_color,
    product_card_buy_text: settings.product_card_buy_text || DEFAULT_SETTINGS.product_card_buy_text,
    product_card_options_text: settings.product_card_options_text || settings.product_card_buy_text || DEFAULT_SETTINGS.product_card_options_text,
    product_cta_action: settings.product_cta_action || DEFAULT_SETTINGS.product_cta_action,
    product_card_show_add_to_cart: settings.product_card_show_add_to_cart ?? DEFAULT_SETTINGS.product_card_show_add_to_cart,
    product_card_add_cart_text: settings.product_card_add_cart_text || DEFAULT_SETTINGS.product_card_add_cart_text,
    product_card_add_cart_bg_color: settings.product_card_add_cart_bg_color || DEFAULT_SETTINGS.product_card_add_cart_bg_color,
    product_card_add_cart_text_color: settings.product_card_add_cart_text_color || DEFAULT_SETTINGS.product_card_add_cart_text_color,
    product_card_add_cart_behavior: settings.product_card_add_cart_behavior || DEFAULT_SETTINGS.product_card_add_cart_behavior,
    product_card_show_order_now: settings.product_card_show_order_now ?? DEFAULT_SETTINGS.product_card_show_order_now,
    product_card_order_now_mode: settings.product_card_order_now_mode || DEFAULT_SETTINGS.product_card_order_now_mode,
    product_card_show_details: settings.product_card_show_details ?? DEFAULT_SETTINGS.product_card_show_details,
    product_card_details_text: settings.product_card_details_text || DEFAULT_SETTINGS.product_card_details_text,
    product_card_details_bg_color: settings.product_card_details_bg_color || DEFAULT_SETTINGS.product_card_details_bg_color,
    product_card_details_text_color: settings.product_card_details_text_color || DEFAULT_SETTINGS.product_card_details_text_color,
  };
}

function ColorField({ id, label, value, onChange, disabled = false, error = '' }) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">{label}</label>
      <div className="flex items-center gap-2.5">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={/^#[0-9a-fA-F]{6}$/.test(value || '') ? value : '#000000'}
          disabled={disabled}
          onChange={e => onChange(e.target.value)}
          className="h-9 w-9 rounded-lg border border-gray-200 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 p-0.5 bg-white shadow-sm shrink-0"
        />
        <input
          id={id}
          type="text"
          value={value}
          disabled={disabled}
          onChange={e => onChange(e.target.value)}
          placeholder="#000000"
          className="w-full uppercase font-mono text-xs border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-500"
        />
      </div>
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}

function Toggle({ enabled, onChange, label, description, disabled = false }) {
  return (
    <div className="flex items-center justify-between py-2 gap-3">
      <div>
        <p className="text-sm font-semibold text-gray-800">{label}</p>
        {description && <p className="text-xs text-gray-400 mt-0.5">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={!!enabled}
        disabled={disabled}
        onClick={() => !disabled && onChange(!enabled)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
          disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
        } ${enabled ? 'bg-orange-500' : 'bg-gray-200'}`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
            enabled ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export default function ProductCta({
  settings = {},
  codPaymentEnabled = true,
  canEdit = false,
  canViewSettings = false,
}) {
  const { data, setData, put, processing, errors, recentlySuccessful } = useForm(
    () => buildInitialData(settings)
  );

  const [sectionFilter, setSectionFilter] = useState('all');
  const [mobileTab, setMobileTab] = useState('edit'); // edit | preview (<1024px)

  useEffect(() => {
    setData(buildInitialData(settings));
  }, [settings]);

  const submit = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!canEdit) return;
    put('/admin/product-button', {
      preserveScroll: true,
    });
  };

  const resetDefaults = () => {
    if (!canEdit) return;
    confirmAction('Reset all button labels and colors to Store defaults? Click "Save All Changes" afterwards to apply.', () => {
      setData({ ...DEFAULT_SETTINGS });
    });
  };

  const showSection = (key) => sectionFilter === 'all' || sectionFilter === key;
  const errorMessages = Object.values(errors || {}).filter(Boolean);

  return (
    <>
      <Head title="Order &amp; CTA Buttons Customizer" />
      <AdminLayout title="Order &amp; CTA Buttons Customizer">
        <div className="max-w-6xl space-y-5">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Order &amp; CTA Buttons Customizer</h1>
              <p className="text-sm text-gray-500 mt-0.5">
                Customize 1-click COD quick order, WhatsApp, Call buttons, Add to Cart, and Product Card designs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!canEdit && (
                <span className="px-3 py-1.5 rounded-xl bg-gray-100 text-gray-600 text-xs font-semibold">
                  Read-only view
                </span>
              )}
              {recentlySuccessful && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200">
                  Saved successfully
                </span>
              )}
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={resetDefaults}
                    className="px-4 py-2.5 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    Reset Defaults
                  </button>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={processing}
                    className="px-6 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-colors shadow-sm shadow-orange-200 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {processing ? 'Saving...' : 'Save All Changes'}
                  </button>
                </>
              )}
            </div>
          </div>

          {!codPaymentEnabled && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                Cash on Delivery payment method is currently disabled in Store Settings — the product page COD Quick Order button stays hidden until COD is turned on.
              </span>
              {canViewSettings && (
                <a href="/admin/settings" className="font-bold text-orange-700 hover:underline">
                  Open Store Settings
                </a>
              )}
            </div>
          )}

          {errorMessages.length > 0 && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {errors.testing_mode || errorMessages[0]}
            </div>
          )}

          {/* Mobile / Tablet Switcher (<1024px) */}
          <div className="grid grid-cols-2 gap-2 lg:hidden bg-gray-100 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => setMobileTab('edit')}
              className={`py-2 rounded-xl text-xs font-bold transition-colors ${mobileTab === 'edit' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
            >
              Customize Buttons
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('preview')}
              className={`py-2 rounded-xl text-xs font-bold transition-colors ${mobileTab === 'preview' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
            >
              Live Preview
            </button>
          </div>

          {/* Section Quick-Filter Pills */}
          <div className={`${mobileTab === 'edit' ? 'flex' : 'hidden'} lg:flex flex-wrap gap-2`}>
            {SECTION_TABS.map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSectionFilter(tab.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  sectionFilter === tab.key
                    ? 'bg-orange-500 text-white shadow-xs'
                    : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="grid grid-cols-1 lg:grid-cols-12 gap-6">

            {/* Left Column: Form Settings */}
            <div className={`${mobileTab === 'edit' ? 'block' : 'hidden'} lg:block lg:col-span-7 space-y-6`}>

              {/* 1. COD Quick Order Button */}
              {showSection('cod') && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
                    <div className="p-2 rounded-xl bg-green-50 text-green-600">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 text-sm">Cash on Delivery (COD) Quick Order Button</h3>
                      <p className="text-xs text-gray-400">Prominent 1-click modal checkout button on product details page</p>
                    </div>
                  </div>

                  <Toggle
                    enabled={data.product_page_cod_enabled}
                    disabled={!canEdit}
                    onChange={v => setData('product_page_cod_enabled', v)}
                    label={data.product_page_cod_enabled ? "Enabled" : "Disabled"}
                    description="Display full-width high-conversion COD button on product page"
                  />

                  {data.product_page_cod_enabled && (
                    <div className="space-y-4 pt-2">
                      <div>
                        <label htmlFor="cta-cod-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">COD Button Text</label>
                        <input
                          id="cta-cod-text"
                          type="text"
                          value={data.product_page_cod_text}
                          disabled={!canEdit}
                          onChange={e => setData('product_page_cod_text', e.target.value)}
                          className={inputClass}
                          required
                        />
                        {errors.product_page_cod_text && <p className="text-xs text-red-600 mt-1">{errors.product_page_cod_text}</p>}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <ColorField
                          id="cta-cod-bg"
                          label="Button Background Color"
                          value={data.product_page_cod_bg_color}
                          disabled={!canEdit}
                          error={errors.product_page_cod_bg_color}
                          onChange={v => setData('product_page_cod_bg_color', v)}
                        />
                        <ColorField
                          id="cta-cod-fg"
                          label="Button Text Color"
                          value={data.product_page_cod_text_color}
                          disabled={!canEdit}
                          error={errors.product_page_cod_text_color}
                          onChange={v => setData('product_page_cod_text_color', v)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 2. WhatsApp Order Button */}
              {showSection('whatsapp') && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
                    <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 text-sm">WhatsApp Order Button</h3>
                      <p className="text-xs text-gray-400">Opens WhatsApp chat with product name &amp; link</p>
                    </div>
                  </div>

                  <Toggle
                    enabled={data.product_page_whatsapp_enabled}
                    disabled={!canEdit}
                    onChange={v => setData('product_page_whatsapp_enabled', v)}
                    label={data.product_page_whatsapp_enabled ? "Enabled" : "Disabled"}
                    description="Enable direct 1-click WhatsApp order button"
                  />

                  {data.product_page_whatsapp_enabled && (
                    <div className="space-y-4 pt-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="cta-wa-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Button Text</label>
                          <input
                            id="cta-wa-text"
                            type="text"
                            value={data.product_page_whatsapp_text}
                            disabled={!canEdit}
                            onChange={e => setData('product_page_whatsapp_text', e.target.value)}
                            className={inputClass}
                            required
                          />
                          {errors.product_page_whatsapp_text && <p className="text-xs text-red-600 mt-1">{errors.product_page_whatsapp_text}</p>}
                        </div>
                        <div>
                          <label htmlFor="cta-wa-number" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Dedicated WhatsApp Number</label>
                          <input
                            id="cta-wa-number"
                            type="text"
                            value={data.product_page_whatsapp_number}
                            disabled={!canEdit}
                            onChange={e => setData('product_page_whatsapp_number', e.target.value)}
                            placeholder="+8801XXXXXXXXX"
                            className={inputClass}
                          />
                          {errors.product_page_whatsapp_number && <p className="text-xs text-red-600 mt-1">{errors.product_page_whatsapp_number}</p>}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <ColorField
                          id="cta-wa-bg"
                          label="Button Background Color"
                          value={data.product_page_whatsapp_bg_color}
                          disabled={!canEdit}
                          error={errors.product_page_whatsapp_bg_color}
                          onChange={v => setData('product_page_whatsapp_bg_color', v)}
                        />
                        <ColorField
                          id="cta-wa-fg"
                          label="Button Text Color"
                          value={data.product_page_whatsapp_text_color}
                          disabled={!canEdit}
                          error={errors.product_page_whatsapp_text_color}
                          onChange={v => setData('product_page_whatsapp_text_color', v)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Call For Order Button */}
              {showSection('call') && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
                    <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 text-sm">Call For Order Button</h3>
                      <p className="text-xs text-gray-400">Initiates direct telephone call from customer device</p>
                    </div>
                  </div>

                  <Toggle
                    enabled={data.product_page_call_enabled}
                    disabled={!canEdit}
                    onChange={v => setData('product_page_call_enabled', v)}
                    label={data.product_page_call_enabled ? "Enabled" : "Disabled"}
                    description="Enable direct call for order button"
                  />

                  {data.product_page_call_enabled && (
                    <div className="space-y-4 pt-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="cta-call-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Button Text</label>
                          <input
                            id="cta-call-text"
                            type="text"
                            value={data.product_page_call_text}
                            disabled={!canEdit}
                            onChange={e => setData('product_page_call_text', e.target.value)}
                            className={inputClass}
                            required
                          />
                          {errors.product_page_call_text && <p className="text-xs text-red-600 mt-1">{errors.product_page_call_text}</p>}
                        </div>
                        <div>
                          <label htmlFor="cta-call-number" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Dedicated Call Number</label>
                          <input
                            id="cta-call-number"
                            type="text"
                            value={data.product_page_call_number}
                            disabled={!canEdit}
                            onChange={e => setData('product_page_call_number', e.target.value)}
                            placeholder="01XXXXXXXXX"
                            className={inputClass}
                          />
                          {errors.product_page_call_number && <p className="text-xs text-red-600 mt-1">{errors.product_page_call_number}</p>}
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <ColorField
                          id="cta-call-bg"
                          label="Button Background Color"
                          value={data.product_page_call_bg_color}
                          disabled={!canEdit}
                          error={errors.product_page_call_bg_color}
                          onChange={v => setData('product_page_call_bg_color', v)}
                        />
                        <ColorField
                          id="cta-call-fg"
                          label="Button Text Color"
                          value={data.product_page_call_text_color}
                          disabled={!canEdit}
                          error={errors.product_page_call_text_color}
                          onChange={v => setData('product_page_call_text_color', v)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 4. Add to Cart & Order Now Buttons */}
              {showSection('cart_buy') && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
                    <div className="p-2 rounded-xl bg-orange-50 text-orange-600">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 text-sm">Add to Cart &amp; Order Now Buttons</h3>
                      <p className="text-xs text-gray-400">Styling for main action buttons on product page</p>
                    </div>
                  </div>

                  {/* Add to cart */}
                  <div className="p-4 bg-gray-50/70 rounded-xl border border-gray-100 space-y-3">
                    <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                      <span>Add to Cart Button</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="cta-add-cart-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Button Text</label>
                        <input
                          id="cta-add-cart-text"
                          type="text"
                          value={data.product_page_add_cart_text}
                          disabled={!canEdit}
                          onChange={e => setData('product_page_add_cart_text', e.target.value)}
                          className={inputClass}
                          required
                        />
                        {errors.product_page_add_cart_text && <p className="text-xs text-red-600 mt-1">{errors.product_page_add_cart_text}</p>}
                      </div>
                      <ColorField
                        id="cta-add-cart-bg"
                        label="BG Color"
                        value={data.product_page_add_cart_bg_color}
                        disabled={!canEdit}
                        error={errors.product_page_add_cart_bg_color}
                        onChange={v => setData('product_page_add_cart_bg_color', v)}
                      />
                      <ColorField
                        id="cta-add-cart-fg"
                        label="Text Color"
                        value={data.product_page_add_cart_text_color}
                        disabled={!canEdit}
                        error={errors.product_page_add_cart_text_color}
                        onChange={v => setData('product_page_add_cart_text_color', v)}
                      />
                    </div>
                  </div>

                  {/* Order now */}
                  <div className="p-4 bg-gray-50/70 rounded-xl border border-gray-100 space-y-3">
                    <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                      <span>Order Now Button</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="cta-buy-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Button Text</label>
                        <input
                          id="cta-buy-text"
                          type="text"
                          value={data.product_page_buy_text}
                          disabled={!canEdit}
                          onChange={e => setData('product_page_buy_text', e.target.value)}
                          className={inputClass}
                          required
                        />
                        {errors.product_page_buy_text && <p className="text-xs text-red-600 mt-1">{errors.product_page_buy_text}</p>}
                      </div>
                      <ColorField
                        id="cta-buy-bg"
                        label="BG Color"
                        value={data.product_page_buy_bg_color}
                        disabled={!canEdit}
                        error={errors.product_page_buy_bg_color}
                        onChange={v => setData('product_page_buy_bg_color', v)}
                      />
                      <ColorField
                        id="cta-buy-fg"
                        label="Text Color"
                        value={data.product_page_buy_text_color}
                        disabled={!canEdit}
                        error={errors.product_page_buy_text_color}
                        onChange={v => setData('product_page_buy_text_color', v)}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* 5. Product Card Customization (Homepage & Shop) */}
              {showSection('card') && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center gap-2 pb-3 border-b border-gray-100">
                    <div className="p-2 rounded-xl bg-purple-50 text-purple-600">
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
                      </svg>
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 text-sm">Product Card Customization (Homepage &amp; Shop)</h3>
                      <p className="text-xs text-gray-400">Configure Add to Cart, Order Now (quick COD or checkout), Details link &amp; card colors</p>
                    </div>
                  </div>

                  {/* 1. Add to Cart Button */}
                  <div className="p-4 bg-gray-50/70 rounded-xl border border-gray-100 space-y-3">
                    <Toggle
                      enabled={data.product_card_show_add_to_cart}
                      disabled={!canEdit}
                      onChange={v => setData('product_card_show_add_to_cart', v)}
                      label="Show Add to Cart Button"
                      description="Opens quick Size/Color picker when product has variants, or adds directly to cart"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="cta-card-add-cart-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Add to Cart Text</label>
                        <input
                          id="cta-card-add-cart-text"
                          type="text"
                          value={data.product_card_add_cart_text}
                          disabled={!canEdit}
                          onChange={e => setData('product_card_add_cart_text', e.target.value)}
                          placeholder="Add to Cart"
                          className={inputClass}
                        />
                        {errors.product_card_add_cart_text && <p className="text-xs text-red-600 mt-1">{errors.product_card_add_cart_text}</p>}
                      </div>
                      <ColorField
                        id="cta-card-add-cart-bg"
                        label="Add Cart BG"
                        value={data.product_card_add_cart_bg_color}
                        disabled={!canEdit}
                        error={errors.product_card_add_cart_bg_color}
                        onChange={v => setData('product_card_add_cart_bg_color', v)}
                      />
                      <ColorField
                        id="cta-card-add-cart-fg"
                        label="Add Cart Text"
                        value={data.product_card_add_cart_text_color}
                        disabled={!canEdit}
                        error={errors.product_card_add_cart_text_color}
                        onChange={v => setData('product_card_add_cart_text_color', v)}
                      />
                    </div>
                    <div>
                      <label htmlFor="cta-card-add-cart-behavior" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Add to Cart Feedback (No Reload)</label>
                      <select
                        id="cta-card-add-cart-behavior"
                        value={data.product_card_add_cart_behavior}
                        disabled={!canEdit}
                        onChange={e => setData('product_card_add_cart_behavior', e.target.value)}
                        className={inputClass}
                      >
                        <option value="toast_badge">Update Corner Cart + Floating Toast (Recommended)</option>
                        <option value="open_drawer">Update Corner Cart + Slide Open Cart Drawer</option>
                      </select>
                      {errors.product_card_add_cart_behavior && <p className="text-xs text-red-600 mt-1">{errors.product_card_add_cart_behavior}</p>}
                    </div>
                  </div>

                  {/* 2. Order Now Button */}
                  <div className="p-4 bg-gray-50/70 rounded-xl border border-gray-100 space-y-4">
                    <Toggle
                      enabled={data.product_card_show_order_now}
                      disabled={!canEdit}
                      onChange={v => setData('product_card_show_order_now', v)}
                      label="Show Order Now Button"
                      description="Opens quick variant picker if needed, then express COD popup or checkout"
                    />

                    <div>
                      <label htmlFor="cta-card-buy-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Order Now Text (All Products)</label>
                      <input
                        id="cta-card-buy-text"
                        type="text"
                        value={data.product_card_buy_text}
                        disabled={!canEdit}
                        onChange={e => {
                          setData('product_card_buy_text', e.target.value);
                          setData('product_card_options_text', e.target.value);
                        }}
                        placeholder="অর্ডার করুন / ORDER NOW / Order Now"
                        className={inputClass}
                        required
                      />
                      {errors.product_card_buy_text && <p className="text-xs text-red-600 mt-1">{errors.product_card_buy_text}</p>}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <ColorField
                        id="cta-card-btn-bg"
                        label="Order Now BG Color"
                        value={data.product_card_btn_bg_color}
                        disabled={!canEdit}
                        error={errors.product_card_btn_bg_color}
                        onChange={v => setData('product_card_btn_bg_color', v)}
                      />
                      <ColorField
                        id="cta-card-btn-fg"
                        label="Order Now Text Color"
                        value={data.product_card_btn_text_color}
                        disabled={!canEdit}
                        error={errors.product_card_btn_text_color}
                        onChange={v => setData('product_card_btn_text_color', v)}
                      />
                    </div>

                    <div>
                      <label htmlFor="cta-card-order-now-mode" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Order Now Behavior</label>
                      <select
                        id="cta-card-order-now-mode"
                        value={data.product_card_order_now_mode}
                        disabled={!canEdit}
                        onChange={e => setData('product_card_order_now_mode', e.target.value)}
                        className={inputClass}
                      >
                        <option value="quick_cod">Express COD Popup (Stay on Page - Recommended)</option>
                        <option value="checkout">Direct Checkout Page (/checkout)</option>
                      </select>
                      {errors.product_card_order_now_mode && <p className="text-xs text-red-600 mt-1">{errors.product_card_order_now_mode}</p>}
                    </div>
                  </div>

                  {/* 3. Details Link Button */}
                  <div className="p-4 bg-gray-50/70 rounded-xl border border-gray-100 space-y-3">
                    <Toggle
                      enabled={data.product_card_show_details}
                      disabled={!canEdit}
                      onChange={v => setData('product_card_show_details', v)}
                      label="Show Details Button"
                      description="Direct link to product page (remains active even when Out of Stock)"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label htmlFor="cta-card-details-text" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Details Text</label>
                        <input
                          id="cta-card-details-text"
                          type="text"
                          value={data.product_card_details_text}
                          disabled={!canEdit}
                          onChange={e => setData('product_card_details_text', e.target.value)}
                          placeholder="Details"
                          className={inputClass}
                        />
                        {errors.product_card_details_text && <p className="text-xs text-red-600 mt-1">{errors.product_card_details_text}</p>}
                      </div>
                      <ColorField
                        id="cta-card-details-bg"
                        label="Details BG"
                        value={data.product_card_details_bg_color}
                        disabled={!canEdit}
                        error={errors.product_card_details_bg_color}
                        onChange={v => setData('product_card_details_bg_color', v)}
                      />
                      <ColorField
                        id="cta-card-details-fg"
                        label="Details Text"
                        value={data.product_card_details_text_color}
                        disabled={!canEdit}
                        error={errors.product_card_details_text_color}
                        onChange={v => setData('product_card_details_text_color', v)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <ColorField
                      id="cta-card-bg"
                      label="Product Card Background"
                      value={data.product_card_bg_color}
                      disabled={!canEdit}
                      error={errors.product_card_bg_color}
                      onChange={v => setData('product_card_bg_color', v)}
                    />
                    <ColorField
                      id="cta-card-fg"
                      label="Product Card Text Color"
                      value={data.product_card_text_color}
                      disabled={!canEdit}
                      error={errors.product_card_text_color}
                      onChange={v => setData('product_card_text_color', v)}
                    />
                  </div>

                  <div className="pt-1">
                    <label htmlFor="cta-action-select" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Default Quick Action Mode (Fallback)</label>
                    <select
                      id="cta-action-select"
                      value={data.product_cta_action}
                      disabled={!canEdit}
                      onChange={e => setData('product_cta_action', e.target.value)}
                      className={inputClass}
                    >
                      <option value="checkout">Direct Checkout (Instantly go to Checkout)</option>
                      <option value="cart">Add to Cart (Add item to cart &amp; stay on page)</option>
                    </select>
                    {errors.product_cta_action && <p className="text-xs text-red-600 mt-1">{errors.product_cta_action}</p>}
                  </div>
                </div>
              )}

            </div>

            {/* Right Column: Live Preview */}
            <div className={`${mobileTab === 'preview' ? 'block' : 'hidden'} lg:block lg:col-span-5 space-y-6`}>
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 lg:sticky lg:top-20 space-y-5">
                <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                  <h3 className="font-bold text-gray-900 text-sm">Live Preview</h3>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
                    Interactive
                  </span>
                </div>

                {/* Product Detail Actions Preview */}
                <div className="space-y-3">
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Product Details Actions</p>

                  <div className="space-y-2.5 p-4 rounded-xl bg-slate-50 border border-gray-100">
                    {data.product_page_cod_enabled && (
                      <button
                        type="button"
                        style={{
                          backgroundColor: data.product_page_cod_bg_color || '#16a34a',
                          color: data.product_page_cod_text_color || '#ffffff',
                        }}
                        className="w-full py-3 px-4 rounded-xl text-sm font-bold transition-opacity hover:opacity-95 shadow-sm flex items-center justify-center gap-2"
                      >
                        <span>{data.product_page_cod_text}</span>
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        style={{
                          backgroundColor: data.product_page_add_cart_bg_color || '#f15a24',
                          color: data.product_page_add_cart_text_color || '#ffffff',
                        }}
                        className="py-2.5 px-3 rounded-xl text-xs font-bold transition-opacity hover:opacity-95 text-center truncate"
                      >
                        {data.product_page_add_cart_text}
                      </button>

                      <button
                        type="button"
                        style={{
                          backgroundColor: data.product_page_buy_bg_color || '#0b1c21',
                          color: data.product_page_buy_text_color || '#ffffff',
                        }}
                        className="py-2.5 px-3 rounded-xl text-xs font-bold transition-opacity hover:opacity-95 text-center truncate"
                      >
                        {data.product_page_buy_text}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {data.product_page_whatsapp_enabled && (
                        <button
                          type="button"
                          style={{
                            backgroundColor: data.product_page_whatsapp_bg_color || '#25D366',
                            color: data.product_page_whatsapp_text_color || '#ffffff',
                          }}
                          className="py-2 px-2.5 rounded-xl text-xs font-semibold transition-opacity hover:opacity-95 flex items-center justify-center gap-1.5 truncate"
                        >
                          <span className="truncate">{data.product_page_whatsapp_text}</span>
                        </button>
                      )}

                      {data.product_page_call_enabled && (
                        <button
                          type="button"
                          style={{
                            backgroundColor: data.product_page_call_bg_color || '#294294',
                            color: data.product_page_call_text_color || '#ffffff',
                          }}
                          className="py-2 px-2.5 rounded-xl text-xs font-semibold transition-opacity hover:opacity-95 flex items-center justify-center gap-1.5 truncate"
                        >
                          <span className="truncate">{data.product_page_call_text}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Product Card Preview */}
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Product Card Preview</p>
                    <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                      {data.product_card_order_now_mode === 'quick_cod' ? 'COD Popup' : 'Direct Checkout'}
                    </span>
                  </div>

                  <div className="max-w-[260px] mx-auto">
                    <div
                      style={{
                        backgroundColor: data.product_card_bg_color || '#FFFFFF',
                        color: data.product_card_text_color || '#111827',
                      }}
                      className="rounded-2xl border border-gray-100 shadow-md overflow-hidden p-3 space-y-2.5 transition-colors"
                    >
                      <div className="h-32 bg-gray-100 rounded-xl flex items-center justify-center text-gray-400 text-xs font-medium relative">
                        <span>Product Image</span>
                        <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-gray-700 shadow-xs">
                          Color / Size
                        </span>
                      </div>
                      <div>
                        <p className="font-bold text-xs truncate">Sample Variable Product</p>
                        <p className="font-extrabold text-sm text-orange-600 mt-0.5">৳1,450</p>
                      </div>
                      <div className="space-y-1.5">
                        {(data.product_card_show_add_to_cart || data.product_card_show_order_now) && (
                          <div className={`grid gap-1.5 ${data.product_card_show_add_to_cart && data.product_card_show_order_now ? 'grid-cols-2' : 'grid-cols-1'}`}>
                            {data.product_card_show_add_to_cart && (
                              <button
                                type="button"
                                style={{
                                  backgroundColor: data.product_card_add_cart_bg_color || '#0b1c21',
                                  color: data.product_card_add_cart_text_color || '#ffffff',
                                }}
                                className="w-full min-h-[36px] py-2 px-2 rounded-xl text-[11px] font-bold shadow-sm transition-all hover:brightness-95 flex items-center justify-center gap-1 truncate"
                              >
                                <span className="truncate">{data.product_card_add_cart_text || 'Add to Cart'}</span>
                              </button>
                            )}
                            {data.product_card_show_order_now && (
                              <button
                                type="button"
                                style={{
                                  backgroundColor: data.product_card_btn_bg_color || '#f15a24',
                                  color: data.product_card_btn_text_color || '#ffffff',
                                }}
                                className="w-full min-h-[36px] py-2 px-2 rounded-xl text-[11px] font-bold shadow-sm transition-all hover:brightness-95 flex items-center justify-center gap-1 truncate"
                              >
                                <span className="truncate">{data.product_card_buy_text || 'Order Now'}</span>
                              </button>
                            )}
                          </div>
                        )}
                        {data.product_card_show_details && (
                          <button
                            type="button"
                            style={{
                              backgroundColor: data.product_card_details_bg_color || '#f8fafc',
                              color: data.product_card_details_text_color || '#334155',
                            }}
                            className="w-full min-h-[34px] py-1.5 px-3 rounded-xl text-[11px] font-semibold border border-gray-200 transition-all hover:brightness-95 flex items-center justify-center gap-1.5"
                          >
                            <span>{data.product_card_details_text || 'Details'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {canEdit && (
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={processing}
                      className="w-full py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-bold rounded-xl transition-all shadow-sm shadow-orange-200 cursor-pointer"
                    >
                      {processing ? 'Saving...' : 'Save All Changes'}
                    </button>
                  </div>
                )}
              </div>
            </div>

          </form>
        </div>
      </AdminLayout>
    </>
  );
}
