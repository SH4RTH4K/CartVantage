import { router } from '@inertiajs/react';

const REQUEST_TIMEOUT_MS = 10000;

let cartState = {
  count: 0,
  subtotal: 0,
  items: [],
};

let hasLiveUpdate = false;
let lastPropSignature = null;
let pendingOptimisticCount = 0;

function buildCartSignature(count, subtotal, items) {
  const itemPart = Array.isArray(items)
    ? items.map(item => `${item?.key ?? item?.product_id ?? ''}:${Number(item?.qty) || 0}:${item?.variant ?? ''}`).join('|')
    : '';
  return `${Number(count) || 0}::${Number(subtotal) || 0}::${itemPart}`;
}

export function emitCartEvent(eventName, detail = {}) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    const EventCtor = typeof window.CustomEvent === 'function'
      ? window.CustomEvent
      : (typeof CustomEvent === 'function' ? CustomEvent : null);
    if (EventCtor) {
      window.dispatchEvent(new EventCtor(eventName, { detail: { ...cartState, ...detail } }));
    }
  } catch {
    // Graceful no-op inside restricted VM/SSR test contexts
  }
}

export function getCartState() {
  return cartState;
}

export function syncCartFromProps({ count = 0, subtotal = 0, items = [] } = {}) {
  const nextCount = Number(count) || 0;
  const nextSubtotal = Number(subtotal) || 0;
  const nextItems = Array.isArray(items) ? items : [];
  const nextSig = buildCartSignature(nextCount, nextSubtotal, nextItems);

  if (lastPropSignature === nextSig) {
    return;
  }

  lastPropSignature = nextSig;
  cartState = {
    count: nextCount,
    subtotal: nextSubtotal,
    items: nextItems,
  };
  emitCartEvent('cart:updated');
}

export function applyCartPayload(cart, meta = {}) {
  if (!cart || typeof cart !== 'object') return cartState;
  const nextItems = Array.isArray(cart.items) ? cart.items : cartState.items;
  const fallbackCount = nextItems.reduce((sum, item) => sum + (Number(item?.qty) || 0), 0);

  hasLiveUpdate = true;
  cartState = {
    count: Number(cart.count ?? fallbackCount) || 0,
    subtotal: Number(cart.subtotal ?? cartState.subtotal) || 0,
    items: nextItems,
  };

  emitCartEvent('cart:updated', meta);
  if (meta.added) {
    emitCartEvent('cart:added', meta);
  }

  if (!meta.optimistic) {
    try {
      router?.flushAll?.();
    } catch {
      // Ignore when router mock has no flushAll
    }
  }

  return cartState;
}

export function subscribeCart(callback) {
  if (typeof callback === 'function' && (hasLiveUpdate || lastPropSignature !== null)) {
    callback(cartState);
  }
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {};
  }
  const onUpdate = () => callback?.(cartState);
  window.addEventListener('cart:updated', onUpdate);
  return () => window.removeEventListener('cart:updated', onUpdate);
}

function getCsrfToken() {
  if (typeof document === 'undefined') return '';
  return document.querySelector?.('meta[name="csrf-token"]')?.getAttribute('content') || '';
}

export async function postCartJson(url, payload, meta = {}) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timedOut = false;
  const timerId = controller && typeof setTimeout === 'function'
    ? setTimeout(() => { timedOut = true; controller.abort(); }, meta.timeoutMs || REQUEST_TIMEOUT_MS)
    : null;

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-CSRF-TOKEN': getCsrfToken(),
      },
      body: JSON.stringify(payload || {}),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (networkErr) {
    if (timerId && typeof clearTimeout === 'function') clearTimeout(timerId);
    if (timedOut || networkErr?.name === 'AbortError') {
      throw {
        status: 408,
        message: 'Cart update timed out. Please check your connection and try again.',
        errors: { cart: 'Cart update timed out. Please try again.' },
      };
    }
    throw {
      status: 0,
      message: 'Network error while updating cart. Please try again.',
      errors: { cart: 'Network error while updating cart.' },
    };
  }

  if (timerId && typeof clearTimeout === 'function') {
    clearTimeout(timerId);
  }

  const data = await response.json().catch(() => null);

  if (response.status === 419) {
    throw {
      status: 419,
      message: 'Your session expired. Please refresh the page and try again.',
      errors: { cart: 'Your session expired. Please refresh the page and try again.' },
    };
  }

  if (!response.ok || data?.ok === false) {
    const firstFieldError = data?.errors
      ? Object.values(data.errors).flat()[0]
      : null;
    const message = firstFieldError || data?.message || 'Unable to update cart right now.';
    throw {
      status: response.status,
      message,
      errors: data?.errors || { cart: message },
    };
  }

  if (data?.cart && (!meta.deferIfPending || pendingOptimisticCount === 0)) {
    applyCartPayload(data.cart, {
      ...meta,
      message: data.message,
    });
  }

  return data;
}

export async function addCartItem(payload, meta = {}) {
  return postCartJson('/cart/add', payload, { added: true, ...meta });
}

/**
 * Apply instant optimistic cart count/items update and reconcile against server response,
 * automatically rolling back state and emitting 'cart:error' on server rejection or timeout.
 */
export async function optimisticAddCartItem(payload, { product = null, unitPrice = null, message = null } = {}) {
  const qty = Math.max(1, Number(payload?.qty) || 1);
  const productId = Number(payload?.product_id || product?.id || 0);
  const variant = payload?.variant || null;
  const key = `${productId}|${variant || ''}`;
  const price = Number(unitPrice ?? product?.sale_price ?? product?.regular_price ?? 0) || 0;

  const previousState = {
    count: cartState.count,
    subtotal: cartState.subtotal,
    items: cartState.items.map(item => ({ ...item })),
  };

  const nextItems = cartState.items.map(item => ({ ...item }));
  const existingIdx = nextItems.findIndex(item => item.key === key || (Number(item.product_id) === productId && (item.variant || null) === variant));
  if (existingIdx >= 0) {
    const existing = nextItems[existingIdx];
    const nextQty = (Number(existing.qty) || 0) + qty;
    const itemPrice = Number(existing.unit_price ?? existing.price ?? price) || 0;
    nextItems[existingIdx] = {
      ...existing,
      qty: nextQty,
      line_total: itemPrice * nextQty,
    };
  } else if (productId > 0) {
    const primary = product?.images?.find?.(img => img?.is_primary) || product?.images?.[0];
    const thumb = product?.default_image_url || primary?.urls?.[320] || primary?.urls?.[640] || '';
    nextItems.push({
      key,
      product_id: productId,
      name: product?.name || 'Product',
      slug: product?.url_key || product?.slug || String(productId),
      image: primary?.path || null,
      image_id: primary?.id || null,
      image_url: thumb,
      variant,
      price,
      unit_price: price,
      qty,
      line_total: price * qty,
      product: {
        id: productId,
        stock_quantity: Number(product?.available_stock_quantity ?? product?.stock_quantity ?? 0),
        sourced_stock_quantity: Number(product?.sourced_stock_quantity ?? 0),
        allow_backorder: Boolean(product?.allow_backorder),
        can_order: Boolean(product?.can_order ?? true),
      },
    });
  }

  pendingOptimisticCount += 1;
  applyCartPayload({
    count: previousState.count + qty,
    subtotal: previousState.subtotal + (price * qty),
    items: nextItems,
  }, {
    added: true,
    optimistic: true,
    message: message || `Added "${product?.name || 'item'}" to cart.`,
  });

  try {
    const data = await postCartJson('/cart/add', payload, {
      added: false,
      deferIfPending: true,
    });
    pendingOptimisticCount = Math.max(0, pendingOptimisticCount - 1);
    if (pendingOptimisticCount === 0 && data?.cart) {
      applyCartPayload(data.cart, { added: false, optimistic: false });
    }
    return data;
  } catch (err) {
    pendingOptimisticCount = Math.max(0, pendingOptimisticCount - 1);
    if (pendingOptimisticCount === 0) {
      applyCartPayload(previousState, { added: false, optimistic: false });
    } else {
      // Subtract only the failed delta when a newer optimistic add is still active
      const filtered = cartState.items
        .map(item => {
          if (item.key !== key) return item;
          const revertedQty = (Number(item.qty) || 0) - qty;
          return revertedQty > 0 ? { ...item, qty: revertedQty, line_total: (Number(item.unit_price) || price) * revertedQty } : null;
        })
        .filter(Boolean);
      applyCartPayload({
        count: Math.max(0, cartState.count - qty),
        subtotal: Math.max(0, cartState.subtotal - (price * qty)),
        items: filtered,
      }, { added: false, optimistic: true });
    }
    emitCartEvent('cart:error', { message: err?.message || 'Unable to add item to cart.' });
    throw err;
  }
}

export async function updateCartItem(key, qty) {
  return postCartJson('/cart/update', { key, qty });
}

export async function removeCartItem(key) {
  return postCartJson('/cart/remove', { key });
}
