import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useMemo, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { print() {}, setTimeout: () => 0, clearTimeout: () => {} };

const filename = new URL('../../resources/js/Pages/Admin/Analytics.jsx', import.meta.url);
const source = (await readFile(filename, 'utf8'))
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
  .replace('export default function Analytics', 'function Analytics');
const transformed = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

async function mountAnalytics(props) {
  const gets = [];
  const originalGet = router.get;
  router.get = (url, data, options) => gets.push({ url, data: JSON.parse(JSON.stringify(data)), options });

  const context = vm.createContext({
    React,
    useState,
    useMemo,
    URLSearchParams,
    router,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('div', {}, children),
    window: globalThis.window,
  });
  vm.runInContext(`${transformed.code}\nglobalThis.Component = Analytics;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, props));
  });
  return {
    renderer,
    gets,
    close: async () => { await act(async () => renderer.unmount()); router.get = originalGet; },
  };
}

const fullProps = {
  range: '30d',
  rangeLabel: 'Last 30 Days',
  startDate: '2026-11-01',
  endDate: '2026-11-30',
  filters: { shipping_zone: '', payment_method: '', category: '', q: '' },
  categories: [{ id: 1, name: 'Audio' }],
  paymentMethodOptions: { cod: 'Cash on Delivery', card: 'Card (POS / Bank Card)', bank: 'Bank Transfer' },
  capabilities: { orders: true, orders_verify: true, products: true, products_edit: true, customers: true, inventory: true, reviews: true, abandoned_carts: true },
  canPrint: true,
  canExport: true,
  metrics: {
    gross_revenue: 15000,
    placed_revenue: 17000,
    cancelled_revenue: 2000,
    delivered_revenue: 12000,
    total_discount: 500,
    total_shipping: 300,
    total_orders: 10,
    delivered_orders: 7,
    shipped_orders: 1,
    processing_orders: 1,
    confirmed_orders: 0,
    pending_orders: 0,
    cancelled_orders: 1,
    aov: 1666.67,
    delivery_success_rate: 87.5,
    cancellation_rate: 10,
  },
  growth: { revenue: 12, orders: 5, delivered: 8, aov: 4 },
  monthComparison: { this_month_name: 'November', last_month_name: 'October', this_month_revenue: 15000, last_month_revenue: 10000, revenue_diff_percent: 50, this_month_orders: 10, last_month_orders: 8, orders_diff_percent: 25, this_month_delivered: 7, last_month_delivered: 5, this_month_aov: 1500, last_month_aov: 1250 },
  chartData: [
    { label: '29 Nov', full_date: 'Sun, 29 Nov 2026', revenue: 5000, orders: 3, delivered: 2, cancelled: 0 },
    { label: '30 Nov', full_date: 'Mon, 30 Nov 2026', revenue: 10000, orders: 7, delivered: 5, cancelled: 1 },
  ],
  topProducts: [{ id: 5, name: 'Bass Earbuds', sku: 'AUD-10', category: 'Audio', units_sold: 6, total_revenue: 9000, stock: 12 }],
  categoryBreakdown: [{ id: 1, name: 'Audio', revenue: 9000, quantity: 6, share_percent: 100 }],
  paymentMethods: [{ method: 'card', label: 'Card (POS / Bank Card)', count: 4, revenue: 7000, share_percent: 40 }],
  courierStats: [{ provider: 'Steadfast', total_shipped: 8, delivered: 7, returned: 1, success_rate: 87.5 }],
  reviewsSummary: { total: 4, approved: 3, pending: 1, average_rating: 4.7, stars: { 5: 2, 4: 1, 3: 0, 2: 0, 1: 0 } },
  customerSummary: { new_customers: 3, total_customers: 40, abandoned_carts: 2, recovered_carts: 1, recovery_rate: 50, recovered_revenue: 1200 },
  paymentHealth: { verified: { count: 8, revenue: 13000 }, pending: { count: 1, revenue: 1000 }, rejected: { count: 1, revenue: 1000 } },
  customerInsights: { unique_buyers: 8, repeat_buyers: 2, repeat_buyer_rate: 25, repeat_order_rate: 40, top_cities: [{ name: 'Dhaka', orders: 6, revenue: 10000 }] },
  inventorySummary: { total_products: 20, published_products: 18, draft_products: 2, out_of_stock: 1, low_stock: 2, units_on_hand: 150, supplier_availability: 40 },
};

test('Analytics renders Courier Performance, Processing status, CSV Export, and interactive bar tap selection', async () => {
  const app = await mountAnalytics(fullProps);
  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.match(json, /Courier Delivery Performance/);
    assert.match(json, /Steadfast/);
    assert.match(json, /Processing/);
    assert.match(json, /Export CSV/);
    assert.match(json, /Discounts Given/);

    // Tap/click a chart bar button updates the interactive detail banner (touch & keyboard accessible)
    const barBtn = app.renderer.root.findByProps({ 'aria-label': 'Mon, 30 Nov 2026: 10000' });
    await act(async () => barBtn.props.onClick());
    assert.match(JSON.stringify(app.renderer.toJSON()), /Active Revenue:/);

    // Changing shipping zone triggers router.get with clean slice params
    const zoneSelect = app.renderer.root.findByProps({ 'aria-label': 'Filter by shipping zone' });
    await act(async () => zoneSelect.props.onChange({ target: { value: 'pickup' } }));
    assert.equal(app.gets[0].url, '/admin/analytics');
    assert.deepEqual(app.gets[0].data, { range: '30d', shipping_zone: 'pickup' });
  } finally {
    await app.close();
  }
});

test('Analytics hides Export CSV and restricted module links for analytics.view-only users', async () => {
  const app = await mountAnalytics({
    ...fullProps,
    canPrint: false,
    canExport: false,
    capabilities: { orders: false, orders_verify: false, products: false, products_edit: false, customers: false, inventory: false, reviews: false, abandoned_carts: false },
  });
  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.doesNotMatch(json, /Export CSV/);
    const links = app.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(links.some(href => String(href).startsWith('/admin/orders')), false);
    assert.equal(links.some(href => String(href).startsWith('/admin/products')), false);
    assert.equal(links.some(href => String(href).startsWith('/admin/inventory')), false);
    assert.equal(links.some(href => String(href).startsWith('/admin/customers')), false);
  } finally {
    await app.close();
  }
});
