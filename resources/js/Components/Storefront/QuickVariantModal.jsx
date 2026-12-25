import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, usePage } from '@inertiajs/react';
import { imageUrl, money } from '@/lib/utils';
import { useModalAccessibility } from '@/lib/useModalAccessibility';
import { getCachedProductVariants, prefetchProductVariants } from '@/lib/variantCache';

const safeUseModalAccessibility = typeof useModalAccessibility === 'function' ? useModalAccessibility : () => {};
const renderModalPortal = (node) => {
  if (typeof createPortal === 'function' && typeof document !== 'undefined' && document?.body) {
    return createPortal(node, document.body);
  }
  return node;
};

export default function QuickVariantModal({
  open = false,
  onClose,
  product,
  actionMode = 'cart',
  orderNowMode = 'quick_cod',
  submitting = false,
  externalError = '',
  onConfirmCart,
  onConfirmOrder,
}) {
  const { app } = usePage().props || {};
  const currencySymbol = app?.currency_symbol || '৳';
  const dialogRef = useRef(null);
  const closeBtnRef = useRef(null);

  const [variantPayload, setVariantPayload] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [selectionError, setSelectionError] = useState('');
  const [selected, setSelected] = useState({});
  const [qty, setQty] = useState(1);
  const [previewImg, setPreviewImg] = useState('');

  safeUseModalAccessibility({
    open: Boolean(open),
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
    onClose,
  });

  useEffect(() => {
    if (!open || typeof document === 'undefined' || !document.body?.style) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !product?.id) return undefined;

    let active = true;
    const fallbackPrimary = product.images?.find(img => img.is_primary) || product.images?.[0];
    const initialPhoto = fallbackPrimary?.urls?.[640] || fallbackPrimary?.urls?.[320] || imageUrl(fallbackPrimary?.path, product.name);

    setQty(1);
    setLoadError('');
    setSelectionError('');
    setPreviewImg(initialPhoto || '');

    const initSelectionFromData = (data) => {
      const nextSelected = {};
      (data?.groups || []).forEach((group) => {
        const availableOpts = (group.options || []).filter(opt => opt.in_stock !== false);
        if (group.options?.length === 1 && group.options[0]?.in_stock !== false) {
          nextSelected[group.name] = group.options[0].value;
          if (group.options[0].image_url) {
            setPreviewImg(group.options[0].image_url);
          }
        } else if (availableOpts.length === 1) {
          nextSelected[group.name] = availableOpts[0].value;
        }
      });
      setSelected(nextSelected);
    };

    const cached = typeof getCachedProductVariants === 'function' ? getCachedProductVariants(product.id) : null;
    if (cached) {
      setVariantPayload(cached);
      setLoading(false);
      if (cached.default_image_url) setPreviewImg(cached.default_image_url);
      initSelectionFromData(cached);
      return () => { active = false; };
    }

    setVariantPayload(null);
    setLoading(true);
    const fetcher = typeof prefetchProductVariants === 'function'
      ? prefetchProductVariants(product)
      : (typeof fetch === 'function'
        ? fetch(`/product/${encodeURIComponent(product.url_key || product.slug || product.id)}/variants`, { headers: { Accept: 'application/json' } }).then(r => (r.ok ? r.json() : null))
        : Promise.resolve(null));

    fetcher.then((data) => {
      if (!active) return;
      setLoading(false);
      if (!data || !Array.isArray(data.groups)) {
        setLoadError('Could not load product variants. Please view full details.');
        return;
      }
      setVariantPayload(data);
      if (data.default_image_url) setPreviewImg(data.default_image_url);
      initSelectionFromData(data);
    });

    return () => {
      active = false;
    };
  }, [open, product?.id]);

  const groups = variantPayload?.groups || [];
  const resolvedProduct = variantPayload || product || {};

  const priceMeta = useMemo(() => {
    let delta = 0;
    let minVariantStock = Infinity;
    const tracksVariantStock = Boolean(resolvedProduct.tracks_variant_stock);
    const allowBackorder = Boolean(resolvedProduct.allow_backorder);

    groups.forEach((group) => {
      const currentVal = selected[group.name];
      if (!currentVal) return;
      const opt = (group.options || []).find(item => item.value === currentVal);
      if (!opt) return;
      delta += Number(opt.price_delta) || 0;
      if (tracksVariantStock && !allowBackorder) {
        minVariantStock = Math.min(minVariantStock, Math.max(0, Number(opt.stock) || 0));
      }
    });

    const regularPrice = Number(resolvedProduct.regular_price) || 0;
    const rawSale = resolvedProduct.sale_price !== null && resolvedProduct.sale_price !== undefined
      ? Number(resolvedProduct.sale_price)
      : null;
    const basePrice = rawSale !== null && rawSale >= 0 ? rawSale : regularPrice;
    const onSale = rawSale !== null && rawSale < regularPrice;
    const unitPrice = Math.max(0, basePrice + delta);
    const compareUnitPrice = onSale ? Math.max(0, regularPrice + delta) : null;

    const globalStock = Math.max(0, Number(resolvedProduct.available_stock_quantity ?? resolvedProduct.stock_quantity ?? 0));
    const maxQty = allowBackorder
      ? 99
      : Math.max(0, Math.min(99, minVariantStock === Infinity ? globalStock : Math.min(globalStock, minVariantStock)));

    return {
      unitPrice,
      compareUnitPrice,
      maxQty: Math.max(1, maxQty),
      selectedOutOfStock: !allowBackorder && minVariantStock <= 0,
    };
  }, [groups, selected, resolvedProduct]);

  const missingGroups = useMemo(
    () => groups.filter(group => !selected[group.name]).map(group => group.name),
    [groups, selected]
  );

  if (!open || !product) return null;

  const productHref = `/product/${resolvedProduct.url_key || resolvedProduct.slug || product.id}`;
  const isOrderAction = actionMode === 'order';
  const primaryLabel = isOrderAction
    ? (orderNowMode === 'quick_cod' ? 'Proceed to Order Now' : 'Proceed to Checkout')
    : 'Confirm Add to Cart';

  const handleSelectOption = (groupName, option) => {
    if (option.in_stock === false) return;
    setSelectionError('');
    setSelected(prev => ({ ...prev, [groupName]: option.value }));
    if (option.image_url) {
      setPreviewImg(option.image_url);
    }
  };

  const buildVariantString = () => groups
    .filter(group => Boolean(selected[group.name]))
    .map(group => `${group.name}: ${selected[group.name]}`)
    .join(', ');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (loading || submitting) return;

    if (groups.length > 0 && missingGroups.length > 0) {
      setSelectionError(`Please choose ${missingGroups.join(' & ')} first.`);
      return;
    }

    if (priceMeta.selectedOutOfStock) {
      setSelectionError('The selected option is currently out of stock.');
      return;
    }

    const variantLabel = buildVariantString() || null;
    const payload = {
      product: resolvedProduct,
      variant: variantLabel,
      qty: Math.max(1, Math.min(qty, priceMeta.maxQty)),
      unitPrice: priceMeta.unitPrice,
    };

    if (isOrderAction) {
      onConfirmOrder?.(payload);
    } else {
      onConfirmCart?.(payload);
    }
  };

  return renderModalPortal(
    <div
      className="fixed inset-0 z-[1050] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`quick-variant-title-${product.id}`}
        tabIndex={-1}
        className="w-full sm:max-w-[460px] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-gray-100 overflow-hidden max-h-[90vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-gray-100 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden bg-gray-50 border border-gray-200 shrink-0">
              {previewImg ? (
                <img src={previewImg} alt={resolvedProduct.name} width="56" height="56" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-gray-300 text-xs">No Img</div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-orange-600">
                {isOrderAction ? 'Select Variant to Order' : 'Choose Variant'}
              </p>
              <h3 id={`quick-variant-title-${product.id}`} className="text-sm sm:text-[15px] font-bold text-gray-900 line-clamp-2 break-words leading-snug">
                {resolvedProduct.name}
              </h3>
              <div className="flex items-baseline gap-2 mt-0.5">
                <span className="text-sm font-extrabold text-gray-900 font-mono">
                  {money(priceMeta.unitPrice, currencySymbol)}
                </span>
                {priceMeta.compareUnitPrice !== null && (
                  <span className="text-xs text-gray-400 line-through font-mono">
                    {money(priceMeta.compareUnitPrice, currencySymbol)}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close variant picker"
            className="w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-600 shrink-0 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {loading ? (
            <div className="space-y-3 py-4" role="status" aria-label="Loading options">
              <div className="h-4 w-24 rounded bg-gray-200 animate-pulse" />
              <div className="flex flex-wrap gap-2">
                <div className="h-9 w-16 rounded-xl bg-gray-100 animate-pulse" />
                <div className="h-9 w-16 rounded-xl bg-gray-100 animate-pulse" />
                <div className="h-9 w-16 rounded-xl bg-gray-100 animate-pulse" />
              </div>
              <div className="h-4 w-20 rounded bg-gray-200 animate-pulse mt-3" />
              <div className="flex flex-wrap gap-2">
                <div className="h-9 w-12 rounded-xl bg-gray-100 animate-pulse" />
                <div className="h-9 w-12 rounded-xl bg-gray-100 animate-pulse" />
                <div className="h-9 w-12 rounded-xl bg-gray-100 animate-pulse" />
              </div>
            </div>
          ) : loadError ? (
            <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-700 space-y-2">
              <p className="font-semibold">{loadError}</p>
              <Link href={productHref} className="inline-flex items-center font-bold underline text-red-800">
                Open Full Product Page
              </Link>
            </div>
          ) : (
            <>
              {groups.map((group) => {
                const isColorGroup = group.name.toLowerCase() === 'color' || (group.options || []).some(opt => opt.color_code);
                const chosenValue = selected[group.name] || '';

                return (
                  <div key={group.name} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-gray-700">
                        {group.name}
                      </span>
                      <span className={`text-xs font-semibold ${chosenValue ? 'text-gray-900' : 'text-amber-600'}`}>
                        {chosenValue || `Select ${group.name}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(group.options || []).map((option) => {
                        const isSelected = chosenValue === option.value;
                        const isDisabled = option.in_stock === false;

                        return (
                          <button
                            key={option.id || option.value}
                            type="button"
                            disabled={isDisabled}
                            aria-pressed={isSelected}
                            onClick={() => handleSelectOption(group.name, option)}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                              isSelected
                                ? 'bg-[#0b1c21] text-white border-[#0b1c21] ring-2 ring-orange-300 shadow-xs cursor-pointer'
                                : isDisabled
                                  ? 'bg-gray-50 text-gray-400 border-gray-200 line-through cursor-not-allowed opacity-60'
                                  : 'bg-white text-gray-800 border-gray-200 hover:border-orange-400 hover:bg-orange-50/40 cursor-pointer'
                            }`}
                          >
                            {isColorGroup && option.color_code && (
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                                style={{ backgroundColor: option.color_code }}
                              />
                            )}
                            {option.image_url && (
                              <img
                                src={option.image_url}
                                alt=""
                                className="w-4 h-4 rounded object-cover border border-black/10 shrink-0"
                              />
                            )}
                            <span>{option.value}</span>
                            {Number(option.price_delta) > 0 && (
                              <span className={isSelected ? 'text-orange-200' : 'text-orange-600'}>
                                +{money(option.price_delta, currencySymbol)}
                              </span>
                            )}
                            {isDisabled && <span className="text-[10px]">(Out)</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Quantity Stepper */}
              <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-700">Quantity</span>
                <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl p-1">
                  <button
                    type="button"
                    disabled={qty <= 1 || submitting}
                    onClick={() => setQty(q => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="w-8 h-8 rounded-lg bg-white hover:bg-gray-100 disabled:opacity-40 flex items-center justify-center font-bold text-gray-800 border border-gray-200 cursor-pointer"
                  >
                    -
                  </button>
                  <span className="w-8 text-center text-sm font-bold text-gray-900">{qty}</span>
                  <button
                    type="button"
                    disabled={qty >= priceMeta.maxQty || submitting}
                    onClick={() => setQty(q => Math.min(priceMeta.maxQty, q + 1))}
                    aria-label="Increase quantity"
                    className="w-8 h-8 rounded-lg bg-white hover:bg-gray-100 disabled:opacity-40 flex items-center justify-center font-bold text-gray-800 border border-gray-200 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
            </>
          )}

          {(selectionError || externalError) && (
            <p role="alert" className="text-xs font-semibold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {selectionError || externalError}
            </p>
          )}

          {/* Modal Footer CTA */}
          {!loadError && (
            <div className="space-y-2.5 pt-1">
              <button
                type="submit"
                disabled={loading || submitting}
                className={`w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-bold text-white shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  isOrderAction ? 'bg-[#f15a24] hover:brightness-95' : 'bg-[#0b1c21] hover:brightness-110'
                }`}
              >
                {submitting ? 'Please wait...' : primaryLabel}
              </button>
              <div className="text-center">
                <Link
                  href={productHref}
                  onClick={() => onClose?.()}
                  className="inline-flex items-center justify-center text-xs font-semibold text-gray-600 hover:text-[#f15a24] underline underline-offset-2"
                >
                  View Full Product Details
                </Link>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
