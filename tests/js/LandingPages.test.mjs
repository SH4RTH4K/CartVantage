import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function loadComponent(relPath, exportName) {
  const filename = new URL(relPath, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const calls = [];
  const originals = { get: router.get, patch: router.patch, post: router.post, put: router.put, delete: router.delete };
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
    SectionEditor: ({ meta }) => React.createElement('section', {}, meta.label),
    useForm: init => ({
      data: { ...init },
      setData: () => {},
      post: () => {},
      put: () => {},
      processing: false,
      errors: {},
    }),
    window: {},
  });

  vm.runInContext(`${code}\nglobalThis.Component = ${exportName};`, context);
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

const samplePages = {
  data: [
    {
      id: 3,
      title: 'Eid Book Bundle',
      slug: 'eid-book-bundle',
      design: 'campaign',
      design_label: 'Campaign Pro (CartVantage)',
      is_active: false,
      public_url: '/lp/eid-book-bundle?preview=1',
      product_id: 9,
      product: {
        id: 9,
        name: 'Masterpiece Set',
        sku: 'BK-009',
        is_published: false,
        stock_quantity: 0,
        sourced_stock_quantity: 0,
      },
    },
  ],
  links: [],
  total: 1,
};

test('landing pages index hides unpermitted actions, checkboxes, and product links in read-only mode', async () => {
  const { Component, restore } = await loadComponent('../../resources/js/Pages/Admin/LandingPages/Index.jsx', 'LandingPagesIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        pages: samplePages,
        designs: { campaign: { label: 'Campaign Pro (CartVantage)' } },
        summary: { total: 1, published: 0, draft: 1, needs_attention: 1, by_design: { campaign: 1 } },
        filters: {},
        canAdd: false,
        canEdit: false,
        canDelete: false,
        canViewProducts: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/landing-pages/create'), false);
    assert.equal(hrefs.includes('/admin/landing-pages/3/edit'), false);
    assert.equal(hrefs.includes('/admin/products/9/edit'), false);
    assert.equal(hrefs.includes('/lp/eid-book-bundle?preview=1'), true);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    const buttons = renderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttons.some(t => ['Edit', 'Duplicate', 'Delete', 'Draft', 'Published'].includes(t)), false);
    assert.match(collectText(renderer.root), /Read-only view/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('landing pages index shows KPIs, product alerts, filter chips, and bulk publish payload', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/LandingPages/Index.jsx', 'LandingPagesIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        pages: samplePages,
        designs: { campaign: { label: 'Campaign Pro (CartVantage)' } },
        summary: { total: 5, published: 3, draft: 2, needs_attention: 1, by_design: { campaign: 5 } },
        filters: { q: 'Eid', status: 'draft' },
        canAdd: true,
        canEdit: true,
        canDelete: true,
        canViewProducts: true,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/landing-pages/create'), true);
    assert.equal(hrefs.includes('/admin/landing-pages/3/edit'), true);
    assert.equal(hrefs.includes('/admin/products/9/edit'), true);

    const text = collectText(renderer.root);
    assert.match(text, /Needs Attention/);
    assert.match(text, /Product unpublished/);
    assert.match(text, /Search: "Eid"/);

    // Select row #3 checkbox (skip mobile select-all checkbox 0 and pick mobile row checkbox 1)
    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    await act(async () => {
      checkboxes[1].props.onChange({ target: { checked: true } });
    });

    const publishBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Publish Selected'));
    assert.ok(publishBtn);
    await act(async () => {
      publishBtn.props.onClick();
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'patch');
    assert.equal(calls[0].url, '/admin/landing-pages/bulk-status');
    assert.deepEqual(calls[0].data, { ids: [3], bulk_action: 'publish' });
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('landing page form design chooser posts draft creation and edit form warns on unpublished product', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/LandingPages/Form.jsx', 'LandingPageForm');
  let chooserRenderer;
  let editRenderer;
  try {
    await act(async () => {
      chooserRenderer = create(React.createElement(Component, {
        choosingDesign: true,
        designs: {
          campaign: { label: 'Campaign Pro', description: 'High converting', visible: true, preview_url: '/preview/campaign.png' },
        },
        hasProducts: true,
        canAdd: true,
        canEdit: false,
        canViewLandingPages: false,
      }));
    });

    const buttons = chooserRenderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttons.includes('Hide'), false);
    const useBtn = chooserRenderer.root.findAllByType('button').find(b => collectText(b).includes('Use this design'));
    assert.ok(useBtn);
    await act(async () => {
      useBtn.props.onClick();
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'post');
    assert.equal(calls[0].url, '/admin/landing-pages');
    assert.deepEqual(calls[0].data, { design: 'campaign' });

    await act(async () => {
      editRenderer = create(React.createElement(Component, {
        choosingDesign: false,
        page: {
          id: 3,
          title: 'Eid Book Bundle',
          slug: 'eid-book-bundle',
          design_label: 'Campaign Pro',
          product_id: 9,
          is_active: false,
          public_url: '/lp/eid-book-bundle?preview=1',
        },
        products: [
          { id: 9, name: 'Masterpiece Set', regular_price: 699, is_published: false, stock_quantity: 5, sourced_stock_quantity: 0 },
        ],
        sections: { setup: { label: 'Setup' } },
        c: {},
        canAdd: true,
        canEdit: true,
        canDelete: false,
        canViewLandingPages: true,
        canViewProducts: true,
      }));
    });

    const editText = collectText(editRenderer.root);
    assert.match(editText, /Warning: Linked product is unpublished/);
    const editButtons = editRenderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(editButtons.includes('Delete Page'), false);
    assert.equal(editButtons.includes('Duplicate as Draft'), true);
    const editHrefs = editRenderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(editHrefs.includes('/lp/eid-book-bundle?preview=1'), true);
    assert.equal(editHrefs.includes('/admin/products/9/edit'), true);
  } finally {
    if (chooserRenderer) await act(async () => chooserRenderer.unmount());
    if (editRenderer) await act(async () => editRenderer.unmount());
    restore();
  }
});
