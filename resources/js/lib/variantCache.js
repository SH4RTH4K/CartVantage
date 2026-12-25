const variantCache = new Map();
const variantInFlight = new Map();

export function getCachedProductVariants(productId) {
  const id = Number(productId);
  if (!id) return null;
  return variantCache.get(id) || null;
}

export function setCachedProductVariants(productId, payload) {
  const id = Number(productId);
  if (!id || !payload || !Array.isArray(payload.groups)) return;
  if (variantCache.size >= 100 && !variantCache.has(id)) {
    const oldestKey = variantCache.keys().next().value;
    if (oldestKey !== undefined) variantCache.delete(oldestKey);
  }
  variantCache.set(id, payload);
}

export function prefetchProductVariants(product) {
  if (!product?.id || typeof fetch !== 'function') {
    return Promise.resolve(null);
  }

  const id = Number(product.id);
  if (variantCache.has(id)) {
    return Promise.resolve(variantCache.get(id));
  }
  if (variantInFlight.has(id)) {
    return variantInFlight.get(id);
  }

  const key = encodeURIComponent(product.url_key || product.slug || id);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timerId = controller && typeof setTimeout === 'function'
    ? setTimeout(() => controller.abort(), 8000)
    : null;

  const request = fetch(`/product/${key}/variants`, {
    headers: { Accept: 'application/json' },
    ...(controller ? { signal: controller.signal } : {}),
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const data = await response.json();
      if (data && Array.isArray(data.groups)) {
        setCachedProductVariants(id, data);
        return data;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      if (timerId && typeof clearTimeout === 'function') clearTimeout(timerId);
      variantInFlight.delete(id);
    });

  variantInFlight.set(id, request);
  return request;
}
