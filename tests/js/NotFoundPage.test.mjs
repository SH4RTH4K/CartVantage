import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function compile(relative, component) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace(`export default function ${component}`, `function ${component}`);
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}

const notFoundCode = await compile('../../resources/js/Pages/Storefront/NotFound.jsx', 'NotFound');

function textContent(node) {
  return node.children
    .map(child => (typeof child === 'string' ? child : textContent(child)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderNotFound({
  pageProps = {},
  appSettings = {},
} = {}) {
  const visits = [];
  const gets = [];
  const timers = [];
  let nextTimerId = 1;

  const originalVisit = router.visit;
  const originalGet = router.get;
  router.visit = (url, options) => visits.push({ url, options });
  router.get = (url, data, options) => gets.push({ url, data, options });

  const windowObj = {
    setTimeout: (fn, ms) => {
      const entry = { id: nextTimerId++, fn, ms, cleared: false };
      timers.push(entry);
      return entry.id;
    },
    clearTimeout: (id) => {
      const found = timers.find(t => t.id === id);
      if (found) found.cleared = true;
    },
  };

  const context = {
    React,
    useEffect,
    useState,
    window: windowObj,
    Head: ({ children }) => React.createElement('div', { 'data-head': 'true' }, children),
    Link: ({ href, children, onClick, className }) => React.createElement('a', { href, onClick, className }, children),
    StorefrontLayout: ({ children }) => React.createElement('div', { 'data-layout': 'storefront' }, children),
    ProductCard: ({ product }) => React.createElement('article', { 'data-product-card': product.id }, product.name),
    router,
    usePage: () => ({
      props: {
        app: {
          name: 'CartVantage',
          settings: {
            storefront_template: 'template-2',
            not_found_auto_redirect_enabled: true,
            not_found_redirect_seconds: 3,
            ...appSettings,
          },
        },
      },
    }),
  };

  vm.runInNewContext(`${notFoundCode}; globalThis.__NotFound = NotFound;`, context);

  let renderer;
  act(() => {
    renderer = create(React.createElement(context.__NotFound, {
      contextType: 'product',
      requestedPath: '/product/kids-cotton-t-shirt-5-000862',
      suggestedQuery: 'kids cotton t shirt',
      headline: 'This product is no longer available',
      message: 'The product link may have expired or been removed.',
      suggestedCategories: [{ id: 1, name: 'Kids Zone', slug: 'kids-zone' }],
      suggestedProducts: [
        { id: 101, name: 'Kids Soft Cotton T Shirt', slug: 'kids-soft-cotton-t-shirt' },
      ],
      autoRedirectEnabled: true,
      redirectSeconds: 3,
      ...pageProps,
    }));
  });

  const advanceSecond = async () => {
    const active = timers.filter(t => !t.cleared).at(-1);
    assert.ok(active, 'Expected active 1s countdown timer');
    await act(async () => {
      active.cleared = true;
      active.fn();
    });
  };

  return {
    renderer,
    visits,
    gets,
    timers,
    advanceSecond,
    cleanup: () => {
      router.visit = originalVisit;
      router.get = originalGet;
    },
  };
}

test('NotFound renders recovery details, counts down, and smart-redirects to Home', async () => {
  const ctx = renderNotFound();
  try {
    const text = textContent(ctx.renderer.root);
    assert.match(text, /404 • Product Unavailable/);
    assert.match(text, /This product is no longer available/);
    assert.match(text, /\/product\/kids-cotton-t-shirt-5-000862/);
    assert.match(text, /Smart redirect to Home Page in 3 seconds/);
    assert.match(text, /Kids Zone/);
    assert.match(text, /Kids Soft Cotton T Shirt/);

    const searchInput = ctx.renderer.root.findByProps({ id: 'not-found-search' });
    assert.equal(searchInput.props.value, 'kids cotton t shirt');

    await ctx.advanceSecond();
    assert.match(textContent(ctx.renderer.root), /in 2 seconds/);
    await ctx.advanceSecond();
    assert.match(textContent(ctx.renderer.root), /in 1 second/);
    await ctx.advanceSecond();

    assert.equal(ctx.visits.length, 1);
    assert.equal(ctx.visits[0].url, '/');
  } finally {
    ctx.cleanup();
  }
});

test('NotFound pauses countdown on user interaction and submits cleaned search query', async () => {
  const ctx = renderNotFound();
  try {
    const pauseButton = ctx.renderer.root.findAllByType('button').find(
      b => textContent(b) === 'Pause Redirect',
    );
    assert.ok(pauseButton);

    await act(async () => {
      pauseButton.props.onClick();
    });

    assert.match(textContent(ctx.renderer.root), /Auto-redirect to Home Page paused \(3s remaining\)/);
    assert.equal(ctx.visits.length, 0);

    const searchInput = ctx.renderer.root.findByProps({ id: 'not-found-search' });
    await act(async () => {
      searchInput.props.onChange({ target: { value: 'winter hoodie' } });
    });

    const form = ctx.renderer.root.findByType('form');
    await act(async () => {
      form.props.onSubmit({ preventDefault() {} });
    });

    assert.equal(ctx.gets.length, 1);
    assert.equal(ctx.gets[0].url, '/shop');
    assert.equal(ctx.gets[0].data.q, 'winter hoodie');
  } finally {
    ctx.cleanup();
  }
});

test('NotFound omits auto-redirect timer when disabled in Admin Theme settings', () => {
  const ctx = renderNotFound({
    appSettings: {
      not_found_auto_redirect_enabled: false,
      not_found_redirect_seconds: 0,
    },
    pageProps: {
      autoRedirectEnabled: false,
      redirectSeconds: 0,
    },
  });
  try {
    const text = textContent(ctx.renderer.root);
    assert.doesNotMatch(text, /Smart redirect to Home Page/);
    assert.equal(ctx.timers.length, 0);
  } finally {
    ctx.cleanup();
  }
});
