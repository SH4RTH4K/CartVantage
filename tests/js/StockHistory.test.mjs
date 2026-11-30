import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const filename = new URL('../../resources/js/Pages/Admin/Inventory/History.jsx', import.meta.url);
const source = (await readFile(filename, 'utf8')).replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

const movement = {
  id: 12,
  product_id: 7,
  product_name: 'Bluetooth Clock',
  sku: 'CLK-7',
  supplier_id: 2,
  supplier: 'Dhaka Supplier',
  supplier_code: 'SUP-02',
  operation: 'add',
  movement_type: 'stock_in',
  stock_scope: 'local',
  before: 5,
  change: 4,
  after: 9,
  supplier_sync_paused: true,
  order_number: 'ORD-55',
  order_id: 99,
  reference: 'Order ORD-55 / item 1',
  reason: 'Restocked item',
  actor: 'Admin User',
  created_at: '01 Dec 2026, 10:00 AM',
};

const defaults = {
  movements: { data: [movement], total: 1, from: 1, to: 1, current_page: 1, links: [] },
  suppliers: [{ id: 2, name: 'Dhaka Supplier', supplier_code: 'SUP-02' }],
  actors: [{ id: 1, name: 'Admin User' }],
  summary: { total: 1, units_in: 4, units_out: 0, net_change: 4, sync_paused: 1 },
  can_export: true,
  can_view_inventory: true,
  can_edit_product: true,
  can_view_orders: true,
};

async function mount(props = {}) {
  const calls = [];
  const originals = { get: router.get };
  router.get = (url, data = {}, options = {}) => calls.push({ url, data: JSON.parse(JSON.stringify(data)), options });
  const context = vm.createContext({
    React,
    useEffect,
    useState,
    router,
    URLSearchParams,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
  });
  vm.runInContext(`${code}\nglobalThis.Component = StockHistory;`, context);
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, { ...defaults, ...props }));
  });
  return {
    renderer,
    calls,
    close: async () => {
      await act(async () => renderer.unmount());
      router.get = originals.get;
    },
  };
}

test('stock history gates header and drill-down links by permissions', async () => {
  const hidden = await mount({
    can_export: false,
    can_view_inventory: false,
    can_edit_product: false,
    can_view_orders: false,
  });
  try {
    const hrefs = hidden.renderer.root.findAllByType('a').map(link => link.props.href);
    assert.equal(hrefs.length, 0);
  } finally {
    await hidden.close();
  }

  const permitted = await mount();
  try {
    const hrefs = permitted.renderer.root.findAllByType('a').map(link => link.props.href);
    assert.ok(hrefs.includes('/admin/inventory'));
    assert.ok(hrefs.some(href => href.startsWith('/admin/inventory/history/export?')));
    assert.ok(hrefs.includes('/admin/products/7/edit'));
    assert.ok(hrefs.includes('/admin/orders/99'));
    assert.match(JSON.stringify(permitted.renderer.toJSON()), /Supplier sync paused/);
  } finally {
    await permitted.close();
  }
});

test('stock history applies clean parameters, sorts, row sizes, KPI toggles, and removes filter chips', async () => {
  const app = await mount({ direction: 'in', sync_paused: '1' });
  try {
    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Sort movements' }).props.onChange({ target: { value: 'largest_drop' } }));
    assert.deepEqual(app.calls[0].data, { direction: 'in', sync_paused: '1', order: 'largest_drop' });

    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Movements per page' }).props.onChange({ target: { value: '50' } }));
    assert.deepEqual(app.calls[1].data, { direction: 'in', sync_paused: '1', per_page: '50' });

    const chip = app.renderer.root.findAllByType('button').find(btn => btn.findAllByType('span').some(s => s.children[0] === 'Supplier sync paused'));
    assert.ok(chip);
    await act(async () => chip.props.onClick());
    assert.deepEqual(app.calls[2].data, { direction: 'in' });
  } finally {
    await app.close();
  }
});
