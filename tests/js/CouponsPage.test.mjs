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

const sampleCoupons = [
  {
    id: 1,
    code: 'SAVE20',
    description: 'Holiday Sale',
    type: 'percentage',
    value: '20.00',
    min_order_amount: '500.00',
    max_discount: '300.00',
    max_uses: 100,
    used_count: 12,
    is_active: true,
    effective_status: 'live',
    starts_at: '2026-01-01T00:00:00',
    expires_at: '2026-12-31T23:59:00',
  },
  {
    id: 2,
    code: 'WAIT10',
    description: 'Upcoming Drop',
    type: 'fixed',
    value: '100.00',
    min_order_amount: null,
    max_discount: null,
    max_uses: 50,
    used_count: 50,
    is_active: true,
    effective_status: 'exhausted',
  },
];

const paginator = (data) => ({
  data,
  total: data.length,
  current_page: 1,
  last_page: 1,
  links: [],
});

test('coupons index hides write controls and order links in read-only mode', async () => {
  const { Component, restore } = await loadComponent('../../resources/js/Pages/Admin/Coupons/Index.jsx', 'CouponsIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        coupons: paginator([
          ...sampleCoupons,
          { id: 3, code: 'FUTURE', type: 'fixed', value: '50', used_count: 0, is_active: true, effective_status: 'scheduled' },
          { id: 4, code: 'OLD', type: 'fixed', value: '25', used_count: 1, is_active: true, effective_status: 'expired' },
        ]),
        summary: { total: 4, live: 1, scheduled: 1, expired_or_exhausted: 2, inactive: 0, total_redemptions: 63 },
        filters: {},
        canAdd: false,
        canEdit: false,
        canDelete: false,
        canViewOrders: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/coupons/create'), false);
    assert.equal(hrefs.some(h => h.includes('/edit')), false);
    assert.equal(hrefs.some(h => h.includes('/admin/orders')), false);

    const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
    assert.equal(checkboxes.length, 0);

    const text = collectText(renderer.toJSON());
    assert.match(text, /Read-only view/);
    assert.match(text, /Exhausted/);
    assert.match(text, /Scheduled/);
    assert.match(text, /Expired/);
  } finally {
    renderer?.unmount();
    restore();
  }
});

test('coupons index renders KPI summary, order usage links, inline toggle and explicit bulk url', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/Coupons/Index.jsx', 'CouponsIndex');
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        coupons: paginator(sampleCoupons),
        summary: { total: 2, live: 1, scheduled: 0, expired_or_exhausted: 1, inactive: 0, total_redemptions: 62 },
        filters: { state: 'live', type: 'percentage', q: 'SAVE20' },
        canAdd: true,
        canEdit: true,
        canDelete: true,
        canViewOrders: true,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.some(h => h.includes('/admin/orders?q=SAVE20')), true);

    const text = collectText(renderer.toJSON());
    assert.match(text, /62/);
    assert.match(text, /Total Coupons/);

    // Inline toggle button on Live status badge
    const toggleBtn = renderer.root.findAllByType('button').find(b => collectText(b.toJSON ? b.toJSON() : { children: b.children }) === 'Live' || (Array.isArray(b.children) && b.children.some(c => typeof c === 'string' && c.includes('Live'))));
    assert.ok(toggleBtn);
    await act(async () => {
      toggleBtn.props.onClick();
    });
    assert.equal(calls.at(-1).method, 'patch');
    assert.equal(calls.at(-1).url, '/admin/coupons/1/toggle');

    // Select first coupon checkbox, pick bulk 'delete', and click bulk Apply button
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
    assert.equal(calls.at(-1).url, '/admin/coupons/bulk');
    assert.deepEqual(calls.at(-1).data, { ids: [1], bulk_action: 'delete' });
  } finally {
    renderer?.unmount();
    restore();
  }
});

test('coupon form gates links/delete by capability, disables max_discount on fixed, and submits via useForm', async () => {
  const { Component, calls, restore } = await loadComponent('../../resources/js/Pages/Admin/Coupons/Form.jsx', 'CouponForm', {
    testing_mode: 'Testing mode is active.',
  });
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        coupon: {
          id: 7,
          code: 'FLAT50',
          description: 'Flat promo',
          type: 'fixed',
          value: '50',
          min_order_amount: '200',
          max_discount: '',
          max_uses: '20',
          starts_at_input: '2026-05-01T10:30',
          expires_at_input: '2026-06-01T23:59',
          is_active: true,
        },
        canDelete: false,
        canViewCoupons: false,
      }));
    });

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/coupons'), false);

    const text = collectText(renderer.toJSON());
    assert.match(text, /Testing mode is active/);

    const maxDiscountInput = renderer.root.findAllByType('input').find(i => i.props.id === 'coupon-max-disc');
    assert.ok(maxDiscountInput);
    assert.equal(maxDiscountInput.props.disabled, true);

    const form = renderer.root.findByType('form');
    await act(async () => {
      form.props.onSubmit({ preventDefault() {} });
    });
    assert.equal(calls.at(-1).method, 'form_put');
    assert.equal(calls.at(-1).url, '/admin/coupons/7');
  } finally {
    renderer?.unmount();
    restore();
  }
});
