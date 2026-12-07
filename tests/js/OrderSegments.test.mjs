import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { showConfirm() {}, open() {}, setInterval: () => 0, clearInterval: () => {} };
const segmentSource = (await readFile(new URL('../../resources/js/lib/orderSegments.js', import.meta.url), 'utf8')).replaceAll('export ', '');
const customerSource = (await readFile(new URL('../../resources/js/lib/customerCrm.js', import.meta.url), 'utf8')).replaceAll('export ', '');

async function compile(relative, component) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8')).replace(/^import .*;\r?\n/gm, '').replace(`export default function ${component}`, `function ${component}`);
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}
const segmentsCode = await compile('../../resources/js/Components/Admin/OrderSegments.jsx', 'OrderSegments');
const courierModalCode = await compile('../../resources/js/Components/CourierShipModal.jsx', 'CourierShipModal');
const pageCode = await compile('../../resources/js/Pages/Admin/Orders/Index.jsx', 'OrdersIndex');
const layoutCode = await compile('../../resources/js/Layouts/AdminLayout.jsx', 'AdminLayout');

const order = { id: 7, order_number: 'ORD-TEST-7', customer_name: 'Sample Customer', customer_phone: '01700000000', total: 1060, status: 'pending', payment_method: 'cod', payment_status: 'pending', items_count: 1 };
const defaults = { status: 'all', counts: { all: 1, pending: 1 }, orders: { data: [order], total: 1, current_page: 1, from: 1, to: 1, links: [] } };

async function mount(initial = {}, layout = false) {
  const gets = []; const originalGet = router.get;
  router.get = (url, data, options) => gets.push({ url, data: JSON.parse(JSON.stringify(data)), options });
  let page = { url: '/admin/orders', props: { auth: { user: { role: 'admin', name: 'Admin' } }, app: { name: 'Test Store' }, admin_badges: { orders_all: 6, orders_pending: 2, orders_processing: 1, orders_pending_verification: 1, pending_orders: 2 } } };
  const context = vm.createContext({ React, useEffect, useState, URL, router, window: globalThis.window,
    usePage: () => page, Head: () => null, Link: ({ children, ...props }) => React.createElement('a', props, children),
    AdminLayout: ({ children }) => React.createElement('div', {}, children),
  });
  vm.runInContext(`${segmentSource}\n${customerSource}\n${segmentsCode}\n${courierModalCode}\n${layout ? layoutCode : pageCode}\nglobalThis.Component = ${layout ? 'AdminLayout' : 'OrdersIndex'}; globalThis.resolve = activeOrderSegment; globalThis.detailHref = orderDetailHref; globalThis.returnUrl = orderReturnUrl;`, context);
  let renderer;
  let props = { ...defaults, ...initial };
  await act(async () => { renderer = create(React.createElement(context.Component, props)); });
  return {
    renderer, gets, resolve: context.resolve, detailHref: context.detailHref, returnUrl: context.returnUrl,
    update: async next => { props = { ...props, ...next }; await act(async () => renderer.update(React.createElement(context.Component, props))); },
    url: async url => { page = { ...page, url }; await act(async () => renderer.update(React.createElement(context.Component, props))); },
    click: async element => { await act(async () => element.props.onClick()); },
    select: async id => { await act(async () => renderer.root.findAllByProps({ 'aria-label': `Select ORD-TEST-${id}` })[0].props.onChange()); },
    close: async () => { await act(async () => renderer.unmount()); router.get = originalGet; },
  };
}

test('changing a status segment preserves applied filters and resets pagination', async () => {
  const app = await mount({ q: 'Customer', method: 'bkash', dateFilter: 'custom', fromDate: '2026-10-01', toDate: '2026-10-15', sort: 'oldest', per_page: 25 });
  try {
    const segments = app.renderer.root.findByProps({ 'aria-label': 'Order status segments' });
    await app.click(segments.findAllByType('button').find(button => button.children[0] === 'Processing'));
    assert.equal(app.gets[0].url, '/admin/orders');
    assert.deepEqual(app.gets[0].data, { status: 'processing', q: 'Customer', method: 'bkash', date_filter: 'custom', from_date: '2026-10-01', to_date: '2026-10-15', sort: 'oldest', per_page: 25 });
    assert.equal(Object.hasOwn(app.gets[0].data, 'page'), false);
  } finally { await app.close(); }
});

test('sourcing queue preserves search filters and hides courier shipment links until stock is ready', async () => {
  const app = await mount({ q: 'Clock', counts: { awaiting_sourcing: 1 }, orders: { ...defaults.orders, data: [{ ...order, awaiting_sourcing: true }] } });
  try {
    const segments = app.renderer.root.findByProps({ 'aria-label': 'Order status segments' });
    await app.click(segments.findAllByType('button').find(button => button.children[0] === 'Awaiting sourcing'));
    assert.equal(app.gets[0].data.status, 'awaiting_sourcing');
    assert.equal(app.gets[0].data.q, 'Clock');
    assert.equal(app.renderer.root.findAllByType('a').some(link => String(link.props.href).includes('ship=1')), false);
    assert.match(JSON.stringify(app.renderer.toJSON()), /Awaiting sourcing/);
  } finally { await app.close(); }
});

test('bulk selections clear when a segment is opened or different results arrive', async () => {
  const app = await mount();
  try {
    await app.select(7);
    assert.equal(app.renderer.root.findAllByType('select').some(select => select.findAllByProps({ value: 'invoice' }).length), true);
    const segments = app.renderer.root.findByProps({ 'aria-label': 'Order status segments' });
    await app.click(segments.findAllByType('button').find(button => button.children[0] === 'Pending'));
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Select ORD-TEST-7' }).every(input => !input.props.checked), true);
    await app.select(7);
    await app.update({ orders: { ...defaults.orders, current_page: 2, data: [{ ...order, id: 8, order_number: 'ORD-TEST-8' }] } });
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Select ORD-TEST-8' }).every(input => !input.props.checked), true);
    assert.equal(app.renderer.root.findAllByType('select').some(select => select.findAllByProps({ value: 'invoice' }).length), false);
  } finally { await app.close(); }
});

test('server-normalized filters replace stale form values after navigation', async () => {
  const app = await mount({ q: 'old', method: 'bkash' });
  try {
    await app.update({ q: 'new', method: 'cod', dateFilter: 'today' });
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Search orders' }).props.value, 'new');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Payment method' }).props.value, 'cod');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Order date range' }).props.value, 'today');
  } finally { await app.close(); }
});

test('sidebar highlights exactly the requested segment even with reordered query parameters', async () => {
  const app = await mount({}, true);
  try {
    await app.url('/admin/orders?q=Customer&status=processing&page=2');
    const active = app.renderer.root.findAllByType('a').filter(link => link.props['aria-current'] === 'page');
    assert.equal(active.length, 1);
    assert.equal(active[0].props.href, '/admin/orders?status=processing');
    assert.equal(app.resolve('/admin/orders?status=unknown'), 'all');
    assert.equal(app.resolve('/admin/orders?method=cod'), 'all');
    assert.equal(app.resolve('/admin/orders/create'), null);
    assert.equal(app.resolve('/admin/orders/44?ship=1'), 'all');
    const listUrl = '/admin/orders?status=processing&q=Customer&method=bkash&page=2';
    const detailUrl = app.detailHref(44, listUrl, true);
    assert.equal(app.returnUrl(detailUrl), listUrl);
    assert.equal(app.resolve(detailUrl), 'processing');
    assert.equal(app.returnUrl('/admin/orders/44?return_to=https%3A%2F%2Fexample.com'), '/admin/orders');
    const profile = '/admin/customers/profiles/account-7?order_status=processing';
    assert.equal(app.returnUrl('/admin/orders/44?return_to=' + encodeURIComponent(profile)), profile);
  } finally { await app.close(); }
});

test('view-only RBAC hides unpermitted actions, checkboxes, invoices, fraud check, and export CSV', async () => {
  const app = await mount({
    bdcourierConfigured: true,
    canAdd: false,
    canEdit: false,
    canExecute: false,
    canDelete: false,
    canViewInvoice: false,
    canBulkInvoice: false,
    canExport: false,
  });
  try {
    const links = app.renderer.root.findAllByType('a').map(a => String(a.props.href));
    assert.equal(links.some(href => href === '/admin/orders/create'), false);
    assert.equal(links.some(href => href.includes('/admin/orders/export')), false);
    assert.equal(links.some(href => href.includes('/invoice')), false);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Select ORD-TEST-7' }).length, 0);
    const buttonTexts = app.renderer.root.findAllByType('button').map(b => String(b.props.children || ''));
    assert.equal(buttonTexts.some(t => t.includes('Verify') || t.includes('Reject') || t.includes('Delete') || t.includes('Courier ratio')), false);
  } finally { await app.close(); }
});

test('courier filter, export CSV link, and removable filter chips stay synced cleanly', async () => {
  const app = await mount({
    courier: 'steadfast',
    method: 'bkash',
    q: 'Dhaka',
    courierStats: { total_shipped: 2, total_unassigned: 1, providers: { steadfast: { total: 2 }, pathao: { total: 0 }, redx: { total: 0 } } },
    canExport: true,
  });
  try {
    const exportLink = app.renderer.root.findAllByType('a').find(a => String(a.props.href).includes('/admin/orders/export'));
    assert.ok(exportLink);
    assert.ok(exportLink.props.href.includes('courier=steadfast'));
    assert.ok(exportLink.props.href.includes('method=bkash'));
    assert.ok(exportLink.props.href.includes('q=Dhaka'));

    const courierSelect = app.renderer.root.findByProps({ 'aria-label': 'Courier provider' });
    assert.equal(courierSelect.props.value, 'steadfast');

    const courierChip = app.renderer.root.findAllByType('button').find(b => b.findAllByType('span').some(s => String(s.props.children) === 'Courier: Steadfast'));
    assert.ok(courierChip);
    await app.click(courierChip);
    assert.equal(Object.hasOwn(app.gets[0].data, 'courier'), false);
  } finally { await app.close(); }
});

test('pending queue shows items preview, shipping address, SLA summary, and single-click Confirm gated by edit and sourcing', async () => {
  const patches = [];
  const originalPatch = router.patch;
  router.patch = (...args) => patches.push(args);
  const readyOrder = {
    ...order,
    status: 'pending',
    awaiting_sourcing: false,
    shipping_zone: 'inside_dhaka',
    shipping_address: 'House 12 Road 4 Uttara',
    items_preview: [{ name: 'Leather Loafer', variant: 'Size 42', qty: 2 }],
  };
  const app = await mount({
    status: 'pending',
    sourcing: 'ready',
    pendingSummary: { total: 2, ready: 1, awaiting_sourcing: 1, unverified_mobile: 1, over_24h: 1 },
    orders: { ...defaults.orders, data: [readyOrder] },
    canEdit: true,
    canExecute: false,
  });
  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Ready to confirm'));
    assert.ok(json.includes('Leather Loafer'));
    assert.ok(json.includes('House 12 Road 4 Uttara'));
    assert.ok(json.includes('Inside Dhaka'));

    const confirmBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Confirm');
    assert.ok(confirmBtn);
    await app.click(confirmBtn);
    assert.equal(patches[0][0], `/admin/orders/${readyOrder.id}`);
    assert.deepEqual(JSON.parse(JSON.stringify(patches[0][1])), { status: 'confirmed' });

    // Sourcing-blocked order must hide Confirm button
    await app.update({ orders: { ...defaults.orders, data: [{ ...readyOrder, awaiting_sourcing: true }] } });
    assert.equal(app.renderer.root.findAllByType('button').filter(b => b.props.children === 'Confirm').length, 0);
  } finally {
    router.patch = originalPatch;
    await app.close();
  }
});

test('awaiting sourcing queue renders KPIs, supplier and allocation filters, hides courier noise and invalid bulk statuses, and submits quick stock receipt', async () => {
  const posts = [];
  const originalPost = router.post;
  router.post = (...args) => posts.push(args);
  const sourcingOrder = {
    ...order,
    id: 42,
    order_number: 'ORD-TEST-42',
    status: 'pending',
    payment_status: 'verified',
    awaiting_sourcing: true,
    sourcing_outstanding_units: 2,
    items_preview: [{
      id: 91,
      product_id: 501,
      sku: 'SKU-BAG-9',
      name: 'Canvas Backpack',
      variant: 'Olive',
      qty: 3,
      reserved_stock_quantity: 1,
      sourcing_outstanding: 2,
      supplier_name: 'Dhaka Leather Co',
    }],
    sourcing_items: [{
      id: 91,
      product_id: 501,
      sku: 'SKU-BAG-9',
      product_name: 'Canvas Backpack',
      name: 'Canvas Backpack',
      variant: 'Olive',
      quantity: 3,
      reserved_stock_quantity: 1,
      sourcing_outstanding: 2,
      supplier_name: 'Dhaka Leather Co',
    }],
  };
  const app = await mount({
    status: 'awaiting_sourcing',
    supplierId: '12',
    allocation: 'partial',
    sla: 'over_24h',
    suppliers: [{ id: 12, name: 'Dhaka Leather Co', supplier_code: 'DLC' }],
    sourcingSummary: { total_orders: 3, outstanding_units: 7, partially_allocated: 1, payment_verified: 2, over_24h: 1 },
    courierStats: { total_shipped: 10, total_unassigned: 4, providers: { steadfast: { total: 10 }, pathao: { total: 0 }, redx: { total: 0 } } },
    orders: { ...defaults.orders, data: [sourcingOrder], total: 1 },
    canEdit: true,
    canExecute: true,
    canReceiveStock: true,
  });

  try {
    const readText = node => (node == null || typeof node === 'boolean'
      ? ''
      : typeof node === 'string' || typeof node === 'number'
        ? String(node)
        : Array.isArray(node)
          ? node.map(readText).join('')
          : readText(node.children));
    const renderedText = readText(app.renderer.toJSON());
    assert.ok(renderedText.includes('Orders Awaiting Sourcing'));
    assert.ok(renderedText.includes('Units to source'));
    assert.ok(renderedText.includes('SKU-BAG-9'));
    assert.ok(renderedText.includes('Dhaka Leather Co'));
    assert.ok(renderedText.includes('1/3 allocated · 2 short'));
    assert.equal(renderedText.includes('Courier dispatch:'), false);

    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Supplier' }).props.value, '12');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Allocation state' }).props.value, 'partial');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'SLA aging' }).props.value, 'over_24h');
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Stock readiness' }).length, 0);

    // Impossible bulk status options must not appear on awaiting_sourcing queue
    await app.select(42);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_confirmed' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'verify' }).length > 0), true);

    // Open quick Receive Stock modal and allocate
    const receiveBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Receive Stock');
    assert.ok(receiveBtn);
    await app.click(receiveBtn);
    assert.ok(JSON.stringify(app.renderer.toJSON()).includes('Receive Sourcing Stock'));

    const allocateBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Allocate to Order');
    assert.ok(allocateBtn);
    const modalForm = app.renderer.root.findAllByType('form').find(f => f.findAllByType('button').includes(allocateBtn));
    await act(async () => modalForm.props.onSubmit({ preventDefault() {} }));

    assert.equal(posts[0][0], '/admin/orders/42/items/91/receive-stock');
    assert.deepEqual(JSON.parse(JSON.stringify(posts[0][1])), {
      quantity: 2,
      expected_outstanding: 2,
      reference: '',
    });

    // Gate Receive Stock when canReceiveStock is false
    await app.update({ canReceiveStock: false });
    assert.equal(app.renderer.root.findAllByType('button').filter(b => b.props.children === 'Receive Stock').length, 0);
  } finally {
    router.post = originalPost;
    await app.close();
  }
});

test('confirmed queue shows packing KPIs, dispatch filter, SKU tags, 1-click Process, and CourierShipModal prepaid COD=0 default', async () => {
  const patches = [];
  const originalPatch = router.patch;
  router.patch = (...args) => patches.push(args);

  const prepaidOrder = {
    ...order,
    id: 55,
    order_number: 'ORD-TEST-55',
    status: 'confirmed',
    payment_method: 'bkash',
    payment_status: 'verified',
    delivery_note: 'Call gatekeeper on arrival',
    awaiting_sourcing: false,
    items_preview: [{ id: 88, sku: 'WCH-CHR-11', name: 'Chrono Watch', variant: 'Silver', qty: 1 }],
  };
  const app = await mount({
    status: 'confirmed',
    dispatch: 'ready_to_ship',
    confirmedSummary: { total_confirmed: 4, ready_to_ship: 2, unassigned_courier: 3, payment_hold: 1, over_24h: 1 },
    courierStats: { total_shipped: 10, total_unassigned: 4, providers: { steadfast: { total: 10 }, pathao: { total: 0 }, redx: { total: 0 } } },
    orders: { ...defaults.orders, data: [prepaidOrder], total: 1 },
    canEdit: true,
    canExecute: true,
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Confirmed Orders'));
    assert.ok(json.includes('Ready to ship'));
    assert.ok(json.includes('Courier unassigned'));
    assert.ok(json.includes('Payment hold'));
    assert.ok(json.includes('WCH-CHR-11'));
    assert.equal(json.includes('Courier dispatch:'), false);

    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Dispatch readiness' }).props.value, 'ready_to_ship');
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Stock readiness' }).length, 0);

    // status_confirmed must be hidden in bulk options on confirmed queue
    await app.select(55);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_confirmed' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_processing' }).length > 0), true);

    // 1-click Process button
    const processBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Process');
    assert.ok(processBtn);
    await app.click(processBtn);
    assert.equal(patches[0][0], '/admin/orders/55');
    assert.deepEqual(JSON.parse(JSON.stringify(patches[0][1])), { status: 'processing' });

    // Open inline CourierShipModal and verify prepaid COD defaults to 0 and note prefills delivery_note
    const shipBtn = app.renderer.root.findAllByType('button').find(b => Array.isArray(b.children) ? b.children.includes('Ship') : b.props.children === 'Ship');
    assert.ok(shipBtn);
    await app.click(shipBtn);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'COD Amount' }).props.value, 0);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Delivery Note' }).props.value, 'Call gatekeeper on arrival');
  } finally {
    router.patch = originalPatch;
    await app.close();
  }
});

test('processing queue renders KPIs, pickup_ready and pack_size filters, expandable items, Complete Pickup, and Mark Shipped', async () => {
  const patches = [];
  const originalPatch = router.patch;
  router.patch = (...args) => patches.push(args);

  const pickupOrder = {
    ...order,
    id: 71,
    order_number: 'ORD-TEST-71',
    status: 'processing',
    shipping_zone: 'pickup',
    payment_method: 'cash',
    payment_status: 'verified',
    items_count: 3,
    items_preview: [
      { id: 1, sku: 'SKU-1', name: 'Item One', qty: 1 },
      { id: 2, sku: 'SKU-2', name: 'Item Two', qty: 1 },
      { id: 3, sku: 'SKU-3', name: 'Item Three', qty: 2 },
    ],
  };
  const trackedDeliveryOrder = {
    ...order,
    id: 72,
    order_number: 'ORD-TEST-72',
    status: 'processing',
    shipping_zone: 'inside_dhaka',
    courier_provider: 'steadfast',
    courier_tracking_code: 'SF-72',
    courier_status: 'pending_pickup',
    items_count: 1,
    items_preview: [{ id: 4, sku: 'SKU-4', name: 'Item Four', qty: 1 }],
  };

  const app = await mount({
    status: 'processing',
    dispatch: 'pickup_ready',
    packSize: 'multi',
    processingSummary: { total_processing: 2, ready_to_ship: 1, pickup_ready: 1, payment_hold: 0, over_24h: 1 },
    orders: { ...defaults.orders, data: [pickupOrder, trackedDeliveryOrder], total: 2 },
    canEdit: true,
    canExecute: true,
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Processing Orders'));
    assert.ok(json.includes('Ready for courier'));
    assert.ok(json.includes('Store pickup ready'));
    assert.equal(json.includes('Courier dispatch:'), false);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Dispatch readiness' }).props.value, 'pickup_ready');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Pack size' }).props.value, 'multi');

    // Expand multi-item preview inline to reveal 3rd item
    assert.equal(json.includes('Item Three'), false);
    const expandBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === '+1 more item(s)');
    assert.ok(expandBtn);
    await app.click(expandBtn);
    assert.ok(JSON.stringify(app.renderer.toJSON()).includes('Item Three'));

    // Store Pickup hides courier Ship and exposes Complete Pickup -> delivered
    await app.select(71);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_processing' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_confirmed' }).length > 0), false);

    const pickupBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Complete Pickup');
    assert.ok(pickupBtn);
    await app.click(pickupBtn);
    assert.equal(patches[0][0], '/admin/orders/71');
    assert.deepEqual(JSON.parse(JSON.stringify(patches[0][1])), { status: 'delivered' });

    // Tracked delivery order exposes Mark Shipped -> shipped
    const shippedBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Mark Shipped');
    assert.ok(shippedBtn);
    await app.click(shippedBtn);
    assert.equal(patches[1][0], '/admin/orders/72');
    assert.deepEqual(JSON.parse(JSON.stringify(patches[1][1])), { status: 'shipped' });
  } finally {
    router.patch = originalPatch;
    await app.close();
  }
});

test('shipped queue renders KPIs, transit and 72h filters, consignment badge, Sync, Delivered, Return, and bulk courier sync', async () => {
  const patches = [];
  const posts = [];
  const confirms = [];
  const originalPatch = router.patch;
  const originalPost = router.post;
  const originalShowConfirm = globalThis.window.showConfirm;
  router.patch = (...args) => patches.push(args);
  router.post = (...args) => posts.push(args);
  globalThis.window.showConfirm = (message, onConfirm) => {
    confirms.push(message);
    onConfirm();
  };

  const shippedOrder = {
    ...order,
    id: 85,
    order_number: 'ORD-TEST-85',
    status: 'shipped',
    payment_method: 'cod',
    payment_status: 'pending',
    courier_provider: 'steadfast',
    courier_tracking_code: 'SF-TRACK-85',
    courier_consignment_id: 'CID-8501',
    courier_status: 'in_review',
    items_count: 1,
    items_preview: [{ id: 5, sku: 'SKU-85', name: 'Leather Belt', qty: 1 }],
  };

  const app = await mount({
    status: 'shipped',
    transit: 'tracked',
    sla: 'over_72h',
    shippedSummary: { total_shipped: 3, cod_in_custody: 2, untracked: 1, over_72h: 1 },
    courierStats: { total_shipped: 99, total_unassigned: 12, providers: { steadfast: { total: 99 }, pathao: { total: 0 }, redx: { total: 0 } } },
    orders: { ...defaults.orders, data: [shippedOrder], total: 1 },
    canEdit: true,
    canExecute: true,
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Shipped Orders'));
    assert.ok(json.includes('COD in custody'));
    assert.ok(json.includes('Over 72h SLA'));
    assert.ok(json.includes('SF-TRACK-85'));
    assert.ok(json.includes('CID-8501'));
    assert.equal(json.includes('Courier dispatch:'), false);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Transit state' }).props.value, 'tracked');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'SLA aging' }).props.value, 'over_72h');
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Stock readiness' }).length, 0);

    // Invalid status options must be hidden in bulk actions on shipped queue
    await app.select(85);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_shipped' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'sync_courier' }).length > 0), true);

    // Bulk courier sync invokes bulk sync endpoint
    const bulkSelect = app.renderer.root.findByProps({ 'aria-label': 'Bulk order action' });
    await act(async () => bulkSelect.props.onChange({ target: { value: 'sync_courier' } }));
    const applyBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Apply');
    await app.click(applyBtn);
    assert.equal(posts[0][0], '/admin/orders/courier-bulk-sync');
    assert.deepEqual(JSON.parse(JSON.stringify(posts[0][1])), { ids: [85] });

    // Single-row Sync triggers sync-courier-status
    const syncBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Sync');
    assert.ok(syncBtn);
    await app.click(syncBtn);
    assert.equal(posts[1][0], '/admin/orders/85/sync-courier-status');

    // Single-row Delivered & Return
    const deliveredBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Delivered');
    assert.ok(deliveredBtn);
    await app.click(deliveredBtn);
    assert.equal(patches[0][0], '/admin/orders/85');
    assert.deepEqual(JSON.parse(JSON.stringify(patches[0][1])), { status: 'delivered' });

    const returnBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Return');
    assert.ok(returnBtn);
    await app.click(returnBtn);
    assert.equal(patches[1][0], '/admin/orders/85');
    assert.deepEqual(JSON.parse(JSON.stringify(patches[1][1])), { status: 'cancelled' });
    assert.ok(confirms.some(c => c.includes('Returned / Cancelled')));
  } finally {
    router.patch = originalPatch;
    router.post = originalPost;
    globalThis.window.showConfirm = originalShowConfirm;
    await app.close();
  }
});

test('delivered queue renders KPIs, settlement filter, Settle COD, Return, PDF link, and hides unsafe reject/status bulk options', async () => {
  const posts = [];
  const patches = [];
  const originalPost = router.post;
  const originalPatch = router.patch;
  const originalShowConfirm = globalThis.window.showConfirm;
  router.post = (...args) => posts.push(args);
  router.patch = (...args) => patches.push(args);
  globalThis.window.showConfirm = (message, onConfirm) => onConfirm();

  const codDelivered = {
    ...order,
    id: 95,
    order_number: 'ORD-TEST-95',
    status: 'delivered',
    payment_method: 'cod',
    payment_status: 'pending',
    courier_provider: 'steadfast',
    courier_tracking_code: 'SF-DELV-95',
    courier_status: 'Delivered',
    items_count: 1,
    items_preview: [{ id: 6, sku: 'SKU-95', name: 'Gift Box', qty: 1 }],
  };

  const app = await mount({
    status: 'delivered',
    settlement: 'unsettled_cod',
    deliveredSummary: { total_delivered: 3, settled: 1, unsettled: 2, unsettled_cod: 2, unsettled_amount: 2000, courier_delivered: 2, pickup_delivered: 1 },
    courierStats: { total_shipped: 50, total_unassigned: 10, providers: { steadfast: { total: 50 }, pathao: { total: 0 }, redx: { total: 0 } } },
    orders: { ...defaults.orders, data: [codDelivered], total: 1 },
    canEdit: true,
    canExecute: true,
    canBulkInvoice: true,
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Delivered Orders'));
    assert.ok(json.includes('Settled / Paid'));
    assert.ok(json.includes('Unsettled COD / due'));
    assert.equal(json.includes('Courier dispatch:'), false);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Settlement state' }).props.value, 'unsettled_cod');
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Stock readiness' }).length, 0);
    assert.ok(app.renderer.root.findAllByType('a').some(a => String(a.props.href) === '/admin/orders/95/invoice/pdf'));

    // Reject payment & status transitions must be hidden in bulk actions on delivered queue
    await app.select(95);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'reject' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_delivered' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'verify' }).length > 0), true);

    // Single-row Settle COD calls verify
    const settleBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Settle COD');
    assert.ok(settleBtn);
    await app.click(settleBtn);
    assert.equal(posts[0][0], '/admin/orders/95/verify');

    // Single-row Return triggers cancelled PATCH after confirmation
    const returnBtn = app.renderer.root.findAllByType('button').find(b => b.props.children === 'Return');
    assert.ok(returnBtn);
    await app.click(returnBtn);
    assert.equal(patches[0][0], '/admin/orders/95');
    assert.deepEqual(JSON.parse(JSON.stringify(patches[0][1])), { status: 'cancelled' });
  } finally {
    router.post = originalPost;
    router.patch = originalPatch;
    globalThis.window.showConfirm = originalShowConfirm;
    await app.close();
  }
});

test('cancelled queue renders KPIs, closure filter, Refund Review badge, Reorder link, and hides invalid bulk options and Invoice', async () => {
  const refundOrder = {
    ...order,
    id: 105,
    order_number: 'ORD-TEST-105',
    status: 'cancelled',
    payment_method: 'bkash',
    payment_status: 'verified',
    courier_provider: 'steadfast',
    courier_tracking_code: 'SF-CANC-105',
    courier_status: 'Pickup_Cancelled',
    items_count: 1,
    items_preview: [{ id: 7, sku: 'SKU-105', name: 'Wall Clock', qty: 1 }],
  };

  const app = await mount({
    status: 'cancelled',
    closure: 'refund_review',
    cancelledSummary: {
      total_cancelled: 4,
      cancelled_value: 3450,
      refund_review: 1,
      refund_review_amount: 1500,
      courier_return: 1,
      payment_rejected: 1,
    },
    courierStats: { total_shipped: 50, total_unassigned: 10, providers: { steadfast: { total: 50 }, pathao: { total: 0 }, redx: { total: 0 } } },
    orders: { ...defaults.orders, data: [refundOrder], total: 1 },
    canAdd: true,
    canEdit: true,
    canExecute: true,
    canDelete: true,
    canViewInvoice: true,
    canBulkInvoice: true,
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Cancelled Orders'));
    assert.ok(json.includes('Refund Review'));
    assert.ok(json.includes('Courier returned'));
    assert.ok(json.includes('Payment rejected'));
    assert.equal(json.includes('Courier dispatch:'), false);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Cancellation outcome' }).props.value, 'refund_review');
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Stock readiness' }).length, 0);

    // Reorder link present, printable invoice hidden on cancelled rows
    assert.ok(app.renderer.root.findAllByType('a').some(a => String(a.props.href) === '/admin/orders/create?from_order=105'));
    assert.equal(app.renderer.root.findAllByType('a').some(a => String(a.props.href) === '/admin/orders/105/invoice'), false);

    // Only Delete remains in bulk bar for cancelled orders
    await app.select(105);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'invoice' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'verify' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'reject' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_confirmed' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'delete' }).length > 0), true);
  } finally {
    await app.close();
  }
});

test('pending_verification queue renders KPIs, TrxID/sender/duplicate proof, Verification signal filter, and hides unsafe bulk status bypasses', async () => {
  const duplicateVerifyOrder = {
    ...order,
    id: 115,
    order_number: 'ORD-TEST-115',
    status: 'confirmed',
    payment_method: 'bkash',
    payment_method_label: 'bKash',
    payment_status: 'pending',
    payment_txn_id: 'DUP-TXN-115',
    payment_sender_number: '01712345678',
    duplicate_txn_count: 2,
    items_count: 1,
    items_preview: [{ id: 8, sku: 'SKU-115', name: 'Desk Lamp', qty: 1 }],
  };

  const app = await mount({
    status: 'pending_verification',
    verification: 'duplicate_trx',
    verificationSummary: {
      total_pending: 3,
      pending_amount: 3000,
      with_trx: 2,
      missing_trx: 1,
      duplicate_trx: 1,
      in_fulfilment: 1,
      bkash_count: 1,
      nagad_count: 1,
      rocket_count: 1,
      over_24h: 1,
    },
    courierStats: { total_shipped: 50, total_unassigned: 10, providers: { steadfast: { total: 50 }, pathao: { total: 0 }, redx: { total: 0 } } },
    orders: { ...defaults.orders, data: [duplicateVerifyOrder], total: 1 },
    canEdit: true,
    canExecute: true,
    canDelete: true,
    canBulkInvoice: true,
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Pending review'));
    assert.ok(json.includes('DUP-TXN-115'));
    assert.ok(json.includes('Duplicate (2x)'));
    assert.ok(json.includes('01712345678'));
    assert.ok(json.includes('Unpaid in fulfilment'));
    assert.equal(json.includes('Courier dispatch:'), false);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Verification signal' }).props.value, 'duplicate_trx');
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Payment status' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Stock readiness' }).length, 0);

    await app.select(115);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'verify' }).length > 0), true);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'reject' }).length > 0), true);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_shipped' }).length > 0), false);
    assert.equal(app.renderer.root.findAllByType('select').some(s => s.findAllByProps({ value: 'status_confirmed' }).length > 0), false);
  } finally {
    await app.close();
  }
});
