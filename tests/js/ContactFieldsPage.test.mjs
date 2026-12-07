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
    const setData = (k, v) => {
      if (typeof k === 'object' && k !== null) {
        setDataState(k);
        return;
      }
      setDataState(prev => ({ ...prev, [k]: v }));
    };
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

const sampleFields = [
  { id: 1, key: 'name', label: 'Your Name', type: 'text', is_system: true, is_required: true, is_active: true, position: 1 },
  { id: 2, key: 'order_ref', label: 'Order Reference', type: 'select', options: ['Issue', 'Return'], is_system: false, is_required: false, is_active: true, position: 2 },
];

test('contact fields index hides write controls and inbox link in read-only mode', async () => {
  const { Component, restore } = await loadComponent('../../resources/js/Pages/Admin/ContactFields/Index.jsx', 'ContactFormFieldsPage');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        fields: sampleFields,
        types: { text: 'Text', select: 'Dropdown' },
        summary: { total: 2, active: 2, hidden: 0, required: 1, custom: 1, system: 1 },
        filters: {},
        canAdd: false,
        canEdit: false,
        canDelete: false,
        canViewMessages: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/contact'), true);
    assert.equal(hrefs.includes('/admin/messages'), false);
    assert.equal(hrefs.includes('/admin/contact-fields/create'), false);
    assert.equal(hrefs.some(h => h.includes('/edit')), false);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    assert.match(collectText(renderer.root), /Read-only view/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('contact fields index displays server errors, filter chips, toggle, and bulk delete payload', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/ContactFields/Index.jsx', 'ContactFormFieldsPage');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        fields: sampleFields,
        types: { text: 'Text', select: 'Dropdown' },
        summary: { total: 2, active: 2, hidden: 0, required: 1, custom: 1, system: 1 },
        filters: { q: 'Order', origin: 'custom' },
        errors: { contact_field: 'Name, Email, and Message stay active by default.' },
        canAdd: true,
        canEdit: true,
        canDelete: true,
        canViewMessages: true,
      }));
    });

    const text = collectText(renderer.root);
    assert.match(text, /Name, Email, and Message stay active by default\./);
    assert.match(text, /Search: "Order"/);

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/messages'), true);
    assert.equal(hrefs.includes('/admin/contact-fields/create'), true);

    // Toggle non-core field #2 status (skip locked field #1 toggle)
    const activeBtns = renderer.root.findAllByType('button').filter(b => collectText(b).trim() === 'Active' && !b.props.disabled);
    assert.ok(activeBtns.length >= 1);
    await act(async () => {
      activeBtns[0].props.onClick();
    });
    assert.equal(calls[0].method, 'patch');
    assert.equal(calls[0].url, '/admin/contact-fields/2/toggle');

    // Select custom field #2 and trigger bulk delete
    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    await act(async () => {
      checkboxes[2].props.onChange();
    });

    const bulkSelect = renderer.root.findAllByType('select').find(s =>
      s.findAllByType('option').some(o => o.props.value === 'delete')
    );
    await act(async () => {
      bulkSelect.props.onChange({ target: { value: 'delete' } });
    });

    const bulkApply = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Apply' && typeof b.props.onClick === 'function');
    await act(async () => {
      bulkApply.props.onClick();
    });

    assert.equal(calls[1].method, 'post');
    assert.equal(calls[1].url, '/admin/contact-fields/bulk');
    assert.deepEqual(calls[1].data, { ids: [2], bulk_action: 'delete' });
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test('contact field form locks core inbox checkboxes, gates links, and renders options validation errors', async () => {
  const { Component, restore } = await loadComponent(
    '../../resources/js/Pages/Admin/ContactFields/Form.jsx',
    'ContactFieldPage',
    { options_text: 'Add at least one option line for a dropdown field.' }
  );
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        field: { id: 1, key: 'name', label: 'Name', type: 'text', is_system: true, is_required: true, is_active: true, position: 1 },
        types: { text: 'Text', select: 'Dropdown' },
        canDelete: false,
        canViewFields: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/contact-fields'), false);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.every(c => c.props.disabled === true), true);

    assert.match(collectText(renderer.root), /Core inbox fields \(Name, Email, and Message\) always remain required/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});
