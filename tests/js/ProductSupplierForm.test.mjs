import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { useForm, router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';
import { fileToBase64, imageUrl, optimizeImageUpload } from '../../resources/js/lib/utils.js';
import { extractYoutubeId, parseFacebookVideo } from '../../resources/js/lib/productVideo.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { setTimeout: () => 0 };
const filename = new URL('../../resources/js/Pages/Admin/Products/Form.jsx', import.meta.url);
const source = (await readFile(filename, 'utf8')).replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });
const QuickSupplierDialog = () => React.createElement('aside', {}, 'Quick supplier');

async function mount(overrides = {}) {
  const routerCalls = [];
  const listeners = {};
  const origPost = router.post;
  const origPatch = router.patch;
  const origOn = router.on;
  router.post = (url, data, options) => routerCalls.push({ method: 'post', url, data, options });
  router.patch = (url, data, options) => routerCalls.push({ method: 'patch', url, data, options });
  router.on = (type, cb) => {
    listeners[type] ??= [];
    listeners[type].push(cb);
    return () => {
      listeners[type] = (listeners[type] || []).filter(fn => fn !== cb);
    };
  };

  const FakeFormData = class {
    constructor() { this.entries = []; }
    append(k, v) { this.entries.push([k, v]); }
  };

  const fakeDoc = { querySelector: () => ({ getAttribute: () => 'csrf-test-token' }) };

  const context = vm.createContext({ React, useEffect, useRef, useState, useForm, router, window: globalThis.window, document: fakeDoc, URLSearchParams,
    FormData: FakeFormData,
    fetch: overrides.fetch || (async () => ({ ok: true, status: 200, json: async () => ({}) })),
    Head: () => null, AdminLayout: ({ children }) => React.createElement('main', {}, children),
    RichTextEditor: () => null, CategoryPicker: () => null, ProductPricingFields: () => null, QuickSupplierDialog,
    imageUrl, fileToBase64, optimizeImageUpload: overrides.optimizeImageUpload || optimizeImageUpload,
    extractYoutubeId, parseFacebookVideo,
    pricingValues: () => ({ pricing_mode: 'manual', regular_price: 500, sale_price: '', selling_price: 500 }), pricingConflicts: () => [],
  });
  vm.runInContext(`${code}\nglobalThis.Component = ProductForm;`, context);
  let renderer;
  await act(async () => { renderer = create(React.createElement(context.Component, {
    product: { id: 1, name: 'Existing manual product', stock_quantity: 10, source_type: 'manual', images: [], variants: [] },
    categories: [], suppliers: [{ id: 1, name: 'API Business', supplier_type: 'dropshipping', is_active: true }, { id: 2, name: 'Inactive', is_active: false }], canManageSuppliers: true, ...overrides,
  })); });
  return {
    renderer,
    routerCalls,
    triggerRouterEvent: async (type, event) => {
      for (const fn of (listeners[type] || [])) {
        await act(async () => { fn(event); });
      }
    },
    close: async () => {
      await act(async () => renderer.unmount());
      router.post = origPost;
      router.patch = origPatch;
      router.on = origOn;
    },
  };
}

test('quick supplier creation preserves unsaved product name and source while selecting new supplier', async () => {
  const app = await mount();
  try {
    const name = () => app.renderer.root.findByProps({ placeholder: 'e.g. Premium Cotton Casual Shirt' });
    await act(async () => name().props.onChange({ target: { value: 'Unsaved product name' } }));
    const add = app.renderer.root.findAllByType('button').find(button => button.children[0] === '+ Add New Supplier');
    await act(async () => add.props.onClick());
    await act(async () => app.renderer.root.findByType(QuickSupplierDialog).props.onCreated({ id: 3, name: 'Quick supplier', supplier_type: 'local', is_active: true }));
    assert.equal(name().props.value, 'Unsaved product name');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Product supplier' }).props.value, 3);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Product source' }).props.value, 'manual');
    assert.equal(app.renderer.root.findAllByType(QuickSupplierDialog).length, 0);
  } finally { await app.close(); }
});

test('choosing a dropshipping business supplier does not convert manual source or expose inactive assignments', async () => {
  const app = await mount();
  try {
    const selector = app.renderer.root.findByProps({ 'aria-label': 'Product supplier' });
    assert.equal(selector.findAllByType('option').length, 2);
    await act(async () => selector.props.onChange({ target: { value: '1' } }));
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Product source' }).props.value, 'manual');
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Product supplier' }).props.value, '1');
  } finally { await app.close(); }
});

test('integration ownership is read-only in the normal editor and shows external reference', async () => {
  const app = await mount({ assignment: { locked: true, integration: 'API Business', external_product_id: 'EXT-3002', stock_source: 'Supplier-managed availability' }, product: { id: 8, name: 'Imported', supplier_id: 1, source_type: 'dropshipping' } });
  try {
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Product source' }).props.disabled, true);
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Product supplier' }).props.disabled, true);
    assert.equal(app.renderer.root.findAllByType('button').some(button => button.children[0] === '+ Add New Supplier'), false);
    assert.match(JSON.stringify(app.renderer.toJSON()), /EXT-3002/);
  } finally { await app.close(); }
});

test('sourcing switch is independent of supplier ownership and does not change actual inventory', async () => {
  const app = await mount({ assignment: { locked: true }, product: { id: 8, name: 'Imported', stock_quantity: 0, allow_backorder: false, sourced_stock_quantity: 2, supplier_id: 1, source_type: 'dropshipping' } });
  try {
    const toggle = () => app.renderer.root.findByProps({ 'aria-label': 'Allow orders when out of stock' });
    assert.equal(toggle().props.checked, false);
    await act(async () => toggle().props.onChange({ target: { checked: true } }));
    assert.equal(toggle().props.checked, true);
    assert.equal(app.renderer.root.findByProps({ placeholder: '0' }).props.value, 0);
    assert.match(JSON.stringify(app.renderer.toJSON()), /Locally received stock available/);
    assert.equal(app.renderer.root.findAllByType('input').some(input => input.props.name === 'sourced_stock_quantity'), false);
    await act(async () => toggle().props.onChange({ target: { checked: false } }));
    assert.equal(toggle().props.checked, false);
  } finally { await app.close(); }
});

test('form gates Delete controls by canDelete, supports variable stock sum, supplier filter, and auto-fill SEO', async () => {
  const manySuppliers = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    name: i === 5 ? 'Delta Wholesale' : `Supplier ${i + 1}`,
    supplier_code: `SUP-0${i + 1}`,
    is_active: true,
  }));
  const app = await mount({
    canDelete: false,
    suppliers: manySuppliers,
    categories: [{ id: 5, name: 'Audio', label: 'Audio' }],
    product: {
      id: 9,
      name: 'Studio Headphones',
      brand: 'Sonic',
      category_id: 5,
      stock_quantity: 0,
      source_type: 'manual',
      images: [{ id: 10, path: 'products/hp.jpg', is_primary: true }],
      variants: [],
    },
  });
  try {
    assert.equal(app.renderer.root.findAllByType('button').some(btn => btn.children[0] === 'Delete Product'), false);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Remove existing image' }).length, 0);

    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Filter suppliers' }).props.onChange({ target: { value: 'Delta' } }));
    const supplierOpts = app.renderer.root.findByProps({ 'aria-label': 'Product supplier' }).findAllByType('option');
    assert.equal(supplierOpts.length, 2);
    assert.match(supplierOpts[1].children.join(''), /Delta Wholesale/);

    const autoSeo = app.renderer.root.findAllByType('button').find(btn => btn.children[0] === 'Auto-fill SEO');
    await act(async () => autoSeo.props.onClick());
    assert.match(app.renderer.root.findByProps({ placeholder: 'Custom SEO Title' }).props.value, /Studio Headphones/);

    const variableBtn = app.renderer.root.findAllByType('button').find(btn => JSON.stringify(btn.toJSON?.() ?? '').includes('Variable Product') || btn.findAllByType('span').some(span => String(span.children[0] || '').includes('Variable Product')));
    await act(async () => variableBtn.props.onClick());
    assert.ok(app.renderer.root.findByProps({ 'aria-label': 'Total stock quantity' }));
    assert.ok(app.renderer.root.findAllByType('button').some(btn => btn.children.join('').includes('Use variant sum')));
  } finally { await app.close(); }
});

test('broken-image edit displays Broken badge, Set primary control, oversize alert, and replacement upload flags', async () => {
  const app = await mount({
    canDelete: false,
    optimizeImageUpload: async () => ({ b64: 'data:image/png;base64,iVBORw0KGgo=', name: 'clean.webp' }),
    product: {
      id: 9,
      name: 'Broken Panjabi',
      category_id: 5,
      stock_quantity: 5,
      source_type: 'manual',
      images: [
        { id: 10, path: 'https://cdn.test/dead.jpg', is_primary: true, is_broken: true, health_status: 'remote_error', health_error: 'HTTP 404' },
        { id: 11, path: 'uploads/products/good.webp', is_primary: false, is_broken: false, health_status: 'ok' },
      ],
      variants: [],
    },
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.match(json, /Broken/);
    assert.match(json, /Primary/);

    // Set primary button is available even without canDelete
    const setPrimaryBtn = app.renderer.root.findAllByType('button').find(btn => btn.children[0] === 'Set primary');
    assert.ok(setPrimaryBtn);
    await act(async () => setPrimaryBtn.props.onClick());
    assert.equal(app.routerCalls[0].method, 'patch');
    assert.equal(app.routerCalls[0].url, '/admin/products/9/images/11/primary');

    // Picking an oversize file (>10MB) displays inline warning alert cleanly
    const galleryInput = app.renderer.root.findAllByType('input').find(input => input.props.type === 'file' && input.props.multiple);
    await act(async () => galleryInput.props.onChange({ target: { files: [{ name: 'huge.png', size: 12 * 1024 * 1024 }] } }));
    assert.ok(app.renderer.root.findByProps({ role: 'alert' }));
    assert.match(JSON.stringify(app.renderer.toJSON()), /over 10 MB/);

    // Picking a valid image reveals make_uploaded_primary & replace_broken_images flags (auto-checked) and submits cleanly
    await act(async () => galleryInput.props.onChange({ target: { files: [{ name: 'good-new.png', size: 150000 }] } }));
    const treeWithQueue = JSON.stringify(app.renderer.toJSON());
    assert.match(treeWithQueue, /Make first uploaded image Primary/);
    assert.match(treeWithQueue, /Remove broken image\(s\) after upload/);

    await act(async () => app.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }));
    const postCall = app.routerCalls.find(c => c.method === 'post');
    assert.ok(postCall);
    assert.equal(postCall.url, '/admin/products/9');
    const entries = Object.fromEntries(postCall.data.entries);
    assert.equal(entries._method, 'PUT');
    assert.equal(entries.make_uploaded_primary, '1');
    assert.equal(entries.replace_broken_images, '1');
    assert.equal(entries['images_b64[]'], 'data:image/png;base64,iVBORw0KGgo=');
  } finally { await app.close(); }
});

test('Product Edit displays and submits editable Supplier code and External product ID plus capability-gated Dropshipping links', async () => {
  const app = await mount({
    canViewImportedProducts: true,
    canViewSupplierProducts: true,
    assignment: {
      locked: true,
      has_link: true,
      supplier_id: 1,
      integration: 'Mohasagor Bangladesh',
      supplier_code: 'SUP-00001',
      external_product_id: '3604',
      external_product_code: '6668',
      stock_source: 'Supplier-managed availability',
    },
    product: {
      id: 3473,
      name: 'Dropshipped Hoodie',
      sku: 'SKU-3473',
      category_id: 5,
      stock_quantity: 0,
      supplier_id: 1,
      source_type: 'dropshipping',
      images: [],
      variants: [],
    },
  });

  try {
    const htmlJson = JSON.stringify(app.renderer.toJSON());
    assert.match(htmlJson, /SUP-00001/);
    assert.match(htmlJson, /6668/);
    assert.match(htmlJson, /3604/);
    assert.match(htmlJson, /Manage \/ Re-link in Dropshipping/);
    assert.match(htmlJson, /View in Supplier Catalog/);
    assert.match(htmlJson, /\/admin\/dropshipping\/imported\?supplier_id=1&q=SKU-3473/);

    const codeInput = app.renderer.root.findByProps({ 'aria-label': 'Supplier product code' });
    const extIdInput = app.renderer.root.findByProps({ 'aria-label': 'External product ID' });
    assert.equal(codeInput.props.value, '6668');
    assert.equal(extIdInput.props.value, '3604');

    await act(async () => codeInput.props.onChange({ target: { value: 'NEW-CODE-77' } }));
    await act(async () => extIdInput.props.onChange({ target: { value: '3777' } }));
    await act(async () => app.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }));

    const postCall = app.routerCalls.find(c => c.method === 'post');
    assert.ok(postCall);
    const entries = Object.fromEntries(postCall.data.entries);
    assert.equal(entries.supplier_product_code, 'NEW-CODE-77');
    assert.equal(entries.external_product_id, '3777');
  } finally { await app.close(); }

  const restricted = await mount({
    canViewImportedProducts: false,
    canViewSupplierProducts: false,
    assignment: {
      locked: true,
      has_link: true,
      supplier_id: 1,
      integration: 'Mohasagor Bangladesh',
      external_product_id: '3604',
      external_product_code: '',
      stock_source: 'Supplier-managed availability',
    },
    product: { id: 3473, name: 'Restricted', category_id: 5, supplier_id: 1, source_type: 'dropshipping', images: [], variants: [] },
  });

  try {
    const restrictedJson = JSON.stringify(restricted.renderer.toJSON());
    assert.match(restrictedJson, /Not provided/);
    assert.doesNotMatch(restrictedJson, /Manage \/ Re-link in Dropshipping/);
    assert.doesNotMatch(restrictedJson, /View in Supplier Catalog/);
    assert.ok(restricted.renderer.root.findByProps({ 'aria-label': 'Supplier product code' }));
    assert.ok(restricted.renderer.root.findByProps({ 'aria-label': 'External product ID' }));
  } finally { await restricted.close(); }
});

test('standalone gallery JSON upload and Inertia invalid/exception listeners surface explicit actionable errors', async () => {
  const fetchCalls = [];
  let failNext = true;
  const app = await mount({
    product: {
      id: 3288,
      name: 'Broken Image Product',
      category_id: 5,
      stock_quantity: 5,
      source_type: 'manual',
      images: [{ id: 91, path: '/uploads/products/missing.jpg', is_primary: true, health_status: 'broken_missing_file', health_error: 'File missing', is_broken: true }],
      variants: [],
    },
    optimizeImageUpload: async file => ({
      b64: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      name: file.name,
    }),
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      if (failNext) {
        return {
          ok: false,
          status: 422,
          json: async () => ({
            message: 'The given data was invalid.',
            errors: { images: ['Unable to upload image(s): Upload folder public/uploads/products is not writable on the server (check chmod 775). (Ref: #AB12CD)'] },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          message: '1 image(s) uploaded and saved.',
          images: [{ id: 99, path: '/uploads/products/fresh.png', is_primary: true, health_status: 'ok', health_error: '', is_broken: false }],
        }),
      };
    },
  });

  try {
    const fileInput = app.renderer.root.findAllByType('input').find(el => el.props.type === 'file' && el.props.multiple);
    assert.ok(fileInput);
    await act(async () => fileInput.props.onChange({ target: { files: [{ name: 'replacement.png', size: 2048, type: 'image/png' }] } }));

    const uploadBtn = () => app.renderer.root.findAllByType('button').find(btn => String(btn.children.join('')).includes('Upload selected (1)'));
    assert.ok(uploadBtn());

    // 1) Server returns specific 422 JSON failure -> rendered in inline role="alert" without clearing queue
    await act(async () => uploadBtn().props.onClick());
    assert.equal(fetchCalls[0].url, '/admin/products/3288/images');
    assert.match(JSON.stringify(app.renderer.toJSON()), /not writable on the server.*Ref: #AB12CD/);
    assert.ok(uploadBtn(), 'queued file remains ready for retry after failure');

    // 2) Retry succeeds -> replaces broken tile, clears queue, shows emerald status
    failNext = false;
    await act(async () => uploadBtn().props.onClick());
    assert.match(JSON.stringify(app.renderer.toJSON()), /1 image\(s\) uploaded and saved\./);
    assert.doesNotMatch(JSON.stringify(app.renderer.toJSON()), /missing\.jpg/);

    // 3) Full form submit hitting Inertia 500 or 413 HTML response cancels default error modal and shows inline explanation
    await act(async () => app.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }));
    let prevented = false;
    await app.triggerRouterEvent('invalid', {
      preventDefault() { prevented = true; },
      detail: { response: { status: 413 } },
    });
    assert.equal(prevented, true);
    assert.match(JSON.stringify(app.renderer.toJSON()), /Upload failed \(HTTP 413\): Selected file\(s\) exceed server upload limit/);
  } finally {
    await app.close();
  }
});

test('ProductForm renders global Color/Size presets, preserves variant row IDs on update, and confirms Variable->Simple switch', async () => {
  let confirmPrompt = '';
  const origConfirm = globalThis.window.showConfirm;
  globalThis.window.showConfirm = (msg, ok) => {
    confirmPrompt = msg;
    ok();
  };

  const app = await mount({
    canConfigureVariants: true,
    variantPresets: {
      colors: [{ name: 'Olive', hex: '#4d7c0f' }],
      sizes: ['Free Size', 'XL'],
      custom_templates: [{ name: 'Material', options: ['Cotton', 'Linen'] }],
    },
    product: {
      id: 45,
      name: 'Panjabi Shirt',
      category_id: 2,
      stock_quantity: 10,
      source_type: 'manual',
      images: [],
      variants: [
        { id: 501, type: 'Color', value: 'Olive', color_code: '#4d7c0f', price_delta: 0, stock: 5 },
        { id: 502, type: 'Size', value: 'XL', price_delta: 50, stock: 5 },
      ],
      custom_variant_groups: [
        { name: 'Weight', options: [{ id: 503, value: '250g', price_delta: 0, stock: 5 }] },
      ],
    },
  });

  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.match(json, /\/admin\/variant-configuration/);
    assert.match(json, /✓ Olive/);
    assert.match(json, /✓ XL/);
    assert.match(json, /Free Size/);
    assert.match(json, /\+ Material/);

    // Insert Custom Template group & submit to verify ID preservation
    const insertMat = app.renderer.root.findAllByType('button').find(b => b.children.join('') === '+ Material');
    await act(async () => insertMat.props.onClick());
    await act(async () => app.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }));

    const postCall = app.routerCalls.find(c => c.method === 'post');
    assert.ok(postCall);
    const entries = Object.fromEntries(postCall.data.entries);
    assert.equal(entries['color_variants[0][id]'], 501);
    assert.equal(entries['size_variants[0][id]'], 502);
    assert.equal(entries['custom_variant_groups[0][options][0][id]'], 503);
    assert.equal(entries['custom_variant_groups[1][name]'], 'Material');

    // Switching to Simple triggers confirmation when variants exist
    const simpleBtn = app.renderer.root.findAllByType('button').find(b =>
      b.findAllByType('span').some(span => String(span.children.join('')).includes('Simple Product'))
    );
    await act(async () => simpleBtn.props.onClick());
    assert.match(confirmPrompt, /Switching to Simple Product/);
  } finally {
    globalThis.window.showConfirm = origConfirm;
    await app.close();
  }
});
