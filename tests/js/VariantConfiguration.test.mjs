import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useMemo, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { showConfirm: (_msg, ok) => ok() };

const filename = new URL('../../resources/js/Pages/Admin/VariantConfiguration.jsx', import.meta.url);
const source = (await readFile(filename, 'utf8')).replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

async function mount(overrides = {}) {
  const routerCalls = [];
  const origPut = router.put;
  router.put = (url, data, options) => routerCalls.push({ method: 'put', url, data, options });

  const usePage = () => ({ props: overrides.pageProps || { errors: {}, flash: {} } });
  const context = vm.createContext({
    React,
    useState,
    useMemo,
    router,
    usePage,
    window: globalThis.window,
    Head: () => null,
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
  });

  vm.runInContext(`${code}\nglobalThis.Component = VariantConfiguration;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      presets: {
        colors: [{ name: 'Black', hex: '#000000' }],
        sizes: ['M', 'L'],
        custom_templates: [{ name: 'Storage', options: ['64GB', '128GB'] }],
      },
      defaults: {
        colors: [{ name: 'Black', hex: '#000000' }, { name: 'White', hex: '#ffffff' }],
        sizes: ['S', 'M', 'L'],
        custom_templates: [],
      },
      usage: { colors: { black: 4 }, sizes: { m: 7 }, custom_types: [], total_variants: 12, variable_products: 3 },
      canEdit: true,
      canViewProducts: true,
      canViewSkuConfig: true,
      canViewVariationMapping: false,
      canViewSettings: true,
      ...overrides,
    }));
  });

  return {
    renderer,
    routerCalls,
    close: async () => {
      await act(async () => renderer.unmount());
      router.put = origPut;
    },
  };
}

test('VariantConfiguration manages Color presets, Size chips, Custom templates and submits normalized PUT payload', async () => {
  const app = await mount();
  try {
    const colorNameInput = app.renderer.root.findByProps({ 'aria-label': 'New color label' });
    const colorHexInput = app.renderer.root.findByProps({ 'aria-label': 'New color hex code' });
    const addColorBtn = app.renderer.root.findAllByType('button').find(b => b.children.join('') === '+ Add Color Preset');

    await act(async () => colorHexInput.props.onChange({ target: { value: '#0F766E' } }));
    await act(async () => colorNameInput.props.onChange({ target: { value: 'Deep Teal' } }));
    await act(async () => addColorBtn.props.onClick());

    const sizeInput = app.renderer.root.findByProps({ 'aria-label': 'New size values' });
    const addSizeBtn = app.renderer.root.findAllByType('button').find(b => b.children.join('') === '+ Add Size(s)');
    await act(async () => sizeInput.props.onChange({ target: { value: 'XL, Free Size, m' } }));
    await act(async () => addSizeBtn.props.onClick());

    const tplName = app.renderer.root.findByProps({ 'aria-label': 'Template group name' });
    const tplOpts = app.renderer.root.findByProps({ 'aria-label': 'Template option values' });
    const addTplBtn = app.renderer.root.findAllByType('button').find(b => b.children.join('') === '+ Add Template');
    await act(async () => tplName.props.onChange({ target: { value: 'Material' } }));
    await act(async () => tplOpts.props.onChange({ target: { value: 'Cotton, Linen' } }));
    await act(async () => addTplBtn.props.onClick());

    await act(async () => app.renderer.root.findByType('form').props.onSubmit({ preventDefault() {} }));

    assert.equal(app.routerCalls.length, 1);
    assert.equal(app.routerCalls[0].url, '/admin/variant-configuration');
    assert.deepEqual(JSON.parse(JSON.stringify(app.routerCalls[0].data.colors)), [
      { name: 'Black', hex: '#000000' },
      { name: 'Deep Teal', hex: '#0f766e' },
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(app.routerCalls[0].data.sizes)), ['M', 'L', 'XL', 'Free Size']);
    assert.equal(app.routerCalls[0].data.custom_templates.length, 2);
  } finally {
    await app.close();
  }
});

test('VariantConfiguration enforces read-only view when canEdit is false and gates optional cross-links', async () => {
  const app = await mount({
    canEdit: false,
    canViewProducts: false,
    canViewVariationMapping: false,
  });
  try {
    const json = JSON.stringify(app.renderer.toJSON());
    assert.match(json, /Read-only view/);
    assert.doesNotMatch(json, /Save Presets/);
    assert.doesNotMatch(json, /Variable products/);
    assert.doesNotMatch(json, /Variation Mapping/);
  } finally {
    await app.close();
  }
});
