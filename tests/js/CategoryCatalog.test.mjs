import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const filename = new URL('../../resources/js/Pages/Admin/Categories/Index.jsx', import.meta.url);
const source = (await readFile(filename, 'utf8')).replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

const sample = [
  { id: 1, name: 'Electronics', slug: 'electronics', depth: 1, label: 'Electronics', is_active: true, show_in_menu: true, products_count: 5, menu_order: 10, has_seo: false },
  { id: 2, name: 'Audio', slug: 'audio', depth: 2, label: 'Electronics / Audio', parent: { name: 'Electronics' }, is_active: false, show_in_menu: false, products_count: 0, menu_order: 20, has_seo: true },
];

async function mount(props = {}) {
  const calls = [];
  const originals = { get: router.get, patch: router.patch, post: router.post, delete: router.delete };
  for (const m of Object.keys(originals)) router[m] = (url, data = {}, options = {}) => calls.push({ method: m, url, data: JSON.parse(JSON.stringify(data)), options });
  const context = vm.createContext({
    React,
    useEffect,
    useState,
    router,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
    CategoryIcon: () => React.createElement('span', {}, 'Icon'),
  });
  vm.runInContext(`${code}\nglobalThis.Component = CategoriesIndex;`, context);
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      categories: sample,
      roots: [{ id: 1, name: 'Electronics' }],
      summary: { total: 2, roots: 1, active: 1, hidden: 1, empty: 1 },
      ...props,
    }));
  });
  return {
    renderer,
    calls,
    close: async () => {
      await act(async () => renderer.unmount());
      Object.assign(router, originals);
    },
  };
}

test('categories catalog hides unpermitted add, edit, delete, reorder, and product drill-down links', async () => {
  const app = await mount({ canAdd: false, canEdit: false, canDelete: false, canReorder: false, canViewProducts: false });
  try {
    const hrefs = app.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/categories/create'), false);
    assert.equal(hrefs.includes('/admin/categories/ordering'), false);
    assert.equal(hrefs.some(h => h.includes('/edit')), false);
    assert.equal(hrefs.some(h => h.includes('/admin/products?')), false);
    assert.equal(app.renderer.root.findAllByProps({ type: 'checkbox' }).length, 0);
  } finally {
    await app.close();
  }
});

test('categories catalog supports quick KPI filtering, status toggle, bulk menu actions, and filter chips', async () => {
  const app = await mount({ canAdd: true, canEdit: true, canDelete: true, canReorder: true, canViewProducts: true, filters: { status: 'active' } });
  try {
    const hrefs = app.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.ok(hrefs.includes('/admin/categories/ordering'));
    assert.ok(hrefs.includes('/admin/categories/create'));
    assert.ok(hrefs.includes('/admin/products?category=1'));

    const toggleBtn = app.renderer.root.findAllByProps({ 'aria-label': 'Hide Electronics' })[0];
    await act(async () => toggleBtn.props.onClick());
    assert.equal(app.calls[0].method, 'patch');
    assert.equal(app.calls[0].url, '/admin/categories/1/toggle');
    assert.deepEqual(app.calls[0].data, { is_active: false });

    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Select Electronics' }).props.onChange());
    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Category bulk action' }).props.onChange({ target: { value: 'show_in_menu' } }));
    const apply = app.renderer.root.findAllByType('button').find(b => b.children[0] === 'Apply');
    await act(async () => apply.props.onClick());
    assert.equal(app.calls[1].method, 'post');
    assert.deepEqual(app.calls[1].data, { ids: [1], bulk_action: 'show_in_menu' });

    const chip = app.renderer.root.findAllByType('button').find(btn => btn.findAllByType('span').some(s => s.children[0] === 'Status: active'));
    assert.ok(chip);
    await act(async () => chip.props.onClick());
    assert.deepEqual(app.calls[2].data, {});
  } finally {
    await app.close();
  }
});
