import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function loadComponent(relPath, exportName, formErrors = {}) {
  const filename = new URL(relPath, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const calls = [];
  const originals = { get: router.get, post: router.post, put: router.put, patch: router.patch, delete: router.delete };
  for (const m of Object.keys(originals)) {
    router[m] = (url, data = {}, options = {}) => {
      calls.push({ method: m, url, data: JSON.parse(JSON.stringify(data)), options });
    };
  }

  function fakeUseForm(initial) {
    const [data, setDataState] = useState(initial);
    const setData = (k, v) => setDataState(prev => ({ ...prev, [k]: v }));
    return {
      data,
      setData,
      post: (url) => calls.push({ method: 'form_post', url, data }),
      put: (url) => calls.push({ method: 'form_put', url, data }),
      processing: false,
      errors: formErrors,
    };
  }

  const context = vm.createContext({
    React,
    useEffect,
    useState,
    router,
    useForm: fakeUseForm,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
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

const sampleFeatures = [
  { id: 1, title: 'Free Delivery', subtitle: 'Orders over 2000', icon: 'M3 7h11', position: 1, is_active: true },
  { id: 2, title: 'Extra Standby Badge', subtitle: 'Slot 6', icon: '<svg onload="alert(1)"><script>bad()</script><path d="M1 1"/></svg>', position: 6, is_active: true },
];

test('features index hides write controls and shows live vs standby badges in read-only mode', async () => {
  const { Component, restore } = await loadComponent('../../resources/js/Pages/Admin/Features/Index.jsx', 'FeaturesIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        features: sampleFeatures,
        liveIds: [1],
        summary: { total: 2, active: 2, hidden: 0, live_slots: 1 },
        filters: {},
        canAdd: false,
        canEdit: false,
        canDelete: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/features/create'), false);
    assert.equal(hrefs.some(h => h.includes('/edit')), false);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    const text = collectText(renderer.root);
    assert.match(text, /Read-only view/);
    assert.match(text, /Live on store/);
    assert.match(text, /Standby/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('features index sanitizes inline SVG icons, renders chips, toggles status, and posts bulk deactivate', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/Features/Index.jsx', 'FeaturesIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        features: sampleFeatures,
        liveIds: [1],
        summary: { total: 2, active: 2, hidden: 0, live_slots: 1 },
        filters: { q: 'Delivery', status: 'active' },
        canAdd: true,
        canEdit: true,
        canDelete: true,
      }));
    });

    // Ensure unsafe script/event handler stripped in dangerouslySetInnerHTML
    const svgContainers = renderer.root.findAll(node => node.props?.dangerouslySetInnerHTML);
    assert.ok(svgContainers.length >= 1);
    const sanitizedHtml = svgContainers[0].props.dangerouslySetInnerHTML.__html;
    assert.equal(sanitizedHtml.includes('<script'), false);
    assert.equal(sanitizedHtml.includes('onload='), false);

    // Inline toggle
    const toggleBtn = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Active');
    assert.ok(toggleBtn);
    await act(async () => {
      toggleBtn.props.onClick();
    });
    assert.equal(calls[0].method, 'patch');
    assert.equal(calls[0].url, '/admin/features/1/toggle');

    // Select first feature row and apply bulk deactivate
    const rowCheckboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    await act(async () => {
      rowCheckboxes[1].props.onChange();
    });

    const bulkSelect = renderer.root.findAllByType('select').find(s =>
      s.findAllByType('option').some(o => o.props.value === 'deactivate')
    );
    await act(async () => {
      bulkSelect.props.onChange({ target: { value: 'deactivate' } });
    });

    const applyBtn = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Apply' && typeof b.props.onClick === 'function');
    assert.ok(applyBtn);
    await act(async () => {
      applyBtn.props.onClick();
    });

    assert.equal(calls[1].method, 'post');
    assert.equal(calls[1].url, '/admin/features/bulk');
    assert.deepEqual(calls[1].data, { ids: [1], bulk_action: 'deactivate' });
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('feature form gates navigation and delete button, shows position error, and submits directly', async () => {
  const { Component, calls, restore } = await loadComponent(
    '../../resources/js/Pages/Admin/Features/Form.jsx',
    'FeatureForm',
    { position: 'The position field must be at least 0.' }
  );
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        feature: { id: 5, title: 'COD Available', position: 2, is_active: true },
        canDelete: false,
        canViewFeatures: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/features'), false);

    const buttons = renderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttons.includes('Delete'), false);
    assert.match(collectText(renderer.root), /The position field must be at least 0\./);

    const form = renderer.root.findByType('form');
    await act(async () => {
      form.props.onSubmit({ preventDefault: () => {} });
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'form_put');
    assert.equal(calls[0].url, '/admin/features/5');
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});
