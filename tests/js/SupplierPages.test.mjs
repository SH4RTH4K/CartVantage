import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = {};

async function load(relative, globals, exported) {
  const filename = new URL(`../../resources/js/${relative}`, import.meta.url);
  const source = (await readFile(filename, 'utf8')).replace(/^\uFEFF/, '').replace(/^import .*;\r?\n/gm, '')
    .replaceAll('export default function', 'function').replaceAll('export function', 'function').replaceAll('export const', 'const');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });
  const context = vm.createContext({ React, useEffect, useState, URLSearchParams, window: globalThis.window, ...globals });
  vm.runInContext(`${code}\n globalThis.result = {${exported.join(',')}};`, context);
  return context.result;
}
const router = { get() {}, patch() {} };
const shared = await load('Pages/Admin/Suppliers/Shared.jsx', { router }, ['buttonClass', 'inputClass', 'labels', 'formatDate', 'Pagination', 'Status', 'SupplierFilters', 'ToggleSupplier']);
const base = { ...shared, Head: () => null, AdminLayout: ({ children }) => React.createElement('main', {}, children) };
const supplier = { id: 12, name: 'Local Trading', supplier_code: 'SUP-00012', supplier_type: 'local', is_active: true, products_count: 1, mobile: '01712345678', whatsapp: '01812345678', business_address: 'Market Road', notes: 'Delivery contact', trade_license: 'TL-12' };
const page = { data: [], total: 0, last_page: 1 };
const text = renderer => JSON.stringify(renderer.toJSON());

async function mount(Component, props) {
  let renderer;
  await act(async () => { renderer = create(React.createElement(Component, props)); });
  return renderer;
}

test('supplier pages render complete data and independent paginated sections without sync-run props', async () => {
  const { SupplierShow } = await load('Pages/Admin/Suppliers/Show.jsx', base, ['SupplierShow']);
  const renderer = await mount(SupplierShow, { supplier, metrics: { products: 1, manual: 1, inventory_references: 1 },
    products: { ...page, data: [{ id: 7, name: 'Mouse', stock_quantity: 24, source_type: 'manual' }] },
    history: { ...page, data: [{ id: 1, product_name: 'Mouse', operation: 'add', movement_type: 'stock_in', stock_before: 4, stock_after: 24, change: 20, reason: 'Received', reference: 'GRN-1', stock_scope: 'local' }] },
    audits: { ...page, data: [{ id: 2, event: 'updated', changed_fields: ['mobile'], actor: 'Manager' }] } });
  try {
    for (const value of ['Market Road', '01812345678', 'TL-12', 'Delivery contact', 'GRN-1', 'Manager']) assert.ok(text(renderer).includes(value));
    assert.equal(renderer.root.findAllByProps({ href: '/admin/suppliers/12/edit' }).length, 0);
    assert.ok(renderer.root.findByProps({ id: 'products' }));
    assert.ok(renderer.root.findByProps({ id: 'inventory-history' }));
  } finally { await act(async () => renderer.unmount()); }
});

test('supplier list respects view-only access and report CSV keeps the selected supplier filter', async () => {
  const { SupplierIndex } = await load('Pages/Admin/Suppliers/Index.jsx', base, ['SupplierIndex']);
  const list = await mount(SupplierIndex, { suppliers: { ...page, data: [supplier], total: 1 }, canManage: false });
  try {
    assert.equal(list.root.findAllByProps({ href: '/admin/suppliers/create' }).length, 0);
    assert.ok(text(list).includes('01712345678'));
  } finally { await act(async () => list.unmount()); }
  const { SupplierReport } = await load('Pages/Admin/Suppliers/Report.jsx', base, ['SupplierReport']);
  const report = await mount(SupplierReport, { suppliers: page, filters: { supplier_id: 12, type: 'local', q: 'Trading' } });
  try {
    const url = report.root.findAllByType('a').find(link => link.props.href.includes('format=csv')).props.href;
    assert.ok(url.includes('supplier_id=12'));
    assert.ok(url.includes('type=local'));
    assert.ok(url.includes('q=Trading'));
  } finally { await act(async () => report.unmount()); }
});

test('suppliers navigation remains available when dropshipping is disabled and restores integration dashboard separately', async () => {
  const props = { auth: { user: { name: 'Manager', role: 'staff', permissions: ['suppliers.view', 'suppliers.add', 'supplier_reports.view'] } }, dropshipping_enabled: false };
  const { AdminLayout } = await load('Layouts/AdminLayout.jsx', { usePage: () => ({ url: '/admin/suppliers', props }), router,
    orderSegments: [], activeOrderSegment: () => '', orderSegmentHref: () => '', customerSegments: [], activeCustomerSegment: () => '' }, ['AdminLayout']);
  const renderer = await mount(AdminLayout, {});
  try {
    assert.ok(renderer.root.findByProps({ href: '/admin/suppliers' }));
    assert.ok(renderer.root.findByProps({ href: '/admin/suppliers/create' }));
    assert.ok(renderer.root.findByProps({ href: '/admin/suppliers/report' }));
    assert.equal(renderer.root.findAllByProps({ href: '/admin/dropshipping' }).length, 0);
  } finally { await act(async () => renderer.unmount()); }
  props.dropshipping_enabled = true;
  props.auth.user.permissions = ['dropshipping.view'];
  const integration = await mount(AdminLayout, {});
  try {
    assert.ok(integration.root.findByProps({ href: '/admin/dropshipping' }));
    assert.equal(integration.root.findAllByProps({ href: '/admin/suppliers' }).length, 0);
  } finally { await act(async () => integration.unmount()); }
});

test('saved dropshipping suppliers offer direct API setup across list, details and edit pages', async () => {
  const dropship = { ...supplier, supplier_type: 'dropshipping' };
  const useForm = initial => ({ data: initial, errors: {}, setData() {}, post() {}, patch() {} });
  const { SupplierForm } = await load('Pages/Admin/Suppliers/Form.jsx', { ...base, useForm }, ['SupplierForm']);
  const { SupplierShow } = await load('Pages/Admin/Suppliers/Show.jsx', base, ['SupplierShow']);
  const { SupplierIndex } = await load('Pages/Admin/Suppliers/Index.jsx', base, ['SupplierIndex']);
  for (const [Component, props] of [[SupplierForm, { supplier: dropship }], [SupplierShow, { supplier: dropship }],
    [SupplierIndex, { suppliers: { ...page, data: [dropship] } }]]) {
    const renderer = await mount(Component, { ...props, canManageDropshipping: true });
    try {
      assert.equal(renderer.root.findByProps({ href: '/admin/dropshipping/settings?connect_supplier_id=12' }).children.join(''), 'Set up API connection');
    } finally { await act(async () => renderer.unmount()); }
    for (const limitedProps of [{ canManageDropshipping: false }, { canManageDropshipping: true,
      ...(Component === SupplierIndex ? { suppliers: { ...page, data: [{ ...dropship, is_active: false }] } } : { supplier: { ...dropship, is_active: false } }) }]) {
      const limited = await mount(Component, { ...props, ...limitedProps });
      try { assert.equal(limited.root.findAllByProps({ href: '/admin/dropshipping/settings?connect_supplier_id=12' }).length, 0); }
      finally { await act(async () => limited.unmount()); }
    }
  }
});

test('new unsaved dropshipping suppliers explain save-first workflow without a connection navigation link', async () => {
  const useForm = initial => {
    const [data, update] = useState(initial);
    return { data, setData: (key, value) => update(previous => ({ ...previous, [key]: value })), errors: {}, post() {}, patch() {} };
  };
  const { SupplierForm } = await load('Pages/Admin/Suppliers/Form.jsx', { ...base, useForm }, ['SupplierForm']);
  const renderer = await mount(SupplierForm, { supplier: null, types: ['local', 'dropshipping'], canManageDropshipping: true });
  try {
    await act(async () => renderer.root.findByType('select').props.onChange({ target: { value: 'dropshipping' } }));
    assert.ok(text(renderer).includes('Save this supplier first'));
    assert.ok(text(renderer).includes('Manual dropshipping works without an API'));
    assert.equal(renderer.root.findAllByType('a').filter(link => link.props.href.includes('/admin/dropshipping')).length, 0);
  } finally { await act(async () => renderer.unmount()); }
});

test('connected suppliers open their existing API settings and do not offer another setup connection', async () => {
  const connected = { ...supplier, supplier_type: 'dropshipping', integration: 'mohasagor Dropshipping' };
  const useForm = initial => ({ data: initial, errors: {}, setData() {}, post() {}, patch() {} });
  const { SupplierForm } = await load('Pages/Admin/Suppliers/Form.jsx', { ...base, useForm }, ['SupplierForm']);
  const { SupplierShow } = await load('Pages/Admin/Suppliers/Show.jsx', base, ['SupplierShow']);
  const { SupplierIndex } = await load('Pages/Admin/Suppliers/Index.jsx', base, ['SupplierIndex']);
  for (const [Component, props] of [[SupplierForm, { supplier: connected }], [SupplierShow, { supplier: connected }],
    [SupplierIndex, { suppliers: { ...page, data: [connected] } }]]) {
    const renderer = await mount(Component, { ...props, canManageDropshipping: true });
    try {
      assert.ok(renderer.root.findByProps({ href: '/admin/dropshipping/settings?supplier_id=12' }));
      assert.equal(renderer.root.findAllByProps({ href: '/admin/dropshipping/settings?connect_supplier_id=12' }).length, 0);
    } finally { await act(async () => renderer.unmount()); }
  }
});

test('supplier views gate reports/export links by permission, show KPI cards, and confirm deactivation in modal', async () => {
  const { SupplierIndex } = await load('Pages/Admin/Suppliers/Index.jsx', base, ['SupplierIndex']);
  const { SupplierReport } = await load('Pages/Admin/Suppliers/Report.jsx', base, ['SupplierReport']);
  const index = await mount(SupplierIndex, {
    suppliers: { ...page, data: [supplier], total: 1 },
    summary: { total: 1, active: 1, inactive: 0, dropshipping: 0, connected: 0, with_products: 1, linked_products: 1 },
    canAdd: false,
    canManage: true,
    canViewReports: false,
  });
  try {
    assert.equal(index.root.findAllByProps({ href: '/admin/suppliers/report' }).length, 0);
    assert.ok(text(index).includes('All Suppliers'));
    const deactivateBtn = index.root.findAllByType('button').find(item => item.props.children === 'Deactivate');
    await act(async () => deactivateBtn.props.onClick());
    assert.ok(index.root.findByProps({ role: 'dialog' }));
  } finally { await act(async () => index.unmount()); }

  const report = await mount(SupplierReport, {
    suppliers: { ...page, data: [{ ...supplier, manual_products_count: 1, dropshipping_products_count: 0, other_products_count: 0, inventory_references_count: 2 }], total: 1 },
    canExport: false,
    canViewSuppliers: false,
  });
  try {
    assert.equal(report.root.findAllByType('a').filter(link => link.props.href.includes('format=csv')).length, 0);
    assert.equal(report.root.findAllByProps({ href: '/admin/suppliers' }).length, 0);
  } finally { await act(async () => report.unmount()); }
});

test('supplier create form respects view permission, pre-fills defaultType, runs lookup, and submits save_and_new', async () => {
  let transformed = null;
  let posted = [];
  const useForm = initial => {
    const [data, update] = useState(initial);
    return {
      data,
      setData: (key, value) => update(previous => ({ ...previous, [key]: value })),
      transform: fn => { transformed = fn(data); },
      reset: () => update(initial),
      errors: {},
      processing: false,
      post: (url, opts) => { posted.push([url, transformed]); opts?.onSuccess?.(); },
      patch() {},
    };
  };
  const { SupplierForm } = await load('Pages/Admin/Suppliers/Form.jsx', {
    ...base,
    useForm,
    setTimeout,
    clearTimeout,
    fetch: async () => ({
      ok: true,
      json: async () => ({ matches: [{ id: 5, name: 'Bengal Textiles', supplier_code: 'BTX-10', mobile: '01755667788', is_active: true }] }),
    }),
  }, ['SupplierForm']);

  const form = await mount(SupplierForm, {
    supplier: null,
    types: ['local', 'dropshipping'],
    defaultType: 'dropshipping',
    canViewSuppliers: false,
    canSetStatus: true,
  });
  try {
    assert.equal(form.root.findAllByProps({ href: '/admin/suppliers' }).length, 0);
    assert.equal(form.root.findByType('select').props.value, 'dropshipping');
    await act(async () => form.root.findByProps({ 'aria-label': 'Check existing suppliers' }).props.onChange({ target: { value: 'Bengal' } }));
    await act(async () => new Promise(resolve => setTimeout(resolve, 350)));
    assert.ok(text(form).includes('Possible matching supplier(s) found'));
    assert.ok(text(form).includes('Bengal Textiles'));
    const addAnother = form.root.findAllByType('button').find(btn => btn.props.children === 'Create & add another');
    await act(async () => addAnother.props.onClick({ currentTarget: {} }));
    assert.equal(posted[0][0], '/admin/suppliers');
    assert.equal(posted[0][1].save_action, 'save_and_new');
  } finally { await act(async () => form.unmount()); }
});

test('supplier report displays KPI summary, named supplier chip, and permission-gated product/stock drill-downs', async () => {
  const { SupplierReport } = await load('Pages/Admin/Suppliers/Report.jsx', base, ['SupplierReport']);
  const report = await mount(SupplierReport, {
    suppliers: {
      ...page,
      data: [{ ...supplier, manual_products_count: 1, dropshipping_products_count: 2, other_products_count: 0, stock_units: 35, inventory_references_count: 4 }],
      total: 1,
    },
    reportSummary: { suppliers: 1, products: 3, manual: 1, dropshipping: 2, other: 0, stock_units: 35, inventory_references: 4 },
    filters: { supplier_id: 12, date_from: '2026-11-01', date_to: '2026-12-01' },
    supplierOptions: [{ id: 12, name: 'Local Trading', supplier_code: 'SUP-00012' }],
    canExport: false,
    canViewSuppliers: false,
    canViewProducts: true,
    canViewStockHistory: true,
  });
  try {
    const content = text(report);
    assert.ok(content.includes('Matching Suppliers'));
    assert.ok(content.includes('Stock Units'));
    assert.ok(content.includes('View-only report'));
    assert.ok(content.includes('Supplier: Local Trading (SUP-00012)'));
    assert.ok(report.root.findByProps({ href: '/admin/products?supplier=12' }));
    assert.ok(report.root.findByProps({ href: '/admin/inventory/history?supplier=12&date_from=2026-11-01&date_to=2026-12-01' }));
  } finally { await act(async () => report.unmount()); }
});

test('supplier index & show render capability-gated product/stock links, tel link, synced filters, and reset buttons', async () => {
  const { SupplierIndex } = await load('Pages/Admin/Suppliers/Index.jsx', base, ['SupplierIndex']);
  const index = await mount(SupplierIndex, {
    suppliers: { ...page, data: [supplier], total: 1 },
    filters: { status: 'inactive' },
    canViewProducts: true,
  });
  try {
    assert.ok(index.root.findByProps({ href: 'tel:01712345678' }));
    assert.ok(text(index).includes('WA: ') && text(index).includes('01812345678'));
    assert.ok(index.root.findByProps({ href: '/admin/products?supplier=12' }));
    const statusSelect = index.root.findAllByType('select').find(s => s.props.name === 'status');
    assert.equal(statusSelect.props.defaultValue, 'inactive');

    // Re-render with updated filters (simulating KPI click) -> form key resets defaultValue cleanly
    await act(async () => index.update(React.createElement(SupplierIndex, {
      suppliers: { ...page, data: [], total: 0 },
      filters: { status: 'active' },
      canViewProducts: false,
      canAdd: true,
    })));
    const updatedSelect = index.root.findAllByType('select').find(s => s.props.name === 'status');
    assert.equal(updatedSelect.props.defaultValue, 'active');
    assert.equal(index.root.findAllByProps({ href: '/admin/products?supplier=12' }).length, 0);
    assert.equal(index.root.findAllByProps({ href: '/admin/suppliers/create' }).length, 2);
    assert.ok(text(index).includes('Reset filters'));
  } finally { await act(async () => index.unmount()); }

  const { SupplierShow } = await load('Pages/Admin/Suppliers/Show.jsx', base, ['SupplierShow']);
  const show = await mount(SupplierShow, {
    supplier,
    metrics: { products: 1, manual: 1, inventory_references: 1 },
    filters: { pq: 'Mouse', hq: 'GRN' },
    products: { ...page, data: [{ id: 7, name: 'Mouse', stock_quantity: 24, source_type: 'manual' }] },
    history: { ...page, data: [{ id: 1, product_id: 7, product_name: 'Mouse', operation: 'add', movement_type: 'stock_in', stock_before: 4, stock_after: 24, change: 20, reason: 'Received', reference: 'GRN-1', stock_scope: 'local' }] },
    audits: page,
    canViewProducts: true,
    canViewStockHistory: true,
  });
  try {
    assert.equal(show.root.findAllByProps({ href: '/admin/products/7/edit' }).length, 2);
    assert.ok(show.root.findByProps({ href: '/admin/inventory/7/history' }));
    assert.equal(show.root.findAllByType('button').filter(b => b.props.children === 'Reset').length, 2);
  } finally { await act(async () => show.unmount()); }
});

test('supplier create form pre-fills defaultName, tracks latest duplicate field, opens matches in new tab, and auto-expands error groups', async () => {
  const queries = [];
  let currentErrors = {};
  const useForm = initial => {
    const [data, update] = useState(initial);
    return {
      data,
      setData: (key, value) => update(previous => ({ ...previous, [key]: value })),
      errors: currentErrors,
      processing: false,
      post() {},
      patch() {},
    };
  };

  const { SupplierForm } = await load('Pages/Admin/Suppliers/Form.jsx', {
    ...base,
    useForm,
    setTimeout,
    clearTimeout,
    fetch: async url => {
      queries.push(url);
      return {
        ok: true,
        json: async () => ({
          matches: [{ id: 15, name: 'Padma Looms', supplier_code: 'PAD-1', mobile: '+8801712345678', trade_license: 'TL-77', tax_vat_bin: 'BIN-77', is_active: true }],
        }),
      };
    },
  }, ['SupplierForm']);

  const props = {
    supplier: null,
    types: ['local', 'manufacturer'],
    defaultType: 'manufacturer',
    defaultName: 'Padma Textiles',
    canViewSuppliers: true,
    canSetStatus: true,
  };
  const form = await mount(SupplierForm, props);
  try {
    assert.equal(form.root.findByProps({ id: 'supplier-field-name' }).props.value, 'Padma Textiles');
    // Collapsing Contact details, then receiving server validation errors re-opens Contact details
    const contactHeader = form.root.findAllByType('button').find(btn => btn.findAllByType('h2').some(h => h.children.includes('Contact details')));
    await act(async () => contactHeader.props.onClick());
    assert.equal(form.root.findAllByProps({ id: 'supplier-field-website' }).length, 0);
    currentErrors = { website: 'Enter a valid website URL.' };
    await act(async () => form.update(React.createElement(SupplierForm, props)));
    assert.ok(form.root.findByProps({ id: 'supplier-field-website' }));

    // Typing mobile then whatsapp switches live duplicate check to whatsapp (no shadowing)
    await act(async () => form.root.findByProps({ id: 'supplier-field-mobile' }).props.onChange({ target: { value: '01712345678' } }));
    await act(async () => form.root.findByProps({ id: 'supplier-field-whatsapp' }).props.onChange({ target: { value: '01899001122' } }));
    await act(async () => new Promise(resolve => setTimeout(resolve, 350)));
    assert.ok(queries.some(url => url.includes('q=01899001122')));
    assert.ok(text(form).includes('Lic: TL-77'));
    assert.ok(text(form).includes('BIN: BIN-77'));
    assert.equal(form.root.findByProps({ href: '/admin/suppliers/15' }).props.target, '_blank');
    assert.equal(form.root.findByProps({ href: '/admin/suppliers/15/edit' }).props.target, '_blank');
  } finally { await act(async () => form.unmount()); }
});

test('supplier report exposes stockout links, units in/out, interactive KPIs, date presets, and keeps supplier_id=25', async () => {
  const visits = [];
  const reportBase = {
    ...shared,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
  };
  const { SupplierReport } = await load('Pages/Admin/Suppliers/Report.jsx', {
    ...reportBase,
    router: { get: (url, params) => visits.push([url, params]), patch() {} },
  }, ['SupplierReport']);
  const { SupplierFilters } = await load('Pages/Admin/Suppliers/Shared.jsx', {
    router: { get: (url, params) => visits.push([url, params]), patch() {} },
  }, ['SupplierFilters']);

  const report = await mount(SupplierReport, {
    suppliers: {
      ...page,
      data: [{
        ...supplier,
        manual_products_count: 1, dropshipping_products_count: 1, other_products_count: 0,
        out_of_stock_count: 2, stock_units: 18, sourced_stock_units: 5,
        inventory_references_count: 3, units_in: 12, units_out: 4,
      }],
      total: 1,
    },
    reportSummary: {
      suppliers: 1, products: 2, manual: 1, dropshipping: 1, other: 0,
      out_of_stock: 2, stock_units: 18, sourced_stock_units: 5,
      inventory_references: 3, units_in: 12, units_out: 4,
    },
    filters: { supplier_id: 25, date_from: '2026-12-01', date_to: '2026-12-07' },
    supplierOptions: [{ id: 25, name: 'Supplier 25', supplier_code: 'SUP-25' }],
    canViewProducts: true,
    canViewStockHistory: true,
  });
  try {
    assert.ok(report.root.findByProps({ href: '/admin/products?supplier=12&stock=out' }));
    assert.ok(report.root.findByProps({ href: '/admin/inventory/history?supplier=12&date_from=2026-12-01&date_to=2026-12-07' }));
    const content = text(report);
    assert.ok(content.includes('Out of Stock'));
    assert.ok(content.includes('12') && content.includes('4'));

    const outKpi = report.root.findAllByType('button').find(b => JSON.stringify(b.findAllByType('p')[0]?.children || []).includes('Out of Stock'));
    await act(async () => outKpi.props.onClick());
    assert.equal(visits.at(-1)[1].sort, 'out_of_stock_desc');
    assert.equal(visits.at(-1)[1].supplier_id, 25);
  } finally { await act(async () => report.unmount()); }

  const filterForm = await mount(SupplierFilters, {
    filters: { supplier_id: 25, q: '25', sort: 'name_asc' },
    types: ['local'],
    cities: ['Dhaka'],
    action: '/admin/suppliers/report',
    supplierOptions: [{ id: 25, name: 'Supplier 25', supplier_code: 'SUP-25' }],
  });
  try {
    const preset7d = filterForm.root.findAllByType('button').find(b => b.props.children === 'Last 7d');
    await act(async () => preset7d.props.onClick());
    assert.equal(visits.at(-1)[1].supplier_id, 25);
    assert.equal(visits.at(-1)[1].q, '25');
    assert.ok(visits.at(-1)[1].date_from);
    assert.ok(visits.at(-1)[1].date_to);
  } finally { await act(async () => filterForm.unmount()); }
});
