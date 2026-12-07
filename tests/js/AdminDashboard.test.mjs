import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { showConfirm() {}, open() {}, setInterval: () => 0, clearInterval: () => {}, setTimeout: () => 0, clearTimeout: () => {} };

const segmentSource = (await readFile(new URL('../../resources/js/lib/orderSegments.js', import.meta.url), 'utf8')).replaceAll('export ', '');
const customerSource = (await readFile(new URL('../../resources/js/lib/customerCrm.js', import.meta.url), 'utf8')).replaceAll('export ', '');

async function compile(relative, component) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace(`export default function ${component}`, `function ${component}`);
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}

const layoutCode = await compile('../../resources/js/Layouts/AdminLayout.jsx', 'AdminLayout');
const dashboardCode = await compile('../../resources/js/Pages/Admin/Dashboard.jsx', 'Dashboard');

function rechartsStub() {
  const box = name => ({ children }) => React.createElement('div', { 'data-chart': name }, children);
  return {
    ResponsiveContainer: box('ResponsiveContainer'),
    ComposedChart: box('ComposedChart'),
    Bar: box('Bar'),
    Line: box('Line'),
    XAxis: box('XAxis'),
    YAxis: box('YAxis'),
    Tooltip: box('Tooltip'),
    CartesianGrid: box('CartesianGrid'),
    Cell: box('Cell'),
  };
}

test('AdminLayout gates global quick search and quick POS button by permissions', async () => {
  const renderLayout = async (user) => {
    const page = { url: '/admin', props: { auth: { user }, app: { name: 'CartVantage' }, admin_badges: { pending_orders: 2 } } };
    const context = vm.createContext({
      React, useEffect, useMemo, useRef, useState, URL, router, window: globalThis.window,
      usePage: () => page, Head: () => null, Link: ({ children, ...props }) => React.createElement('a', props, children),
    });
    vm.runInContext(`${segmentSource}\n${customerSource}\n${layoutCode}\nglobalThis.Component = AdminLayout;`, context);
    let renderer;
    await act(async () => {
      renderer = create(React.createElement(context.Component, {}, React.createElement('div', {}, 'Body')));
    });
    const hasSearch = renderer.root.findAllByProps({ 'aria-label': 'Global quick search' }).length > 0;
    const hasPosLink = renderer.root.findAllByType('a').some(a => a.props.href === '/admin/orders/create');
    await act(async () => renderer.unmount());
    return { hasSearch, hasPosLink };
  };

  const restricted = await renderLayout({ id: 2, role: 'staff', permissions: ['dashboard.view'], is_super_admin: false });
  assert.deepEqual(restricted, { hasSearch: false, hasPosLink: false });

  const operator = await renderLayout({ id: 3, role: 'staff', permissions: ['dashboard.view', 'orders.view', 'orders.add'], is_super_admin: false });
  assert.deepEqual(operator, { hasSearch: true, hasPosLink: true });
});

test('Dashboard hides unpermitted revenue/orders/verify controls and renders range switcher for permitted admins', async () => {
  const mountDashboard = async (props, user) => {
    const gets = [];
    const originalGet = router.get;
    router.get = (url, data, options) => gets.push({ url, data: JSON.parse(JSON.stringify(data)), options });
    const recharts = rechartsStub();
    const page = { url: '/admin', props: { auth: { user }, app: { name: 'CartVantage' } } };
    const context = vm.createContext({
      React, useEffect, useState, router, usePage: () => page, Head: () => null,
      AdminLayout: ({ children }) => React.createElement('div', {}, children),
      ...recharts,
    });
    vm.runInContext(`${dashboardCode}\nglobalThis.Component = Dashboard;`, context);
    let renderer;
    await act(async () => {
      renderer = create(React.createElement(context.Component, props));
    });
    return {
      renderer,
      gets,
      close: async () => { await act(async () => renderer.unmount()); router.get = originalGet; },
    };
  };

  // Restricted dashboard-only viewer
  const restricted = await mountDashboard({
    capabilities: {
      analytics: false, orders: false, orders_add: false, orders_verify: false,
      products: false, products_add: false, inventory: false, customers: false,
      abandoned_carts: false, reviews: false, messages: false,
    },
    pendingOrders: [],
    recentOrders: [],
    series: [],
  }, { id: 5, name: 'Limited User', role: 'staff', permissions: ['dashboard.view'], is_super_admin: false });
  try {
    const json = JSON.stringify(restricted.renderer.toJSON());
    assert.match(json, /Dashboard view only/);
    assert.doesNotMatch(json, /Total Revenue/);
    assert.doesNotMatch(json, /Create Order \/ POS/);
  } finally {
    await restricted.close();
  }

  // Permitted admin sees workflows, payment verification details, and 7d/14d/30d range selector
  const admin = await mountDashboard({
    range: '14d',
    capabilities: {
      analytics: true, orders: true, orders_add: true, orders_verify: true,
      products: true, products_add: true, inventory: true, customers: true,
      abandoned_carts: true, reviews: true, messages: true,
    },
    ordersCount: 42,
    pendingCount: 1,
    revenue: 120000,
    productsCount: 18,
    today: { orders: 3, revenue: 4500 },
    insights: { revenue_7d: 30000, revenue_change: 10, orders_7d: 12, orders_change: 20, average_order_value: 2500, payment_verification_rate: 80 },
    series: [{ label: '30 Nov', value: 4500, orders: 3 }],
    pendingOrders: [{ id: 11, order_number: 'ORD-VRF-1', customer_name: 'Nadia', total: 1200, payment_method: 'bkash', payment_method_label: 'bKash', payment_txn_id: 'TRX888' }],
    recentOrders: [{ id: 12, order_number: 'ORD-REC-1', customer_name: 'Tariq', total: 1500, status: 'confirmed', payment_status: 'verified', payment_method_label: 'Card (POS / Bank Card)', created_at_formatted: '30 Nov' }],
    stats: { order_segments: { all: 42, pending: 4, confirmed: 10, processing: 5, shipped: 8, delivered: 12, cancelled: 3, pending_verification: 1, awaiting_sourcing: 0 }, low_stock: 2, out_of_stock: 1, pending_reviews: 3, new_messages: 2, users: 19, abandoned_carts: 4 },
  }, { id: 1, name: 'Super Admin', role: 'admin', is_super_admin: true });
  try {
    const json = JSON.stringify(admin.renderer.toJSON());
    assert.match(json, /Active Catalog/);
    assert.match(json, /Out of Stock/);
    assert.match(json, /Pending Reviews/);
    assert.match(json, /TRX888/);
    assert.equal(admin.renderer.root.findAllByType('button').some(b => b.children.join('') === 'Verify'), true);

    const rangeGroup = admin.renderer.root.findByProps({ role: 'group', 'aria-label': 'Trend date range' });
    const btn30 = rangeGroup.findAllByType('button').find(b => b.children.join('') === '30d');
    await act(async () => btn30.props.onClick());
    assert.equal(admin.gets[0].url, '/admin');
    assert.deepEqual(admin.gets[0].data, { range: '30d' });
  } finally {
    await admin.close();
  }
});

test('AdminLayout isolates active links, shows SEO/Password routes, collapsed group badges, menu search filter, and compact toggle', async () => {
  const mountLayout = async (url, user, admin_badges = {}) => {
    const page = { url, props: { auth: { user }, app: { name: 'CartVantage' }, admin_badges, dropshipping_enabled: false } };
    const context = vm.createContext({
      React, useEffect, useMemo, useRef, useState, URL, router, window: globalThis.window,
      usePage: () => page, Head: () => null, Link: ({ children, ...props }) => React.createElement('a', props, children),
    });
    vm.runInContext(`${segmentSource}\n${customerSource}\n${layoutCode}\nglobalThis.Component = AdminLayout;`, context);
    let renderer;
    await act(async () => {
      renderer = create(React.createElement(context.Component, { title: 'Test' }, React.createElement('div', {}, 'Body')));
    });
    return { renderer, close: async () => act(async () => renderer.unmount()) };
  };

  const superAdmin = { id: 1, name: 'Super Admin', email: 'admin@taqi.com', role: 'admin', is_super_admin: true };

  // 1. Active pattern isolation: /admin/categories/ordering must NOT activate /admin/categories
  const orderingView = await mountLayout('/admin/categories/ordering', superAdmin);
  try {
    const activeLinks = orderingView.renderer.root.findAllByProps({ 'aria-current': 'page' }).map(a => a.props.href);
    assert.deepEqual(activeLinks, ['/admin/categories/ordering']);
  } finally {
    await orderingView.close();
  }

  // 2. Active pattern isolation: /admin/settings/translation must NOT activate /admin/settings
  const transView = await mountLayout('/admin/settings/translation', superAdmin);
  try {
    const activeLinks = transView.renderer.root.findAllByProps({ 'aria-current': 'page' }).map(a => a.props.href);
    assert.deepEqual(activeLinks, ['/admin/settings/translation']);
  } finally {
    await transView.close();
  }

  // 2b. Template & Theme (?tab=theme) activates /admin/settings?tab=theme without double-highlighting /admin/settings
  const themeView = await mountLayout('/admin/settings?tab=theme', superAdmin);
  try {
    const activeLinks = themeView.renderer.root.findAllByProps({ 'aria-current': 'page' }).map(a => a.props.href);
    assert.deepEqual(activeLinks, ['/admin/settings?tab=theme']);
  } finally {
    await themeView.close();
  }

  // 3. SEO Completion link + parent group badges + menu filter + compact rail toggle
  const navView = await mountLayout('/admin/admins/password', superAdmin, { pending_reviews: 4, new_messages: 7 });
  try {
    const activeLinks = navView.renderer.root.findAllByProps({ 'aria-current': 'page' }).map(a => a.props.href);
    assert.deepEqual(activeLinks, ['/admin/admins/password']);

    const hrefs = navView.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/settings/seo-completion'), true);
    assert.equal(hrefs.includes('/admin/admins/password'), true);

    const jsonText = JSON.stringify(navView.renderer.toJSON());
    assert.match(jsonText, /"4"/);
    assert.match(jsonText, /"7"/);

    // Collapsible groups start uniformly collapsed on non-child pages, and Expand all / Collapse all toggle them uniformly
    const initialAccordions = navView.renderer.root.findAll(n => n.type === 'button' && typeof n.props['aria-expanded'] === 'boolean');
    assert.ok(initialAccordions.length > 0);
    assert.equal(initialAccordions.every(b => b.props['aria-expanded'] === false), true);

    const expandAllBtn = navView.renderer.root.findAllByType('button').find(b => b.children.join('') === 'Expand all');
    assert.ok(expandAllBtn);
    await act(async () => {
      expandAllBtn.props.onClick();
    });
    assert.equal(navView.renderer.root.findAll(n => n.type === 'button' && typeof n.props['aria-expanded'] === 'boolean').every(b => b.props['aria-expanded'] === true), true);

    const collapseAllBtn = navView.renderer.root.findAllByType('button').find(b => b.children.join('') === 'Collapse all');
    assert.ok(collapseAllBtn);
    await act(async () => {
      collapseAllBtn.props.onClick();
    });
    assert.equal(navView.renderer.root.findAll(n => n.type === 'button' && typeof n.props['aria-expanded'] === 'boolean').every(b => b.props['aria-expanded'] === false), true);

    // Filter sidebar menu by 'seo' -> narrows down to SEO Completion & hides Orders
    const filterInput = navView.renderer.root.findByProps({ 'aria-label': 'Filter navigation menu' });
    await act(async () => {
      filterInput.props.onChange({ target: { value: 'seo' } });
    });
    const filteredHrefs = navView.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(filteredHrefs.includes('/admin/settings/seo-completion'), true);
    assert.equal(filteredHrefs.includes('/admin/banners'), false);

    // Desktop collapse toggle switches aria-label to Expand sidebar
    const collapseBtn = navView.renderer.root.findByProps({ 'aria-label': 'Collapse sidebar' });
    await act(async () => {
      collapseBtn.props.onClick();
    });
    assert.ok(navView.renderer.root.findByProps({ 'aria-label': 'Expand sidebar' }));
  } finally {
    await navView.close();
  }

  // 4. Restricted staff still sees Change Password, never SEO Completion or Quick Search
  const restricted = await mountLayout('/admin', { id: 9, name: 'Viewer', role: 'staff', permissions: ['dashboard.view'], is_super_admin: false });
  try {
    const hrefs = restricted.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/admins/password'), true);
    assert.equal(hrefs.includes('/admin/settings/seo-completion'), false);
    assert.equal(restricted.renderer.root.findAllByProps({ 'aria-label': 'Global quick search' }).length, 0);
  } finally {
    await restricted.close();
  }
});
