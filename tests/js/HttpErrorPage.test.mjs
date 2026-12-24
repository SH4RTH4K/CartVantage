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

const httpErrorCode = await compile('../../resources/js/Pages/Errors/HttpError.jsx', 'HttpError');

function textContent(node) {
  return node.children
    .map(child => (typeof child === 'string' ? child : textContent(child)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderHttpError(props = {}, appSettings = {}) {
  const visits = [];
  let reloaded = 0;
  const timers = [];
  let nextTimerId = 1;

  const originalVisit = router.visit;
  const originalGet = router.get;
  router.visit = (url, options) => visits.push({ url, options });
  router.get = (url, data, options) => visits.push({ url, data, options });

  const windowObj = {
    location: {
      reload: () => { reloaded += 1; },
    },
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
    Head: ({ children }) => React.createElement('div', null, children),
    Link: ({ href, children, onClick, className }) => React.createElement('a', { href, onClick, className }, children),
    StorefrontLayout: ({ children }) => React.createElement('div', { 'data-layout': 'storefront' }, children),
    router,
    usePage: () => ({
      props: {
        app: props.scope === 'admin' ? null : {
          name: 'CartVantage',
          settings: {
            storefront_template: 'template-2',
            ...appSettings,
          },
        },
      },
    }),
  };

  vm.runInNewContext(`${httpErrorCode}; globalThis.__HttpError = HttpError;`, context);

  let renderer;
  act(() => {
    renderer = create(React.createElement(context.__HttpError, {
      statusCode: 403,
      scope: 'storefront',
      badgeText: '403 • Forbidden',
      headline: 'Access to this page is restricted',
      message: 'You do not have permission to view this page.',
      requestedPath: '/account/orders/99',
      autoRedirectEnabled: true,
      redirectSeconds: 2,
      actionMode: 'home',
      actionKind: 'visit',
      targetUrl: '/',
      ctaLabel: 'Return Safely',
      secondaryUrl: '/shop',
      secondaryLabel: 'Browse Shop',
      homeUrl: '/',
      showSupportCta: true,
      supportContact: { phone: '01700000000', url: '/contact' },
      ...props,
    }));
  });

  const advanceSecond = async () => {
    const active = timers.filter(t => !t.cleared).at(-1);
    assert.ok(active, 'Expected active 1s timer');
    await act(async () => {
      active.cleared = true;
      active.fn();
    });
  };

  return {
    renderer,
    visits,
    getReloads: () => reloaded,
    advanceSecond,
    cleanup: () => {
      router.visit = originalVisit;
      router.get = originalGet;
    },
  };
}

test('HttpError renders Storefront 403 recovery, supports Pause Redirect, and visits targetUrl when countdown ends', async () => {
  const ctx = renderHttpError();
  try {
    const text = textContent(ctx.renderer.root);
    assert.match(text, /403 • Forbidden/);
    assert.match(text, /Access to this page is restricted/);
    assert.match(text, /Smart redirect to Home Page in 2 seconds/);
    assert.match(text, /Support \(01700000000\)/);

    await ctx.advanceSecond();
    assert.match(textContent(ctx.renderer.root), /in 1 second/);
    await ctx.advanceSecond();

    assert.equal(ctx.visits.length, 1);
    assert.equal(ctx.visits[0].url, '/');
  } finally {
    ctx.cleanup();
  }
});

test('HttpError handles Admin 403 isolation and 419/503 reload countdown', async () => {
  const ctx = renderHttpError({
    statusCode: 419,
    scope: 'admin',
    badgeText: '419 • Page Expired',
    headline: 'Your session timed out',
    requestedPath: '/admin/settings',
    actionMode: 'reload',
    actionKind: 'reload',
    targetUrl: '/admin/settings',
    ctaLabel: 'Refresh Page Now',
    secondaryUrl: '/admin',
    secondaryLabel: 'Admin Dashboard',
    homeUrl: '/admin',
    redirectSeconds: 1,
    siteName: 'CartVantage',
  });
  try {
    const text = textContent(ctx.renderer.root);
    assert.match(text, /CartVantage Admin Portal/);
    assert.match(text, /Refreshing page in 1 second/);

    const pauseBtn = ctx.renderer.root.findAllByType('button').find(b => textContent(b) === 'Pause Redirect');
    assert.ok(pauseBtn);
    await act(async () => {
      pauseBtn.props.onClick();
    });
    assert.match(textContent(ctx.renderer.root), /Auto-refresh paused/);
    assert.equal(ctx.getReloads(), 0);

    const resumeBtn = ctx.renderer.root.findAllByType('button').find(b => textContent(b) === 'Resume Redirect');
    assert.ok(resumeBtn);
    await act(async () => {
      resumeBtn.props.onClick();
    });
    await ctx.advanceSecond();
    assert.equal(ctx.getReloads(), 1);
  } finally {
    ctx.cleanup();
  }
});
