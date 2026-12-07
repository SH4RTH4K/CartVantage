import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';
import { whatsappNumber } from '../../resources/js/lib/utils.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { showConfirm(msg, cb) { cb(); } };

async function mountAbandonedIndex(props = {}, pageProps = {}) {
  const filename = new URL('../../resources/js/Pages/Admin/AbandonedCheckouts/Index.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace('export default function AbandonedCheckoutsIndex', 'function AbandonedCheckoutsIndex');
  const transformed = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const routerCalls = [];
  const router = {
    get: (...args) => routerCalls.push(['get', ...args]),
    post: (...args) => routerCalls.push(['post', ...args]),
    patch: (...args) => routerCalls.push(['patch', ...args]),
    delete: (...args) => routerCalls.push(['delete', ...args]),
  };

  const context = vm.createContext({
    React,
    useState,
    useEffect,
    router,
    usePage: () => ({
      props: {
        app: { name: 'CartVantage' },
        flash: {},
        errors: {},
        auth: { user: { role: 'admin', is_super_admin: true } },
        ...pageProps,
      },
    }),
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('div', {}, children),
    whatsappNumber,
    window: globalThis.window,
  });

  vm.runInContext(`${transformed.code}\nglobalThis.Component = AbandonedCheckoutsIndex;`, context);
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      checkouts: { data: [], total: 0, links: [], current_page: 1 },
      stats: { total_abandoned: 2, total_abandoned_amount: 3200, total_recovered: 1, total_recovered_amount: 900, callable_active: 1 },
      ...props,
    }));
  });

  return {
    renderer,
    routerCalls,
    close: async () => { await act(async () => renderer.unmount()); },
  };
}

const sampleItem = {
  id: 41,
  customer_name: 'Nusrat Jahan',
  customer_phone: '01712345678',
  customer_email: 'nusrat@example.test',
  shipping_address: 'Banani, Dhaka',
  cart_total: 1850,
  cart_items: [{ name: 'Silk Scarf', qty: 2, variant: 'Color: Teal' }],
  is_recovered: false,
  phone_is_valid: true,
  has_recent_order: true,
  admin_note: 'Follow up evening',
  last_active_at: '2026-12-07T10:00:00Z',
  last_active_formatted: '07 Dec 2026, 04:00 PM',
};

test('AbandonedCheckouts renders search/filters, tel link, recent order badge, errors banner, and bulk actions', async () => {
  const app = await mountAbandonedIndex(
    {
      checkouts: { data: [sampleItem], total: 1, from: 1, to: 1, links: [], current_page: 1 },
      filter: 'active',
      q: 'Banani',
      phoneStatus: 'callable',
      canEdit: true,
      canExecute: true,
      canDelete: true,
      canAddOrder: true,
    },
    { errors: { items: 'Silk Scarf only has 0 in stock.' } }
  );

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.ok(json.includes('Recent order exists'));
    assert.ok(json.includes('Silk Scarf only has 0 in stock.'));
    assert.ok(json.includes('Callable Leads'));
    assert.ok(app.renderer.root.findAllByType('a').some(a => a.props.href === 'tel:01712345678'));
    assert.ok(app.renderer.root.findAllByType('a').some(a => String(a.props.href).startsWith('/admin/abandoned-checkouts/export')));
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Phone readiness' }).props.value, 'callable');

    const searchInput = app.renderer.root.findByProps({ 'aria-label': 'Search abandoned checkouts' });
    assert.equal(searchInput.props.value, 'Banani');

    const createButtons = app.renderer.root.findAllByType('button').filter(b => b.props.title?.includes('Create Order'));
    assert.ok(createButtons.length >= 1);
    await act(async () => createButtons[0].props.onClick());
    assert.deepEqual(app.routerCalls[0], ['post', '/admin/abandoned-checkouts/41/create-order']);
  } finally {
    await app.close();
  }
});

test('AbandonedCheckouts hides write, export, and create-order actions when capabilities are absent', async () => {
  const app = await mountAbandonedIndex({
    checkouts: { data: [sampleItem], total: 1, from: 1, to: 1, links: [], current_page: 1 },
    canEdit: false,
    canExecute: true,
    canDelete: false,
    canAddOrder: false,
  });

  try {
    assert.equal(app.renderer.root.findAllByType('button').some(b => b.props.title?.includes('Create Order')), false);
    assert.equal(app.renderer.root.findAllByType('button').some(b => b.props.children === 'Save Note'), false);
    assert.equal(app.renderer.root.findAllByProps({ title: 'Delete Record' }).length, 0);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Select abandoned cart 41' }).length, 0);
  } finally {
    await app.close();
  }
});
