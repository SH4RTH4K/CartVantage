import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function loadFlashSale() {
  const filename = new URL('../../resources/js/Pages/Admin/FlashSale/Index.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const calls = [];
  const originals = { get: router.get, post: router.post, put: router.put, delete: router.delete };
  for (const m of Object.keys(originals)) {
    router[m] = (url, data = {}, options = {}) => {
      calls.push({ method: m, url, data: JSON.parse(JSON.stringify(data)), options });
    };
  }

  const context = vm.createContext({
    React,
    useEffect,
    useState,
    router,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
    imageUrl: path => path || '/placeholder.png',
    window: {},
  });

  vm.runInContext(`${code}\nglobalThis.Component = FlashSaleIndex;`, context);
  return {
    Component: context.Component,
    calls,
    restore: () => Object.assign(router, originals),
  };
}

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node.children)) return node.children.map(collectText).join(' ');
  return '';
}

const flashSample = [
  {
    id: 1,
    name: 'Flash Silk Shirt',
    sku: 'SH-001',
    regular_price: 1800,
    sale_price: 1200,
    is_published: false,
    stock_quantity: 0,
    sourced_stock_quantity: 5,
    variants_stock_sum: 0,
    category: { name: 'Apparel' },
    images: [{ path: 'products/1.jpg', is_primary: true }],
  },
  {
    id: 10,
    name: 'Flash Watch',
    sku: 'WT-010',
    regular_price: 2500,
    sale_price: 2000,
    is_published: true,
    stock_quantity: 4,
    sourced_stock_quantity: 0,
    variants_stock_sum: 0,
    category: { name: 'Accessories' },
    images: [],
  },
];

const availableSample = {
  data: [
    {
      id: 2,
      name: 'Available Kurta',
      sku: 'KR-002',
      regular_price: 1500,
      sale_price: 1000,
      is_published: true,
      stock_quantity: 7,
      sourced_stock_quantity: 0,
      variants_stock_sum: 0,
      category: { name: 'Menswear' },
      images: [],
    },
  ],
  links: [],
  total: 1,
};

test('flash sale hides write controls, timer inputs, checkboxes, settings link, and product edit links in read-only mode', async () => {
  const { Component, restore } = await loadFlashSale();
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        flashProducts: flashSample,
        available: availableSample,
        categories: [{ id: 1, name: 'Apparel' }],
        filters: {},
        summary: { flash_total: 2, flash_live: 1, flash_needs_attention: 1, available_total: 1 },
        endsAt: '2026-12-31 23:59:00',
        canAdd: false,
        canEdit: false,
        canDelete: false,
        canViewProducts: false,
        canViewSettings: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/settings'), false);
    assert.equal(hrefs.some(h => h.includes('/admin/products/')), false);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    const dtInputs = renderer.root.findAllByType('input').filter(i => i.props.type === 'datetime-local');
    assert.equal(dtInputs.length, 0);

    const buttons = renderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttons.some(t => ['Save', 'Remove', 'Remove selected', '+ Add', 'Add selected', '↑', '↓'].includes(t)), false);

    const text = collectText(renderer.root);
    assert.match(text, /Read-only view/);
    assert.match(text, /2026-12-31 23:59:00/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('flash sale shows alerts, homepage metadata, filter chips, bulk add, and reorder payload', async () => {
  const { Component, calls, restore } = await loadFlashSale();
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        flashProducts: flashSample,
        available: availableSample,
        categories: [{ id: 5, name: 'Apparel / Menswear' }],
        filters: { q: 'Silk', sort: 'discount_desc' },
        summary: { flash_total: 2, flash_live: 1, flash_needs_attention: 1, available_total: 12 },
        homepageLimit: 8,
        homepageFlashSaleEnabled: false,
        homepageFlashSaleOrder: 'manual',
        canAdd: true,
        canEdit: true,
        canDelete: true,
        canViewProducts: true,
        canViewSettings: true,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/settings'), true);
    assert.equal(hrefs.includes('/admin/products/1/edit'), true);
    assert.equal(hrefs.includes('/admin/products/2/edit'), true);

    const text = collectText(renderer.root);
    assert.match(text, /Homepage Flash Sale section is currently hidden/);
    assert.match(text, /Shows up to\s+8\s+\(\s*Manual\s+order\)/);
    assert.match(text, /Unpublished/);
    assert.match(text, /Sourced \(5\)/);
    assert.match(text, /Search: "Silk"/);

    // Trigger manual reorder down (↓) on first Flash Sale item (moves #1 below #10)
    const downBtns = renderer.root.findAllByType('button').filter(b => collectText(b).trim() === '↓');
    assert.ok(downBtns.length >= 1);
    await act(async () => {
      downBtns[0].props.onClick();
    });

    assert.equal(calls[0].method, 'put');
    assert.equal(calls[0].url, '/admin/flash-sale/reorder');
    assert.deepEqual(calls[0].data, { order: [10, 1] });

    // Select Available product #2 (last checkbox in list) and click Add selected
    const availCheckboxes = renderer.root.findAllByType('input').filter(
      i => i.props.type === 'checkbox' && i.props['aria-label'] === 'Select Available Kurta'
    );
    assert.ok(availCheckboxes.length >= 1);
    await act(async () => {
      availCheckboxes[0].props.onChange();
    });

    const addSelectedBtn = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Add selected');
    await act(async () => {
      addSelectedBtn.props.onClick();
    });

    assert.equal(calls[1].method, 'post');
    assert.equal(calls[1].url, '/admin/flash-sale/bulk');
    assert.deepEqual(calls[1].data, { ids: [2], bulk_action: 'add' });
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});
