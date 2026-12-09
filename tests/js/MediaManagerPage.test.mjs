import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useMemo, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function renderMediaPage(props = {}) {
  const filename = new URL('../../resources/js/Pages/Admin/Media/Index.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const calls = [];
  const originals = { get: router.get, post: router.post, delete: router.delete };
  for (const m of Object.keys(originals)) {
    router[m] = (url, data = {}, options = {}) => {
      calls.push({ method: m, url, data: JSON.parse(JSON.stringify(data || {})), options });
    };
  }

  let alertCalled = false;
  const context = vm.createContext({
    React,
    useEffect,
    useMemo,
    useState,
    router,
    usePage: () => ({ props: { flash: {}, errors: {} } }),
    Head: () => null,
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
    imageUrl: path => (String(path || '').startsWith('http') ? path : `/${String(path || '').replace(/^\/+/, '')}`),
    fileToBase64: async () => 'data:image/png;base64,AAAA',
    navigator: { clipboard: { writeText: async () => {} } },
    window: {
      location: { origin: 'https://taqilife.test' },
      addEventListener: () => {},
      removeEventListener: () => {},
      showConfirm: (_msg, fn) => fn(),
    },
    alert: () => { alertCalled = true; },
  });

  vm.runInContext(`${code}\nglobalThis.Component = MediaIndex;`, context);
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, props));
  });

  return {
    renderer,
    calls,
    wasAlertCalled: () => alertCalled,
    close: async () => {
      Object.assign(router, originals);
      await act(async () => renderer.unmount());
    },
  };
}

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children || []);
}

const sampleImages = {
  data: [
    {
      id: 101,
      path: 'uploads/suppliers/punjabi-master.webp',
      alt: 'Luxury Punjabi Front',
      is_primary: true,
      position: 0,
      health_status: 'ok',
      health_error: null,
      created_at: '09 Dec 2026',
      source_origin: 'mirrored_supplier',
      source_label: 'Mirrored Supplier Master',
      source_url: 'https://cdn.supplier.test/punjabi.jpg',
      source_host: 'cdn.supplier.test',
      supplier_name: 'Mohasagor API',
      supplier_code: 'SUP-909',
      banner_usage: [{ id: 12, title: 'Eid Hero', placement: 'hero', position: 1, is_active: true }],
      category_usage: [{ id: 5, name: 'Panjabi', slug: 'panjabi', is_active: true }],
      variant_usage: [{ id: 77, product_id: 260, product_name: "Men's Cotton luxury Punjabi", type: 'Size', value: '42' }],
      setting_usage: [{ key: 'logo', label: 'Storefront Logo' }],
      shared_products: [{ image_id: 109, product_id: 261, name: 'Sibling Punjabi', sku: '000261', is_primary: false, is_published: true }],
      total_references: 6,
      product: {
        id: 260,
        name: "Men's Cotton luxury Punjabi",
        sku: '000260',
        source_type: 'dropshipping',
        category_name: "Men's Fashion › Panjabi",
        is_published: true,
        stock_quantity: 30,
      },
    },
    {
      id: 102,
      path: 'uploads/products/punjabi-back.webp',
      alt: 'Luxury Punjabi Back',
      is_primary: false,
      position: 1,
      health_status: 'ok',
      health_error: null,
      created_at: '09 Dec 2026',
      source_origin: 'product_upload',
      source_label: 'Product Gallery Upload',
      source_url: null,
      source_host: null,
      supplier_name: null,
      supplier_code: null,
      banner_usage: [],
      category_usage: [],
      variant_usage: [],
      setting_usage: [],
      shared_products: [],
      total_references: 1,
      product: {
        id: 260,
        name: "Men's Cotton luxury Punjabi",
        sku: '000260',
        source_type: 'manual',
        category_name: "Men's Fashion › Panjabi",
        is_published: true,
        stock_quantity: 30,
      },
    },
  ],
  links: [],
};

test('selecting Media image opens Inspector with source origin, product SKU, cross-module usage & allows same-product multi-select without alerts', async () => {
  const view = await renderMediaPage({
    images: sampleImages,
    summary: { total: 2, assigned: 2, unassigned: 0, dropship_or_mirrored: 1, in_banners: 1, issues: 0 },
    total: 2,
    canAdd: true,
    canDelete: true,
    canExecute: true,
    canViewProducts: true,
    canViewBanners: true,
    canViewCategories: true,
    canViewDropshipping: true,
    canViewSettings: true,
  });

  try {
    // Card captions always visible without hover
    const initialText = collectText(view.renderer.toJSON());
    assert.match(initialText, /Mirrored Supplier Master/);
    assert.match(initialText, /#000260/);

    // Click Inspect button on card 101 -> shows desktop Inspector + mobile dialog cleanly
    const inspectBtn = view.renderer.root.findByProps({ 'aria-label': 'Inspect image 101' });
    await act(async () => inspectBtn.props.onClick({ stopPropagation: () => {} }));

    const inspector = view.renderer.root.findAll(n => n.props?.['data-inspector-image-id'] === 101)[0];
    assert.ok(inspector);
    const inspectorText = collectText(inspector);
    assert.match(inspectorText, /Mohasagor API\s+\(SUP-909\)/);
    assert.match(inspectorText, /cdn\.supplier\.test/);
    assert.match(inspectorText, /Sibling Punjabi/);
    assert.match(inspectorText, /Size\s*:\s*42/);
    assert.match(inspectorText, /Eid Hero/);
    assert.match(inspectorText, /Storefront Logo/);

    const links = inspector.findAllByType('a').map(a => a.props.href);
    assert.ok(links.includes('/admin/products/260/edit'));
    assert.ok(links.includes('/admin/categories/5/edit'));
    assert.ok(links.includes('/admin/banners?q=%2312'));
    assert.ok(links.includes('/admin/settings'));
    assert.ok(links.includes('/admin/dropshipping/imported'));

    // Select both images of the same product without native alert() blocking, then bulk delete via POST /admin/media/bulk-delete
    const selectAllBtn = view.renderer.root.findAllByType('button').find(b => collectText(b).includes('Select all on page'));
    await act(async () => selectAllBtn.props.onClick());
    assert.equal(view.wasAlertCalled(), false);
    assert.match(collectText(view.renderer.toJSON()), /2\s+selected/);

    const bulkDelBtn = view.renderer.root.findAllByType('button').find(b => collectText(b) === 'Delete selected');
    await act(async () => bulkDelBtn.props.onClick());
    assert.deepEqual(view.calls[0], {
      method: 'post',
      url: '/admin/media/bulk-delete',
      data: { ids: [101, 102] },
      options: view.calls[0].options,
    });
  } finally {
    await view.close();
  }
});

test('Media Manager gates upload, delete, banner creation and drill-down links by permissions', async () => {
  const view = await renderMediaPage({
    images: sampleImages,
    total: 2,
    canAdd: false,
    canDelete: false,
    canExecute: false,
    canViewProducts: false,
    canViewBanners: false,
    canViewCategories: false,
    canViewDropshipping: false,
    canViewSettings: false,
  });

  try {
    const inspectBtn = view.renderer.root.findByProps({ 'aria-label': 'Inspect image 101' });
    await act(async () => inspectBtn.props.onClick({ stopPropagation: () => {} }));
    const selectAllBtn = view.renderer.root.findAllByType('button').find(b => collectText(b).includes('Select all on page'));
    await act(async () => selectAllBtn.props.onClick());

    const text = collectText(view.renderer.toJSON());
    assert.doesNotMatch(text, /Upload Image/);
    assert.doesNotMatch(text, /Delete selected/);
    assert.doesNotMatch(text, /Make Hero/);

    const adminLinks = view.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(adminLinks.some(href => String(href).startsWith('/admin/products/')), false);
    assert.equal(adminLinks.some(href => String(href).startsWith('/admin/banners')), false);
    assert.equal(adminLinks.some(href => String(href).startsWith('/admin/categories/')), false);
  } finally {
    await view.close();
  }
});
