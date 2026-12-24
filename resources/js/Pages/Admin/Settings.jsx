import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { fileToBase64 } from '@/lib/utils';

const inputClass = "w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-400";
const checkboxClass = "h-4 w-4 accent-orange-500 rounded";

function isSafeFooterLink(url) {
  const value = String(url || '').trim();
  if (!value) return true;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//');
  return /^(https?:\/\/|mailto:|tel:)/i.test(value);
}

const templateStyleDefaults = {
  'template-1': {
    template_1_navbar_menu: 'coza',
    template_1_site_name_style: 'default',
    template_1_show_search: false,
    template_1_category_per_row: '3',
    template_1_product_per_row: '5',
    template_1_products_per_page: '12',
    template_1_hero_overlay_color: '#ffffff',
    template_1_hero_overlay_opacity: '0',
    template_1_hero_text_background_color: '#1f2430',
    template_1_hero_text_background_opacity: '88',
    template_1_hero_text_position: 'left',
    template_1_category_title_color: '#ffffff',
    template_1_category_secondary_color: '#f5f7ff',
    template_1_category_overlay_color: '#1f2430',
    template_1_category_overlay_opacity: '58',
    template_1_category_hover_overlay_opacity: '82',
    template_1_category_title_size: '28px',
    template_1_category_title_weight: '700',
    template_1_category_title_style: 'normal',
    template_1_category_title_transform: 'none',
    template_1_category_text_align: 'left',
    template_1_category_text_shadow: true,
    template_1_overview_all_count: '16',
    template_1_overview_featured_count: '12',
    template_1_overview_new_count: '12',
    template_1_overview_best_count: '12',
    homepage_product_overview_order: 'newest',
  },
  'template-2': {
    template_2_product_per_row: '5',
    template_2_products_per_page: '12',
    template_2_hero_overlay_color: '#ffffff',
    template_2_hero_overlay_opacity: '0',
    template_2_hero_text_background_color: '#1f2430',
    template_2_hero_text_background_opacity: '35',
    template_2_hero_text_position: 'left',
    template_2_category_title_color: '#1f2937',
    template_2_category_secondary_color: '#f2541c',
    template_2_category_overlay_color: '#1f2430',
    template_2_category_overlay_opacity: '0',
    template_2_category_hover_overlay_opacity: '12',
    template_2_category_title_size: '14px',
    template_2_category_title_weight: '700',
    template_2_category_title_style: 'normal',
    template_2_category_title_transform: 'none',
    template_2_category_text_align: 'center',
    template_2_category_text_shadow: false,
  },
};

function hexOpacityRgba(hex, opacity) {
  const clean = /^#[0-9A-Fa-f]{6}$/.test(String(hex || '')) ? hex : '#1f2430';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const alpha = Math.max(0, Math.min(100, Number(opacity ?? 0))) / 100;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function LiveTemplatePreview({ data, typography }) {
  const isT1 = data.storefront_template === 'template-1';
  const overlayColor = isT1 ? data.template_1_hero_overlay_color : data.template_2_hero_overlay_color;
  const overlayOpacity = isT1 ? data.template_1_hero_overlay_opacity : data.template_2_hero_overlay_opacity;
  const panelColor = isT1 ? data.template_1_hero_text_background_color : data.template_2_hero_text_background_color;
  const panelOpacity = isT1 ? data.template_1_hero_text_background_opacity : data.template_2_hero_text_background_opacity;
  const textPos = isT1 ? data.template_1_hero_text_position : data.template_2_hero_text_position;

  const catColor = isT1 ? data.template_1_category_title_color : data.template_2_category_title_color;
  const catSubColor = isT1 ? data.template_1_category_secondary_color : data.template_2_category_secondary_color;
  const catOverlay = isT1 ? data.template_1_category_overlay_color : data.template_2_category_overlay_color;
  const catOverlayOpacity = isT1 ? data.template_1_category_overlay_opacity : data.template_2_category_overlay_opacity;
  const catAlign = isT1 ? data.template_1_category_text_align : data.template_2_category_text_align;
  const catWeight = isT1 ? data.template_1_category_title_weight : data.template_2_category_title_weight;
  const catTransform = isT1 ? data.template_1_category_title_transform : data.template_2_category_title_transform;
  const catShadow = isT1 ? data.template_1_category_text_shadow : data.template_2_category_text_shadow;

  const alignClass = textPos === 'center' ? 'justify-center text-center' : textPos === 'right' ? 'justify-end text-right' : 'justify-start text-left';
  const typoHero = typography?.hero || {};
  const typoBtn = typography?.button || {};

  if (!isT1) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600">Live Style Preview (Template 2)</h4>
            <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-[#f2541c]">Modern</span>
          </div>
          <span className="text-[11px] text-slate-400">Reflects unsaved color, overlay &amp; typography choices</span>
        </div>
        {/* Mini Modern Header Bar */}
        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between gap-2 bg-slate-900 px-3 py-1.5 text-[10px] text-slate-200">
            <span className="font-bold text-white">{data.site_name || 'Storefront'}</span>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-slate-300 truncate max-w-[160px]">{data.search_placeholder || 'Search products...'}</span>
          </div>
          <div className="flex items-center gap-3 bg-[#f2541c] px-3 py-1 text-[10px] font-bold text-white">
            <span>Categories</span>
            <span className="opacity-85">Home</span>
            <span className="opacity-85">Shop</span>
            <span className="opacity-85">Track</span>
          </div>
        </div>
        {/* Hero Slider + Right Promo Side Banner */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div
            className={`md:col-span-2 relative rounded-xl overflow-hidden min-h-[120px] p-4 flex items-center ${alignClass}`}
            style={{ background: 'linear-gradient(120deg,#0f172a,#1e293b)' }}
          >
            <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: hexOpacityRgba(overlayColor, overlayOpacity) }} />
            <div
              className="relative z-10 rounded-xl px-3.5 py-2.5 max-w-[260px] border border-white/15"
              style={{
                backgroundColor: hexOpacityRgba(panelColor, panelOpacity),
                fontFamily: typoHero.font,
              }}
            >
              <p className="text-xs font-extrabold" style={{ color: panelOpacity >= 40 ? '#ffffff' : (typoHero.color || '#ffffff') }}>
                Modern Featured Showcase
              </p>
              <span
                className="mt-2 inline-block px-2.5 py-1 rounded-lg text-[11px]"
                style={{
                  backgroundColor: '#f2541c',
                  color: typoBtn.color || '#ffffff',
                  fontWeight: typoBtn.weight || '700',
                  textTransform: typoBtn.transform || 'uppercase',
                }}
              >
                Shop Now
              </span>
            </div>
          </div>
          {/* Category Tile Simulation */}
          <div
            className="relative rounded-xl overflow-hidden min-h-[120px] p-4 flex flex-col justify-end border border-slate-200"
            style={{ background: 'linear-gradient(135deg,#fff7ed,#f8fafc)', textAlign: catAlign }}
          >
            <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: hexOpacityRgba(catOverlay, catOverlayOpacity) }} />
            <div className="relative z-10">
              <p
                className="text-sm"
                style={{
                  color: catColor,
                  fontWeight: catWeight,
                  textTransform: catTransform,
                  textShadow: catShadow ? '0 1px 4px rgba(0,0,0,0.45)' : 'none',
                }}
              >
                Featured Gadgets
              </p>
              <p className="text-xs font-semibold mt-0.5" style={{ color: catSubColor }}>
                Explore Collection
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold uppercase tracking-wide text-gray-500">Live Style Preview ({isT1 ? 'Template 1' : 'Template 2'})</h4>
        <span className="text-[11px] text-gray-400">Reflects unsaved color, overlay &amp; typography choices</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Hero simulation */}
        <div
          className={`md:col-span-2 relative rounded-xl overflow-hidden min-h-[120px] p-4 flex items-center ${alignClass}`}
          style={{ background: isT1 ? 'linear-gradient(120deg,#d8dff7,#edf2ff)' : 'linear-gradient(120deg,#ffedd5,#fed7aa)' }}
        >
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: hexOpacityRgba(overlayColor, overlayOpacity) }} />
          <div
            className="relative z-10 rounded-lg px-3.5 py-2.5 max-w-[260px]"
            style={{
              backgroundColor: hexOpacityRgba(panelColor, panelOpacity),
              fontFamily: typoHero.font,
            }}
          >
            <p className="text-xs font-bold" style={{ color: panelOpacity >= 40 ? '#ffffff' : (typoHero.color || '#222222') }}>
              Seasonal Featured Collection
            </p>
            <span
              className="mt-2 inline-block px-2.5 py-1 rounded text-[11px]"
              style={{
                backgroundColor: isT1 ? '#717fe0' : '#f2541c',
                color: typoBtn.color || '#ffffff',
                fontWeight: typoBtn.weight || '700',
                textTransform: typoBtn.transform || 'uppercase',
              }}
            >
              Shop Now
            </span>
          </div>
        </div>

        {/* Category card simulation */}
        <div
          className="relative rounded-xl overflow-hidden min-h-[120px] p-4 flex flex-col justify-end border border-gray-100"
          style={{ background: 'linear-gradient(135deg,#e2e8f0,#cbd5e1)', textAlign: catAlign }}
        >
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: hexOpacityRgba(catOverlay, catOverlayOpacity) }} />
          <div className="relative z-10">
            <p
              className="text-sm"
              style={{
                color: catColor,
                fontWeight: catWeight,
                textTransform: catTransform,
                textShadow: catShadow ? '0 1px 4px rgba(0,0,0,0.45)' : 'none',
              }}
            >
              Men Fashion
            </p>
            <p className="text-xs font-medium mt-0.5" style={{ color: catSubColor }}>
              New 2026 Drops
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#039;', '"': '&quot;',
  }[char]));
}

function shippingPreviewContent(data) {
  const currency = escapeHtml(data.currency_symbol || '৳');
  const insideLabel = escapeHtml(data.shipping_inside_label || 'Inside Dhaka');
  const outsideLabel = escapeHtml(data.shipping_outside_label || 'Outside Dhaka');
  const insideCharge = escapeHtml(data.shipping_inside_dhaka || '0');
  const outsideCharge = escapeHtml(data.shipping_outside_dhaka || '0');
  const additionalContent = String(data.shipping_content || '').trim();
  const defaultInformation = '<h2>Delivery Information</h2><p>Please provide a complete delivery address and a reachable phone number when placing your order. Our team may contact you to confirm the order before dispatch.</p><p>Shipping charges and delivery availability are applied according to the current store configuration at checkout.</p>';

  const intro = escapeHtml(data.shipping_charge_intro || 'Your delivery charge is calculated at checkout from the delivery area you choose.');

  return `<h2>Shipping Charges</h2><p>${intro}</p><ul><li><strong>${insideLabel}:</strong> ${currency}${insideCharge}</li><li><strong>${outsideLabel}:</strong> ${currency}${outsideCharge}</li></ul>${additionalContent || defaultInformation}`;
}

const legalPageEditors = [
  { id: 'about_content', tab: 'About', title: 'About Us', path: '/about' },
  { id: 'terms_content', tab: 'Terms', title: 'Terms & Conditions', path: '/terms' },
  { id: 'privacy_content', tab: 'Privacy', title: 'Privacy Policy', path: '/privacy' },
  { id: 'refund_content', tab: 'Refund', title: 'Refund Policy', path: '/refund-policy' },
  { id: 'shipping_content', tab: 'Shipping', title: 'Additional Shipping Information', path: '/shipping', isShipping: true },
];

function policyPreviewDocument(title, content) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; padding: 32px 20px; background: #f8fafc; color: #263238; font-family: Arial, Helvetica, sans-serif; }
      body > p { max-width: 720px; margin: 48px auto; text-align: center; color: #64748b; }
    </style>
  </head>
  <body>${content || '<p>Add policy content, then select Preview.</p>'}</body>
</html>`;
}

function Field({ label, error, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>
      {children}
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  );
}

const typographyDefaults = {
  'template-1': {
    body: { font: 'CozaPoppins, Arial, sans-serif', color: '#666666', size: '14px', weight: '400', style: 'normal', transform: 'none' },
    header: { font: 'CozaPoppins, Arial, sans-serif', color: '#333333', size: '14px', weight: '700', style: 'normal', transform: 'none' },
    hero: { font: 'CozaPoppins, Arial, sans-serif', color: '#333333', size: '16px', weight: '400', style: 'normal', transform: 'none' },
    section: { font: 'CozaPoppins, Arial, sans-serif', color: '#222222', size: '30px', weight: '700', style: 'normal', transform: 'none' },
    product: { font: 'CozaPoppins, Arial, sans-serif', color: '#333333', size: '14px', weight: '400', style: 'normal', transform: 'none' },
    button: { font: 'CozaPoppins, Arial, sans-serif', color: '#ffffff', size: '14px', weight: '700', style: 'normal', transform: 'uppercase' },
    footer: { font: 'CozaPoppins, Arial, sans-serif', color: '#b2b2b2', size: '13px', weight: '400', style: 'normal', transform: 'none' },
  },
  'template-2': {
    body: { font: 'CozaPoppins, Arial, sans-serif', color: '#666666', size: '14px', weight: '400', style: 'normal', transform: 'none' },
    header: { font: 'CozaPoppins, Arial, sans-serif', color: '#333333', size: '14px', weight: '700', style: 'normal', transform: 'none' },
    hero: { font: 'CozaPoppins, Arial, sans-serif', color: '#333333', size: '16px', weight: '400', style: 'normal', transform: 'none' },
    section: { font: 'CozaPoppins, Arial, sans-serif', color: '#222222', size: '30px', weight: '700', style: 'normal', transform: 'none' },
    product: { font: 'CozaPoppins, Arial, sans-serif', color: '#333333', size: '14px', weight: '400', style: 'normal', transform: 'none' },
    button: { font: 'CozaPoppins, Arial, sans-serif', color: '#ffffff', size: '14px', weight: '700', style: 'normal', transform: 'uppercase' },
    footer: { font: 'CozaPoppins, Arial, sans-serif', color: '#b2b2b2', size: '13px', weight: '400', style: 'normal', transform: 'none' },
  },
};

function readTypography(raw, template, defaultsSource = typographyDefaults) {
  let saved = raw;
  if (typeof raw === 'string') {
    try { saved = JSON.parse(raw); } catch (e) { saved = {}; }
  }
  const tplDefaults = (defaultsSource && defaultsSource[template]) || typographyDefaults[template];
  return Object.keys(tplDefaults).reduce((result, area) => ({
    ...result,
    [area]: { ...tplDefaults[area], ...(saved?.[area] || {}) },
  }), {});
}

const templateTwoFooterDefaults = {
  show_stats: true,
  show_newsletter: true,
  show_categories: true,
  include_offer_zone: true,
  categories_title: 'Categories',
  services: [
    { title: 'Free Shipping', text: 'On orders over Tk 2,000' },
    { title: 'Secure Payment', text: 'Protected checkout' },
    { title: 'Easy Returns', text: 'Simple return policy' },
    { title: 'Customer Support', text: 'We are here to help' },
    { title: 'Best Value', text: 'Quality products, fair prices' },
  ],
  shop: {
    title: 'Shop',
    links: [
      { label: 'Shop All', url: '/shop' },
      { label: 'New Arrivals', url: '/shop?new=1' },
      { label: 'Featured Products', url: '/shop?featured=1' },
      { label: 'Track Order', url: '/track' },
    ],
  },
  quick: {
    title: 'Quick Links',
    links: [
      { label: 'About Us', url: '/about' },
      { label: 'Contact Us', url: '/contact' },
      { label: 'Terms & Conditions', url: '/terms' },
      { label: 'Privacy Policy', url: '/privacy' },
    ],
  },
  contact_title: 'Contact Us',
  contact_empty_text: 'Visit our contact page for help with your order.',
  stats_title: 'The Smart Way to Shop Online',
  stats: [
    { title: 'Wide Selection', text: 'Products for every need' },
    { title: 'Secure Checkout', text: 'Protected payment options' },
    { title: 'Nationwide Delivery', text: 'Delivered across Bangladesh' },
    { title: 'Customer First', text: 'Support when you need it' },
  ],
  newsletter_title: 'Join our newsletter',
  newsletter_text: 'Get exclusive deals, new arrivals & more.',
  newsletter_placeholder: 'Your email address',
  newsletter_button: 'Subscribe',
  payment_labels: { cod: 'Cash on Delivery', bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket' },
};

function readTemplateTwoFooter(raw) {
  let saved = raw;
  if (typeof raw === 'string') {
    try { saved = JSON.parse(raw); } catch (e) { saved = {}; }
  }
  const mergeItems = (defaults, values) => defaults.map((item, index) => ({ ...item, ...(values?.[index] || {}) }));
  return {
    ...templateTwoFooterDefaults,
    ...(saved || {}),
    show_categories: saved?.show_categories !== false,
    include_offer_zone: saved?.include_offer_zone !== false,
    categories_title: String(saved?.categories_title ?? '').trim() || templateTwoFooterDefaults.categories_title,
    services: mergeItems(templateTwoFooterDefaults.services, saved?.services),
    shop: { ...templateTwoFooterDefaults.shop, ...(saved?.shop || {}), links: mergeItems(templateTwoFooterDefaults.shop.links, saved?.shop?.links) },
    quick: { ...templateTwoFooterDefaults.quick, ...(saved?.quick || {}), links: mergeItems(templateTwoFooterDefaults.quick.links, saved?.quick?.links) },
    stats: mergeItems(templateTwoFooterDefaults.stats, saved?.stats),
    payment_labels: { ...templateTwoFooterDefaults.payment_labels, ...(saved?.payment_labels || {}) },
  };
}

function TemplateTwoFooterEditor({ value, onChange, errors, enabledPayments, canViewFeatures = false, canViewOrdering = false }) {
  const update = (path, nextValue) => {
    const next = structuredClone(value);
    let target = next;
    path.slice(0, -1).forEach(key => { target = target[key]; });
    target[path[path.length - 1]] = nextValue;
    onChange(next);
  };
  const updateItem = (group, index, key, nextValue) => update([group, index, key], nextValue);
  const updateLink = (column, index, key, nextValue) => update([column, 'links', index, key], nextValue);

  return (
    <div className="rounded-2xl border border-orange-100 bg-orange-50/40 p-4 sm:p-5 space-y-6">
      <div>
        <h4 className="font-bold text-gray-900">Template 2 Footer</h4>
        <p className="mt-1 text-xs text-gray-500">Every label and link in the Template 2 footer can be changed here. Store description, contact details, social links, copyright, and developer credit use Brand &amp; General settings.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['show_stats', 'Show statistics strip'],
          ['show_newsletter', 'Show newsletter section'],
          ['show_categories', 'Show ordered categories column'],
          ['include_offer_zone', 'Include Offer Zone link'],
        ].map(([key, label]) => <label key={key} className="flex cursor-pointer items-center gap-2 rounded-xl border border-orange-100 bg-white px-3 py-3 text-sm font-semibold text-gray-700"><input type="checkbox" checked={value[key] !== false} onChange={e => update([key], e.target.checked)} className={checkboxClass} />{label}</label>)}
      </div>

      <section className="space-y-3 border-t border-orange-100 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-orange-100 bg-white p-4">
          <div>
            <h5 className="font-bold text-gray-900">Store benefits</h5>
            <p className="mt-1 text-xs text-gray-500">Manage the title, subtitle, icon, order, and visibility in Features &amp; Badges. Active benefits are shown across storefront templates; deactivate all items there to hide this section.</p>
          </div>
          {canViewFeatures && (
            <a href="/admin/features" target="_blank" rel="noreferrer" className="rounded-lg bg-orange-500 px-3 py-2 text-xs font-bold text-white hover:bg-orange-600">
              Manage Features &amp; Badges ↗
            </a>
          )}
        </div>
      </section>

      <section className="space-y-4 border-t border-orange-100 pt-5">
        <div className="rounded-xl border border-orange-100 bg-white p-4 flex flex-wrap items-end justify-between gap-4">
          <div className="flex-1 min-w-[220px] space-y-1">
            <Field label="Categories column heading (auto-ordered via Menu Ordering)">
              <input value={value.categories_title ?? 'Categories'} onChange={e => update(['categories_title'], e.target.value)} className={inputClass} placeholder="Categories" />
            </Field>
            <p className="text-xs text-gray-500">All active top-level menu categories automatically render in exact <strong>Menu Ordering</strong> priority across Template 1 &amp; Template 2 footers.</p>
          </div>
          {canViewOrdering && (
            <a href="/admin/categories/ordering" className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-bold text-orange-700 hover:bg-orange-100">
              Manage Menu Ordering ↗
            </a>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {['shop', 'quick'].map(column => (
          <div key={column} className="rounded-xl border border-gray-100 bg-white p-4 space-y-3">
            <Field label={`${column === 'shop' ? 'Shop' : 'Quick links'} column heading`}>
              <input value={value[column].title} onChange={e => update([column, 'title'], e.target.value)} className={inputClass} />
            </Field>
            {value[column].links.map((link, index) => {
              const unsafeUrl = !isSafeFooterLink(link.url);
              return (
                <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Field label={`Link ${index + 1} label`}>
                    <input value={link.label} onChange={e => updateLink(column, index, 'label', e.target.value)} className={inputClass} />
                  </Field>
                  <Field label="URL or path" error={unsafeUrl ? 'Use /path, https://, mailto:, or tel:' : undefined}>
                    <input value={link.url} onChange={e => updateLink(column, index, 'url', e.target.value)} className={inputClass} placeholder="/about or https://..." />
                  </Field>
                </div>
              );
            })}
          </div>
        ))}
        </div>
      </section>

      <section className="border-t border-orange-100 pt-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2"><Field label="Contact column heading"><input value={value.contact_title} onChange={e => update(['contact_title'], e.target.value)} className={inputClass} /></Field><Field label="No-contact-details message"><input value={value.contact_empty_text} onChange={e => update(['contact_empty_text'], e.target.value)} className={inputClass} /></Field></div>
        <p className="mt-1 text-xs text-gray-500">Address, phone, and email are taken from Brand &amp; General → Contact Information.</p>
      </section>

      <section className="space-y-3 border-t border-orange-100 pt-5">
        <Field label="Statistics section heading"><input value={value.stats_title} onChange={e => update(['stats_title'], e.target.value)} className={inputClass} /></Field>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">{value.stats.map((stat, index) => <div key={index} className="rounded-xl border border-gray-100 bg-white p-3 space-y-2"><Field label={`Statistic ${index + 1} title`}><input value={stat.title} onChange={e => updateItem('stats', index, 'title', e.target.value)} className={inputClass} /></Field><Field label="Short text"><input value={stat.text} onChange={e => updateItem('stats', index, 'text', e.target.value)} className={inputClass} /></Field></div>)}</div>
      </section>

      <section className="grid grid-cols-1 gap-4 border-t border-orange-100 pt-5 md:grid-cols-2">
        <Field label="Newsletter heading"><input value={value.newsletter_title} onChange={e => update(['newsletter_title'], e.target.value)} className={inputClass} /></Field>
        <Field label="Newsletter text"><input value={value.newsletter_text} onChange={e => update(['newsletter_text'], e.target.value)} className={inputClass} /></Field>
        <Field label="Email field placeholder"><input value={value.newsletter_placeholder} onChange={e => update(['newsletter_placeholder'], e.target.value)} className={inputClass} /></Field>
        <Field label="Subscribe button label"><input value={value.newsletter_button} onChange={e => update(['newsletter_button'], e.target.value)} className={inputClass} /></Field>
      </section>

      <section className="border-t border-orange-100 pt-5"><h5 className="font-bold text-gray-900">Payment method labels</h5><p className="mt-1 text-xs text-gray-500">Only payment methods enabled in Payments settings are shown. Enable or disable methods in Payments settings.</p><div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(value.payment_labels).filter(([key]) => enabledPayments[key]).map(([key, label]) => <Field key={key} label={key === 'cod' ? 'Cash on Delivery' : key}><input value={label} onChange={e => update(['payment_labels', key], e.target.value)} className={inputClass} /></Field>)}</div>{!Object.values(enabledPayments).some(Boolean) && <p className="mt-3 text-xs text-amber-700">No payment methods are enabled. Enable one in Payments settings to configure its footer label.</p>}</section>
      {errors.template_2_footer_config && <p className="text-xs text-red-500">{errors.template_2_footer_config}</p>}
    </div>
  );
}

const typographyAreaLabels = {
  body: 'Body & general text',
  header: 'Header & menu',
  hero: 'Hero & banners',
  section: 'Section headings',
  product: 'Product cards',
  button: 'Buttons & actions',
  footer: 'Footer',
};

function TypographyEditor({ template, value, onChange, onReset }) {
  const update = (area, key, nextValue) => onChange({
    ...value,
    [area]: { ...value[area], [key]: nextValue },
  });

  return (
    <div className="space-y-3">
      {Object.entries(typographyAreaLabels).map(([area, label]) => {
        const current = value[area] || typographyDefaults[template][area];
        return (
          <div key={area} className="rounded-xl border border-gray-100 bg-white p-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[1.2fr_1.5fr_88px_100px_100px_120px] gap-3 items-end">
              <p className="text-sm font-semibold text-gray-800">{label}</p>
              <Field label="Font family">
                <select value={current.font} onChange={e => update(area, 'font', e.target.value)} className={inputClass}>
                  <option value="CozaPoppins, Arial, sans-serif">Poppins</option>
                  <option value="CozaPlayfair, Georgia, serif">Playfair Display</option>
                  <option value="Mulish, ui-sans-serif, system-ui, sans-serif">Mulish</option>
                  <option value="Outfit, Mulish, ui-sans-serif, system-ui, sans-serif">Outfit</option>
                  <option value="Arial, sans-serif">Arial</option>
                  <option value="Georgia, serif">Georgia</option>
                  <option value="system-ui, sans-serif">System</option>
                </select>
              </Field>
              <Field label="Color">
                <input type="color" value={current.color} onChange={e => update(area, 'color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
              </Field>
              <Field label="Size">
                <select value={current.size} onChange={e => update(area, 'size', e.target.value)} className={inputClass}>
                  {['12px', '13px', '14px', '15px', '16px', '18px', '20px', '22px', '24px', '28px', '30px', '32px', '36px', '40px', '48px'].map(size => <option key={size} value={size}>{size}</option>)}
                </select>
              </Field>
              <Field label="Weight">
                <select value={current.weight} onChange={e => update(area, 'weight', e.target.value)} className={inputClass}>
                  {['300', '400', '500', '600', '700', '800', '900'].map(weight => <option key={weight} value={weight}>{weight}</option>)}
                </select>
              </Field>
              <Field label="Style / case">
                <div className="grid grid-cols-2 gap-1">
                  <select value={current.style} onChange={e => update(area, 'style', e.target.value)} className={inputClass} aria-label={`${label} font style`}>
                    <option value="normal">Normal</option>
                    <option value="italic">Italic</option>
                  </select>
                  <select value={current.transform} onChange={e => update(area, 'transform', e.target.value)} className={inputClass} aria-label={`${label} text case`}>
                    <option value="none">Aa</option>
                    <option value="capitalize">Aa Bb</option>
                    <option value="uppercase">AB</option>
                    <option value="lowercase">ab</option>
                  </select>
                </div>
              </Field>
            </div>
          </div>
        );
      })}
      <button type="button" onClick={onReset} className="text-sm font-semibold text-orange-600 hover:text-orange-700">Reset this template typography</button>
    </div>
  );
}

const validSettingsTabs = new Set(['brand', 'chat', 'homepage', 'theme', 'payments', 'shipping', 'mail', 'seo', 'tracking', 'legal', 'courier', 'fog']);

function resolveSettingsTab(raw) {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'template') return 'theme';
  return validSettingsTabs.has(value) ? value : null;
}

function buildSettingsFormState(settings, resolvedTypographyDefaults) {
  return {
    // Brand
    site_name: settings.site_name || '', tagline: settings.tagline || '',
    header_logo_height: settings.header_logo_height || '48', header_title_size: settings.header_title_size || '18', header_tagline_size: settings.header_tagline_size || '11',
    footer_text: settings.footer_text || '',
    footer_copyright_enabled: settings.footer_copyright_enabled !== '0' && settings.footer_copyright_enabled !== false,
    footer_copyright_text: settings.footer_copyright_text || '',
    footer_copyright_url: settings.footer_copyright_url || '',
    footer_developer_enabled: settings.footer_developer_enabled === '1' || settings.footer_developer_enabled === true,
    footer_developer_label: settings.footer_developer_label || 'Developed by', footer_developer_name: settings.footer_developer_name || '', footer_developer_url: settings.footer_developer_url || '',
    contact_phone: settings.contact_phone || '', contact_email: settings.contact_email || '', contact_address: settings.contact_address || '',
    contact_hours: settings.contact_hours || '', contact_title: settings.contact_title || '', contact_intro: settings.contact_intro || '',
    facebook_url: settings.facebook_url || '', instagram_url: settings.instagram_url || '', twitter_url: settings.twitter_url || '', youtube_url: settings.youtube_url || '', search_placeholder: settings.search_placeholder || '',
    sync_brand_fields: false,
    logo_file: null, favicon_file: null, seo_image_file: null, remove_logo: false, remove_favicon: false, remove_seo_image: false,

    // Chat
    chat_enabled: settings.chat_enabled === '1' || settings.chat_enabled === true,
    whatsapp_number: settings.whatsapp_number || '', messenger_page: settings.messenger_page || '',
    call_number: settings.call_number || '',

    // Homepage
    show_brands_marquee: settings.show_brands_marquee === '1', brands_marquee: settings.brands_marquee || '',
    header_promo_text: settings.header_promo_text || '', header_promo_link: settings.header_promo_link || '', shop_subtitle: settings.shop_subtitle || '',
    deal_ends_at: settings.deal_ends_at ? settings.deal_ends_at.slice(0, 16) : '', delivery_eta_text: settings.delivery_eta_text || '',
    homepage_tab_count: settings.homepage_tab_count || '4', home_categories_title: settings.home_categories_title || '', home_hot_deal_title: settings.home_hot_deal_title || '',
    home_featured_title: settings.home_featured_title || '', home_deal_week_title: settings.home_deal_week_title || '', home_tabs_title: settings.home_tabs_title || '',
    home_brands_label: settings.home_brands_label || '', home_view_more_label: settings.home_view_more_label || '', default_cta_text: settings.default_cta_text || '',
    hero_fallback_badge: settings.hero_fallback_badge || '', hero_fallback_title: settings.hero_fallback_title || '',
    hero_fallback_subtitle: settings.hero_fallback_subtitle || '',
    homepage_category_sections_enabled: settings.homepage_category_sections_enabled !== '0' && settings.homepage_category_sections_enabled !== false,
    homepage_category_sections_limit: (settings.homepage_category_sections_limit !== undefined && settings.homepage_category_sections_limit !== null && String(settings.homepage_category_sections_limit) !== '') ? String(settings.homepage_category_sections_limit) : '0',
    homepage_category_product_order: settings.homepage_category_product_order || settings.template_2_category_product_order || 'newest',
    homepage_flash_sale_enabled: settings.homepage_flash_sale_enabled !== '0' && settings.homepage_flash_sale_enabled !== false,
    homepage_flash_sale_limit: settings.homepage_flash_sale_limit || '10',
    homepage_flash_sale_order: settings.homepage_flash_sale_order || 'manual',

    // Payments
    bkash_number: settings.bkash_number || '', nagad_number: settings.nagad_number || '', rocket_number: settings.rocket_number || '',
    pay_cod_enabled: settings.pay_cod_enabled === '1', pay_bkash_enabled: settings.pay_bkash_enabled === '1', pay_nagad_enabled: settings.pay_nagad_enabled === '1', pay_rocket_enabled: settings.pay_rocket_enabled === '1',
    show_cards_in_footer: settings.show_cards_in_footer === '1',
    cod_delivery_upfront: settings.cod_delivery_upfront !== '0',

    // Shipping
    shipping_inside_dhaka: settings.shipping_inside_dhaka || '0', shipping_outside_dhaka: settings.shipping_outside_dhaka || '0',
    free_shipping_min_amount: settings.free_shipping_min_amount || '0',
    shipping_pickup_enabled: settings.shipping_pickup_enabled !== '0',
    shipping_pickup_label: settings.shipping_pickup_label || 'Store Pickup',
    tax_percent: settings.tax_percent || '0',
    fraud_order_time_limit_minutes: settings.fraud_order_time_limit_minutes || '10',
    shipping_inside_label: settings.shipping_inside_label || '', shipping_outside_label: settings.shipping_outside_label || '', shipping_charge_intro: settings.shipping_charge_intro || 'Your delivery charge is calculated at checkout from the delivery area you choose.', currency_symbol: settings.currency_symbol || '৳', currency_code: settings.currency_code || 'BDT',
    checkout_delivery_note_enabled: settings.checkout_delivery_note_enabled !== '0',
    checkout_delivery_note_label: settings.checkout_delivery_note_label || 'ডেলিভারি সংক্রান্ত বিশেষ নোট (ঐচ্ছিক)',

    // Mail (passwords are masked by the controller — blank keeps existing)
    otp_enabled: settings.otp_enabled === '1', mail_mailer: settings.mail_mailer || 'log', mail_host: settings.mail_host || '', mail_port: settings.mail_port || '',
    mail_username: settings.mail_username || '', mail_password: '', mail_encryption: settings.mail_encryption || 'none', mail_from_address: settings.mail_from_address || '', mail_from_name: settings.mail_from_name || '',

    // SEO
    default_meta_title: settings.default_meta_title || '', default_meta_description: settings.default_meta_description || '', default_meta_keywords: settings.default_meta_keywords || '',
    seo_target_keywords: settings.seo_target_keywords || '',
    seo_keyword_consistency_enabled: settings.seo_keyword_consistency_enabled !== '0',
    seo_h1_heading: settings.seo_h1_heading || '',
    seo_fallback_h1_enabled: settings.seo_fallback_h1_enabled !== '0',
    seo_llms_txt_enabled: settings.seo_llms_txt_enabled !== '0',
    seo_llms_txt_notes: settings.seo_llms_txt_notes || '',
    seo_https_redirect_enabled: settings.seo_https_redirect_enabled === '1' || settings.seo_https_redirect_enabled === true,
    seo_canonical_host: settings.seo_canonical_host || 'non_www',

    // Tracking
    tracking_gtm_id: settings.tracking_gtm_id || '', tracking_ga4_id: settings.tracking_ga4_id || '', tracking_ga4_mode: settings.tracking_ga4_mode || 'direct', tracking_load_mode: settings.tracking_load_mode || 'idle', tracking_meta_pixel_id: settings.tracking_meta_pixel_id || '', tracking_meta_pixel_consent_required: settings.tracking_meta_pixel_consent_required !== '0', tracking_meta_capi_enabled: settings.tracking_meta_capi_enabled === '1', tracking_meta_capi_access_token: '', tracking_meta_capi_clear_token: false, tracking_hotjar_id: settings.tracking_hotjar_id || '',

    // Legal
    about_content: settings.about_content || '', terms_content: settings.terms_content || '', privacy_content: settings.privacy_content || '', refund_content: settings.refund_content || '', shipping_content: settings.shipping_content || '', shipping_page_enabled: settings.shipping_page_enabled !== '0',

    // Courier APIs (credentials masked — blank preserves saved value)
    courier_default:      settings.courier_default || 'steadfast',
    steadfast_api_key:    '',
    steadfast_secret_key: '',
    pathao_client_id:     '',
    pathao_client_secret: '',
    pathao_username:      '',
    pathao_password:      '',
    pathao_store_id:      settings.pathao_store_id || '',
    redx_api_token:       '',

    // Fake Order Guard
    fog_enabled:                       settings.fog_enabled === '1',
    fog_ip_block_enabled:              settings.fog_ip_block_enabled === '1',
    fog_device_block_enabled:          settings.fog_device_block_enabled === '1',
    fog_phone_block_enabled:           settings.fog_phone_block_enabled === '1',
    fog_fake_number_block_enabled:     settings.fog_fake_number_block_enabled === '1',
    fog_auto_block_ip_on_cancel:       settings.fog_auto_block_ip_on_cancel === '1',
    fog_bdcourier_enabled:             settings.fog_bdcourier_enabled === '1',
    fog_bdcourier_auto_check_checkout: settings.fog_bdcourier_auto_check_checkout === '1',
    fog_bdcourier_api_key:             '',
    fog_bdcourier_min_success_rate:    settings.fog_bdcourier_min_success_rate || '0',
    fog_bdcourier_block_risk_levels:   settings.fog_bdcourier_block_risk_levels || 'danger,high',
    fog_ip_cooldown_minutes:           settings.fog_ip_cooldown_minutes || '0',
    fog_phone_cooldown_minutes:        settings.fog_phone_cooldown_minutes || '0',
    fog_max_orders_per_phone:          settings.fog_max_orders_per_phone || '0',

    // Storefront Template
    storefront_template: settings.storefront_template === 'template-1' ? 'template-1' : 'template-2',
    template_1_navbar_menu: settings.template_1_navbar_menu || 'coza',
    template_1_site_name_style: settings.template_1_site_name_style || 'default',
    template_1_show_search: settings.template_1_show_search === '1',
    template_1_category_per_row: settings.template_1_category_per_row || '3',
    template_1_product_per_row: settings.template_1_product_per_row || '5',
    template_2_product_per_row: settings.template_2_product_per_row || '5',
    template_1_products_per_page: settings.template_1_products_per_page || '12',
    template_2_products_per_page: settings.template_2_products_per_page || '12',
    shop_hide_out_of_stock: settings.shop_hide_out_of_stock === '1',
    shop_show_availability_counts: settings.shop_show_availability_counts !== '0',
    shop_page_auto_load_enabled: settings.shop_page_auto_load_enabled !== '0' && settings.shop_page_auto_load_enabled !== false,
    not_found_auto_redirect_enabled: settings.not_found_auto_redirect_enabled !== '0' && settings.not_found_auto_redirect_enabled !== false,
    not_found_redirect_seconds: String(settings.not_found_redirect_seconds ?? '6'),
    product_page_hover_zoom_enabled: settings.product_page_hover_zoom_enabled !== '0' && settings.product_page_hover_zoom_enabled !== false,
    product_page_lightbox_enabled: settings.product_page_lightbox_enabled !== '0' && settings.product_page_lightbox_enabled !== false,
    product_page_zoom_scale: ['2', '2.5', '3'].includes(String(settings.product_page_zoom_scale || '2.5')) ? String(settings.product_page_zoom_scale || '2.5') : '2.5',
    product_page_video_position: settings.product_page_video_position === 'end' ? 'end' : 'after_primary',
    product_page_video_autoplay: settings.product_page_video_autoplay !== '0' && settings.product_page_video_autoplay !== false,
    product_page_video_badge_enabled: settings.product_page_video_badge_enabled !== '0' && settings.product_page_video_badge_enabled !== false,
    template_1_hero_overlay_color: settings.template_1_hero_overlay_color || '#ffffff',
    template_1_hero_overlay_opacity: settings.template_1_hero_overlay_opacity ?? '0',
    template_1_hero_text_background_color: settings.template_1_hero_text_background_color || '#1f2430',
    template_1_hero_text_background_opacity: settings.template_1_hero_text_background_opacity || '88',
    template_1_hero_text_position: settings.template_1_hero_text_position || 'left',
    template_2_hero_overlay_color: settings.template_2_hero_overlay_color || '#ffffff',
    template_2_hero_overlay_opacity: settings.template_2_hero_overlay_opacity ?? '0',
    template_2_hero_text_background_color: settings.template_2_hero_text_background_color || '#1f2430',
    template_2_hero_text_background_opacity: settings.template_2_hero_text_background_opacity ?? '35',
    template_2_hero_text_position: settings.template_2_hero_text_position || 'left',
    template_2_category_title_color: settings.template_2_category_title_color || '#1f2937',
    template_2_category_secondary_color: settings.template_2_category_secondary_color || '#f2541c',
    template_2_category_overlay_color: settings.template_2_category_overlay_color || '#1f2430',
    template_2_category_overlay_opacity: settings.template_2_category_overlay_opacity ?? '0',
    template_2_category_hover_overlay_opacity: settings.template_2_category_hover_overlay_opacity ?? '12',
    template_2_category_title_size: settings.template_2_category_title_size || '14px',
    template_2_category_title_weight: settings.template_2_category_title_weight || '700',
    template_2_category_title_style: settings.template_2_category_title_style || 'normal',
    template_2_category_title_transform: settings.template_2_category_title_transform || 'none',
    template_2_category_text_align: settings.template_2_category_text_align || 'center',
    template_2_category_text_shadow: settings.template_2_category_text_shadow === '1',
    template_1_category_title_color: settings.template_1_category_title_color || '#ffffff',
    template_1_category_secondary_color: settings.template_1_category_secondary_color || '#f5f7ff',
    template_1_category_overlay_color: settings.template_1_category_overlay_color || '#1f2430',
    template_1_category_overlay_opacity: settings.template_1_category_overlay_opacity || '58',
    template_1_category_hover_overlay_opacity: settings.template_1_category_hover_overlay_opacity || '82',
    template_1_category_title_size: settings.template_1_category_title_size || '28px',
    template_1_category_title_weight: settings.template_1_category_title_weight || '700',
    template_1_category_title_style: settings.template_1_category_title_style || 'normal',
    template_1_category_title_transform: settings.template_1_category_title_transform || 'none',
    template_1_category_text_align: settings.template_1_category_text_align || 'left',
    template_1_category_text_shadow: settings.template_1_category_text_shadow !== '0',
    template_1_overview_all_count: settings.template_1_overview_all_count || '16',
    template_1_overview_featured_count: settings.template_1_overview_featured_count || '12',
    template_1_overview_new_count: settings.template_1_overview_new_count || '12',
    template_1_overview_best_count: settings.template_1_overview_best_count || '12',
    homepage_product_overview_order: settings.homepage_product_overview_order || 'newest',
    theme_typography_template_1: readTypography(settings.theme_typography_template_1, 'template-1', resolvedTypographyDefaults),
    theme_typography_template_2: readTypography(settings.theme_typography_template_2, 'template-2', resolvedTypographyDefaults),
    template_2_footer_config: readTemplateTwoFooter(settings.template_2_footer_config),
  };
}

export default function Settings({
  settings = {},
  initialTab = null,
  appName = 'CartVantage',
  brandAudit = null,
  templateStatus = {},
  templateCoverage = [],
  typographyDefaults: propTypographyDefaults = null,
  canEdit = false,
  canEditFraudGuard = false,
  canExecuteMail = false,
  canViewFeatures = false,
  canViewOrdering = false,
  canViewBanners = false,
  canViewFlashSale = false,
  canViewSeoCompletion = false,
  canViewProductCta = false,
  canViewErrorRedirects = false,
  canConfigureVariants = false,
}) {
  const resolvedTypographyDefaults = propTypographyDefaults || typographyDefaults;
  const [activeTab, setActiveTab] = useState(() => {
    const queryTab = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null;
    return resolveSettingsTab(queryTab) || resolveSettingsTab(initialTab) || 'brand';
  });
  const [tabSearch, setTabSearch] = useState('');
  const [themeSection, setThemeSection] = useState('all');
  const [testEmail, setTestEmail] = useState('');
  const [processing, setProcessing] = useState(false);
  const [legalPreview, setLegalPreview] = useState(null);
  const [activeLegalEditor, setActiveLegalEditor] = useState('terms_content');

  const { data, setData, errors, setError, clearErrors } = useForm(() => buildSettingsFormState(settings, resolvedTypographyDefaults));

  useEffect(() => {
    setData(buildSettingsFormState(settings, resolvedTypographyDefaults));
  }, [settings]);

  const selectTab = (nextTab) => {
    const normalized = resolveSettingsTab(nextTab) || 'brand';
    setActiveTab(normalized);
    if (typeof window !== 'undefined' && window.history && typeof window.history.replaceState === 'function') {
      const nextUrl = `/admin/settings?tab=${normalized}`;
      window.history.replaceState({}, '', nextUrl);
    }
  };

  const selectedLegalPage = legalPageEditors.find(page => page.id === activeLegalEditor) || legalPageEditors[0];

  const tabCanEdit = activeTab === 'fog' ? canEditFraudGuard : canEdit;

  const submitSection = async (e, section) => {
    e.preventDefault();
    const permitted = section === 'fake_order_guard' ? canEditFraudGuard : canEdit;
    if (!permitted) return;

    clearErrors();
    setProcessing(true);
    try {
      const formData = new FormData();
      for (const [k, v] of Object.entries(data)) {
        if (v === null || v === undefined) continue;
        if (v instanceof File) {
          const b64 = await fileToBase64(v);
          formData.append(k + '_b64', b64);
          formData.append(k + '_name', v.name || `${k}.jpg`);
        } else if (typeof v === 'boolean') {
          formData.append(k, v ? '1' : '0');
        } else if (k === 'theme_typography_template_1' || k === 'theme_typography_template_2' || k === 'template_2_footer_config') {
          formData.append(k, JSON.stringify(v));
        } else {
          formData.append(k, v);
        }
      }
      formData.append('_method', 'PUT');
      router.post(`/admin/settings/${section}`, formData, {
        forceFormData: true,
        preserveScroll: true,
        onSuccess: () => {
          if (section === 'mail') setData('mail_password', '');
          if (section === 'courier') {
            setData('steadfast_api_key', '');
            setData('steadfast_secret_key', '');
            setData('pathao_client_id', '');
            setData('pathao_client_secret', '');
            setData('pathao_username', '');
            setData('pathao_password', '');
            setData('redx_api_token', '');
          }
          if (section === 'fake_order_guard') setData('fog_bdcourier_api_key', '');
          if (section === 'tracking') { setData('tracking_meta_capi_access_token', ''); setData('tracking_meta_capi_clear_token', false); }
          if (section === 'brand') { setData('logo_file', null); setData('favicon_file', null); setData('seo_image_file', null); setData('remove_logo', false); setData('remove_favicon', false); setData('remove_seo_image', false); }
        },
        onError: (errs) => setError(errs),
        onFinish: () => setProcessing(false),
      });
    } catch (err) {
      setProcessing(false);
      console.error(err);
    }
  };

  const resetActiveTemplateDefaults = () => {
    if (!canEdit) return;
    const tpl = data.storefront_template;
    const defaults = templateStyleDefaults[tpl] || {};
    const typoKey = `theme_typography_${tpl.replace('-', '_')}`;
    const nextData = {
      ...data,
      ...defaults,
      [typoKey]: readTypography({}, tpl, resolvedTypographyDefaults),
    };
    if (tpl === 'template-2') {
      nextData.template_2_footer_config = readTemplateTwoFooter('');
    }
    setData(nextData);
  };

  const handleTestMail = () => {
    if (!canExecuteMail || !testEmail) return;
    router.post('/admin/settings/test-mail', { test_email: testEmail }, { preserveScroll: true, onSuccess: () => setTestEmail('') });
  };

  const syncBrandSettings = (mode) => {
    if (!canEdit || processing) return;
    setProcessing(true);
    router.post('/admin/settings/brand/sync', { mode }, {
      preserveScroll: true,
      onFinish: () => setProcessing(false),
    });
  };

  const tabs = [
    {
      id: 'brand', label: 'Brand & General', keywords: 'logo favicon site name footer social',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="none"/></svg>
    },
    {
      id: 'chat', label: 'Live Chat', keywords: 'whatsapp messenger call widget',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>
    },
    {
      id: 'homepage', label: 'Homepage Config', keywords: 'marquee promo flash sale categories',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
    },
    {
      id: 'theme', label: 'Template', keywords: 'theme template-1 template-2 coza hero overlay category typography footer preview zoom lightbox gallery',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
    },
    {
      id: 'payments', label: 'Payments', keywords: 'cod bkash nagad rocket',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>
    },
    {
      id: 'shipping', label: 'Shipping & Currency', keywords: 'dhaka free delivery note currency tax',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13" rx="1"/><path d="M16 8h4l3 5v3h-7V8z"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
    },
    {
      id: 'mail', label: 'Email & OTP', keywords: 'smtp mailer password approval',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
    },
    {
      id: 'seo', label: 'SEO', keywords: 'meta canonical llms keywords',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
    },
    {
      id: 'tracking', label: 'Tracking', keywords: 'gtm ga4 meta pixel capi hotjar',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
    },
    {
      id: 'legal', label: 'Legal Pages', keywords: 'about terms privacy refund shipping policy',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
    },
    {
      id: 'courier', label: 'Courier APIs', keywords: 'steadfast pathao redx api keys',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 17H3a2 2 0 01-2-2V5a2 2 0 012-2h11a2 2 0 012 2v3"/><rect x="9" y="11" width="14" height="10" rx="2"/><circle cx="12" cy="16" r="1"/></svg>
    },
    {
      id: 'fog', label: 'Fake Order Guard', keywords: 'fraud cooldown bdcourier ip phone',
      icon: <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
    },
  ];

  const normalizedTabQuery = tabSearch.trim().toLowerCase();
  const filteredTabs = normalizedTabQuery === ''
    ? tabs
    : tabs.filter(t => `${t.label} ${t.keywords}`.toLowerCase().includes(normalizedTabQuery));

  return (
    <>
      <Head title="Settings" />
      <AdminLayout title="Settings">
        <div className="flex flex-col md:flex-row gap-6">
          {/* Mobile Horizontal Tab Strip + Search (<768px) */}
          <div className="md:hidden space-y-2.5">
            <input
              type="search"
              aria-label="Search settings tabs"
              value={tabSearch}
              onChange={e => setTabSearch(e.target.value)}
              placeholder="Search settings section (e.g. template, hero, courier)..."
              className="w-full border border-gray-200 bg-white rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-orange-300"
            />
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {filteredTabs.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTab(t.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 border transition-colors ${
                    activeTab === t.id
                      ? 'bg-orange-50 border-orange-300 text-orange-700'
                      : 'bg-white border-gray-200 text-gray-600'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Desktop Sidebar Tabs (>=768px) */}
          <div className="hidden md:block w-64 shrink-0">
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden sticky top-20">
              <div className="p-2.5 border-b border-gray-100">
                <input
                  type="search"
                  aria-label="Search settings"
                  value={tabSearch}
                  onChange={e => setTabSearch(e.target.value)}
                  placeholder="Search settings..."
                  className="w-full border border-gray-200 bg-gray-50 focus:bg-white rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-300"
                />
              </div>
              <nav className="flex flex-col p-2 space-y-1">
                {filteredTabs.length === 0 ? (
                  <p className="text-xs text-gray-400 px-3 py-4 text-center">No matching settings tab.</p>
                ) : filteredTabs.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => selectTab(t.id)}
                    className={`flex items-center gap-2.5 px-4 py-2.5 text-sm font-medium rounded-xl text-left transition-colors ${activeTab === t.id ? 'bg-orange-50 text-orange-600' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700'}`}
                  >
                    <span className={`flex-shrink-0 ${activeTab === t.id ? 'text-orange-500' : 'text-gray-400'}`}>{t.icon}</span>
                    {t.label}
                  </button>
                ))}
              </nav>
            </div>
          </div>

          {/* Form Area */}
          <div className="flex-1 min-w-0 max-w-4xl space-y-4">
            {!tabCanEdit && (
              <div className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-gray-600">
                <span>Read-only access — saving changes in this section is disabled for your role.</span>
                <span className="px-2 py-0.5 rounded-full bg-white border border-gray-200 font-semibold">Read-only view</span>
              </div>
            )}

            {errors.testing_mode && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
                {errors.testing_mode}
              </div>
            )}
            {activeTab === 'brand' && (
              <form onSubmit={e => submitSection(e, 'brand')} className="space-y-5">
                {brandAudit && (
                  <div className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${brandAudit.is_aligned ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-200 bg-amber-50/70'}`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Application &amp; Brand Alignment</p>
                        <h3 className="text-sm font-bold text-gray-900 mt-0.5">
                          {brandAudit.is_aligned
                            ? `Aligned with ${brandAudit.app_name}`
                            : 'Mismatched or legacy brand names detected'}
                        </h3>
                      </div>
                      {canViewSeoCompletion && (
                        <a href="/admin/settings/seo-completion" className="text-xs font-semibold text-orange-700 hover:underline shrink-0">
                          Review Catalog SEO Names →
                        </a>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="rounded-xl border border-black/5 bg-white/80 p-3">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-gray-400">Application Name (.env)</span>
                        <p className="mt-1 font-bold text-gray-900 truncate">{brandAudit.app_name || appName}</p>
                      </div>
                      <div className="rounded-xl border border-black/5 bg-white/80 p-3">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-gray-400">Active Site Name (Header)</span>
                        <p className="mt-1 font-bold text-gray-900 truncate">{brandAudit.site_name}</p>
                      </div>
                      <div className="rounded-xl border border-black/5 bg-white/80 p-3">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-gray-400">Default Tab / SEO Title</span>
                        <p className="mt-1 font-semibold text-gray-700 truncate">{settings.default_meta_title || brandAudit.site_name}</p>
                      </div>
                    </div>
                    {(brandAudit.conflicts?.length > 0 || brandAudit.legacy_contacts?.length > 0) && (
                      <div className="rounded-xl border border-amber-200 bg-white p-3 text-xs text-amber-950 space-y-1">
                        <p className="font-semibold">Fields showing another brand name:</p>
                        <ul className="list-disc pl-4 space-y-0.5 text-amber-900">
                          {(brandAudit.conflicts || []).map(item => (
                            <li key={item.key} className="break-words">
                              <strong>{item.label}:</strong> “{item.value}”
                            </li>
                          ))}
                          {(brandAudit.legacy_contacts || []).map(item => (
                            <li key={item.key} className="break-words">
                              <strong>{item.key}:</strong> “{item.value}” (legacy domain/handle)
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {canEdit && !brandAudit.is_aligned && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => syncBrandSettings('app_name')}
                          className="rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                        >
                          Apply &amp; Sync “{brandAudit.app_name || appName}” Everywhere
                        </button>
                        {!brandAudit.site_matches_app && (
                          <button
                            type="button"
                            disabled={processing}
                            onClick={() => syncBrandSettings('site_name')}
                            className="rounded-xl border border-amber-300 bg-white hover:bg-amber-50 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-amber-900 cursor-pointer"
                          >
                            Keep “{brandAudit.site_name}” &amp; Sync Mismatched Fields
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Brand & Identity</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Site Name" error={errors.site_name}><input value={data.site_name} onChange={e => setData('site_name', e.target.value)} className={inputClass} required /></Field>
                    <Field label="Search Placeholder" error={errors.search_placeholder}><input value={data.search_placeholder} onChange={e => setData('search_placeholder', e.target.value)} className={inputClass} /></Field>
                  </div>
                  <label className="flex items-start gap-2.5 text-xs text-gray-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!data.sync_brand_fields}
                      onChange={e => setData('sync_brand_fields', e.target.checked)}
                      className={`${checkboxClass} mt-0.5`}
                    />
                    <span>Also replace old/competing brand names inside SEO title, search placeholder, top promo banner &amp; email sender name when saving.</span>
                  </label>
                  <Field label="Tagline" error={errors.tagline}><input value={data.tagline} onChange={e => setData('tagline', e.target.value)} className={inputClass} /></Field>
                  <div className="rounded-xl border border-orange-100 bg-orange-50/50 p-4 space-y-3">
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">Storefront Header Size</h4>
                      <p className="text-xs text-gray-500 mt-0.5">Controls the logo, title, and slogan displayed in the website header.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <Field label="Logo height (px)" error={errors.header_logo_height}>
                        <input type="number" min="24" max="160" value={data.header_logo_height} onChange={e => setData('header_logo_height', e.target.value)} className={inputClass} />
                      </Field>
                      <Field label="Title size (px)" error={errors.header_title_size}>
                        <input type="number" min="12" max="40" value={data.header_title_size} onChange={e => setData('header_title_size', e.target.value)} className={inputClass} />
                      </Field>
                      <Field label="Slogan size (px)" error={errors.header_tagline_size}>
                        <input type="number" min="8" max="24" value={data.header_tagline_size} onChange={e => setData('header_tagline_size', e.target.value)} className={inputClass} />
                      </Field>
                    </div>
                  </div>
                  <Field label="Footer Marketplace Description (About Us Text)" error={errors.footer_text}>
                    <textarea 
                      value={data.footer_text} 
                      onChange={e => setData('footer_text', e.target.value)} 
                      rows={3} 
                      className={inputClass} 
                      placeholder="e.g. Your everyday online marketplace - millions of products, flash deals and vouchers, delivered across the country." 
                    />
                    <p className="text-xs text-gray-400 mt-1">This text appears directly under the store logo in the website footer across all pages.</p>
                  </Field>
                  <div className="rounded-xl border border-gray-100 bg-gray-50 p-4 space-y-4">
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input type="checkbox" checked={data.footer_copyright_enabled} onChange={e => setData('footer_copyright_enabled', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-semibold text-gray-800">Show copyright line in footer</span>
                    </label>
                    <Field label="Custom copyright text (optional)" error={errors.footer_copyright_text}><input value={data.footer_copyright_text} onChange={e => setData('footer_copyright_text', e.target.value)} className={inputClass} placeholder={`© ${new Date().getFullYear()} ${data.site_name || appName}. All rights reserved.`} /></Field>
                    <Field label="Copyright link (optional)" error={errors.footer_copyright_url}><input type="url" value={data.footer_copyright_url} onChange={e => setData('footer_copyright_url', e.target.value)} className={inputClass} placeholder="https://example.com" /></Field>
                    <p className="text-xs text-gray-400">Leave this empty to automatically show the current year and site name.</p>
                    <div className="border-t border-gray-200 pt-4" />
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input type="checkbox" checked={data.footer_developer_enabled} onChange={e => setData('footer_developer_enabled', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-semibold text-gray-800">Show developer credit in footer</span>
                    </label>
                    <p className="text-xs text-gray-400">Shown next to the copyright line only when enabled and a developer name is provided.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="Credit label" error={errors.footer_developer_label}><input value={data.footer_developer_label} onChange={e => setData('footer_developer_label', e.target.value)} className={inputClass} placeholder="Developed by" /></Field>
                      <Field label="Developer name" error={errors.footer_developer_name}><input value={data.footer_developer_name} onChange={e => setData('footer_developer_name', e.target.value)} className={inputClass} placeholder="Your agency or developer" /></Field>
                    </div>
                    <Field label="Developer website URL (optional)" error={errors.footer_developer_url}><input type="url" value={data.footer_developer_url} onChange={e => setData('footer_developer_url', e.target.value)} className={inputClass} placeholder="https://example.com" /></Field>
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-gray-50">
                    <div>
                      <Field label="Logo" error={errors.logo_file}><input type="file" accept="image/*" onChange={e => setData('logo_file', e.target.files[0])} className={inputClass} /></Field>
                      {settings.logo && !data.remove_logo && (
                        <div className="mt-2 flex items-center gap-3">
                          <img src={`/${settings.logo}`} alt="Logo" className="h-10 object-contain border border-gray-200 rounded p-1" />
                          <label className="flex items-center gap-1.5 text-xs text-red-500 cursor-pointer"><input type="checkbox" onChange={e => setData('remove_logo', e.target.checked)} className={checkboxClass} /> Remove</label>
                        </div>
                      )}
                    </div>
                    <div>
                      <Field label="Favicon" error={errors.favicon_file}><input type="file" accept="image/*" onChange={e => setData('favicon_file', e.target.files[0])} className={inputClass} /></Field>
                      {settings.favicon && !data.remove_favicon && (
                        <div className="mt-2 flex items-center gap-3">
                          <img src={`/${settings.favicon}`} alt="Favicon" className="h-10 w-10 object-contain border border-gray-200 rounded p-1" />
                          <label className="flex items-center gap-1.5 text-xs text-red-500 cursor-pointer"><input type="checkbox" onChange={e => setData('remove_favicon', e.target.checked)} className={checkboxClass} /> Remove</label>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="border-t border-gray-200 pt-4">
                    <Field label="SEO / Social preview image" error={errors.seo_image_file}><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => setData('seo_image_file', e.target.files[0])} className={inputClass} /></Field>
                    <p className="text-xs text-gray-400 mt-1">This image appears in HTML previews, Google/Open Graph and social sharing. Leave it empty to use the site logo.</p>
                    {settings.seo_image_url && !data.remove_seo_image && <div className="mt-2 flex items-center gap-3"><img src={settings.seo_image_url} alt="SEO preview" className="h-16 w-28 object-contain border border-gray-200 rounded p-1 bg-gray-50" /><label className="flex items-center gap-1.5 text-xs text-red-500 cursor-pointer"><input type="checkbox" onChange={e => setData('remove_seo_image', e.target.checked)} className={checkboxClass} /> Use logo instead</label></div>}
                  </div>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Contact Information</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Phone" error={errors.contact_phone}><input value={data.contact_phone} onChange={e => setData('contact_phone', e.target.value)} className={inputClass} /></Field>
                    <Field label="Email" error={errors.contact_email}><input value={data.contact_email} onChange={e => setData('contact_email', e.target.value)} className={inputClass} /></Field>
                    <Field label="Address" error={errors.contact_address}><input value={data.contact_address} onChange={e => setData('contact_address', e.target.value)} className={inputClass} /></Field>
                    <Field label="Business Hours" error={errors.contact_hours}><input value={data.contact_hours} onChange={e => setData('contact_hours', e.target.value)} className={inputClass} /></Field>
                    <Field label="Contact Page Title" error={errors.contact_title}><input value={data.contact_title} onChange={e => setData('contact_title', e.target.value)} className={inputClass} /></Field>
                    <Field label="Contact Page Intro" error={errors.contact_intro}><input value={data.contact_intro} onChange={e => setData('contact_intro', e.target.value)} className={inputClass} /></Field>
                  </div>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Social Links</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Facebook URL" error={errors.facebook_url}><input value={data.facebook_url} onChange={e => setData('facebook_url', e.target.value)} className={inputClass} placeholder="https://facebook.com/yourpage" /></Field>
                    <Field label="Instagram URL" error={errors.instagram_url}><input value={data.instagram_url} onChange={e => setData('instagram_url', e.target.value)} className={inputClass} placeholder="https://instagram.com/yourpage" /></Field>
                    <Field label="Twitter / X URL" error={errors.twitter_url}><input value={data.twitter_url} onChange={e => setData('twitter_url', e.target.value)} className={inputClass} placeholder="https://x.com/yourpage" /></Field>
                    <Field label="YouTube URL" error={errors.youtube_url}><input value={data.youtube_url} onChange={e => setData('youtube_url', e.target.value)} className={inputClass} placeholder="https://youtube.com/@yourchannel" /></Field>
                  </div>
                </div>

                {/* Quick Links */}
                <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4">
                  <p className="text-xs font-semibold text-blue-700 mb-3 uppercase tracking-wide flex items-center gap-1.5">
                    <svg className="w-3.5 h-3.5 text-blue-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>
                    <span>Quick Links</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: 'Visit Homepage', href: '/', icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
                      { label: 'Contact Page', href: '/contact', icon: 'M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z' },
                      { label: 'Shop', href: '/shop', icon: 'M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z' },
                      { label: 'Terms', href: '/terms', icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' },
                      { label: 'Privacy', href: '/privacy', icon: 'M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z' },
                    ].map(l => (
                      <a key={l.href} href={l.href} target="_blank" rel="noreferrer"
                        className="px-3 py-1.5 bg-white border border-blue-200 text-blue-600 text-xs font-semibold rounded-lg hover:bg-blue-100 transition-colors inline-flex items-center gap-1.5">
                        <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d={l.icon}/></svg>
                        <span>{l.label}</span>
                        <span className="text-[10px] opacity-60">↗</span>
                      </a>
                    ))}
                  </div>
                  </div>

                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl flex items-center gap-2">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>
                  Save Brand Settings
                </button>
              </form>
            )}

            {activeTab === 'chat' && (
              <form onSubmit={e => submitSection(e, 'chat')} className="space-y-5">
                {/* Header preview */}
                <div className="bg-gradient-to-r from-green-500 to-emerald-600 rounded-2xl p-5 text-white">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      {/* Live Chat SVG Icon */}
                      <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">
                        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="white" xmlns="http://www.w3.org/2000/svg">
                          <path d="M20 2H4C2.9 2 2 2.9 2 4v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM9 11H7V9h2v2zm4 0h-2V9h2v2zm4 0h-2V9h2v2z"/>
                        </svg>
                      </div>
                      <div>
                        <h3 className="font-bold text-lg">Live Chat Widget</h3>
                        <p className="text-green-100 text-sm">Floating chat button on all storefront pages</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 bg-white/20 rounded-xl px-4 py-2">
                      <span className="text-sm font-semibold">{data.chat_enabled ? 'Enabled' : 'Disabled'}</span>
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input type="checkbox" checked={data.chat_enabled} onChange={e => setData('chat_enabled', e.target.checked)} className="sr-only peer" />
                        <div className="w-11 h-6 bg-white/30 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-white/60"></div>
                      </label>
                    </div>
                  </div>
                  {/* Live preview */}
                  <div className="mt-4 flex items-center gap-3">
                    <span className="text-green-100 text-xs font-semibold uppercase tracking-wide">Widget Preview:</span>
                    <div className="flex gap-2">
                      {data.whatsapp_number && (
                        <div className="w-9 h-9 rounded-full flex items-center justify-center shadow-lg" style={{background:'linear-gradient(135deg,#25D366,#128C7E)'}}>
                          <svg viewBox="0 0 32 32" className="w-5 h-5" fill="white"><path d="M16 2C8.28 2 2 8.28 2 16c0 2.44.65 4.73 1.78 6.72L2 30l7.52-1.74A13.93 13.93 0 0016 30c7.72 0 14-6.28 14-14S23.72 2 16 2zm0 25.5a11.43 11.43 0 01-5.86-1.62l-.42-.25-4.46 1.03 1.06-4.35-.28-.45A11.47 11.47 0 014.5 16C4.5 9.6 9.6 4.5 16 4.5S27.5 9.6 27.5 16 22.4 27.5 16 27.5zm6.29-8.56c-.34-.17-2.03-1-2.35-1.11-.32-.12-.55-.17-.78.17-.23.34-.9 1.11-1.1 1.34-.2.23-.4.26-.74.09-.34-.17-1.44-.53-2.74-1.69-1.01-.9-1.7-2.02-1.9-2.36-.2-.34-.02-.52.15-.69.15-.15.34-.4.51-.6.17-.2.23-.34.34-.57.12-.23.06-.43-.03-.6-.09-.17-.78-1.88-1.07-2.57-.28-.68-.57-.58-.78-.59h-.66c-.23 0-.6.09-.91.43-.31.34-1.2 1.17-1.2 2.86s1.23 3.32 1.4 3.55c.17.23 2.42 3.7 5.87 5.19.82.35 1.46.56 1.96.72.82.26 1.57.22 2.16.13.66-.1 2.03-.83 2.32-1.63.29-.8.29-1.49.2-1.63-.09-.14-.32-.23-.66-.4z"/></svg>
                        </div>
                      )}
                      {data.call_number && (
                        <div className="w-9 h-9 rounded-full flex items-center justify-center shadow-lg" style={{background:'linear-gradient(135deg,#34d399,#059669)'}}>
                          <svg viewBox="0 0 24 24" className="w-5 h-5" fill="white"><path d="M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 011 1V20a1 1 0 01-1 1C9.61 21 3 14.39 3 6.5a1 1 0 011-1h3.5a1 1 0 011 1c0 1.25.2 2.45.57 3.58a1 1 0 01-.25 1.01l-2.2 2.2z"/></svg>
                        </div>
                      )}
                      {data.messenger_page && (
                        <div className="w-9 h-9 rounded-full flex items-center justify-center shadow-lg" style={{background:'linear-gradient(135deg,#0084ff,#a033ff)'}}>
                          <svg viewBox="0 0 32 32" className="w-5 h-5" fill="white"><path d="M16 2C8.27 2 2 7.8 2 14.93c0 3.9 1.85 7.38 4.76 9.76V30l4.59-2.52A14.86 14.86 0 0016 27.86c7.73 0 14-5.8 14-12.93C30 7.8 23.73 2 16 2zm1.41 17.41l-3.57-3.8-6.97 3.8 7.66-8.13 3.66 3.8 6.88-3.8-7.66 8.13z"/></svg>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  {/* WhatsApp */}
                  <div className="flex items-start gap-4 p-4 rounded-xl border-2 border-green-100 bg-green-50">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-md flex-shrink-0" style={{background:'linear-gradient(135deg,#25D366,#128C7E)'}}>
                      <svg viewBox="0 0 32 32" className="w-7 h-7" fill="white"><path d="M16 2C8.28 2 2 8.28 2 16c0 2.44.65 4.73 1.78 6.72L2 30l7.52-1.74A13.93 13.93 0 0016 30c7.72 0 14-6.28 14-14S23.72 2 16 2zm0 25.5a11.43 11.43 0 01-5.86-1.62l-.42-.25-4.46 1.03 1.06-4.35-.28-.45A11.47 11.47 0 014.5 16C4.5 9.6 9.6 4.5 16 4.5S27.5 9.6 27.5 16 22.4 27.5 16 27.5zm6.29-8.56c-.34-.17-2.03-1-2.35-1.11-.32-.12-.55-.17-.78.17-.23.34-.9 1.11-1.1 1.34-.2.23-.4.26-.74.09-.34-.17-1.44-.53-2.74-1.69-1.01-.9-1.7-2.02-1.9-2.36-.2-.34-.02-.52.15-.69.15-.15.34-.4.51-.6.17-.2.23-.34.34-.57.12-.23.06-.43-.03-.6-.09-.17-.78-1.88-1.07-2.57-.28-.68-.57-.58-.78-.59h-.66c-.23 0-.6.09-.91.43-.31.34-1.2 1.17-1.2 2.86s1.23 3.32 1.4 3.55c.17.23 2.42 3.7 5.87 5.19.82.35 1.46.56 1.96.72.82.26 1.57.22 2.16.13.66-.1 2.03-.83 2.32-1.63.29-.8.29-1.49.2-1.63-.09-.14-.32-.23-.66-.4z"/></svg>
                    </div>
                    <div className="flex-1">
                      <label className="block text-sm font-bold text-gray-800 mb-1">WhatsApp</label>
                      <p className="text-xs text-gray-500 mb-2">Customer taps this icon → opens WhatsApp chat with your number</p>
                      <Field label="WhatsApp Number" error={errors.whatsapp_number}>
                        <input value={data.whatsapp_number} onChange={e => setData('whatsapp_number', e.target.value)} className={inputClass} placeholder="e.g. 01516199674 or 8801516199674" />
                      </Field>
                      <p className="text-xs text-gray-500 mt-2">Bangladesh local numbers (01…), +880…, and 880… are converted automatically to WhatsApp’s international format. The product WhatsApp button stays hidden until this is configured.</p>
                    </div>
                  </div>

                  {/* Call */}
                  <div className="flex items-start gap-4 p-4 rounded-xl border-2 border-emerald-100 bg-emerald-50">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-md flex-shrink-0" style={{background:'linear-gradient(135deg,#34d399,#059669)'}}>
                      <svg viewBox="0 0 24 24" className="w-7 h-7" fill="white"><path d="M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 011 1V20a1 1 0 01-1 1C9.61 21 3 14.39 3 6.5a1 1 0 011-1h3.5a1 1 0 011 1c0 1.25.2 2.45.57 3.58a1 1 0 01-.25 1.01l-2.2 2.2z"/></svg>
                    </div>
                    <div className="flex-1">
                      <label className="block text-sm font-bold text-gray-800 mb-1">Phone Call</label>
                      <p className="text-xs text-gray-500 mb-2">Customer taps this icon → initiates a phone call directly</p>
                      <Field label="Call Number" error={errors.call_number}>
                        <input value={data.call_number} onChange={e => setData('call_number', e.target.value)} className={inputClass} placeholder="e.g. +8801712345678" />
                      </Field>
                    </div>
                  </div>

                  {/* Messenger/Facebook */}
                  <div className="flex items-start gap-4 p-4 rounded-xl border-2 border-blue-100 bg-blue-50">
                    <div className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-md flex-shrink-0" style={{background:'linear-gradient(135deg,#0084ff,#a033ff)'}}>
                      <svg viewBox="0 0 32 32" className="w-7 h-7" fill="white"><path d="M16 2C8.27 2 2 7.8 2 14.93c0 3.9 1.85 7.38 4.76 9.76V30l4.59-2.52A14.86 14.86 0 0016 27.86c7.73 0 14-5.8 14-12.93C30 7.8 23.73 2 16 2zm1.41 17.41l-3.57-3.8-6.97 3.8 7.66-8.13 3.66 3.8 6.88-3.8-7.66 8.13z"/></svg>
                    </div>
                    <div className="flex-1">
                      <label className="block text-sm font-bold text-gray-800 mb-1">Facebook Messenger</label>
                      <p className="text-xs text-gray-500 mb-2">Customer taps this icon → opens Facebook Messenger chat</p>
                      <Field label="Messenger Page URL or Username" error={errors.messenger_page}>
                        <input value={data.messenger_page} onChange={e => setData('messenger_page', e.target.value)} className={inputClass} placeholder="e.g. https://m.me/yourpage or yourpagename" />
                      </Field>
                    </div>
                  </div>

                  {/* Info box */}
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
                    <strong>Tip:</strong> Leave any field blank to hide that icon. At least one must be filled for the widget to appear on the storefront.
                  </div>
                </div>

                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-green-500 hover:bg-green-600 disabled:opacity-60 text-white font-semibold rounded-xl">Save Chat Settings</button>
              </form>
            )}

            {activeTab === 'homepage' && (
              <form onSubmit={e => submitSection(e, 'homepage')} className="space-y-5">

                {/* Quick Links */}
                <div className="bg-orange-50 border border-orange-100 rounded-2xl p-4">
                  <p className="text-xs font-semibold text-orange-700 mb-3 uppercase tracking-wide flex items-center gap-1.5">
                    <svg className="w-3.5 h-3.5 text-orange-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>
                    <span>Quick Preview Links</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: 'Homepage', href: '/', visible: true, icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
                      { label: 'Shop', href: '/shop', visible: true, icon: 'M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z' },
                      { label: 'Categories', href: '/shop', visible: true, icon: 'M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z' },
                      { label: 'Banners (Admin)', href: '/admin/banners', visible: canViewBanners, icon: 'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z' },
                      { label: 'Features (Admin)', href: '/admin/features', visible: canViewFeatures, icon: 'M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z' },
                      { label: 'Flash Sale', href: '/admin/flash-sale', visible: canViewFlashSale, icon: 'M13 10V3L4 14h7v7l9-11h-7z' },
                    ].filter(l => l.visible).map(l => (
                      <a key={`${l.label}-${l.href}`} href={l.href} target="_blank" rel="noreferrer"
                        className="px-3 py-1.5 bg-white border border-orange-200 text-orange-600 text-xs font-semibold rounded-lg hover:bg-orange-100 transition-colors inline-flex items-center gap-1.5">
                        <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d={l.icon}/></svg>
                        <span>{l.label}</span>
                        <span className="text-[10px] opacity-70">↗</span>
                      </a>
                    ))}
                  </div>
                </div>

                {/* Announcement Bar */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-gray-50">
                    <h3 className="font-bold text-gray-900"><svg className="w-4 h-4 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"/></svg> Announcement Bar</h3>
                    <a href="/" target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline">Preview ↗</a>
                  </div>
                  <p className="text-xs text-gray-400">The promo bar shown at the very top of every page.</p>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Promo Text" error={errors.header_promo_text}>
                      <input value={data.header_promo_text} onChange={e => setData('header_promo_text', e.target.value)} className={inputClass} placeholder="e.g. Free shipping on orders over ৳500!" />
                    </Field>
                    <Field label="Promo Link (URL)" error={errors.header_promo_link}>
                      <input value={data.header_promo_link} onChange={e => setData('header_promo_link', e.target.value)} className={inputClass} placeholder="/shop or https://..." />
                    </Field>
                  </div>
                </div>

                {/* Hero / Banners */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-gray-50">
                    <h3 className="font-bold text-gray-900"><svg className="w-4 h-4 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg> Hero Banners (Fallback)</h3>
                    <div className="flex items-center gap-3">
                      {canViewBanners && <a href="/admin/banners" target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline">Manage Banners ↗</a>}
                      <a href="/" target="_blank" rel="noreferrer" className="text-xs text-gray-400 hover:underline">Preview ↗</a>
                    </div>
                  </div>
                  <p className="text-xs text-gray-400">Shown when no banner images are uploaded.{canViewBanners ? <> Upload real banners via <a href="/admin/banners" target="_blank" rel="noreferrer" className="text-orange-500 hover:underline">Admin → Banners</a>.</> : null}</p>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Fallback Badge" error={errors.hero_fallback_badge}>
                      <input value={data.hero_fallback_badge} onChange={e => setData('hero_fallback_badge', e.target.value)} className={inputClass} placeholder="e.g. New Arrival" />
                    </Field>
                    <Field label="Fallback Title" error={errors.hero_fallback_title}>
                      <input value={data.hero_fallback_title} onChange={e => setData('hero_fallback_title', e.target.value)} className={inputClass} placeholder="e.g. Shop the Best Deals" />
                    </Field>
                    <Field label="Fallback Subtitle" error={errors.hero_fallback_subtitle}>
                      <input value={data.hero_fallback_subtitle} onChange={e => setData('hero_fallback_subtitle', e.target.value)} className={inputClass} placeholder="e.g. Discover amazing products" />
                    </Field>
                  </div>
                </div>

                {/* Brands Marquee */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-gray-50">
                    <h3 className="font-bold text-gray-900"><svg className="w-4 h-4 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"/></svg> Brands Marquee</h3>
                    <a href="/" target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline">Preview ↗</a>
                  </div>
                  <label className="flex items-center gap-3">
                    <input type="checkbox" checked={data.show_brands_marquee} onChange={e => setData('show_brands_marquee', e.target.checked)} className={checkboxClass} />
                    <span className="text-sm font-medium">Show scrolling brands marquee on homepage</span>
                  </label>
                  <Field label="Brand Names (comma-separated)" error={errors.brands_marquee}>
                    <textarea value={data.brands_marquee} onChange={e => setData('brands_marquee', e.target.value)} className={inputClass} rows={2} placeholder="Nike, Adidas, Samsung, Apple, Sony" />
                  </Field>
                </div>

                {/* Section Labels */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-gray-50">
                    <h3 className="font-bold text-gray-900"><svg className="w-4 h-4 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg> Section Labels & Titles</h3>
                    <a href="/" target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline">Preview Homepage ↗</a>
                  </div>
                  <p className="text-xs text-gray-400">Customize the heading text for each homepage section.</p>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="View More Button Label" error={errors.home_view_more_label}>
                      <input value={data.home_view_more_label} onChange={e => setData('home_view_more_label', e.target.value)} className={inputClass} placeholder="View all" />
                    </Field>
                    <Field label="Default CTA Button Text" error={errors.default_cta_text}>
                      <input value={data.default_cta_text} onChange={e => setData('default_cta_text', e.target.value)} className={inputClass} placeholder="Shop now" />
                    </Field>
                    <Field label="Categories Section Title" error={errors.home_categories_title}>
                      <input value={data.home_categories_title} onChange={e => setData('home_categories_title', e.target.value)} className={inputClass} placeholder="Featured Categories" />
                    </Field>
                    <Field label="Hot Deals Title" error={errors.home_hot_deal_title}>
                      <input value={data.home_hot_deal_title} onChange={e => setData('home_hot_deal_title', e.target.value)} className={inputClass} placeholder="Hot Deals" />
                    </Field>
                    <Field label="Featured Products Title" error={errors.home_featured_title}>
                      <input value={data.home_featured_title} onChange={e => setData('home_featured_title', e.target.value)} className={inputClass} placeholder="Featured" />
                    </Field>
                    <Field label="Deal of the Week Title" error={errors.home_deal_week_title}>
                      <input value={data.home_deal_week_title} onChange={e => setData('home_deal_week_title', e.target.value)} className={inputClass} placeholder="Deal of the Week" />
                    </Field>
                    <Field label="Shop Subtitle (Shop page)" error={errors.shop_subtitle}>
                      <input value={data.shop_subtitle} onChange={e => setData('shop_subtitle', e.target.value)} className={inputClass} placeholder="Browse all products" />
                    </Field>
                    <Field label="Delivery ETA Text" error={errors.delivery_eta_text}>
                      <input value={data.delivery_eta_text} onChange={e => setData('delivery_eta_text', e.target.value)} className={inputClass} placeholder="Delivered within 2-3 days" />
                    </Field>
                  </div>
                </div>

                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-50">
                    <h3 className="font-bold text-gray-900 flex items-center gap-2"><svg className="w-4 h-4 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h7"/></svg> Category Product Sections</h3>
                    <div className="flex items-center gap-3">
                      {canViewOrdering && <a href="/admin/categories/ordering" className="text-xs font-semibold text-orange-600 hover:underline">Manage Category Order ↗</a>}
                      <a href="/" target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline">Preview Homepage ↗</a>
                    </div>
                  </div>
                  <p className="text-xs text-gray-400">Global homepage control for bottom category product rails. Section sequence follows Admin → Menu Ordering; set limit to <strong>0</strong> to display every active ordered category.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
                      <input type="checkbox" checked={data.homepage_category_sections_enabled} onChange={e => setData('homepage_category_sections_enabled', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-medium text-gray-700">Show category product sections on homepage</span>
                    </label>
                    <Field label="Max sections (0 = All, 1–50)" error={errors.homepage_category_sections_limit}>
                      <input type="number" min="0" max="50" value={data.homepage_category_sections_limit} onChange={e => setData('homepage_category_sections_limit', e.target.value)} className={inputClass} />
                    </Field>
                    <Field label="Product order" error={errors.homepage_category_product_order}>
                      <select value={data.homepage_category_product_order} onChange={e => setData('homepage_category_product_order', e.target.value)} className={inputClass}>
                        <option value="newest">Keep newest first</option>
                        <option value="shuffle">Shuffle on each refresh</option>
                      </select>
                    </Field>
                  </div>
                </div>

                {/* Flash Sale Countdown */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-gray-50">
                    <h3 className="font-bold text-gray-900"><svg className="w-4 h-4 text-amber-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg> Flash Sale Countdown</h3>
                    <div className="flex items-center gap-3">
                      {canViewFlashSale && <a href="/admin/flash-sale" target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline">Manage Flash Sale ↗</a>}
                      <a href="/" target="_blank" rel="noreferrer" className="text-xs text-gray-400 hover:underline">Preview ↗</a>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
                      <input type="checkbox" checked={data.homepage_flash_sale_enabled} onChange={e => setData('homepage_flash_sale_enabled', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-medium text-gray-700">Show Flash Sale section on homepage</span>
                    </label>
                    <Field label="Homepage product limit" error={errors.homepage_flash_sale_limit}>
                      <input type="number" min="1" max="48" value={data.homepage_flash_sale_limit} onChange={e => setData('homepage_flash_sale_limit', e.target.value)} className={inputClass} />
                    </Field>
                    <Field label="Product order" error={errors.homepage_flash_sale_order}>
                      <select value={data.homepage_flash_sale_order} onChange={e => setData('homepage_flash_sale_order', e.target.value)} className={inputClass}>
                        <option value="manual">Manual order from Flash Sale manager</option>
                        <option value="newest">Newest flash products first</option>
                      </select>
                    </Field>
                  </div>
                  <p className="text-xs text-gray-400">Timer and product membership are managed from Flash Sale. These settings control how the section appears on both templates.</p>
                </div>

                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl flex items-center gap-2">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>
                  Save Homepage Settings
                </button>
              </form>
            )}

            {activeTab === 'theme' && (
              <form onSubmit={e => submitSection(e, 'theme')} className="space-y-5">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-50">
                    <div>
                      <h3 className="font-bold text-gray-900">Storefront Template</h3>
                      <p className="text-sm text-gray-500 mt-1">Choose the active customer-facing shop design and inspect live preview styles.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold rounded-full bg-orange-50 text-orange-600 px-3 py-1">
                        Current: {data.storefront_template.replace('template-', 'Template ')}
                      </span>
                      <a
                        href={`/?preview_template=${encodeURIComponent(data.storefront_template)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700"
                      >
                        Preview in Storefront ↗
                      </a>
                      <button
                        type="button"
                        onClick={resetActiveTemplateDefaults}
                        disabled={!canEdit || processing}
                        className="rounded-xl border border-gray-200 bg-gray-50 hover:bg-gray-100 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-gray-700"
                      >
                        Reset Template Defaults
                      </button>
                    </div>
                  </div>

                  {/* Section Filter Pills */}
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter template sections">
                    {[
                      { id: 'all', label: 'All Sections' },
                      { id: 'design', label: 'Hero & Banners' },
                      { id: 'layout', label: 'Layout & Counts' },
                      ...(data.storefront_template === 'template-2' ? [{ id: 'footer', label: 'Footer' }] : []),
                      { id: 'typography', label: 'Typography' },
                      { id: 'coverage', label: 'Template Coverage' },
                    ].map(sec => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => setThemeSection(sec.id)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${themeSection === sec.id ? 'bg-orange-500 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                      >
                        {sec.label}
                      </button>
                    ))}
                  </div>

                  <fieldset disabled={!canEdit} className="min-w-0 w-full space-y-5 disabled:opacity-80">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {[
                        {
                          id: 'template-1',
                          name: 'Template 1',
                          note: 'Coza-style clean fashion/catalog layout',
                          palette: ['#717fe0', '#222222', '#ffffff'],
                        },
                        {
                          id: 'template-2',
                          name: 'Template 2',
                          note: 'Smart marketplace layout with orange deals styling',
                          palette: ['#f2541c', '#747d8c', '#ffffff'],
                        },
                      ].map(template => {
                        const selected = data.storefront_template === template.id;
                        return (
                          <label
                            key={template.id}
                            className={`cursor-pointer rounded-2xl border p-4 transition-all ${selected ? 'border-orange-400 bg-orange-50 ring-2 ring-orange-100' : 'border-gray-100 bg-white hover:border-gray-200'}`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <p className="font-bold text-gray-900">{template.name}</p>
                                <p className="text-sm text-gray-500 mt-1">{template.note}</p>
                              </div>
                              <input
                                type="radio"
                                name="storefront_template"
                                value={template.id}
                                checked={selected}
                                onChange={e => {
                                  const nextTpl = e.target.value;
                                  setData('storefront_template', nextTpl);
                                  if (nextTpl !== 'template-2' && themeSection === 'footer') {
                                    setThemeSection('all');
                                  }
                                }}
                                className="mt-1 h-4 w-4 accent-orange-500"
                              />
                            </div>
                            <div className="mt-4 rounded-xl border border-gray-100 bg-white p-3">
                              <div className="h-20 rounded-lg border border-gray-100 overflow-hidden">
                                <div className="h-4" style={{ backgroundColor: template.palette[1] }} />
                                <div className="grid grid-cols-3 gap-2 p-3" style={{ backgroundColor: template.palette[2] }}>
                                  <div className="h-10 rounded" style={{ backgroundColor: template.palette[0] }} />
                                  <div className="h-10 rounded bg-gray-100" />
                                  <div className="h-10 rounded bg-gray-100" />
                                </div>
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                    {errors.storefront_template && <p className="text-red-500 text-xs">{errors.storefront_template}</p>}

                    {(themeSection === 'all' || themeSection === 'design') && (
                      <LiveTemplatePreview
                        data={data}
                        typography={data[`theme_typography_${data.storefront_template.replace('-', '_')}`]}
                      />
                    )}

                    {data.storefront_template === 'template-1' && (themeSection === 'all' || themeSection === 'design' || themeSection === 'layout') && (
                      <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4 space-y-4">
                        <div>
                          <h4 className="text-sm font-bold text-gray-900">Template 1 Dependencies</h4>
                          {(!templateStatus.template_1_assets || !templateStatus.template_1_css || !templateStatus.template_1_fonts) && (
                            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                              One or more Template 1 assets are missing on disk. Verify <code>public/templates/template-1/</code> and rebuild frontend assets before switching production traffic.
                            </p>
                          )}
                          <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {[
                              ['Assets', templateStatus.template_1_assets],
                              ['CSS bridge', templateStatus.template_1_css],
                              ['Fonts', templateStatus.template_1_fonts],
                            ].map(([label, ok]) => (
                              <div key={label} className={`rounded-xl border px-3 py-2 text-sm font-semibold ${ok ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700'}`}>
                                {ok ? 'Ready' : 'Missing'}: {label}
                              </div>
                            ))}
                          </div>
                        </div>

                        {(themeSection === 'all' || themeSection === 'layout') && (
                          <>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              <Field label="Template 1 Navbar Menu" error={errors.template_1_navbar_menu}>
                                <select value={data.template_1_navbar_menu} onChange={e => setData('template_1_navbar_menu', e.target.value)} className={inputClass}>
                                  <option value="coza">Coza Menu (Home, Shop, Features, Track, Contact)</option>
                                  <option value="categories">Category Menu (from store categories)</option>
                                </select>
                              </Field>
                              <Field label="Site Name Style" error={errors.template_1_site_name_style}>
                                <select value={data.template_1_site_name_style} onChange={e => setData('template_1_site_name_style', e.target.value)} className={inputClass}>
                                  <option value="default">Style 1 — Default</option>
                                  <option value="particle">Style 2 — Particle text</option>
                                  <option value="focus">Style 3 — True Focus</option>
                                </select>
                                <p className="mt-1 text-xs text-gray-500">Styles 2 and 3 add an animated site name in the Template 1 header.</p>
                              </Field>
                              <div className="flex items-end pb-2">
                                <label className="flex items-center gap-3">
                                  <input type="checkbox" checked={data.template_1_show_search} onChange={e => setData('template_1_show_search', e.target.checked)} className={checkboxClass} />
                                  <span className="text-sm font-medium text-gray-700">Show search in navbar</span>
                                </label>
                              </div>
                            </div>

                            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                              <div>
                                <h4 className="text-sm font-bold text-gray-900">Template-1 Layout Counts</h4>
                                <p className="text-xs text-gray-500 mt-1">Control category banner rows and catalog pagination for Template-1.</p>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <Field label="Category Banners Per Row" error={errors.template_1_category_per_row}>
                                  <input type="number" min="2" max="5" value={data.template_1_category_per_row} onChange={e => setData('template_1_category_per_row', e.target.value)} className={inputClass} />
                                </Field>
                                <Field label="Products Per Row" error={errors.template_1_product_per_row}>
                                  <input type="number" min="2" max="6" value={data.template_1_product_per_row} onChange={e => setData('template_1_product_per_row', e.target.value)} className={inputClass} />
                                </Field>
                                <Field label="Products Per Page" error={errors.template_1_products_per_page}>
                                  <input type="number" min="1" max="48" value={data.template_1_products_per_page} onChange={e => setData('template_1_products_per_page', e.target.value)} className={inputClass} />
                                </Field>
                              </div>
                            </div>

                            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                              <div>
                                <h4 className="text-sm font-bold text-gray-900">Product Overview Counts</h4>
                                <p className="text-xs text-gray-500 mt-1">First load renders up to 12 items immediately; Load More expands up to your configured limit (max 48).</p>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                                <Field label="All Products (First load max 12)" error={errors.template_1_overview_all_count}>
                                  <input type="number" min="1" max="48" value={data.template_1_overview_all_count} onChange={e => setData('template_1_overview_all_count', e.target.value)} className={inputClass} />
                                </Field>
                                <Field label="Featured (Load More batch up to 48)" error={errors.template_1_overview_featured_count}>
                                  <input type="number" min="1" max="48" value={data.template_1_overview_featured_count} onChange={e => setData('template_1_overview_featured_count', e.target.value)} className={inputClass} />
                                </Field>
                                <Field label="New Arrivals" error={errors.template_1_overview_new_count}>
                                  <input type="number" min="1" max="48" value={data.template_1_overview_new_count} onChange={e => setData('template_1_overview_new_count', e.target.value)} className={inputClass} />
                                </Field>
                                <Field label="Best Sellers" error={errors.template_1_overview_best_count}>
                                  <input type="number" min="1" max="48" value={data.template_1_overview_best_count} onChange={e => setData('template_1_overview_best_count', e.target.value)} className={inputClass} />
                                </Field>
                                <Field label="Refresh order" error={errors.homepage_product_overview_order}>
                                  <select value={data.homepage_product_overview_order} onChange={e => setData('homepage_product_overview_order', e.target.value)} className={inputClass}>
                                    <option value="newest">Keep newest first</option>
                                    <option value="shuffle">Shuffle on each refresh</option>
                                  </select>
                                </Field>
                              </div>
                            </div>
                          </>
                        )}

                        {(themeSection === 'all' || themeSection === 'design') && (
                          <>
                            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h4 className="text-sm font-bold text-gray-900">Hero Slider Style</h4>
                                  <p className="text-xs text-gray-500 mt-1">Hero images and text are managed from Banners. Use these controls for Template-1 presentation.</p>
                                </div>
                                {canViewBanners && (
                                  <a href="/admin/banners" className="text-xs font-semibold text-orange-600 hover:underline">Manage Banners ↗</a>
                                )}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                                <Field label="Text position" error={errors.template_1_hero_text_position}>
                                  <select value={data.template_1_hero_text_position} onChange={e => setData('template_1_hero_text_position', e.target.value)} className={inputClass}>
                                    <option value="left">Left</option>
                                    <option value="center">Center</option>
                                    <option value="right">Right</option>
                                  </select>
                                </Field>
                                <Field label="Overlay color" error={errors.template_1_hero_overlay_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_1_hero_overlay_color} onChange={e => setData('template_1_hero_overlay_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_1_hero_overlay_color}</code>
                                  </div>
                                </Field>
                                <Field label={`Image wash / overlay (${data.template_1_hero_overlay_opacity}%)`} error={errors.template_1_hero_overlay_opacity}>
                                  <input type="range" min="0" max="80" value={data.template_1_hero_overlay_opacity} onChange={e => setData('template_1_hero_overlay_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                                <Field label="Text panel background" error={errors.template_1_hero_text_background_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_1_hero_text_background_color} onChange={e => setData('template_1_hero_text_background_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_1_hero_text_background_color}</code>
                                  </div>
                                </Field>
                                <Field label={`Text background opacity (${data.template_1_hero_text_background_opacity}%)`} error={errors.template_1_hero_text_background_opacity}>
                                  <input type="range" min="0" max="100" value={data.template_1_hero_text_background_opacity} onChange={e => setData('template_1_hero_text_background_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                              </div>
                              <p className="text-xs text-gray-500">Use 0% for the original, brightest image. Increase this only when text needs more contrast over the photo.</p>
                            </div>

                            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                              <div>
                                <h4 className="text-sm font-bold text-gray-900">Category Banner Text Style</h4>
                                <p className="text-xs text-gray-500 mt-1">Control the readability and appearance of text over the category images.</p>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <Field label="Title color" error={errors.template_1_category_title_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_1_category_title_color} onChange={e => setData('template_1_category_title_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_1_category_title_color}</code>
                                  </div>
                                </Field>
                                <Field label="Subtitle / CTA color" error={errors.template_1_category_secondary_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_1_category_secondary_color} onChange={e => setData('template_1_category_secondary_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_1_category_secondary_color}</code>
                                  </div>
                                </Field>
                                <Field label="Overlay color" error={errors.template_1_category_overlay_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_1_category_overlay_color} onChange={e => setData('template_1_category_overlay_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_1_category_overlay_color}</code>
                                  </div>
                                </Field>
                                <Field label={`Overlay opacity (${data.template_1_category_overlay_opacity}%)`} error={errors.template_1_category_overlay_opacity}>
                                  <input type="range" min="0" max="100" value={data.template_1_category_overlay_opacity} onChange={e => setData('template_1_category_overlay_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                                <Field label={`Hover opacity (${data.template_1_category_hover_overlay_opacity}%)`} error={errors.template_1_category_hover_overlay_opacity}>
                                  <input type="range" min="0" max="100" value={data.template_1_category_hover_overlay_opacity} onChange={e => setData('template_1_category_hover_overlay_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                                <Field label="Title size" error={errors.template_1_category_title_size}>
                                  <select value={data.template_1_category_title_size} onChange={e => setData('template_1_category_title_size', e.target.value)} className={inputClass}>
                                    {['16px', '18px', '20px', '22px', '24px', '28px', '30px', '32px', '36px', '40px', '48px'].map(size => <option key={size} value={size}>{size}</option>)}
                                  </select>
                                </Field>
                                <Field label="Title weight" error={errors.template_1_category_title_weight}>
                                  <select value={data.template_1_category_title_weight} onChange={e => setData('template_1_category_title_weight', e.target.value)} className={inputClass}>
                                    {['400', '500', '600', '700', '800', '900'].map(weight => <option key={weight} value={weight}>{weight}</option>)}
                                  </select>
                                </Field>
                                <Field label="Text alignment" error={errors.template_1_category_text_align}>
                                  <select value={data.template_1_category_text_align} onChange={e => setData('template_1_category_text_align', e.target.value)} className={inputClass}>
                                    <option value="left">Left</option>
                                    <option value="center">Center</option>
                                    <option value="right">Right</option>
                                  </select>
                                </Field>
                                <Field label="Title style" error={errors.template_1_category_title_style}>
                                  <select value={data.template_1_category_title_style} onChange={e => setData('template_1_category_title_style', e.target.value)} className={inputClass}>
                                    <option value="normal">Normal</option>
                                    <option value="italic">Italic</option>
                                  </select>
                                </Field>
                                <Field label="Title text case" error={errors.template_1_category_title_transform}>
                                  <select value={data.template_1_category_title_transform} onChange={e => setData('template_1_category_title_transform', e.target.value)} className={inputClass}>
                                    <option value="none">Normal case</option>
                                    <option value="capitalize">Capitalize</option>
                                    <option value="uppercase">Uppercase</option>
                                    <option value="lowercase">Lowercase</option>
                                  </select>
                                </Field>
                                <div className="flex items-end pb-2">
                                  <label className="flex items-center gap-3">
                                    <input type="checkbox" checked={data.template_1_category_text_shadow} onChange={e => setData('template_1_category_text_shadow', e.target.checked)} className={checkboxClass} />
                                    <span className="text-sm font-medium text-gray-700">Text shadow for contrast</span>
                                  </label>
                                </div>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {data.storefront_template === 'template-2' && (themeSection === 'all' || themeSection === 'design' || themeSection === 'layout') && (
                      <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4 space-y-4">
                        {(themeSection === 'all' || themeSection === 'design') && (
                          <>
                            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h4 className="text-sm font-bold text-gray-900">Hero Slider Style</h4>
                                  <p className="text-xs text-gray-500 mt-1">Hero images and text are managed from Banners. These controls set Template-2 default presentation.</p>
                                </div>
                                {canViewBanners && (
                                  <a href="/admin/banners" className="text-xs font-semibold text-orange-600 hover:underline">Manage Banners ↗</a>
                                )}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                                <Field label="Default text position" error={errors.template_2_hero_text_position}>
                                  <select value={data.template_2_hero_text_position} onChange={e => setData('template_2_hero_text_position', e.target.value)} className={inputClass}>
                                    <option value="left">Left</option>
                                    <option value="center">Center</option>
                                    <option value="right">Right</option>
                                  </select>
                                </Field>
                                <Field label="Overlay color" error={errors.template_2_hero_overlay_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_2_hero_overlay_color} onChange={e => setData('template_2_hero_overlay_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_2_hero_overlay_color}</code>
                                  </div>
                                </Field>
                                <Field label={`Image wash / overlay (${data.template_2_hero_overlay_opacity}%)`} error={errors.template_2_hero_overlay_opacity}>
                                  <input type="range" min="0" max="80" value={data.template_2_hero_overlay_opacity} onChange={e => setData('template_2_hero_overlay_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                                <Field label="Text panel background" error={errors.template_2_hero_text_background_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_2_hero_text_background_color} onChange={e => setData('template_2_hero_text_background_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_2_hero_text_background_color}</code>
                                  </div>
                                </Field>
                                <Field label={`Text background opacity (${data.template_2_hero_text_background_opacity}%)`} error={errors.template_2_hero_text_background_opacity}>
                                  <input type="range" min="0" max="100" value={data.template_2_hero_text_background_opacity} onChange={e => setData('template_2_hero_text_background_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                              </div>
                              <p className="text-xs text-gray-500">Use 0% overlay to preserve the original image. The text panel can be increased separately for better readability.</p>
                            </div>
                            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                              <div>
                                <h4 className="text-sm font-bold text-gray-900">Category Banner Text Style</h4>
                                <p className="text-xs text-gray-500 mt-1">Control the category icon/banner tile overlay and category-name text in Template-2.</p>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <Field label="Title color" error={errors.template_2_category_title_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_2_category_title_color} onChange={e => setData('template_2_category_title_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_2_category_title_color}</code>
                                  </div>
                                </Field>
                                <Field label="Subtitle / accent color" error={errors.template_2_category_secondary_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_2_category_secondary_color} onChange={e => setData('template_2_category_secondary_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_2_category_secondary_color}</code>
                                  </div>
                                </Field>
                                <Field label="Tile overlay color" error={errors.template_2_category_overlay_color}>
                                  <div className="flex items-center gap-2">
                                    <input type="color" value={data.template_2_category_overlay_color} onChange={e => setData('template_2_category_overlay_color', e.target.value)} className="h-[42px] w-full cursor-pointer rounded-xl border border-gray-200 bg-white p-1" />
                                    <code className="text-[11px] font-mono text-gray-500 uppercase">{data.template_2_category_overlay_color}</code>
                                  </div>
                                </Field>
                                <Field label={`Tile overlay opacity (${data.template_2_category_overlay_opacity}%)`} error={errors.template_2_category_overlay_opacity}>
                                  <input type="range" min="0" max="100" value={data.template_2_category_overlay_opacity} onChange={e => setData('template_2_category_overlay_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                                <Field label={`Tile hover opacity (${data.template_2_category_hover_overlay_opacity}%)`} error={errors.template_2_category_hover_overlay_opacity}>
                                  <input type="range" min="0" max="100" value={data.template_2_category_hover_overlay_opacity} onChange={e => setData('template_2_category_hover_overlay_opacity', e.target.value)} className="mt-3 w-full accent-orange-500" />
                                </Field>
                                <Field label="Title size" error={errors.template_2_category_title_size}>
                                  <select value={data.template_2_category_title_size} onChange={e => setData('template_2_category_title_size', e.target.value)} className={inputClass}>
                                    {['12px', '13px', '14px', '15px', '16px', '18px', '20px', '22px', '24px'].map(size => <option key={size} value={size}>{size}</option>)}
                                  </select>
                                </Field>
                                <Field label="Title weight" error={errors.template_2_category_title_weight}>
                                  <select value={data.template_2_category_title_weight} onChange={e => setData('template_2_category_title_weight', e.target.value)} className={inputClass}>
                                    {['400', '500', '600', '700', '800', '900'].map(weight => <option key={weight} value={weight}>{weight}</option>)}
                                  </select>
                                </Field>
                                <Field label="Text alignment" error={errors.template_2_category_text_align}>
                                  <select value={data.template_2_category_text_align} onChange={e => setData('template_2_category_text_align', e.target.value)} className={inputClass}>
                                    <option value="left">Left</option>
                                    <option value="center">Center</option>
                                    <option value="right">Right</option>
                                  </select>
                                </Field>
                                <Field label="Title style" error={errors.template_2_category_title_style}>
                                  <select value={data.template_2_category_title_style} onChange={e => setData('template_2_category_title_style', e.target.value)} className={inputClass}>
                                    <option value="normal">Normal</option>
                                    <option value="italic">Italic</option>
                                  </select>
                                </Field>
                                <Field label="Title text case" error={errors.template_2_category_title_transform}>
                                  <select value={data.template_2_category_title_transform} onChange={e => setData('template_2_category_title_transform', e.target.value)} className={inputClass}>
                                    <option value="none">Normal case</option>
                                    <option value="capitalize">Capitalize</option>
                                    <option value="uppercase">Uppercase</option>
                                    <option value="lowercase">Lowercase</option>
                                  </select>
                                </Field>
                                <div className="flex items-end pb-2">
                                  <label className="flex items-center gap-3">
                                    <input type="checkbox" checked={data.template_2_category_text_shadow} onChange={e => setData('template_2_category_text_shadow', e.target.checked)} className={checkboxClass} />
                                    <span className="text-sm font-medium text-gray-700">Text shadow for contrast</span>
                                  </label>
                                </div>
                              </div>
                            </div>
                          </>
                        )}

                        {(themeSection === 'all' || themeSection === 'layout') && (
                          <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                            <div>
                              <h4 className="text-sm font-bold text-gray-900">Template-2 Product Listing Layout</h4>
                              <p className="text-xs text-gray-500 mt-1">Control Template-2 product grid density and shop pagination. Homepage category sections are managed globally from Homepage Config.</p>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <Field label="Products Per Row" error={errors.template_2_product_per_row}>
                                <input type="number" min="2" max="6" value={data.template_2_product_per_row} onChange={e => setData('template_2_product_per_row', e.target.value)} className={inputClass} />
                              </Field>
                              <Field label="Products Per Page" error={errors.template_2_products_per_page}>
                                <input type="number" min="1" max="48" value={data.template_2_products_per_page} onChange={e => setData('template_2_products_per_page', e.target.value)} className={inputClass} />
                              </Field>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {data.storefront_template === 'template-2' && (themeSection === 'all' || themeSection === 'footer') && (
                      <TemplateTwoFooterEditor
                        value={data.template_2_footer_config}
                        onChange={next => setData('template_2_footer_config', next)}
                        errors={errors}
                        enabledPayments={{ cod: data.pay_cod_enabled, bkash: data.pay_bkash_enabled, nagad: data.pay_nagad_enabled, rocket: data.pay_rocket_enabled }}
                        canViewFeatures={canViewFeatures}
                        canViewOrdering={canViewOrdering}
                      />
                    )}

                    {(themeSection === 'all' || themeSection === 'layout') && (
                      <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                        <div>
                          <h4 className="text-sm font-bold text-gray-900">Catalog Availability, Filter &amp; Auto-Load Controls</h4>
                          <p className="text-xs text-gray-500 mt-1">Configure default visibility for zero-stock products, live facet counts, and scroll auto-loading across Template 1 &amp; Template 2 category and shop pages.</p>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
                          <label className="flex items-start gap-3 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={!!data.shop_show_availability_counts}
                              onChange={e => setData('shop_show_availability_counts', e.target.checked)}
                              className={`${checkboxClass} mt-0.5`}
                            />
                            <span>
                              <span className="block text-sm font-semibold text-gray-800">Show filter facet counts</span>
                              <span className="block text-xs text-gray-500 mt-0.5">Display live product counts next to Availability, Deals, Brands, and Rating options.</span>
                            </span>
                          </label>
                          <label className="flex items-start gap-3 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={!!data.shop_hide_out_of_stock}
                              onChange={e => setData('shop_hide_out_of_stock', e.target.checked)}
                              className={`${checkboxClass} mt-0.5`}
                            />
                            <span>
                              <span className="block text-sm font-semibold text-gray-800">Hide Out-of-Stock items by default</span>
                              <span className="block text-xs text-gray-500 mt-0.5">Hide non-orderable zero-stock items from /shop unless “Out of Stock” filter is explicitly checked.</span>
                            </span>
                          </label>
                          <label className="flex items-start gap-3 cursor-pointer min-w-0 sm:col-span-2 xl:col-span-1">
                            <input
                              type="checkbox"
                              checked={!!data.shop_page_auto_load_enabled}
                              onChange={e => setData('shop_page_auto_load_enabled', e.target.checked)}
                              className={`${checkboxClass} mt-0.5`}
                            />
                            <span>
                              <span className="block text-sm font-semibold text-gray-800">Auto-load more on scroll</span>
                              <span className="block text-xs text-gray-500 mt-0.5">Automatically expand Category &amp; Shop pages near LOAD MORE (Home sections stay manual).</span>
                            </span>
                          </label>
                        </div>

                        <div className="pt-4 border-t border-gray-100 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h5 className="text-xs font-bold uppercase tracking-wider text-gray-700">Broken Link (404) &amp; Smart Home Redirect</h5>
                              <p className="text-xs text-gray-500 mt-0.5">Show a helpful recovery page with similar products and automatically redirect visitors back to Home on missing product or category URLs.</p>
                            </div>
                            {canViewErrorRedirects && (
                              <a href="/admin/settings/error-redirects" className="text-xs font-semibold text-orange-600 hover:underline shrink-0">
                                Manage All Error Pages &amp; Redirects ↗
                              </a>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                            <label className="flex items-start gap-3 cursor-pointer min-w-0 sm:pt-5">
                              <input
                                type="checkbox"
                                checked={!!data.not_found_auto_redirect_enabled}
                                onChange={e => setData('not_found_auto_redirect_enabled', e.target.checked)}
                                className={`${checkboxClass} mt-0.5`}
                              />
                              <span>
                                <span className="block text-sm font-semibold text-gray-800">Smart redirect 404 to Home Page</span>
                                <span className="block text-xs text-gray-500 mt-0.5">Automatically navigate broken links to Home after the countdown (pauses if visitor interacts).</span>
                              </span>
                            </label>
                            <Field label="Redirect delay (seconds)" error={errors.not_found_redirect_seconds} hint="0–30 sec (default 6)">
                              <input
                                type="number"
                                min="0"
                                max="30"
                                aria-label="404 redirect delay seconds"
                                disabled={!data.not_found_auto_redirect_enabled}
                                value={data.not_found_redirect_seconds}
                                onChange={e => setData('not_found_redirect_seconds', e.target.value)}
                                className={`${inputClass} disabled:bg-gray-50 disabled:text-gray-400`}
                              />
                            </Field>
                          </div>
                        </div>
                      </div>
                    )}

                    {(themeSection === 'all' || themeSection === 'layout') && (
                      <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-bold text-gray-900">Product Gallery, Video &amp; Zoom Controls</h4>
                            <p className="text-xs text-gray-500 mt-1">Control product video placement/autoplay, desktop hover magnification, and the fullscreen click/tap gallery lightbox across Template 1 &amp; Template 2 product pages.</p>
                          </div>
                          {canViewProductCta && (
                            <a href="/admin/product-button" className="text-xs font-semibold text-orange-600 hover:underline">Manage Product Page CTA Buttons ↗</a>
                          )}
                          {canConfigureVariants && (
                            <a href="/admin/variant-configuration" className="text-xs font-semibold text-orange-600 hover:underline">Manage Color &amp; Size Variant Presets ↗</a>
                          )}
                        </div>
                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
                          <label className="flex items-start gap-3 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={!!data.product_page_hover_zoom_enabled}
                              onChange={e => setData('product_page_hover_zoom_enabled', e.target.checked)}
                              className={`${checkboxClass} mt-0.5`}
                            />
                            <span>
                              <span className="block text-sm font-semibold text-gray-800">Enable desktop hover zoom</span>
                              <span className="block text-xs text-gray-500 mt-0.5">Track pointer position over product images on mouse devices and load up to 1280px detail lazily.</span>
                            </span>
                          </label>
                          <label className="flex items-start gap-3 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={!!data.product_page_lightbox_enabled}
                              onChange={e => setData('product_page_lightbox_enabled', e.target.checked)}
                              className={`${checkboxClass} mt-0.5`}
                            />
                            <span>
                              <span className="block text-sm font-semibold text-gray-800">Enable fullscreen zoom lightbox</span>
                              <span className="block text-xs text-gray-500 mt-0.5">Open an accessible click/tap image modal with arrow navigation, swipe/touch zoom, and 1280px preview.</span>
                            </span>
                          </label>
                          <Field label="Hover magnification scale" error={errors.product_page_zoom_scale}>
                            <select
                              value={data.product_page_zoom_scale}
                              onChange={e => setData('product_page_zoom_scale', e.target.value)}
                              className={inputClass}
                              disabled={!data.product_page_hover_zoom_enabled}
                            >
                              <option value="2">2.0× — Subtle detail</option>
                              <option value="2.5">2.5× — Balanced (Recommended)</option>
                              <option value="3">3.0× — Maximum fabric close-up</option>
                            </select>
                          </Field>
                        </div>

                        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start pt-4 border-t border-gray-100">
                          <Field label="Video thumbnail position" error={errors.product_page_video_position}>
                            <select
                              aria-label="Video thumbnail position"
                              value={data.product_page_video_position}
                              onChange={e => setData('product_page_video_position', e.target.value)}
                              className={inputClass}
                            >
                              <option value="after_primary">After primary photo (Slot #2 — Recommended)</option>
                              <option value="end">End of gallery thumbnails</option>
                            </select>
                          </Field>
                          <label className="flex items-start gap-3 cursor-pointer xl:pt-6 min-w-0">
                            <input
                              type="checkbox"
                              checked={!!data.product_page_video_autoplay}
                              onChange={e => setData('product_page_video_autoplay', e.target.checked)}
                              className={`${checkboxClass} mt-0.5`}
                            />
                            <span>
                              <span className="block text-sm font-semibold text-gray-800">Autoplay video on click</span>
                              <span className="block text-xs text-gray-500 mt-0.5">Start playing YouTube or uploaded MP4/WebM immediately when clicking a video thumbnail or badge.</span>
                            </span>
                          </label>
                          <label className="flex items-start gap-3 cursor-pointer xl:pt-6 min-w-0">
                            <input
                              type="checkbox"
                              checked={!!data.product_page_video_badge_enabled}
                              onChange={e => setData('product_page_video_badge_enabled', e.target.checked)}
                              className={`${checkboxClass} mt-0.5`}
                            />
                            <span>
                              <span className="block text-sm font-semibold text-gray-800">Show Watch Video badge</span>
                              <span className="block text-xs text-gray-500 mt-0.5">Show a top-right Watch Video button over product photos when a video is attached.</span>
                            </span>
                          </label>
                        </div>
                      </div>
                    )}

                    {(themeSection === 'all' || themeSection === 'typography') && (
                      <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="font-bold text-gray-900">Typography controls</h3>
                            <p className="text-sm text-gray-500 mt-1">Choose text appearance independently for each storefront template and section.</p>
                          </div>
                          <span className="rounded-full bg-white border border-gray-200 px-3 py-1 text-xs font-semibold text-gray-500">Saved with Template settings</span>
                        </div>

                        {(() => {
                          const template = data.storefront_template;
                          const key = `theme_typography_${template.replace('-', '_')}`;
                          return (
                            <div className="rounded-xl border border-gray-200 bg-gray-100/70 p-3 sm:p-4">
                              <div className="flex items-center justify-between gap-3 mb-3">
                                <h4 className="text-sm font-bold text-gray-900">{template.replace('template-', 'Template ')} typography</h4>
                                <span className="text-xs text-green-600 font-semibold">Active template</span>
                              </div>
                              <TypographyEditor
                                template={template}
                                value={data[key]}
                                onChange={next => setData(key, next)}
                                onReset={() => setData(key, readTypography({}, template, resolvedTypographyDefaults))}
                              />
                              {errors[key] && <p className="text-red-500 text-xs mt-2">{errors[key]}</p>}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </fieldset>

                  {templateCoverage.length > 0 && (themeSection === 'all' || themeSection === 'coverage') && (
                    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 space-y-3">
                      <div>
                        <h4 className="text-sm font-bold text-gray-900">Template Coverage</h4>
                        <p className="text-xs text-gray-500 mt-0.5">Reference matrix showing how each page renders under Template 1 vs Template 2.</p>
                      </div>
                      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
                        <table className="min-w-full text-xs">
                          <thead className="bg-gray-50 text-gray-500 uppercase tracking-wide text-[11px]">
                            <tr>
                              <th className="text-left px-3 py-2 font-semibold">Surface</th>
                              <th className="text-left px-3 py-2 font-semibold">Coverage</th>
                              <th className="text-left px-3 py-2 font-semibold">Notes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100 text-gray-700">
                            {templateCoverage.map(row => (
                              <tr key={row.surface}>
                                <td className="px-3 py-2 font-semibold text-gray-900">{row.surface}</td>
                                <td className="px-3 py-2">
                                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${row.level === 'Full' ? 'bg-green-50 text-green-700' : row.level === 'Partial' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-700'}`}>
                                    {row.level}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-gray-600">{row.notes}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={!canEdit || processing}
                  className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl"
                >
                  Save Template &amp; Typography
                </button>
              </form>
            )}

            {activeTab === 'payments' && (
              <form onSubmit={e => submitSection(e, 'payments')} className="space-y-5">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Payment Gateways</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <div>
                      <label className="flex items-center gap-3 mb-2"><input type="checkbox" checked={data.pay_bkash_enabled} onChange={e => setData('pay_bkash_enabled', e.target.checked)} className={checkboxClass} /> <span className="font-medium text-pink-600">bKash</span></label>
                      <Field error={errors.bkash_number}><input value={data.bkash_number} onChange={e => setData('bkash_number', e.target.value)} className={inputClass} placeholder="bKash Number" /></Field>
                    </div>
                    <div>
                      <label className="flex items-center gap-3 mb-2"><input type="checkbox" checked={data.pay_nagad_enabled} onChange={e => setData('pay_nagad_enabled', e.target.checked)} className={checkboxClass} /> <span className="font-medium text-orange-500">Nagad</span></label>
                      <Field error={errors.nagad_number}><input value={data.nagad_number} onChange={e => setData('nagad_number', e.target.value)} className={inputClass} placeholder="Nagad Number" /></Field>
                    </div>
                    <div>
                      <label className="flex items-center gap-3 mb-2"><input type="checkbox" checked={data.pay_rocket_enabled} onChange={e => setData('pay_rocket_enabled', e.target.checked)} className={checkboxClass} /> <span className="font-medium text-purple-600">Rocket</span></label>
                      <Field error={errors.rocket_number}><input value={data.rocket_number} onChange={e => setData('rocket_number', e.target.value)} className={inputClass} placeholder="Rocket Number" /></Field>
                    </div>
                    <div>
                      <label className="flex items-center gap-3 mb-2"><input type="checkbox" checked={data.pay_cod_enabled} onChange={e => setData('pay_cod_enabled', e.target.checked)} className={checkboxClass} /> <span className="font-medium text-gray-800">Cash on Delivery</span></label>
                    </div>
                  </div>
                  <div className="pt-4 border-t border-gray-50">
                    <label className="flex items-center gap-3">
                      <input type="checkbox" checked={data.show_cards_in_footer} onChange={e => setData('show_cards_in_footer', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-medium">Show Payment Icons in Footer</span>
                    </label>
                  </div>

                  {/* COD Delivery Upfront Toggle */}
                  <div className="pt-4 border-t border-gray-50 space-y-2">
                    <h4 className="font-semibold text-gray-800 text-sm">Cash on Delivery — Thank You Page</h4>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.cod_delivery_upfront}
                        onChange={e => setData('cod_delivery_upfront', e.target.checked)}
                        className={checkboxClass}
                      />
                      <div>
                        <span className="font-medium text-gray-800 text-sm block">"Pay now (delivery)" ব্রেকডাউন দেখাও</span>
                        <span className="text-xs text-gray-500 leading-snug">
                          চালু থাকলে: Thank You পেজে ডেলিভারি চার্জ আলাদাভাবে <b>Pay now</b> এবং বাকি টাকা <b>Pay after delivery</b> হিসেবে দেখাবে।<br />
                          বন্ধ থাকলে: শুধু Order Total দেখাবে, আলাদা ব্রেকডাউন থাকবে না।
                        </span>
                      </div>
                    </label>
                  </div>
                </div>
                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl">Save Payment Settings</button>
              </form>
            )}

            {activeTab === 'shipping' && (
              <form onSubmit={e => submitSection(e, 'shipping')} className="space-y-5">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Shipping & Currency</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <Field label="Shipping Fee (Inside Dhaka)" error={errors.shipping_inside_dhaka}><input type="number" min="0" step="0.01" value={data.shipping_inside_dhaka} onChange={e => setData('shipping_inside_dhaka', e.target.value)} className={inputClass} required /></Field>
                    <Field label="Inside Label" error={errors.shipping_inside_label}><input value={data.shipping_inside_label} onChange={e => setData('shipping_inside_label', e.target.value)} className={inputClass} /></Field>
                    <Field label="Shipping Fee (Outside Dhaka)" error={errors.shipping_outside_dhaka}><input type="number" min="0" step="0.01" value={data.shipping_outside_dhaka} onChange={e => setData('shipping_outside_dhaka', e.target.value)} className={inputClass} required /></Field>
                    <Field label="Outside Label" error={errors.shipping_outside_label}><input value={data.shipping_outside_label} onChange={e => setData('shipping_outside_label', e.target.value)} className={inputClass} /></Field>
                    <Field label="Free Delivery Min Subtotal (0 = disabled)" error={errors.free_shipping_min_amount}><input type="number" min="0" step="1" value={data.free_shipping_min_amount} onChange={e => setData('free_shipping_min_amount', e.target.value)} className={inputClass} /></Field>
                    <Field label="Store Pickup Label (৳0)" error={errors.shipping_pickup_label}><input value={data.shipping_pickup_label} onChange={e => setData('shipping_pickup_label', e.target.value)} className={inputClass} placeholder="Store Pickup" /></Field>
                    <Field label="Tax Percent (%)" error={errors.tax_percent}><input type="number" min="0" max="100" step="0.01" value={data.tax_percent} onChange={e => setData('tax_percent', e.target.value)} className={inputClass} required /></Field>
                  </div>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(data.shipping_pickup_enabled)}
                      onChange={e => setData('shipping_pickup_enabled', e.target.checked)}
                      className={checkboxClass}
                    />
                    <span className="text-sm font-semibold text-gray-800">
                      Enable Store Pickup option at checkout (৳0 shipping fee)
                    </span>
                  </label>
                  <Field label="Shipping Charge Introduction" error={errors.shipping_charge_intro}>
                    <textarea value={data.shipping_charge_intro} onChange={e => setData('shipping_charge_intro', e.target.value)} rows={4} maxLength={2000} className={inputClass} placeholder="Explain how delivery charges are calculated..." />
                    <p className="mt-1.5 text-xs text-gray-500">Shown above the configured delivery charges on the public Shipping page. Up to 2,000 characters.</p>
                  </Field>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
                    <Field label="Currency Symbol" error={errors.currency_symbol}><input type="text" value={data.currency_symbol} onChange={e => setData('currency_symbol', e.target.value)} className={inputClass} placeholder="e.g. ৳" /></Field>
                    <Field label="Currency Code" error={errors.currency_code}><input type="text" value={data.currency_code} onChange={e => setData('currency_code', e.target.value)} className={inputClass} placeholder="e.g. BDT" /></Field>
                  </div>
                  <div className="grid grid-cols-1 gap-4 mt-6 pt-6 border-t border-gray-100">
                    <div>
                      <h3 className="font-bold text-gray-900">Checkout &amp; Popup Delivery Note (ডেলিভারি নোট অপশন)</h3>
                      <p className="text-xs text-gray-400 mt-0.5">Allow customers to provide special delivery notes or instructions during checkout and COD quick order popup.</p>
                    </div>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input 
                        type="checkbox" 
                        checked={data.checkout_delivery_note_enabled} 
                        onChange={e => setData('checkout_delivery_note_enabled', e.target.checked)} 
                        className={checkboxClass} 
                      />
                      <span className="text-sm font-semibold text-gray-800">
                        Enable Delivery Note field on Checkout &amp; Quick Order Popup (চেকআউট পেজ এবং পপআপে ডেলিভারি নোট চালু রাখুন)
                      </span>
                    </label>
                    {data.checkout_delivery_note_enabled && (
                      <Field label="Delivery Note Field Label (ফিল্ড লেবেল)" error={errors.checkout_delivery_note_label}>
                        <input 
                          value={data.checkout_delivery_note_label} 
                          onChange={e => setData('checkout_delivery_note_label', e.target.value)} 
                          className={inputClass} 
                          placeholder="ডেলিভারি সংক্রান্ত বিশেষ নোট (ঐচ্ছিক)" 
                        />
                      </Field>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-6 mt-6 pt-6 border-t border-gray-100">
                    <h3 className="font-bold text-gray-900">Security & Fraud Prevention</h3>
                    <Field label="Order Cooldown (Minutes)" error={errors.fraud_order_time_limit_minutes} help="Time before the same IP can place another order. (Set to 0 to disable)">
                        <input type="number" min="0" max="1440" value={data.fraud_order_time_limit_minutes} onChange={e => setData('fraud_order_time_limit_minutes', e.target.value)} className={inputClass} />
                    </Field>
                  </div>
                </div>
                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl">Save Shipping Settings</button>
              </form>
            )}

            {activeTab === 'mail' && (
              <form onSubmit={e => submitSection(e, 'mail')} className="space-y-5">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Mail Configuration</h3>
                  <label className="flex items-center gap-3"><input type="checkbox" checked={data.otp_enabled} onChange={e => setData('otp_enabled', e.target.checked)} className={checkboxClass} /> <span className="text-sm font-medium">Enable OTP Login/Verification</span></label>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Mailer" error={errors.mail_mailer}>
                      <select value={data.mail_mailer} onChange={e => setData('mail_mailer', e.target.value)} className={inputClass}>
                        <option value="log">Log (Testing)</option>
                        <option value="smtp">SMTP (Production)</option>
                      </select>
                    </Field>
                    <Field label="Encryption" error={errors.mail_encryption}>
                      <select value={data.mail_encryption} onChange={e => setData('mail_encryption', e.target.value)} className={inputClass}>
                        <option value="none">None</option>
                        <option value="tls">TLS</option>
                        <option value="ssl">SSL</option>
                      </select>
                    </Field>
                    <Field label="Host" error={errors.mail_host}><input value={data.mail_host} onChange={e => setData('mail_host', e.target.value)} className={inputClass} /></Field>
                    <Field label="Port" error={errors.mail_port}><input value={data.mail_port} onChange={e => setData('mail_port', e.target.value)} className={inputClass} /></Field>
                    <Field label="Username" error={errors.mail_username}><input value={data.mail_username} onChange={e => setData('mail_username', e.target.value)} className={inputClass} /></Field>
                    <Field label={settings.mail_password_saved ? 'Password (Saved)' : 'Password'} error={errors.mail_password}><input type="password" value={data.mail_password} onChange={e => setData('mail_password', e.target.value)} className={inputClass} placeholder={settings.mail_password_saved ? 'Saved — leave blank to keep unchanged' : 'Leave blank to keep unchanged'} /></Field>
                    <Field label="From Address" error={errors.mail_from_address}><input value={data.mail_from_address} onChange={e => setData('mail_from_address', e.target.value)} className={inputClass} /></Field>
                    <Field label="From Name" error={errors.mail_from_name}><input value={data.mail_from_name} onChange={e => setData('mail_from_name', e.target.value)} className={inputClass} /></Field>
                  </div>

                  <div className="pt-4 border-t border-gray-50 flex flex-wrap gap-2">
                    <input type="email" value={testEmail} onChange={e => setTestEmail(e.target.value)} placeholder="Email to test..." className={`${inputClass} max-w-xs`} disabled={!canExecuteMail} />
                    <button type="button" onClick={handleTestMail} disabled={!canExecuteMail || !testEmail} className="px-4 py-2 bg-gray-100 hover:bg-gray-200 disabled:opacity-50 text-gray-700 text-sm font-medium rounded-xl">Send Test Mail</button>
                  </div>
                </div>
                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl">Save Mail Settings</button>
              </form>
            )}

            {activeTab === 'seo' && (
              <form onSubmit={e => submitSection(e, 'seo')} className="space-y-5">
                {canViewSeoCompletion && (
                  <div className="rounded-2xl border border-orange-100 bg-orange-50 p-5"><h3 className="font-semibold text-gray-900">Category and product SEO</h3><p className="mt-1 text-sm text-gray-600">Preview and fill missing SEO fields across the catalog while keeping existing text.</p><a href="/admin/settings/seo-completion" className="mt-3 inline-flex rounded-xl bg-white px-4 py-2 text-sm font-semibold text-orange-700 shadow-sm">Open catalog SEO</a></div>
                )}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Default SEO Setup</h3>
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-emerald-950">
                    <h4 className="font-bold">SEO setup helper</h4>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-emerald-900">
                      <li>These values are the fallback for storefront pages. Product and category SEO fields override them when filled.</li>
                      <li>Use a unique, clear title (about 50–60 characters) and a helpful description (about 120–160 characters).</li>
                      <li>Keyword tags are optional for modern search engines, but can be kept for internal consistency.</li>
                      <li>Your crawl files are generated automatically: <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="font-semibold underline">View sitemap.xml</a> and <a href="/robots.txt" target="_blank" rel="noreferrer" className="font-semibold underline">View robots.txt</a>. Submit the sitemap URL to Google Search Console after the site is public.</li>
                    </ul>
                  </div>
                  <Field label="Default Meta Title" error={errors.default_meta_title}>
                    <input value={data.default_meta_title} onChange={e => setData('default_meta_title', e.target.value)} className={inputClass} />
                    <p className="mt-1.5 text-xs text-gray-500">{data.default_meta_title.length}/60 characters recommended.</p>
                  </Field>
                  <Field label="Default Meta Description" error={errors.default_meta_description}>
                    <textarea value={data.default_meta_description} onChange={e => setData('default_meta_description', e.target.value)} rows={3} className={inputClass} />
                    <p className="mt-1.5 text-xs text-gray-500">{data.default_meta_description.length}/160 characters recommended.</p>
                  </Field>
                  <Field label="Default Meta Keywords" error={errors.default_meta_keywords}>
                    <textarea value={data.default_meta_keywords} onChange={e => setData('default_meta_keywords', e.target.value)} rows={2} className={inputClass} placeholder="store, shop, etc..." />
                    <p className="mt-1.5 text-xs text-gray-500">Optional. Use comma-separated terms; do not repeat the same phrase.</p>
                  </Field>
                  <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4 space-y-4">
                    <label className="flex cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={data.seo_keyword_consistency_enabled} onChange={e => setData('seo_keyword_consistency_enabled', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-semibold text-gray-800">Use target keywords consistently in SEO tags</span>
                    </label>
                    <Field label="Target Keywords / Phrases" error={errors.seo_target_keywords}>
                      <textarea value={data.seo_target_keywords} onChange={e => setData('seo_target_keywords', e.target.value)} rows={3} className={inputClass} placeholder="lifestyle, womens fashion, kids zone, gadgets electronics, mens fashion" />
                      <p className="mt-1.5 text-xs text-gray-500">Comma-separated phrases are added to the default title, meta description, meta keywords, and fallback H1 when they are missing.</p>
                    </Field>
                  </div>
                  <div className="rounded-2xl border border-orange-100 bg-orange-50/40 p-4 space-y-4">
                    <label className="flex cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={data.seo_fallback_h1_enabled} onChange={e => setData('seo_fallback_h1_enabled', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-semibold text-gray-800">Add fallback heading for visitors without JavaScript</span>
                    </label>
                    <Field label="Fallback H1 Heading" error={errors.seo_h1_heading}>
                      <input value={data.seo_h1_heading} onChange={e => setData('seo_h1_heading', e.target.value)} className={inputClass} placeholder="Leave blank to use the meta title or site name" />
                      <p className="mt-1.5 text-xs text-gray-500">This fixes H1 checks for crawlers that read the initial HTML before the storefront JavaScript renders.</p>
                    </Field>
                  </div>
                  <div className="rounded-2xl border border-purple-100 bg-purple-50/50 p-4 space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <label className="flex cursor-pointer items-center gap-3">
                        <input type="checkbox" checked={data.seo_llms_txt_enabled} onChange={e => setData('seo_llms_txt_enabled', e.target.checked)} className={checkboxClass} />
                        <span className="text-sm font-semibold text-gray-800">Enable llms.txt for AI crawlers</span>
                      </label>
                      <a href="/llms.txt" target="_blank" rel="noreferrer" className="text-xs font-semibold text-purple-700 hover:underline">View llms.txt</a>
                    </div>
                    <Field label="llms.txt Notes" error={errors.seo_llms_txt_notes}>
                      <textarea value={data.seo_llms_txt_notes} onChange={e => setData('seo_llms_txt_notes', e.target.value)} rows={3} className={inputClass} placeholder="Short guidance for AI search crawlers about your store, products, or policies." />
                      <p className="mt-1.5 text-xs text-gray-500">Shown in /llms.txt along with canonical links, sitemap, categories, and featured products.</p>
                    </Field>
                  </div>
                  <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4 space-y-4">
                    <label className="flex cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={data.seo_https_redirect_enabled} onChange={e => setData('seo_https_redirect_enabled', e.target.checked)} className={checkboxClass} />
                      <span className="text-sm font-semibold text-gray-800">Redirect HTTP traffic to HTTPS</span>
                    </label>
                    <Field label="Preferred Domain Version" error={errors.seo_canonical_host}>
                      <select value={data.seo_canonical_host} onChange={e => setData('seo_canonical_host', e.target.value)} className={inputClass}>
                        <option value="non_www">Use non-www domain</option>
                        <option value="www">Use www domain</option>
                        <option value="none">Do not redirect www/non-www</option>
                      </select>
                      <p className="mt-1.5 text-xs text-gray-500">Choose one canonical domain so search engines do not index duplicate www and non-www URLs.</p>
                    </Field>
                  </div>
                </div>
                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl">Save SEO Settings</button>
              </form>
            )}

            {activeTab === 'tracking' && (
              <form onSubmit={e => submitSection(e, 'tracking')} className="space-y-5">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50">Marketing & Analytics</h3>
                  <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950">
                    <h4 className="font-bold">Setup helper</h4>
                    <p className="mt-1 text-xs leading-5 text-blue-800">Paste only the ID, not the complete script. Save, open your storefront in a new tab, then verify that the tag fires with the provider’s browser helper.</p>
                    <div className="mt-4 grid gap-3 lg:grid-cols-4">
                      <div className="rounded-lg bg-white/80 p-3">
                        <p className="font-semibold">1. Google Tag Manager</p>
                        <p className="mt-1 text-xs leading-5 text-blue-800">In Tag Manager, open your Web container and copy its container ID, for example <code>GTM-ABC1234</code>. Publish the container after configuring tags.</p>
                      </div>
                      <div className="rounded-lg bg-white/80 p-3">
                        <p className="font-semibold">2. Google Analytics 4</p>
                        <p className="mt-1 text-xs leading-5 text-blue-800">In GA4, copy the Web data stream Measurement ID, for example <code>G-ABC123456</code>. Leave this empty when your GA4 tag is already configured in GTM to prevent duplicate page views.</p>
                      </div>
                      <div className="rounded-lg bg-white/80 p-3">
                        <p className="font-semibold">3. Meta Pixel</p>
                        <p className="mt-1 text-xs leading-5 text-blue-800">In Meta Events Manager, copy the numeric Pixel ID only. With permission required, the Pixel starts after a visitor allows marketing tracking. Use Meta Pixel Helper to confirm the <code>PageView</code> event.</p>
                      </div>
                      <div className="rounded-lg bg-white/80 p-3">
                        <p className="font-semibold">4. Hotjar</p>
                        <p className="mt-1 text-xs leading-5 text-blue-800">Enter the numeric site ID. Hotjar is deferred until the first interaction or an explicit consent call.</p>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <Field label="Google Tag Manager (GTM) ID" error={errors.tracking_gtm_id}>
                      <input value={data.tracking_gtm_id} onChange={e => setData('tracking_gtm_id', e.target.value)} className={inputClass} placeholder="GTM-XXXXXXX" />
                      <p className="mt-1.5 text-xs text-gray-500">Optional. This application automatically adds the GTM base tag to storefront pages.</p>
                    </Field>
                    <Field label="Google Analytics (GA4) ID" error={errors.tracking_ga4_id}>
                      <input value={data.tracking_ga4_id} onChange={e => setData('tracking_ga4_id', e.target.value)} className={inputClass} placeholder="G-XXXXXXX" />
                      <p className="mt-1.5 text-xs text-gray-500">Use the measurement ID for this store's web stream.</p>
                    </Field>
                    <Field label="GA4 event delivery" error={errors.tracking_ga4_mode}>
                      <select value={data.tracking_ga4_mode} onChange={e => setData('tracking_ga4_mode', e.target.value)} className={inputClass}>
                        <option value="direct">Direct GA4 (application sends events)</option>
                        <option value="gtm">Google Tag Manager (configured GA4 tags required)</option>
                      </select>
                      <p className="mt-1.5 text-xs text-gray-500">Choose one sender to prevent duplicate events. GTM mode needs a published Google tag and ecommerce event tag in your container.</p>
                    </Field>
                    <Field label="GTM / GA4 script load timing" error={errors.tracking_load_mode}>
                      <select value={data.tracking_load_mode} onChange={e => setData('tracking_load_mode', e.target.value)} className={inputClass}>
                        <option value="idle">Idle after page load (Recommended — faster FCP/LCP)</option>
                        <option value="interaction">On first visitor interaction (Fastest mobile boot)</option>
                        <option value="immediate">Immediate in document head (Legacy)</option>
                      </select>
                      <p className="mt-1.5 text-xs text-gray-500">DataLayer events still queue immediately in memory; this controls when external GTM/GA4 scripts download.</p>
                    </Field>
                    <Field label="Meta Pixel ID" error={errors.tracking_meta_pixel_id}>
                      <input value={data.tracking_meta_pixel_id} onChange={e => setData('tracking_meta_pixel_id', e.target.value)} className={inputClass} placeholder="Numeric ID" />
                      <p className="mt-1.5 text-xs text-gray-500">Use numbers only; do not paste Meta’s full Pixel code.</p>
                    </Field>
                    <label className="flex items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4">
                      <input type="checkbox" checked={data.tracking_meta_pixel_consent_required} onChange={e => setData('tracking_meta_pixel_consent_required', e.target.checked)} className="mt-1 h-4 w-4 rounded border-gray-300 text-orange-600 focus:ring-orange-500" />
                      <span>
                        <span className="block text-sm font-semibold text-gray-900">Require visitor permission before loading the Meta Pixel</span>
                        <span className="mt-1 block text-xs leading-5 text-gray-500">Visitors can allow or reject marketing tracking; their choice lasts 6 months. Uncheck to load this Pixel immediately. Pixel tags inside Google Tag Manager must be gated there separately.</span>
                      </span>
                    </label>
                    <section className="space-y-4 rounded-xl border border-orange-100 bg-orange-50/50 p-4">
                      <div>
                        <h4 className="font-semibold text-gray-900">Meta Conversions API (server events)</h4>
                        <p className="mt-1 text-xs leading-5 text-gray-600">Sends the same Purchase event from the server after a customer allows marketing tracking. Browser Pixel and server event use the same order event ID so Meta can deduplicate them. Email, phone, and account ID are normalized and SHA-256 hashed; the access token is encrypted at rest and never sent to the browser.</p>
                      </div>
                      <label className="flex items-start gap-3 rounded-lg border border-gray-200 bg-white p-3">
                        <input type="checkbox" checked={data.tracking_meta_capi_enabled} onChange={e => setData('tracking_meta_capi_enabled', e.target.checked)} className="mt-1 h-4 w-4 rounded border-gray-300 text-orange-600 focus:ring-orange-500" />
                        <span>
                          <span className="block text-sm font-semibold text-gray-900">Enable Meta Conversions API</span>
                          <span className="mt-1 block text-xs leading-5 text-gray-500">Requires the Pixel ID and a server access token from Events Manager. Keep the Pixel consent setting enabled so server events follow the visitor’s saved choice.</span>
                        </span>
                      </label>
                      <Field label="Conversions API access token" error={errors.tracking_meta_capi_access_token}>
                        <input type="password" autoComplete="new-password" value={data.tracking_meta_capi_access_token} onChange={e => setData('tracking_meta_capi_access_token', e.target.value)} className={inputClass} placeholder={settings.tracking_meta_capi_token_saved ? 'Saved securely — leave blank to keep it' : 'Paste the access token from Events Manager'} />
                        <p className="mt-1.5 text-xs text-gray-500">{settings.tracking_meta_capi_token_saved ? 'A token is saved and hidden. Enter a new token to replace it.' : 'The token is sent only to your server and encrypted before storage.'}</p>
                      </Field>
                      {settings.tracking_meta_capi_token_saved && (
                        <label className="flex items-center gap-2 text-xs text-gray-600">
                          <input type="checkbox" checked={data.tracking_meta_capi_clear_token} onChange={e => setData('tracking_meta_capi_clear_token', e.target.checked)} className={checkboxClass} />
                          Remove the saved Conversions API token
                        </label>
                      )}
                    </section>
                    <Field label="Hotjar site ID" error={errors.tracking_hotjar_id}>
                      <input value={data.tracking_hotjar_id} onChange={e => setData('tracking_hotjar_id', e.target.value)} className={inputClass} placeholder="Numeric ID" />
                      <p className="mt-1.5 text-xs text-gray-500">Deferred until first interaction or explicit consent; enter numbers only.</p>
                    </Field>
                  </div>
                </div>
                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl">Save Tracking Settings</button>
              </form>
            )}

            {activeTab === 'legal' && (
              <form onSubmit={e => submitSection(e, 'legal')} className="space-y-5">
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-50">
                    <div>
                      <h3 className="font-bold text-gray-900">Legal Pages</h3>
                      <p className="mt-1 text-xs text-gray-400">Preview HTML and CSS before saving. The preview uses your current, unsaved editor content.</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2" role="tablist" aria-label="Legal page editors">
                    {legalPageEditors.map(page => (
                      <button key={page.id} type="button" role="tab" aria-selected={selectedLegalPage.id === page.id} onClick={() => setActiveLegalEditor(page.id)} className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${selectedLegalPage.id === page.id ? 'bg-orange-500 text-white shadow-sm' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                        {page.tab}
                      </button>
                    ))}
                  </div>
                  <section className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 sm:p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h4 className="font-bold text-gray-900">{selectedLegalPage.title}</h4>
                        <p className="mt-1 text-xs text-gray-500">HTML and CSS editor. Other legal pages remain unchanged while you edit this page.</p>
                      </div>
                      <a href={selectedLegalPage.path} target="_blank" rel="noreferrer" className="text-xs font-semibold text-orange-600 hover:underline">View saved page ↗</a>
                    </div>
                    {selectedLegalPage.isShipping && (
                      <label className="mb-4 flex cursor-pointer items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
                        <input type="checkbox" checked={data.shipping_page_enabled} onChange={e => setData('shipping_page_enabled', e.target.checked)} className={checkboxClass} />
                        <span className="text-sm font-semibold text-gray-800">Enable Shipping page and footer link</span>
                      </label>
                    )}
                    <Field label={`${selectedLegalPage.title} content`} error={errors[selectedLegalPage.id]}>
                      <textarea value={data[selectedLegalPage.id]} onChange={e => setData(selectedLegalPage.id, e.target.value)} rows={22} spellCheck="false" className={`${inputClass} min-h-[420px] resize-y font-mono text-xs leading-6`} placeholder={selectedLegalPage.isShipping ? 'Add delivery areas, delivery times, and shipping terms...' : 'Write or paste page content here...'} />
                    </Field>
                    <p className="mt-3 text-xs leading-5 text-gray-500">
                      {selectedLegalPage.isShipping
                        ? <>Shipping charges from Shipping &amp; Currency always appear above this content. Add HTML/CSS only for information below them; use a <code>&lt;style&gt;...&lt;/style&gt;</code> block for CSS.</>
                        : <>Add HTML directly. Use a <code>&lt;style&gt;...&lt;/style&gt;</code> block for CSS. JavaScript is not supported.</>}
                    </p>
                    <button type="button" onClick={() => setLegalPreview({ title: `${selectedLegalPage.title} preview`, content: selectedLegalPage.isShipping ? shippingPreviewContent(data) : data[selectedLegalPage.id] })} className="mt-4 inline-flex items-center gap-1 rounded-lg bg-orange-50 px-3 py-2 text-xs font-bold text-orange-600 transition-colors hover:bg-orange-100">
                      {selectedLegalPage.isShipping ? 'Preview charges and unsaved changes' : 'Preview unsaved changes'} <span aria-hidden="true">↗</span>
                    </button>
                  </section>
                </div>
                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl">Save Legal Pages</button>
              </form>
            )}

            {legalPreview && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true" aria-label={legalPreview.title}>
                <div className="flex h-[min(820px,calc(100vh-32px))] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                  <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                    <div>
                      <h2 className="font-bold text-gray-900">{legalPreview.title}</h2>
                      <p className="mt-0.5 text-xs text-gray-400">Unsaved changes are shown safely in an isolated preview.</p>
                    </div>
                    <button type="button" onClick={() => setLegalPreview(null)} className="rounded-lg p-2 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900" aria-label="Close preview">
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6 6 18" /></svg>
                    </button>
                  </div>
                  <iframe title={legalPreview.title} srcDoc={policyPreviewDocument(legalPreview.title, legalPreview.content)} sandbox="" className="min-h-0 w-full flex-1 border-0 bg-slate-50" />
                </div>
              </div>
            )}

            {activeTab === 'courier' && (
              <form onSubmit={e => submitSection(e, 'courier')} className="space-y-5">
                <fieldset disabled={!canEdit} className="min-w-0 w-full space-y-5 disabled:opacity-80">
                  {/* Default Courier */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                    <h3 className="font-bold text-gray-900 pb-3 border-b border-gray-50 flex items-center gap-2">
                      <svg className="w-5 h-5 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z"/><path strokeLinecap="round" strokeLinejoin="round" d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a1 1 0 01-1 1H9m4-1V8a1 1 0 011-1h2.586a1 1 0 01.707.293l3.414 3.414a1 1 0 01.293.707V16a1 1 0 01-1 1h-1m-6-1a1 1 0 001 1h1M5 17a2 2 0 104 0m-4 0a2 2 0 114 0m6 0a2 2 0 104 0m-4 0a2 2 0 114 0"/></svg> Courier Integration
                    </h3>
                    <Field label="Default Courier" error={errors.courier_default}>
                      <select value={data.courier_default} onChange={e => setData('courier_default', e.target.value)} className={inputClass}>
                        <option value="steadfast">Steadfast Courier</option>
                        <option value="pathao">Pathao Courier</option>
                        <option value="redx">RedX Courier</option>
                      </select>
                    </Field>
                    <p className="text-xs text-gray-400 bg-gray-50 rounded-xl p-3">
                      Keys entered here are saved in the database and override any <code>.env</code> values. Saved credentials remain hidden for security — leave them blank to keep existing values unchanged.
                    </p>
                  </div>

                  {/* Steadfast */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-gray-50">
                      <span className="inline-block w-3 h-3 rounded-full bg-green-500"></span>
                      <h3 className="font-bold text-gray-900">Steadfast Courier</h3>
                      <a href="https://steadfast.com.bd/dashboard" target="_blank" rel="noreferrer" className="ml-auto text-xs text-orange-500 hover:underline">Open Dashboard ↗</a>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label={settings.steadfast_api_key_saved ? 'API Key (Saved)' : 'API Key'} error={errors.steadfast_api_key}>
                        <input type="password" value={data.steadfast_api_key} onChange={e => setData('steadfast_api_key', e.target.value)} className={inputClass} placeholder={settings.steadfast_api_key_saved ? 'Saved — leave blank to keep unchanged' : 'Get from Steadfast merchant portal'} />
                      </Field>
                      <Field label={settings.steadfast_secret_key_saved ? 'Secret Key (Saved)' : 'Secret Key'} error={errors.steadfast_secret_key}>
                        <input type="password" value={data.steadfast_secret_key} onChange={e => setData('steadfast_secret_key', e.target.value)} className={inputClass} placeholder={settings.steadfast_secret_key_saved ? 'Saved — leave blank to keep unchanged' : 'Enter Secret Key'} />
                      </Field>
                    </div>
                  </div>

                  {/* Pathao */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-gray-50">
                      <span className="inline-block w-3 h-3 rounded-full bg-blue-500"></span>
                      <h3 className="font-bold text-gray-900">Pathao Courier</h3>
                      <a href="https://pathao.com/courier/" target="_blank" rel="noreferrer" className="ml-auto text-xs text-orange-500 hover:underline">Open Dashboard ↗</a>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label={settings.pathao_client_id_saved ? 'Client ID (Saved)' : 'Client ID'} error={errors.pathao_client_id}>
                        <input type="password" value={data.pathao_client_id} onChange={e => setData('pathao_client_id', e.target.value)} className={inputClass} placeholder={settings.pathao_client_id_saved ? 'Saved — leave blank to keep unchanged' : 'Enter Pathao Client ID'} />
                      </Field>
                      <Field label={settings.pathao_client_secret_saved ? 'Client Secret (Saved)' : 'Client Secret'} error={errors.pathao_client_secret}>
                        <input type="password" value={data.pathao_client_secret} onChange={e => setData('pathao_client_secret', e.target.value)} className={inputClass} placeholder={settings.pathao_client_secret_saved ? 'Saved — leave blank to keep unchanged' : 'Enter Client Secret'} />
                      </Field>
                      <Field label={settings.pathao_username_saved ? 'Username / Email (Saved)' : 'Username (Email)'} error={errors.pathao_username}>
                        <input value={data.pathao_username} onChange={e => setData('pathao_username', e.target.value)} className={inputClass} placeholder={settings.pathao_username_saved ? 'Saved — leave blank to keep unchanged' : 'Pathao merchant email'} />
                      </Field>
                      <Field label={settings.pathao_password_saved ? 'Password (Saved)' : 'Password'} error={errors.pathao_password}>
                        <input type="password" value={data.pathao_password} onChange={e => setData('pathao_password', e.target.value)} className={inputClass} placeholder={settings.pathao_password_saved ? 'Saved — leave blank to keep unchanged' : 'Enter Password'} />
                      </Field>
                      <Field label="Store ID" error={errors.pathao_store_id}>
                        <input value={data.pathao_store_id} onChange={e => setData('pathao_store_id', e.target.value)} className={inputClass} placeholder="From Pathao merchant stores" />
                      </Field>
                    </div>
                  </div>

                  {/* RedX */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-4">
                    <div className="flex items-center gap-2 pb-3 border-b border-gray-50">
                      <span className="inline-block w-3 h-3 rounded-full bg-red-500"></span>
                      <h3 className="font-bold text-gray-900">RedX Courier</h3>
                      <a href="https://redx.com.bd/" target="_blank" rel="noreferrer" className="ml-auto text-xs text-orange-500 hover:underline">Open Dashboard ↗</a>
                    </div>
                    <Field label={settings.redx_api_token_saved ? 'API Access Token (Saved)' : 'API Access Token'} error={errors.redx_api_token}>
                      <input type="password" value={data.redx_api_token} onChange={e => setData('redx_api_token', e.target.value)} className={inputClass} placeholder={settings.redx_api_token_saved ? 'Saved — leave blank to keep unchanged' : 'Bearer token from RedX merchant portal'} />
                    </Field>
                  </div>
                </fieldset>

                <button type="submit" disabled={!canEdit || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl flex items-center gap-2">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>
                  Save Courier Settings
                </button>
              </form>
            )}

            {activeTab === 'fog' && (
              <form onSubmit={e => submitSection(e, 'fake_order_guard')} className="space-y-5">
                <fieldset disabled={!canEditFraudGuard} className="min-w-0 w-full space-y-5 disabled:opacity-80">
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                    <div className="flex items-center justify-between pb-3 border-b border-gray-50">
                      <h3 className="font-bold text-gray-900"><svg className="w-4 h-4 text-orange-500 shrink-0 inline-block mr-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>Fake Order Guard</h3>
                      <a href="/admin/fake-order-guard" target="_blank" rel="noreferrer" className="text-xs text-orange-500 hover:underline">Open FOG Dashboard ↗</a>
                    </div>
                    <p className="text-xs text-gray-400 bg-amber-50 border border-amber-200 rounded-xl p-3">
                      ⚠ Fake Order Guard blocks suspicious checkouts based on IP, device fingerprint, phone number, and BD Courier delivery history.
                    </p>

                    {/* Master Switches */}
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-gray-700">Master Switches</p>
                      <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_enabled ?? (settings.fog_enabled === '1')} onChange={e => setData('fog_enabled', e.target.checked)} className={checkboxClass} /> <span className="text-sm font-medium">Enable Fake Order Guard</span></label>
                      <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_ip_block_enabled ?? (settings.fog_ip_block_enabled === '1')} onChange={e => setData('fog_ip_block_enabled', e.target.checked)} className={checkboxClass} /> <span className="text-sm">Block by IP Address</span></label>
                      <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_device_block_enabled ?? (settings.fog_device_block_enabled === '1')} onChange={e => setData('fog_device_block_enabled', e.target.checked)} className={checkboxClass} /> <span className="text-sm">Block by Device Fingerprint</span></label>
                      <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_phone_block_enabled ?? (settings.fog_phone_block_enabled === '1')} onChange={e => setData('fog_phone_block_enabled', e.target.checked)} className={checkboxClass} /> <span className="text-sm">Block by Phone Number</span></label>
                      <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_fake_number_block_enabled ?? (settings.fog_fake_number_block_enabled === '1')} onChange={e => setData('fog_fake_number_block_enabled', e.target.checked)} className={checkboxClass} /> <span className="text-sm">Block Fake/Sequential Phone Numbers</span></label>
                      <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_auto_block_ip_on_cancel ?? (settings.fog_auto_block_ip_on_cancel === '1')} onChange={e => setData('fog_auto_block_ip_on_cancel', e.target.checked)} className={checkboxClass} /> <span className="text-sm">Auto-Block IP When Order Cancelled</span></label>
                    </div>

                    {/* Cooldown settings */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-gray-50">
                      <Field label="IP Cooldown (minutes)" error={errors.fog_ip_cooldown_minutes}>
                        <input type="number" min="0" max="1440" value={data.fog_ip_cooldown_minutes ?? (settings.fog_ip_cooldown_minutes || '0')} onChange={e => setData('fog_ip_cooldown_minutes', e.target.value)} className={inputClass} placeholder="0 = disabled" />
                      </Field>
                      <Field label="Phone Cooldown (minutes)" error={errors.fog_phone_cooldown_minutes}>
                        <input type="number" min="0" max="1440" value={data.fog_phone_cooldown_minutes ?? (settings.fog_phone_cooldown_minutes || '0')} onChange={e => setData('fog_phone_cooldown_minutes', e.target.value)} className={inputClass} placeholder="0 = disabled" />
                      </Field>
                      <Field label="Max Orders per Phone" error={errors.fog_max_orders_per_phone}>
                        <input type="number" min="0" max="100" value={data.fog_max_orders_per_phone ?? (settings.fog_max_orders_per_phone || '0')} onChange={e => setData('fog_max_orders_per_phone', e.target.value)} className={inputClass} placeholder="0 = unlimited" />
                      </Field>
                    </div>
                  </div>

                  {/* BD Courier */}
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
                    <div className="flex items-center gap-2 pb-3 border-b border-gray-50">
                      <span className="inline-block w-3 h-3 rounded-full bg-indigo-500"></span>
                      <h3 className="font-bold text-gray-900">BD Courier Fraud Check</h3>
                      <a href="https://bdcourier.com" target="_blank" rel="noreferrer" className="ml-auto text-xs text-orange-500 hover:underline">BD Courier ↗</a>
                    </div>
                    <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_bdcourier_enabled ?? (settings.fog_bdcourier_enabled === '1')} onChange={e => setData('fog_bdcourier_enabled', e.target.checked)} className={checkboxClass} /> <span className="text-sm font-medium">Enable BD Courier phone check at checkout</span></label>
                    <label className="flex items-center gap-3"><input type="checkbox" checked={data.fog_bdcourier_auto_check_checkout ?? (settings.fog_bdcourier_auto_check_checkout === '1')} onChange={e => setData('fog_bdcourier_auto_check_checkout', e.target.checked)} className={checkboxClass} /> <span className="text-sm">Auto-check phone at checkout (flag for admin review)</span></label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label={settings.fog_bdcourier_api_key_saved ? 'BD Courier API Key (Saved)' : 'BD Courier API Key'} error={errors.fog_bdcourier_api_key}>
                        <input type="password" value={data.fog_bdcourier_api_key} onChange={e => setData('fog_bdcourier_api_key', e.target.value)} className={inputClass} placeholder={settings.fog_bdcourier_api_key_saved ? 'Saved — leave blank to keep unchanged' : 'Your BD Courier API key'} />
                      </Field>
                      <Field label="Flag below success rate (%)" error={errors.fog_bdcourier_min_success_rate}>
                        <input type="number" min="0" max="100" value={data.fog_bdcourier_min_success_rate ?? (settings.fog_bdcourier_min_success_rate || '0')} onChange={e => setData('fog_bdcourier_min_success_rate', e.target.value)} className={inputClass} placeholder="0 = no minimum" />
                      </Field>
                      <Field label="Risk levels to flag (comma-separated)" error={errors.fog_bdcourier_block_risk_levels}>
                        <input value={data.fog_bdcourier_block_risk_levels ?? (settings.fog_bdcourier_block_risk_levels || 'danger,high')} onChange={e => setData('fog_bdcourier_block_risk_levels', e.target.value)} className={inputClass} placeholder="danger,high" />
                      </Field>
                    </div>
                    <p className="text-xs text-gray-400">Risk results are saved on the order for admin review. Valid customers can still submit orders. Levels: <code>safe</code>, <code>low</code>, <code>medium</code>, <code>high</code>, <code>danger</code>.</p>
                  </div>
                </fieldset>

                <div className="flex gap-3 flex-wrap">
                  <button type="submit" disabled={!canEditFraudGuard || processing} className="px-6 py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl flex items-center gap-2">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>
                    Save FOG Settings
                  </button>
                  <a href="/admin/fake-order-guard" className="px-6 py-3 bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold rounded-xl text-sm flex items-center gap-2">🛡 Open FOG Dashboard ↗</a>
                  <a href="/admin/blocked-ips" className="px-6 py-3 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-semibold rounded-xl text-sm">🚫 Blocked IPs</a>
                  <a href="/admin/blocked-phones" className="px-6 py-3 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-semibold rounded-xl text-sm">📵 Blocked Phones</a>
                </div>
              </form>
            )}
          </div>

        </div>
      </AdminLayout>
    </>
  );
}
