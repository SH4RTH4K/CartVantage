import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function loadComponent(relPath, exportName, extraContext = {}) {
  const filename = new URL(relPath, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const calls = [];
  const originals = { get: router.get, patch: router.patch, post: router.post, delete: router.delete };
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
    imageUrl: path => path,
    fileToBase64: async () => 'data:image/png;base64,AAAA',
    useForm: init => ({
      data: { ...init },
      setData: () => {},
      post: () => {},
      put: () => {},
      delete: () => {},
      processing: false,
      errors: {},
    }),
    window: {},
    ...extraContext,
  });

  vm.runInContext(`${code}\nglobalThis.Component = ${exportName};`, context);
  return {
    Component: context.Component,
    calls,
    restore: () => Object.assign(router, originals),
  };
}

const sampleBanners = {
  data: [
    {
      id: 11,
      title: 'Eid Flash Hero',
      subtitle: 'Up to 40% off',
      badge: 'New Drop',
      placement: 'hero',
      style: 'emerald',
      position: 1,
      is_active: true,
      image: 'banners/eid.jpg',
      image_position: 'center-center',
      image_orientation: 'landscape',
      link_url: '',
      product_id: 77,
      product: {
        id: 77,
        name: 'Pure Silk Panjabi',
        sku: 'PNJ-077',
        is_published: false,
        stock_quantity: 0,
        sourced_stock_quantity: 5,
      },
    },
  ],
  links: [],
  total: 1,
  from: 1,
  to: 1,
};

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node.children)) return node.children.map(collectText).join(' ');
  return '';
}

test('banners index hides unpermitted add, bulk controls, toggles, edit/delete actions, and product links', async () => {
  const { Component, restore } = await loadComponent('../../resources/js/Pages/Admin/Banners/Index.jsx', 'BannersIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        banners: sampleBanners,
        placements: { hero: 'Hero Slider', hero_side: 'Hero Side Cards', middle: 'Middle Banner' },
        styles: { emerald: 'Emerald', rose: 'Rose' },
        categories: [],
        filters: {},
        summary: { total: 1, active: 1, hidden: 0, hero: 1, hero_side: 0, middle: 0, with_product: 1 },
        canAdd: false,
        canEdit: false,
        canDelete: false,
        canViewProducts: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/banners/create'), false);
    assert.equal(hrefs.some(h => h.includes('/edit')), false);
    assert.equal(hrefs.some(h => h.includes('/admin/products/77/edit')), false);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    const buttonLabels = renderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttonLabels.some(t => t === 'Edit' || t === 'Delete' || t === 'Active' || t === 'Hidden'), false);

    const text = collectText(renderer.root);
    assert.match(text, /Read-only view/);
    assert.match(text, /Pure Silk Panjabi/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('banners index renders summary cards, linked product edit link, filter chips, and bulk status actions', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/Banners/Index.jsx', 'BannersIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        banners: sampleBanners,
        placements: { hero: 'Hero Slider', hero_side: 'Hero Side Cards', middle: 'Middle Banner' },
        styles: { emerald: 'Emerald', rose: 'Rose' },
        categories: [{ id: 5, label: 'Menswear / Panjabi' }],
        filters: { q: 'Eid', banner_status: 'active', sort: 'title_asc' },
        summary: { total: 4, active: 3, hidden: 1, hero: 2, hero_side: 1, middle: 1, with_product: 2 },
        canAdd: true,
        canEdit: true,
        canDelete: true,
        canViewProducts: true,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/banners/create'), true);
    assert.equal(hrefs.includes('/admin/banners/11/edit'), true);
    assert.equal(hrefs.includes('/admin/products/77/edit'), true);

    const text = collectText(renderer.root);
    assert.match(text, /2 linked/);
    assert.match(text, /Unpublished/);
    assert.match(text, /Search: "Eid"/);

    // Select banner #11 row checkbox (skip select-all at index 0)
    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 3); // header + desktop row + mobile card
    await act(async () => {
      checkboxes[1].props.onChange({ target: { checked: true } });
    });

    const bulkHideBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Set Inactive'));
    assert.ok(bulkHideBtn);

    await act(async () => {
      bulkHideBtn.props.onClick();
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'patch');
    assert.equal(calls[0].url, '/admin/banners/bulk-status');
    assert.deepEqual(calls[0].data, { ids: [11], bulk_action: 'deactivate' });
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('banner form respects canViewBanners and canDelete flags', async () => {
  const { Component, restore } = await loadComponent('../../resources/js/Pages/Admin/Banners/Form.jsx', 'BannerForm');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        banner: { id: 11, title: 'Eid Banner', placement: 'hero', style: 'emerald', is_active: true, position: 1 },
        products: [],
        placements: { hero: 'Hero Slider' },
        styles: { emerald: 'Emerald' },
        canViewBanners: false,
        canDelete: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/banners'), false);

    const buttons = renderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttons.includes('Delete'), false);
    assert.equal(buttons.includes('Update Banner'), true);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});
