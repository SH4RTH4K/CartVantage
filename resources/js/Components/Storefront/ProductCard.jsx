import { useState, useEffect } from 'react';
import { Link, usePage, router } from '@inertiajs/react';
import { money, imageUrl } from '@/lib/utils';
import { subscribeWishlist, toggleWishlistItem } from '@/lib/wishlist';
import PulseHeart from './PulseHeart';
import CodOrderModal from './CodOrderModal';
import QuickVariantModal from './QuickVariantModal';
import { trackAddToCart } from '@/lib/tracking';
import ProductAvailability from './ProductAvailability';
import { productAvailability } from '@/lib/productAvailability';
import { prefetchProductVariants } from '@/lib/variantCache';
import { addCartItem, optimisticAddCartItem, subscribeCart } from '@/lib/cartStore';

let productPageModule;
const preloadProductPage = () => {
  productPageModule ??= import('@/Pages/Storefront/Product.jsx');
  return productPageModule;
};

export default function ProductCard({ product, highlightDiscount = true, priority = false }) {
  const { app, cartItems = [], auth } = usePage().props;
  const isTemplateOne = app?.settings?.storefront_template === 'template-1';
  const [imageError, setImageError] = useState(false);
  const [inWishlist, setInWishlist] = useState(false);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [storeAlreadyOrdered, setStoreAlreadyOrdered] = useState(null);
  const [variantModalOpen, setVariantModalOpen] = useState(false);

  useEffect(() => {
    if (typeof subscribeCart !== 'function') return undefined;
    return subscribeCart((state) => {
      if (Array.isArray(state?.items)) {
        const has = state.items.some(item => Number(item.product_id) === Number(product.id));
        setStoreAlreadyOrdered(prev => (prev === has ? prev : has));
      }
    });
  }, [product.id]);
  const [variantActionMode, setVariantActionMode] = useState('cart');
  const [codModalOpen, setCodModalOpen] = useState(false);
  const [codSelection, setCodSelection] = useState(null);
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [actionError, setActionError] = useState('');

  useEffect(() => subscribeWishlist((wishlist) => {
    setInWishlist(wishlist.some(p => p.id === product.id));
    setWishlistCount(wishlist.length);
  }), [product.id]);

  const toggleWishlist = (nextLiked) => {
    toggleWishlistItem(product, nextLiked, Boolean(auth?.user));
  };
  
  const regularPrice = Number(product.regular_price) || 0;
  const salePrice = Number(product.sale_price) || 0;
  const hasDiscount = salePrice > 0 && regularPrice > salePrice;
  const discountAmount = hasDiscount ? regularPrice - salePrice : 0;
  const discount = hasDiscount ? Math.round((discountAmount / regularPrice) * 100) : 0;
  const unitPrice = hasDiscount ? salePrice : regularPrice;
  const freeShippingMin = Math.max(0, Number(app?.settings?.free_shipping_min_amount) || 0);
  const qualifiesFreeShipping = Boolean(product.is_free_shipping) || (freeShippingMin > 0 && unitPrice >= freeShippingMin);

  const primaryImage = product.images?.find(img => img.is_primary) || product.images?.[0];
  const productLinkLabel = String(product.name || '').length > 72
    ? `${String(product.name).slice(0, 69).trim()}…`
    : product.name;
  const versionQuery = primaryImage?.updated_at ? `?v=${encodeURIComponent(primaryImage.updated_at)}` : '';
  const url320 = primaryImage?.urls?.[320] || (primaryImage?.id ? `/media/product/${primaryImage.id}/320${versionQuery}` : null);
  const url640 = primaryImage?.urls?.[640] || (primaryImage?.id ? `/media/product/${primaryImage.id}/640${versionQuery}` : null);
  const imageSrc = url640 || imageUrl(primaryImage?.path, product.name);
  const imageSrcSet = url320 && url640 ? `${url320} 320w, ${url640} 640w` : undefined;
  const rating = Math.max(0, Math.min(5, Math.round(parseFloat(product.rating) || 0)));
  const cardBg = app.settings?.product_card_bg_color || '#FFFFFF';
  const cardText = app.settings?.product_card_text_color || '#111827';
  const orderNowBg = app.settings?.product_card_btn_bg_color || '#f15a24';
  const orderNowFg = app.settings?.product_card_btn_text_color || '#ffffff';
  const addCartBg = app.settings?.product_card_add_cart_bg_color || '#0b1c21';
  const addCartFg = app.settings?.product_card_add_cart_text_color || '#ffffff';
  const detailsBg = app.settings?.product_card_details_bg_color || '#f8fafc';
  const detailsFg = app.settings?.product_card_details_text_color || '#334155';

  const propAlreadyOrdered = (Array.isArray(cartItems) ? cartItems : []).some(item => Number(item.product_id) === Number(product.id));
  const alreadyOrdered = storeAlreadyOrdered !== null ? storeAlreadyOrdered : propAlreadyOrdered;
  const showAddToCart = app.settings?.product_card_show_add_to_cart !== false;
  const showOrderNow = app.settings?.product_card_show_order_now !== false;
  const showDetails = app.settings?.product_card_show_details !== false;
  const addCartText = app.settings?.product_card_add_cart_text || 'Add to Cart';
  const orderNowText = alreadyOrdered ? 'Already Ordered' : (app.settings?.product_card_buy_text || 'Order Now');
  const detailsText = app.settings?.product_card_details_text || 'Details';
  const orderNowMode = app.settings?.product_card_order_now_mode
    || (app.settings?.product_cta_action === 'checkout' ? 'checkout' : 'quick_cod');

  const hasVariants = Boolean(product.variants_exists);
  const { canOrder: inStock } = productAvailability(product);
  const productHref = `/product/${product.url_key || product.slug || product.id}`;
  const QuickVariantModalComponent = typeof QuickVariantModal !== 'undefined' ? QuickVariantModal : null;
  const CodOrderModalComponent = typeof CodOrderModal !== 'undefined' ? CodOrderModal : null;
  const triggerVariantPrefetch = () => {
    if (hasVariants && inStock && typeof prefetchProductVariants === 'function') {
      prefetchProductVariants(product);
    }
  };

  const submitCartAdd = async ({ targetProduct = product, variant = null, qty = 1, unitPrice: resolvedPrice = null, closeModalOnSuccess = false } = {}) => {
    setActionError('');
    const payload = {
      product_id: targetProduct.id,
      qty,
      ...(variant ? { variant } : {}),
    };

    if (typeof optimisticAddCartItem === 'function') {
      if (closeModalOnSuccess) setVariantModalOpen(false);
      setAddedFeedback(true);
      if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        window.setTimeout(() => setAddedFeedback(false), 1800);
      }
      try {
        await optimisticAddCartItem(payload, {
          product: targetProduct,
          unitPrice: resolvedPrice ?? unitPrice,
        });
        trackAddToCart({
          id: targetProduct.id,
          name: targetProduct.name,
          price: resolvedPrice ?? targetProduct.sale_price ?? targetProduct.regular_price,
          category: targetProduct.category?.name,
        }, qty, variant || null);
      } catch (error) {
        const msg = error?.errors?.variant?.[0] || error?.errors?.cart?.[0] || error?.message || 'Could not add product to cart.';
        setActionError(Array.isArray(msg) ? msg[0] : msg);
        setAddedFeedback(false);
      }
      return;
    }

    setActionSubmitting(true);
    if (typeof addCartItem === 'function') {
      try {
        await addCartItem(payload);
        trackAddToCart({
          id: targetProduct.id,
          name: targetProduct.name,
          price: targetProduct.sale_price ?? targetProduct.regular_price,
          category: targetProduct.category?.name,
        }, qty, variant || null);
        setAddedFeedback(true);
        if (closeModalOnSuccess) setVariantModalOpen(false);
        if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
          window.setTimeout(() => setAddedFeedback(false), 1800);
        }
      } catch (error) {
        const msg = error?.errors?.variant?.[0] || error?.errors?.cart?.[0] || error?.message || 'Could not add product to cart.';
        setActionError(Array.isArray(msg) ? msg[0] : msg);
      } finally {
        setActionSubmitting(false);
      }
      return;
    }

    router.post('/cart/add', payload, {
      preserveScroll: true,
      onSuccess: () => {
        trackAddToCart({
          id: targetProduct.id,
          name: targetProduct.name,
          price: targetProduct.sale_price ?? targetProduct.regular_price,
          category: targetProduct.category?.name,
        }, qty, variant || null);
        setAddedFeedback(true);
        if (closeModalOnSuccess) setVariantModalOpen(false);
        if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
          window.setTimeout(() => setAddedFeedback(false), 1800);
        }
      },
      onError: (errors) => {
        const msg = errors?.variant || errors?.cart || 'Could not add product to cart.';
        setActionError(msg);
      },
      onFinish: () => {
        setActionSubmitting(false);
      },
    });
  };

  const submitBuyNow = ({ targetProduct = product, variant = null, qty = 1 } = {}) => {
    setActionError('');
    setActionSubmitting(true);
    router.post('/cart/buy-now', {
      product_id: targetProduct.id,
      qty,
      ...(variant ? { variant } : {}),
    }, {
      preserveScroll: true,
      onError: (errors) => {
        const msg = errors?.variant || errors?.cart || 'Unable to proceed to checkout.';
        setActionError(msg);
      },
      onFinish: () => {
        setActionSubmitting(false);
      },
    });
  };

  const handleAddToCartClick = (e) => {
    e.preventDefault();
    e.stopPropagation?.();
    if (!inStock || actionSubmitting) return;
    setActionError('');
    if (hasVariants && QuickVariantModalComponent) {
      triggerVariantPrefetch();
      setVariantActionMode('cart');
      setVariantModalOpen(true);
      return;
    }
    submitCartAdd({ targetProduct: product, qty: 1 });
  };

  const handleOrderNowClick = (e) => {
    e.preventDefault();
    e.stopPropagation?.();
    if (!inStock || actionSubmitting) return;
    setActionError('');
    if (hasVariants && QuickVariantModalComponent) {
      triggerVariantPrefetch();
      setVariantActionMode('order');
      setVariantModalOpen(true);
      return;
    }
    if (orderNowMode === 'quick_cod' && CodOrderModalComponent) {
      setCodSelection({ product, qty: 1, variant: null, unitPrice });
      setCodModalOpen(true);
      return;
    }
    submitBuyNow({ targetProduct: product, qty: 1 });
  };

  const primaryActionsCount = (showAddToCart ? 1 : 0) + (showOrderNow ? 1 : 0);
  const addCartStyle = {
    backgroundColor: inStock ? addCartBg : '#cbd5e1',
    color: inStock ? addCartFg : '#475569',
  };
  const orderNowStyle = {
    backgroundColor: inStock ? orderNowBg : '#b7bfed',
    color: inStock ? orderNowFg : '#ffffff',
  };
  const detailsStyle = {
    backgroundColor: detailsBg,
    color: detailsFg,
  };
  const baseBtnClass = 'min-w-0 min-h-[38px] sm:min-h-[36px] rounded-xl text-[11px] sm:text-xs font-bold px-2.5 py-2 transition-all hover:brightness-95 active:scale-[0.99] flex items-center justify-center gap-1.5 text-center disabled:hover:brightness-100 disabled:active:scale-100 disabled:cursor-not-allowed cursor-pointer';

  return (
    <article 
      className={`product-card storefront-product-card relative flex flex-col h-full min-w-0 max-w-full overflow-hidden transition-all group ${isTemplateOne ? 'template-1-product-card' : 'rounded-[20px] border border-gray-100 shadow-sm p-2 hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)]'}`}
      style={{ backgroundColor: cardBg }}
    >
      <div className="relative shrink-0 aspect-square">
        <Link
          href={`/product/${product.url_key || product.slug || product.id}`}
          onPointerEnter={preloadProductPage}
          className="block w-full h-full overflow-hidden bg-gray-50 rounded-[14px]"
        >
          {discount > 0 && (
            <span className={`absolute left-2.5 top-2.5 z-10 text-white font-bold rounded-md shadow-sm ${highlightDiscount ? 'bg-[#c83e0b] px-2.5 py-1 text-[10px] sm:text-[11px]' : 'bg-[#047857] px-2 py-0.5 text-[10px] sm:text-[11px]'}`}>
              {highlightDiscount ? `${money(discountAmount)} OFF` : `-${discount}%`}
            </span>
          )}
          {!discount && qualifiesFreeShipping && (
            <span className="absolute left-2.5 top-2.5 z-10 bg-emerald-600 text-white text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded-md shadow-xs">
              Free Delivery
            </span>
          )}
          {discount > 0 && qualifiesFreeShipping && (
            <span className="absolute left-2.5 bottom-2.5 z-10 bg-emerald-700 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-md shadow-xs">
              Free Delivery
            </span>
          )}
          {imageSrc && !imageError ? (
            <img src={imageSrc} srcSet={imageSrcSet} sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw" width="640" height="640" decoding="async" fetchPriority={priority ? 'high' : 'auto'} onError={() => setImageError(true)} className="product-img w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" alt={product.name} loading={priority ? 'eager' : 'lazy'} />
          ) : (
            <div className="product-img w-full h-full flex items-center justify-center text-gray-300">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
            </div>
          )}
        </Link>
        <PulseHeart
          liked={inWishlist}
          count={wishlistCount}
          onChange={toggleWishlist}
          showCount={wishlistCount > 0}
          icon="heart"
          idleOutline
          size={20}
          corner={32}
          likedColor="#ff4d6d"
          idleColor="#8b8b93"
          pillColor="#232326"
          textColor="#f5f5f5"
          duration={560}
          dotSize={0.3}
          overshoot={1.7}
          beat={3}
          rollDuration={350}
          disabled={false}
          label={inWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
          description={product.name}
          className="product-card-pulse-heart absolute right-2.5 top-2.5 z-10"
        />
      </div>
      
      <div className="p-3 sm:p-4 flex-1 flex flex-col min-w-0">
        <span className="product-card-category text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">
          {product.category?.name || 'Category'}
        </span>
        
        <div className="flex flex-col min-w-0 gap-1.5 mb-3 sm:mb-4">
          <div className="min-w-0">
            <Link
              href={`/product/${product.url_key || product.slug || product.id}`}
              onPointerEnter={preloadProductPage}
              className="storefront-product-title block text-[13px] sm:text-[14px] hover:opacity-80 font-bold transition-colors leading-tight line-clamp-2"
              style={{ color: cardText }}
            >
              {productLinkLabel}
            </Link>
            <p className="mt-1 text-[10px] font-medium text-gray-500 truncate">SKU: <span className="font-mono text-gray-600">{product.sku || '—'}</span></p>
            <ProductAvailability product={product} className="mt-1" />
          </div>
          
          <div className="flex flex-row items-baseline justify-between flex-wrap gap-x-2 gap-y-1 leading-tight mt-0.5">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="storefront-product-price whitespace-nowrap font-bold text-gray-900 text-[13px] sm:text-[14px]">
                {money(product.sale_price || product.regular_price)}
              </span>
              {product.sale_price && product.regular_price > product.sale_price && (
                <span className="storefront-product-compare-price whitespace-nowrap text-[10px] sm:text-[11px] text-gray-500 line-through">
                  {money(product.regular_price)}
                </span>
              )}
            </div>
            {highlightDiscount && discount > 0 && (
              <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[9px] sm:text-[10px] font-extrabold text-[#c2410c] ring-1 ring-orange-200">
                Save {money(discountAmount)} ({discount}%)
              </span>
            )}
          </div>
        </div>
        
        <div
          className="mt-auto space-y-1.5 pt-1 storefront-product-actions"
          onPointerEnter={triggerVariantPrefetch}
          onFocus={triggerVariantPrefetch}
        >
          {primaryActionsCount > 0 && (
            <div className={`grid gap-1.5 ${primaryActionsCount === 2 ? 'grid-cols-1 min-[460px]:grid-cols-2' : 'grid-cols-1'}`}>
              {showAddToCart && (
                <button
                  type="button"
                  disabled={!inStock || actionSubmitting}
                  onClick={handleAddToCartClick}
                  style={addCartStyle}
                  aria-label={inStock ? `${addCartText} — ${product.name}` : `Out of stock — ${product.name}`}
                  className={`storefront-product-btn-cart ${baseBtnClass} shadow-xs`}
                >
                  <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                  <span className="min-w-0 truncate">{!inStock ? 'Out of Stock' : (addedFeedback ? 'Added ✓' : addCartText)}</span>
                </button>
              )}

              {showOrderNow && (
                <button
                  type="button"
                  disabled={!inStock || actionSubmitting}
                  onClick={handleOrderNowClick}
                  style={orderNowStyle}
                  aria-label={inStock ? `${orderNowText} — ${product.name}` : `Out of stock — ${product.name}`}
                  className={`storefront-product-button storefront-product-btn-order ${baseBtnClass} shadow-sm`}
                >
                  <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span className="min-w-0 truncate">{inStock ? orderNowText : 'Out of Stock'}</span>
                </button>
              )}
            </div>
          )}

          {showDetails && (
            <Link
              href={productHref}
              onPointerEnter={preloadProductPage}
              style={detailsStyle}
              className="storefront-product-btn-details w-full min-h-[36px] rounded-xl border border-gray-200 text-xs font-semibold px-3 py-1.5 transition-all hover:border-gray-300 hover:brightness-95 flex items-center justify-center gap-1.5 text-center"
            >
              <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              <span className="min-w-0 truncate">{detailsText}</span>
            </Link>
          )}

          {actionError && !variantModalOpen && (
            <p role="alert" className="text-[11px] font-semibold text-red-600 leading-tight px-1">
              {actionError}
            </p>
          )}
        </div>
      </div>

      {variantModalOpen && QuickVariantModalComponent && (
        <QuickVariantModalComponent
          open={variantModalOpen}
          onClose={() => { setVariantModalOpen(false); setActionError(''); }}
          product={product}
          actionMode={variantActionMode}
          orderNowMode={orderNowMode}
          submitting={actionSubmitting}
          externalError={actionError}
          onConfirmCart={({ product: hydratedProduct, variant, qty, unitPrice: variantUnitPrice }) => {
            submitCartAdd({
              targetProduct: hydratedProduct || product,
              variant,
              qty,
              unitPrice: variantUnitPrice,
              closeModalOnSuccess: true,
            });
          }}
          onConfirmOrder={({ product: hydratedProduct, variant, qty, unitPrice: variantUnitPrice }) => {
            if (orderNowMode === 'quick_cod' && CodOrderModalComponent) {
              setVariantModalOpen(false);
              setCodSelection({
                product: hydratedProduct || product,
                qty,
                variant,
                unitPrice: variantUnitPrice,
              });
              setCodModalOpen(true);
              return;
            }
            submitBuyNow({
              targetProduct: hydratedProduct || product,
              variant,
              qty,
            });
          }}
        />
      )}

      {codModalOpen && CodOrderModalComponent && (
        <CodOrderModalComponent
          open={codModalOpen}
          onClose={() => setCodModalOpen(false)}
          product={codSelection?.product || product}
          qty={codSelection?.qty || 1}
          variant={codSelection?.variant || null}
          unitPrice={codSelection?.unitPrice ?? unitPrice}
          imageUrl={imageUrl}
        />
      )}
    </article>
  );
}
