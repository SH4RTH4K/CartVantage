import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const accessibilitySource = (await readFile(new URL('../../resources/js/lib/useModalAccessibility.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '')
  .replaceAll('export function ', 'function ');

async function compileModal(relative, name) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace(`export default function ${name}`, `function ${name}`);
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}

const cartDrawerCode = await compileModal('../../resources/js/Components/Storefront/CartDrawer.jsx', 'CartDrawer');

function loadAccessibilityApi(doc = null, win = null) {
  const context = vm.createContext({
    useEffect,
    useRef,
    document: doc,
    window: win,
  });
  vm.runInContext(`${accessibilitySource}\nglobalThis.api = { getFocusableElements, trapFocusKeyDown, useModalAccessibility };`, context);
  return context.api;
}

test('trapFocusKeyDown wraps Tab/Shift+Tab inside modal container and calls onClose on Escape', () => {
  const focusCalls = [];
  let active = null;
  const firstEl = { id: 'first', getAttribute: () => null, focus: () => { active = firstEl; focusCalls.push('first'); } };
  const lastEl = { id: 'last', getAttribute: () => null, focus: () => { active = lastEl; focusCalls.push('last'); } };
  active = lastEl;

  const doc = {
    get activeElement() { return active; },
  };
  const container = {
    querySelectorAll: () => [firstEl, lastEl],
    contains: (node) => node === firstEl || node === lastEl,
    focus: () => focusCalls.push('container'),
  };

  const api = loadAccessibilityApi(doc, { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) });

  let prevented = 0;
  let closed = 0;
  const onClose = () => { closed += 1; };

  // Forward Tab on last element wraps to first
  api.trapFocusKeyDown({ key: 'Tab', shiftKey: false, preventDefault: () => { prevented += 1; } }, container, onClose, doc);
  assert.equal(prevented, 1);
  assert.equal(active, firstEl);

  // Reverse Shift+Tab on first element wraps to last
  api.trapFocusKeyDown({ key: 'Tab', shiftKey: true, preventDefault: () => { prevented += 1; } }, container, onClose, doc);
  assert.equal(prevented, 2);
  assert.equal(active, lastEl);

  // Escape invokes onClose
  api.trapFocusKeyDown({ key: 'Escape', preventDefault: () => { prevented += 1; } }, container, onClose, doc);
  assert.equal(closed, 1);
  assert.deepEqual(focusCalls, ['first', 'last']);
});

test('CartDrawer exposes accessible dialog semantics when open', async () => {
  const api = loadAccessibilityApi();
  const context = vm.createContext({
    React,
    useRef,
    useState,
    useEffect,
    useModalAccessibility: api.useModalAccessibility,
    usePage: () => ({ props: { cartItems: [], cartSubtotal: 0 } }),
    router: { post() {} },
    Link: (props) => React.createElement('a', props, props.children),
    SourcingNotice: () => React.createElement('div', null),
    requiresSourcing: () => false,
    money: (v) => `৳${v}`,
    imageUrl: (s) => s || '',
    trackAddToCart: () => {},
  });
  vm.runInContext(`${cartDrawerCode}\nglobalThis.CartDrawer = CartDrawer;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.CartDrawer, { isOpen: true, onClose: () => {} }));
  });

  const dialog = renderer.root.findByProps({ role: 'dialog' });
  assert.equal(dialog.props['aria-modal'], 'true');
  assert.equal(dialog.props['aria-hidden'], false);
  assert.equal(dialog.props['aria-label'], 'Shopping Cart');
  assert.equal(dialog.props.tabIndex, -1);
});
