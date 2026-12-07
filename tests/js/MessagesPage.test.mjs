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
  const originals = { get: router.get, post: router.post, put: router.put, patch: router.patch, delete: router.delete };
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

const sampleMessages = [
  {
    id: 11,
    status: 'new',
    name: 'Nadia Karim',
    email: 'nadia@example.com',
    phone: '01711111111',
    subject: null,
    display_subject: 'Need cotton shirt sizing help',
    message_preview: 'Need cotton shirt sizing help before Friday',
    attachments_count: 1,
    created_at: '2026-12-01T10:00:00Z',
  },
  {
    id: 12,
    status: 'archived',
    name: 'Tariq Hasan',
    email: 'tariq@example.com',
    phone: null,
    subject: 'Wholesale',
    display_subject: 'Wholesale',
    message_preview: 'Interested in 50 units',
    attachments_count: 0,
    created_at: '2026-11-28T08:00:00Z',
  },
];

const paginator = (data) => ({
  data,
  total: data.length,
  current_page: 1,
  last_page: 1,
  links: [],
});

test('messages index hides write controls and fields link in read-only mode', async () => {
  const { Component, restore } = await loadComponent('../../resources/js/Pages/Admin/Messages/Index.jsx', 'MessagesIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        messages: paginator(sampleMessages),
        status: 'all',
        filters: { status: 'all' },
        counts: { new: 1, read: 0, archived: 1, all: 2, with_files: 1 },
        canEdit: false,
        canDelete: false,
        canManageFields: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/contact-fields'), false);
    assert.equal(hrefs.includes('/admin/messages/11'), true);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    const text = collectText(renderer.toJSON());
    assert.match(text, /Read-only view/);
    assert.match(text, /Need cotton shirt sizing help/);
  } finally {
    renderer?.unmount();
    restore();
  }
});

test('messages index renders With Files filter, Form Fields link, and explicit /admin/messages/bulk delete', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/Messages/Index.jsx', 'MessagesIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        messages: paginator(sampleMessages),
        status: 'all',
        filters: { status: 'all' },
        counts: { new: 1, read: 0, archived: 1, all: 2, with_files: 1 },
        canEdit: true,
        canDelete: true,
        canManageFields: true,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/contact-fields'), true);

    const withFilesBtn = renderer.root.findAllByType('button').find(b => collectText({ children: b.children }).includes('With Files'));
    assert.ok(withFilesBtn);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.ok(checkboxes.length >= 2);
    await act(async () => {
      checkboxes[1].props.onChange();
    });

    const bulkSelect = renderer.root.findAllByType('select').find(s =>
      s.findAllByType('option').some(o => o.props.value === 'delete')
    );
    assert.ok(bulkSelect);
    await act(async () => {
      bulkSelect.props.onChange({ target: { value: 'delete' } });
    });

    const bulkApplyBtn = renderer.root.findAllByType('button').find(b =>
      b.props.type === 'button' && collectText({ children: b.children }) === 'Apply'
    );
    assert.ok(bulkApplyBtn);
    await act(async () => {
      bulkApplyBtn.props.onClick();
    });
    assert.equal(calls.at(-1).method, 'post');
    assert.equal(calls.at(-1).url, '/admin/messages/bulk');
    assert.deepEqual(calls.at(-1).data, { ids: [11], bulk_action: 'delete' });
  } finally {
    renderer?.unmount();
    restore();
  }
});

test('message show renders message_body, field_label, checkbox Yes, image preview, cross-links, and RBAC gating', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/Messages/Show.jsx', 'MessageShow');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        message: {
          id: 25,
          status: 'archived',
          name: 'Rafi Ahmed',
          email: 'rafi@example.com',
          phone: '01933333333',
          subject: 'Return Claim',
          message_body: 'Parcel arrived torn.',
          ip_address: '10.0.0.5',
          created_at: '2026-12-01T10:00:00Z',
          read_at: '2026-12-01T11:00:00Z',
          values: [
            { id: 1, field_key: 'message', field_label: 'Message', field_type: 'textarea', value: 'Parcel arrived torn.' },
            { id: 2, field_key: 'consent', field_label: 'Callback Agreed', field_type: 'checkbox', value: '1', display_value: 'Yes' },
            { id: 3, field_key: 'photo', field_label: 'Receipt Photo', field_type: 'file', file_path: 'uploads/contact/r.jpg', file_url: '/uploads/contact/r.jpg', file_name: 'r.jpg', is_file: true, is_image: true },
          ],
        },
        errors: { testing_mode: 'Testing mode notice.' },
        canEdit: true,
        canDelete: true,
        canViewMessages: true,
        canViewOrders: true,
        canViewCustomers: true,
      }));
    });

    const text = collectText(renderer.toJSON());
    assert.match(text, /Parcel arrived torn\./);
    assert.match(text, /Callback Agreed\s*:/);
    assert.match(text, /Yes/);
    assert.match(text, /Receipt Photo\s*:/);
    assert.match(text, /Testing mode notice\./);

    const imgs = renderer.root.findAllByType('img');
    assert.equal(imgs.length, 1);
    assert.equal(imgs[0].props.src, '/uploads/contact/r.jpg');

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/messages'), true);
    assert.equal(hrefs.some(h => h.includes('/admin/orders?q=')), true);
    assert.equal(hrefs.some(h => h.includes('/admin/customers?q=')), true);

    const restoreBtn = renderer.root.findAllByType('button').find(b => collectText({ children: b.children }) === 'Restore from Archive');
    assert.ok(restoreBtn);
    await act(async () => {
      restoreBtn.props.onClick();
    });
    assert.equal(calls.at(-1).url, '/admin/messages/25/unarchive');
  } finally {
    renderer?.unmount();
    restore();
  }
});
