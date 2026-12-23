import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { router, useForm } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { setTimeout: () => 0, showConfirm: (_message, confirm) => confirm() };
async function compile(relative) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8')).replace(/^import\s+[\s\S]*?;\r?\n/gm, '').replaceAll('export default function', 'function').replaceAll('export function', 'function').replaceAll('export const', 'const');
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}
const utility = (await readFile(new URL('../../resources/js/lib/customerCrm.js', import.meta.url), 'utf8')).replaceAll('export ', '');
const [dialogs, crm, index, show, form, reviews] = await Promise.all([
  compile('../../resources/js/Components/Admin/InventoryDialogs.jsx'), compile('../../resources/js/Components/Admin/CustomerCrm.jsx'),
  compile('../../resources/js/Pages/Admin/Customers/Index.jsx'), compile('../../resources/js/Pages/Admin/Customers/Show.jsx'),
  compile('../../resources/js/Pages/Admin/Customers/Form.jsx'), compile('../../resources/js/Pages/Admin/Reviews/Index.jsx'),
]);
const customer = { key: 'account-7', account_id: 7, customer_name: 'CRM Customer', customer_phone: '01712345678', is_active: false, orders_count: 2, delivered_count: 1, cancelled_count: 0, open_count: 1, total_spent: 1000, open_value: 500, profile_url: '/admin/customers/profiles/account-7' };

async function mount(component, props) {
  const calls = []; const originals = Object.fromEntries(['get', 'post', 'patch', 'delete'].map(method => [method, router[method]]));
  for (const method of Object.keys(originals)) router[method] = (url, data, options) => calls.push({ method, url, data: data === undefined ? undefined : JSON.parse(JSON.stringify(data)), options });
  let currentProps = props;
  const context = vm.createContext({ React, useEffect, useRef, useState, router, useForm, URL, URLSearchParams,
    usePage: () => ({ url: '/admin/customers?segment=registered&q=old', props: currentProps.flash ? { flash: currentProps.flash } : {} }), Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children), window: globalThis.window,
    document: { body: { style: {} }, activeElement: { focus() {} }, addEventListener() {}, removeEventListener() {} },
  });
  vm.runInContext(`${utility}\n${dialogs}\n${crm}\n${index}\n${show}\n${form}\n${reviews}\nglobalThis.Component = ${component}; globalThis.safeReturn = safeCustomerReturn; globalThis.active = activeCustomerSegment;`, context);
  let renderer;
  await act(async () => { renderer = create(React.createElement(context.Component, props), { createNodeMock: () => ({ focus() {}, querySelectorAll: () => [] }) }); });
  return { renderer, calls, context,
    update: async next => { currentProps = { ...currentProps, ...next }; await act(async () => renderer.update(React.createElement(context.Component, currentProps))); },
    change: async (element, value) => { await act(async () => element.props.onChange({ target: { value } })); },
    click: async element => { await act(async () => element.props.onClick()); },
    submit: async () => { await act(async () => renderer.root.findByType('form').props.onSubmit({ preventDefault() {} })); },
    close: async () => { await act(async () => renderer.unmount()); for (const method of Object.keys(originals)) router[method] = originals[method]; },
  };
}

test('CRM account activation submits an explicit desired status with the real form hook', async () => {
  let closed = false;
  const app = await mount('CustomerAccountDialog', { customer, onClose() { closed = true; } });
  try {
    await app.click(app.renderer.root.findAllByType('button').find(button => button.children[0] === 'Activate account'));
    assert.equal(app.calls[0].method, 'patch'); assert.equal(app.calls[0].url, '/admin/customers/7/toggle');
    assert.equal(app.calls[0].data.is_active, true);
    await act(async () => app.calls[0].options.onError({ is_active: 'Could not activate account.' }));
    assert.equal(app.renderer.root.findByProps({ role: 'alert' }).children[0], 'Could not activate account.');
    assert.equal(closed, false);
  } finally { await app.close(); }
});

test('private notes preserve failed drafts and clear the body only after saving', async () => {
  const app = await mount('CustomerNotes', { customer, notes: { data: [] }, returnTo: '/admin/customers?segment=registered', orderStatus: 'processing' });
  try {
    await app.submit(); assert.equal(app.calls.length, 0);
    await app.change(app.renderer.root.findByType('textarea'), 'Call back tomorrow.'); await app.submit();
    assert.equal(app.calls[0].data.body, 'Call back tomorrow.');
    assert.ok(app.calls[0].url.includes('/profiles/account-7/notes?'));
    assert.ok(app.calls[0].url.includes('order_status=processing'));
    await act(async () => app.calls[0].options.onError({ body: 'Please try again.' }));
    assert.equal(app.renderer.root.findByType('textarea').props.value, 'Call back tomorrow.');
    assert.equal(app.renderer.root.findByProps({ role: 'alert' }).children[0], 'Please try again.');
    await act(async () => app.calls[0].options.onSuccess({ props: {} }));
    assert.equal(app.renderer.root.findByType('textarea').props.value, '');
  } finally { await app.close(); }
});

test('customer segments preserve filters while export uses applied search values', async () => {
  const filters = { q: 'old', segment: 'registered', activity: '', sort: 'spent', per_page: 50 };
  const app = await mount('CustomersIndex', { customers: { data: [customer], total: 1, links: [] }, filters, summary: { registered: 1 } });
  try {
    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Search customers' }), 'new');
    const exportLink = app.renderer.root.findAllByType('a').find(link => link.children[0] === 'Export CSV');
    assert.ok(exportLink.props.href.includes('q=old')); assert.ok(!exportLink.props.href.includes('q=new'));
    const nav = app.renderer.root.findByProps({ 'aria-label': 'Customer segments' });
    await app.click(nav.findAllByType('button').find(button => button.findAllByType('p')[0].children[0] === 'Guest Buyers'));
    assert.deepEqual(app.calls[0].data, { ...filters, q: 'new', segment: 'guest' });
    assert.equal(app.context.active('/admin/customers?sort=name&segment=repeat'), 'repeat');
    assert.equal(app.context.safeReturn('https://example.com'), '/admin/customers');
  } finally { await app.close(); }
});

test('review selection cannot carry into another segment or a different result page', async () => {
  const review = { id: 9, rating: 4, status: 'pending', author_name: 'Sample', body: 'Full review text', product: { name: 'Sample Product' } };
  const app = await mount('ReviewsIndex', { reviews: { data: [review], current_page: 1, total: 1, links: [] }, filters: { status: 'pending', q: '', rating: '', purchase: '' }, counts: { pending: 1 } });
  try {
    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Select review 9' }).props.onChange());
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Review bulk action' }).length, 1);
    const tabs = app.renderer.root.findByProps({ 'aria-label': 'Review segments' });
    await app.click(tabs.findAllByType('button').find(button => button.children[0] === 'Approved'));
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Review bulk action' }).length, 0);
    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Select review 9' }).props.onChange());
    await app.update({ reviews: { data: [{ ...review, id: 10 }], current_page: 2, total: 2, links: [] } });
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Select review 10' }).props.checked, false);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Review bulk action' }).length, 0);
  } finally { await app.close(); }
});

test('review moderation exposes full feedback and submits only selected review ids', async () => {
  const review = { id: 9, rating: 4, status: 'pending', author_name: 'Sample', body: 'Full customer feedback.'.repeat(50), product: { name: 'Sample Product' } };
  const app = await mount('ReviewsIndex', { reviews: { data: [review], current_page: 1, total: 1, links: [] }, filters: { status: 'pending' } });
  try {
    assert.equal(app.renderer.root.findByType('details').findByType('p').children[0], review.body);
    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Select review 9' }).props.onChange());
    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Review bulk action' }), 'approve');
    await app.click(app.renderer.root.findAllByType('button').find(button => button.children[0] === 'Apply to selected'));
    assert.equal(app.calls[0].url, '/admin/reviews/bulk');
    assert.deepEqual(app.calls[0].data, { ids: [9], bulk_action: 'approve' });
  } finally { await app.close(); }
});

test('CRM index renders risk badges, risk filter, and + New Order links', async () => {
  const riskyCustomer = {
    ...customer,
    cancelled_count: 3,
    is_blocked: true,
    bdcourier: { success_ratio: 28, risk_level: 'high', total_parcels: 14, cancelled_parcels: 10 },
  };
  const app = await mount('CustomersIndex', {
    customers: { data: [riskyCustomer], total: 1, links: [] },
    filters: { q: '', segment: 'all', activity: '', risk: 'blocked', sort: 'recent', per_page: 20 },
    summary: { all: 1 },
  });
  try {
    const spanTexts = app.renderer.root.findAllByType('span').map(node => node.children.join(''));
    assert.ok(spanTexts.includes('Blocked'));
    assert.ok(spanTexts.includes('High cancel'));
    assert.ok(spanTexts.includes('Courier 28% (14p)'));
    const newOrderLink = app.renderer.root.findAllByType('a').find(link => link.props.href === '/admin/orders/create?customer_id=7');
    assert.ok(newOrderLink);
    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Customer risk' }), 'high_cancel');
    await app.submit();
    assert.equal(app.calls[0].data.risk, 'high_cancel');
  } finally { await app.close(); }
});

test('CRM views gate mutating, note, export, delete, and order actions by capability', async () => {
  const indexApp = await mount('CustomersIndex', {
    customers: { data: [customer], total: 1, links: [] },
    filters: { q: '', segment: 'all', activity: '', risk: '', sort: 'recent', per_page: 20 },
    summary: { all: 1 },
    canEdit: false,
    canDelete: false,
    canExecute: false,
    canAddOrder: false,
  });
  try {
    const links = indexApp.renderer.root.findAllByType('a').map(link => link.children.join(''));
    assert.ok(!links.includes('Export CSV'));
    assert.ok(!links.includes('+ New Order'));
    assert.ok(!links.includes('Edit account'));
    const buttons = indexApp.renderer.root.findAllByType('button').map(btn => btn.children.join(''));
    assert.ok(!buttons.includes('Activate'));
    assert.ok(!buttons.includes('Deactivate'));
    assert.equal(indexApp.renderer.root.findAllByProps({ 'aria-label': 'Select customer CRM Customer' }).length, 0);
  } finally { await indexApp.close(); }

  const showApp = await mount('CustomerShow', {
    customer,
    orders: { data: [], links: [] },
    notes: { data: [] },
    canViewOrders: false,
    canAddNote: false,
    canEdit: false,
    canAddOrder: false,
  });
  try {
    assert.equal(showApp.renderer.root.findAllByType('textarea').length, 0);
    const links = showApp.renderer.root.findAllByType('a').map(link => link.children.join(''));
    assert.ok(!links.includes('+ New Order'));
    assert.ok(!links.includes('Edit account'));
    const showText = JSON.stringify(showApp.renderer.toJSON());
    assert.ok(showText.includes('Read-only view'));
  } finally { await showApp.close(); }

  const formApp = await mount('CustomerForm', {
    customer: { id: 7, name: 'CRM Customer', email: 'crm@example.test', phone: '01712345678', is_active: true },
    canDelete: false,
  });
  try {
    const buttons = formApp.renderer.root.findAllByType('button').map(btn => btn.children.join(''));
    assert.ok(!buttons.includes('Delete customer'));
  } finally { await formApp.close(); }
});

test('registered segment renders KPI strip, verification badges, account_status filter, and bulk actions', async () => {
  const pendingCustomer = {
    ...customer,
    account_id: 19,
    key: 'account-19',
    customer_name: 'Pending Buyer',
    customer_phone: null,
    is_active: false,
    email_verified: true,
    registered_at_formatted: '07 Dec 2026',
  };
  const unverifiedCustomer = {
    ...customer,
    account_id: 20,
    key: 'account-20',
    customer_name: 'Unverified Buyer',
    is_active: false,
    email_verified: false,
    registered_at_formatted: '07 Dec 2026',
  };
  const app = await mount('CustomersIndex', {
    customers: { data: [pendingCustomer, unverifiedCustomer], total: 2, links: [] },
    filters: { q: '', segment: 'registered', account_status: '', joined: '', activity: '', risk: '', sort: 'registered', per_page: 20 },
    summary: { all: 2, registered: 2 },
    registeredSummary: { total: 2, active: 0, pending_approval: 1, unverified: 1, inactive: 2, joined_7d: 2 },
    approvalRequired: true,
    canEdit: true,
    canDelete: false,
    canAddOrder: true,
  });
  try {
    const spanTexts = app.renderer.root.findAllByType('span').map(node => node.children.join(''));
    assert.ok(spanTexts.includes('Pending approval'));
    assert.ok(spanTexts.includes('Unverified email'));
    assert.ok(spanTexts.includes('Verified email'));
    assert.ok(app.renderer.root.findAllByType('a').find(link => link.props.href === '/admin/orders/create?customer_id=19'));

    await act(async () => app.renderer.root.findAllByProps({ 'aria-label': 'Select customer Pending Buyer' })[0].props.onChange());
    const activateBtn = app.renderer.root.findAllByType('button').find(btn => btn.children.join('') === 'Activate selected');
    assert.ok(activateBtn);
    assert.ok(!app.renderer.root.findAllByType('button').some(btn => btn.children.join('') === 'Delete selected'));
    await app.click(activateBtn);
    assert.equal(app.calls[0].method, 'post');
    assert.equal(app.calls[0].url, '/admin/customers/bulk');
    assert.deepEqual(app.calls[0].data, { ids: [19], bulk_action: 'activate' });

    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Account status' }), 'unverified');
    await app.submit();
    assert.equal(app.calls[1].data.account_status, 'unverified');
  } finally { await app.close(); }
});

test('guest segment hides registered filters, renders guest KPI strip, and gates phone block actions', async () => {
  const repeatGuest = {
    key: 'phone-01811112222',
    account_id: null,
    phone_key: '01811112222',
    customer_name: 'Samira Guest',
    customer_phone: '01811112222',
    is_blocked: false,
    orders_count: 3,
    delivered_count: 2,
    cancelled_count: 0,
    open_count: 1,
    total_spent: 1500,
    open_value: 400,
    first_order_at_formatted: '01 Dec 2026',
    last_order_at_formatted: '07 Dec 2026',
    profile_url: '/admin/customers/profiles/phone-01811112222',
  };
  const missingPhoneGuest = {
    key: 'order-99',
    account_id: null,
    phone_key: '',
    customer_name: 'Missing Phone Buyer',
    customer_phone: 'N/A',
    is_blocked: false,
    orders_count: 1,
    delivered_count: 0,
    cancelled_count: 0,
    open_count: 1,
    total_spent: 0,
    open_value: 300,
    profile_url: '/admin/customers/profiles/order-99',
  };

  const app = await mount('CustomersIndex', {
    customers: { data: [repeatGuest, missingPhoneGuest], total: 2, links: [] },
    filters: { q: '', segment: 'guest', guest_stage: '', activity: '', risk: '', sort: 'recent', per_page: 20 },
    summary: { all: 2, guest: 2 },
    guestSummary: { total: 2, repeat: 1, first_time: 1, with_open_orders: 2, high_cancel: 0, blocked: 0, missing_phone: 1 },
    canBlockPhone: true,
    canUnblockPhone: false,
    canEdit: false,
  });
  try {
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Account status' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Joined date' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Guest buyer stage' }).length, 1);

    const spanTexts = app.renderer.root.findAllByType('span').map(node => node.children.join(''));
    assert.ok(spanTexts.includes('No valid phone'));

    const blockButtons = app.renderer.root.findAllByType('button').filter(btn => btn.children.join('') === 'Block phone');
    assert.ok(blockButtons.length >= 1);
    await app.click(blockButtons[0]);
    assert.equal(app.calls[0].method, 'post');
    assert.equal(app.calls[0].url, '/admin/customers/profiles/phone-01811112222/block-phone');

    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Guest buyer stage' }), 'repeat');
    await app.submit();
    assert.equal(app.calls[1].data.guest_stage, 'repeat');
  } finally { await app.close(); }

  const showApp = await mount('CustomerShow', {
    customer: { ...repeatGuest, is_blocked: true },
    orders: { data: [], links: [] },
    notes: { data: [] },
    abandonedCount: 2,
    canBlockPhone: false,
    canUnblockPhone: true,
    canViewAbandonedCarts: true,
  });
  try {
    const abnLink = showApp.renderer.root.findAllByType('a').find(link => link.props.href === '/admin/abandoned-checkouts?q=01811112222');
    assert.ok(abnLink);
    const unblockBtn = showApp.renderer.root.findAllByType('button').find(btn => btn.children.join('') === 'Unblock phone');
    assert.ok(unblockBtn);
    await showApp.click(unblockBtn);
    assert.equal(showApp.calls[0].method, 'delete');
    assert.equal(showApp.calls[0].url, '/admin/customers/profiles/phone-01811112222/unblock-phone');
  } finally { await showApp.close(); }
});

test('repeat segment renders repeat KPI strip, VIP badge, AOV, loyalty filters, and 1-click reorder links', async () => {
  const vipRepeat = {
    ...customer,
    customer_name: 'VIP Tariq',
    orders_count: 6,
    delivered_count: 5,
    cancelled_count: 1,
    open_count: 0,
    total_spent: 10000,
    avg_order_value: 2000,
    delivery_rate: 83,
    is_vip: true,
    latest_reorder_id: 91,
  };

  const app = await mount('CustomersIndex', {
    customers: { data: [vipRepeat], total: 1, links: [] },
    filters: { q: '', segment: 'repeat', buyer_type: '', repeat_tier: '', min_spent: '', activity: '', risk: '', sort: 'aov', per_page: 20 },
    summary: { all: 1, repeat: 1 },
    repeatSummary: { total: 1, vip: 1, registered: 1, guest: 0, dormant_90d: 0, with_open_orders: 0, high_cancel: 0 },
    canAddOrder: true,
  });
  try {
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Guest buyer stage' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Account status' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Buyer type' }).length, 1);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Loyalty tier' }).length, 1);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Minimum spend' }).length, 1);

    const spanTexts = app.renderer.root.findAllByType('span').map(node => node.children.join(''));
    assert.ok(spanTexts.includes('VIP (5 delivered)'));
    assert.ok(app.renderer.root.findAllByType('a').find(link => link.props.href === '/admin/orders/create?from_order=91'));

    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Loyalty tier' }), 'vip_5plus');
    await app.submit();
    assert.equal(app.calls[0].data.repeat_tier, 'vip_5plus');
  } finally { await app.close(); }

  const showApp = await mount('CustomerShow', {
    customer: vipRepeat,
    orders: { data: [{ id: 91, order_number: 'ORD-91', total: 2000, status: 'delivered', payment_method: 'cod', payment_status: 'paid', created_at_formatted: '07 Dec 2026' }], links: [] },
    notes: { data: [] },
    canViewOrders: true,
    canAddOrder: true,
  });
  try {
    const reorderLinks = showApp.renderer.root.findAllByType('a').filter(link => link.props.href === '/admin/orders/create?from_order=91');
    assert.ok(reorderLinks.length >= 2);
    const pTexts = showApp.renderer.root.findAllByType('p').map(p => p.children.join(''));
    assert.ok(pTexts.some(text => text.includes('Delivery completion rate: 83%')));
  } finally { await showApp.close(); }

  const readOnlyShow = await mount('CustomerShow', {
    customer: vipRepeat,
    orders: { data: [{ id: 91, order_number: 'ORD-91', total: 2000, status: 'delivered', payment_method: 'cod', payment_status: 'paid', created_at_formatted: '07 Dec 2026' }], links: [] },
    notes: { data: [] },
    canViewOrders: false,
    canAddOrder: false,
  });
  try {
    assert.equal(readOnlyShow.renderer.root.findAllByType('a').filter(link => link.props.href === '/admin/orders/create?from_order=91').length, 0);
  } finally { await readOnlyShow.close(); }
});

test('no_orders segment hides guest/activity filters, renders onboarding KPI strip + abandoned pill, and renders Create first order CTA', async () => {
  const lead = {
    ...customer,
    account_id: 31,
    key: 'account-31',
    customer_name: 'Stale Cart Lead',
    phone_key: '01733334444',
    customer_phone: '01733334444',
    orders_count: 0,
    delivered_count: 0,
    cancelled_count: 0,
    open_count: 0,
    total_spent: 0,
    is_active: true,
    email_verified: true,
    registered_at_formatted: '01 Oct 2026',
    abandoned_count: 1,
    abandoned_value: 1250,
    profile_url: '/admin/customers/profiles/account-31',
  };
  const missingPhoneLead = {
    ...lead,
    account_id: 32,
    key: 'account-32',
    customer_name: 'No Phone Prospect',
    phone_key: '',
    customer_phone: null,
    email_verified: false,
    is_active: false,
    abandoned_count: 0,
    abandoned_value: 0,
    profile_url: '/admin/customers/profiles/account-32',
  };

  const app = await mount('CustomersIndex', {
    customers: { data: [lead, missingPhoneLead], total: 2, links: [] },
    filters: { q: '', segment: 'no_orders', account_status: '', joined: '', phone_status: '', abandoned: '', risk: '', sort: 'registered_oldest', per_page: 20 },
    summary: { all: 2, no_orders: 2 },
    noOrdersSummary: { total: 2, active_verified: 1, pending_approval: 0, unverified: 1, missing_phone: 1, stale_30d: 1, with_abandoned: 1 },
    canViewAbandonedCarts: true,
    canAddOrder: true,
  });
  try {
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Guest buyer stage' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Customer activity' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Phone status' }).length, 1);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Abandoned cart status' }).length, 1);

    const spanTexts = app.renderer.root.findAllByType('span').map(node => node.children.join(''));
    assert.ok(spanTexts.includes('No phone'));
    assert.ok(app.renderer.root.findAllByType('a').some(link => link.props.href === '/admin/abandoned-checkouts?q=01733334444'));

    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Phone status' }), 'missing_phone');
    await app.submit();
    assert.equal(app.calls[0].data.phone_status, 'missing_phone');
  } finally { await app.close(); }

  const showApp = await mount('CustomerShow', {
    customer: lead,
    orders: { data: [], links: [] },
    notes: { data: [] },
    canAddOrder: true,
  });
  try {
    const firstOrderBtn = showApp.renderer.root.findAllByType('a').find(link => link.children.join('') === 'Create first order');
    assert.ok(firstOrderBtn);
    assert.equal(firstOrderBtn.props.href, '/admin/orders/create?customer_id=31');
  } finally { await showApp.close(); }
});

test('inactive segment hides guest/account_status/bulk-deactivate and warns on blocked or unverified activation', async () => {
  const riskyInactive = {
    ...customer,
    account_id: 41,
    key: 'account-41',
    customer_name: 'Blocked Unverified Buyer',
    is_active: false,
    is_blocked: true,
    email_verified: false,
    orders_count: 1,
    delivered_count: 0,
    cancelled_count: 1,
    open_count: 0,
    total_spent: 0,
    profile_url: '/admin/customers/profiles/account-41',
  };

  const confirmMessages = [];
  const originalConfirm = globalThis.window.showConfirm;
  globalThis.window.showConfirm = (message, confirm) => {
    confirmMessages.push(message);
    confirm();
  };

  const app = await mount('CustomersIndex', {
    customers: { data: [riskyInactive], total: 1, links: [] },
    filters: { q: '', segment: 'inactive', inactive_reason: '', joined: '', phone_status: '', activity: '', risk: '', sort: 'registered_oldest', per_page: 20 },
    summary: { all: 1, inactive: 1 },
    inactiveSummary: { total: 1, pending_approval: 0, unverified: 1, deactivated_buyers: 1, blocked: 1, stale_30d: 0 },
    canEdit: true,
    canDelete: true,
  });
  try {
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Account status' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Guest buyer stage' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Inactive reason' }).length, 1);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Phone status' }).length, 1);

    await act(async () => app.renderer.root.findAllByProps({ 'aria-label': 'Select customer Blocked Unverified Buyer' })[0].props.onChange());
    const buttons = app.renderer.root.findAllByType('button').map(btn => btn.children.join(''));
    assert.ok(buttons.includes('Activate selected'));
    assert.ok(!buttons.includes('Deactivate selected'));

    await app.click(app.renderer.root.findAllByType('button').find(btn => btn.children.join('') === 'Activate selected'));
    assert.equal(confirmMessages.length, 1);
    assert.ok(confirmMessages[0].includes('1 blocked phone(s)'));
    assert.ok(confirmMessages[0].includes('1 unverified email(s)'));
    assert.equal(app.calls[0].url, '/admin/customers/bulk');
    assert.deepEqual(app.calls[0].data, { ids: [41], bulk_action: 'activate' });

    await app.change(app.renderer.root.findByProps({ 'aria-label': 'Inactive reason' }), 'deactivated_buyers');
    await app.submit();
    assert.equal(app.calls[1].data.inactive_reason, 'deactivated_buyers');
  } finally {
    globalThis.window.showConfirm = originalConfirm;
    await app.close();
  }

  const showApp = await mount('CustomerShow', {
    customer: riskyInactive,
    orders: { data: [], links: [] },
    notes: { data: [] },
    canEdit: true,
  });
  try {
    await appClickActivate(showApp);
    const pTexts = showApp.renderer.root.findAllByType('p').map(p => p.children.join(''));
    assert.ok(pTexts.some(text => text.includes('Blocked Phones')));
    assert.ok(pTexts.some(text => text.includes('email OTP verification')));
  } finally { await showApp.close(); }
});

async function appClickActivate(showApp) {
  const activateBtn = showApp.renderer.root.findAllByType('button').find(btn => btn.children.join('') === 'Activate');
  await showApp.click(activateBtn);
}

test('ReviewsIndex renders reviewSummary KPI strip, upgraded filters, chips, thumbnail, cross-links, and flash banner', async () => {
  const app = await mount('ReviewsIndex', {
    flash: { success: 'Approved 2 review(s).' },
    filters: { status: 'all', rating: 'low', date_filter: '7d', q: 'SKU-PNJ', product_id: 9 },
    productFilter: { id: 9, name: 'Premium Panjabi', sku: 'SKU-PNJ' },
    reviewSummary: { total_matching: 4, avg_rating: 3.5, verified_count: 3, low_rating_count: 2, recent_7d: 4 },
    counts: { pending: 2, approved: 1, rejected: 1, all: 4 },
    canExecute: true,
    canDelete: true,
    canViewProducts: true,
    canViewCustomers: true,
    reviews: {
      data: [{
        id: 12,
        user_id: 55,
        rating: 2,
        status: 'pending',
        author_name: 'Karim Buyer',
        author_email: 'karim@example.test',
        title: 'Loose stitch',
        body: 'Fabric is nice but stitch came loose.',
        is_verified_purchase: true,
        created_at_formatted: 'Dec 7, 2026',
        approved_at_formatted: null,
        product: {
          id: 9,
          name: 'Premium Panjabi',
          sku: 'SKU-PNJ',
          image_url: '/storage/panjabi.jpg',
        },
        user: {
          id: 55,
          name: 'Karim Uddin',
          phone: '01711223344',
        },
      }],
      links: [],
      total: 1,
    },
  });
  try {
    const text = JSON.stringify(app.renderer.toJSON());
    assert.ok(text.includes('Approved 2 review(s).'));
    assert.ok(text.includes('Average Rating'));
    assert.ok(text.includes('Verified Purchases'));
    assert.ok(text.includes('Low Ratings (1'));
    assert.ok(text.includes('Last 7 Days'));
    assert.ok(text.includes('SKU-PNJ'));
    assert.ok(app.renderer.root.findAllByType('select').some(sel =>
      sel.findAllByType('option').some(opt => opt.children.join('').includes('Last 7 days'))
    ));
    assert.ok(app.renderer.root.findAllByType('select').some(sel =>
      sel.findAllByType('option').some(opt => opt.props.value === 'low')
    ));
    assert.ok(app.renderer.root.findAllByType('img').some(img => img.props.src === '/storage/panjabi.jpg'));
    const hrefs = app.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.ok(hrefs.some(href => href && href.includes('/admin/products/9/edit')));
    assert.ok(hrefs.some(href => href && href.includes('/admin/customers/profiles/account-55')));
  } finally { await app.close(); }
});

test('ReviewsIndex enforces granular RBAC gating for read-only, execute-only, and delete-only moderators', async () => {
  const sampleReview = {
    id: 21,
    user_id: null,
    rating: 4,
    status: 'pending',
    author_name: 'Guest Reviewer',
    author_email: 'guest@example.test',
    title: 'Good quality',
    body: 'Delivered on time.',
    is_verified_purchase: false,
    created_at_formatted: 'Dec 7, 2026',
    product: { id: 3, name: 'Classic Mug', sku: 'SKU-MUG' },
  };
  const baseProps = {
    filters: { status: 'pending' },
    counts: { pending: 1, approved: 0, rejected: 0, all: 1 },
    reviews: { data: [sampleReview], links: [], total: 1 },
  };

  const readOnly = await mount('ReviewsIndex', { ...baseProps, canExecute: false, canDelete: false });
  try {
    assert.equal(readOnly.renderer.root.findAllByProps({ type: 'checkbox' }).length, 0);
    const buttons = readOnly.renderer.root.findAllByType('button').map(b => b.children.join(''));
    assert.ok(!buttons.includes('Approve') && !buttons.includes('Reject') && !buttons.includes('Delete'));
  } finally { await readOnly.close(); }

  const executeOnly = await mount('ReviewsIndex', { ...baseProps, canExecute: true, canDelete: false });
  try {
    assert.ok(executeOnly.renderer.root.findAllByProps({ type: 'checkbox' }).length > 0);
    const buttons = executeOnly.renderer.root.findAllByType('button').map(b => b.children.join(''));
    assert.ok(buttons.includes('Approve') && buttons.includes('Reject') && !buttons.includes('Delete'));
    await act(async () => executeOnly.renderer.root.findByProps({ 'aria-label': 'Select review 21' }).props.onChange());
    const bulkOptions = executeOnly.renderer.root.findByProps({ 'aria-label': 'Review bulk action' }).findAllByType('option').map(o => o.props.value);
    assert.ok(bulkOptions.includes('approve') && bulkOptions.includes('reject') && !bulkOptions.includes('delete'));
  } finally { await executeOnly.close(); }

  const deleteOnly = await mount('ReviewsIndex', { ...baseProps, canExecute: false, canDelete: true });
  try {
    assert.ok(deleteOnly.renderer.root.findAllByProps({ type: 'checkbox' }).length > 0);
    const buttons = deleteOnly.renderer.root.findAllByType('button').map(b => b.children.join(''));
    assert.ok(!buttons.includes('Approve') && !buttons.includes('Reject') && buttons.includes('Delete'));
    await act(async () => deleteOnly.renderer.root.findByProps({ 'aria-label': 'Select review 21' }).props.onChange());
    const bulkOptions = deleteOnly.renderer.root.findByProps({ 'aria-label': 'Review bulk action' }).findAllByType('option').map(o => o.props.value);
    assert.ok(!bulkOptions.includes('approve') && !bulkOptions.includes('reject') && bulkOptions.includes('delete'));
  } finally { await deleteOnly.close(); }
});

test('ReviewsIndex hides empty select-all, skips details on short bodies, supports product quick filters, and sets form id/name', async () => {
  const emptyApp = await mount('ReviewsIndex', {
    filters: { status: 'pending', q: '', rating: '', purchase: '', date_filter: '', product_id: '', sort: 'newest', per_page: 20 },
    counts: { pending: 0, approved: 0, rejected: 0, all: 0 },
    reviews: { data: [], links: [], total: 0 },
    canExecute: true,
    canDelete: true,
  });
  try {
    assert.equal(emptyApp.renderer.root.findAllByProps({ type: 'checkbox' }).length, 0, 'Empty state must not show select-all checkbox');
    assert.equal(emptyApp.renderer.root.findAllByType('h1').length, 0, 'Inner page header uses h2 rather than duplicate h1');
    const searchInput = emptyApp.renderer.root.findByProps({ 'aria-label': 'Search reviews' });
    assert.equal(searchInput.props.id, 'reviews-filter-q');
    assert.equal(searchInput.props.name, 'q');
    const ratingSelect = emptyApp.renderer.root.findByProps({ 'aria-label': 'Review rating' });
    assert.equal(ratingSelect.props.id, 'reviews-filter-rating');
    assert.equal(ratingSelect.props.name, 'rating');
    assert.ok(ratingSelect.findAllByType('option').some(o => o.children.join('') === '1 star'));

    const approvedTab = emptyApp.renderer.root.findByProps({ 'aria-label': 'Review segments' }).findAllByType('button').find(b => b.children.join('').includes('Approved'));
    await emptyApp.click(approvedTab);
    assert.deepEqual(emptyApp.calls[0].data, { status: 'approved' });
  } finally { await emptyApp.close(); }

  const shortApp = await mount('ReviewsIndex', {
    filters: { status: 'pending' },
    counts: { pending: 1, approved: 0, rejected: 0, all: 1 },
    canExecute: true,
    canDelete: true,
    canViewProducts: true,
    reviews: {
      data: [{
        id: 33,
        rating: 5,
        status: 'pending',
        author_name: 'Short Reviewer',
        body: 'Fast delivery and crisp fabric.',
        is_verified_purchase: true,
        created_at_formatted: '24 Dec 2026',
        product: { id: 77, name: 'Test Polo', sku: 'POL-77', url_key: 'test-polo-pol-77' },
      }],
      links: [],
      total: 1,
    },
  });
  try {
    assert.equal(shortApp.renderer.root.findAllByType('details').length, 0, 'Short reviews should not render duplicate details toggle');
    const storeLink = shortApp.renderer.root.findAllByType('a').find(a => (a.props.href || '').includes('/product/test-polo-pol-77'));
    assert.ok(storeLink);
    const filterProductBtn = shortApp.renderer.root.findAllByType('button').find(b => b.children.join('').includes('Filter this product'));
    assert.ok(filterProductBtn);
    await shortApp.click(filterProductBtn);
    assert.deepEqual(shortApp.calls[0].data, { status: 'pending', product_id: '77' });
  } finally { await shortApp.close(); }
});
