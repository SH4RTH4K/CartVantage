import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import { useState, useEffect, useRef } from 'react';
import {
  DEFAULT_PAYMENT_METHODS,
  PAYMENT_FIELD_CONFIG,
  addProductToCart,
  calculateCashChange,
  changeCartItemVariant,
  updateCartItemQty,
} from '@/lib/posOrderHelper';

const AFTER_ACTION_OPTIONS = [
  { value: 'list', label: 'Save & Go to Orders' },
  { value: 'invoice', label: 'Save & Open Invoice' },
  { value: 'stay', label: 'Save & Stay (Next POS)' },
  { value: 'stay_invoice', label: 'Save, Stay & Print Invoice' },
];

const STOCK_FILTER_OPTIONS = [
  { value: 'all', label: 'All catalog' },
  { value: 'in_stock', label: 'Ready in stock' },
  { value: 'orderable', label: 'In stock + Sourcing' },
  { value: 'sourcing', label: 'Sourcing only (0 stock)' },
];

const resolvePosImage = item => {
  if (item?.image_url) return item.image_url;
  const raw = String(item?.image || '').trim();
  if (!raw) return '';
  return raw.startsWith('http') || raw.startsWith('/') ? raw : `/${raw}`;
};

export default function OrderCreate({
  initialProducts = [],
  initialTotalCount = null,
  initialInStockCount = null,
  reorderPrefill = null,
  customerPrefill = null,
  paymentMethods = null,
  shipInside = 60,
  shipOutside = 120,
  pickupEnabled = true,
  pickupLabel = 'Store Pickup',
  freeShippingMinSubtotal = 0,
  taxPercent = 0,
  canViewOrders: canViewOrdersProp,
  canViewInvoice: canViewInvoiceProp,
  canExecute: canExecuteProp,
  canViewInventory: canViewInventoryProp,
  canViewProducts: canViewProductsProp,
  bdcourierConfigured = false,
}) {
  const { flash = {}, auth = {} } = usePage().props;
  const user = auth?.user;
  const isAdminFallback = Boolean(user?.is_super_admin || user?.role === 'admin');
  const hasPerm = perm => Boolean(isAdminFallback || (user?.permissions || []).includes(perm));
  const canViewOrders = canViewOrdersProp ?? (user ? hasPerm('orders.view') : true);
  const canViewInvoice = canViewInvoiceProp ?? (user ? hasPerm('invoices.view') : true);
  const canExecute = canExecuteProp ?? (user ? hasPerm('orders.execute') : true);
  const canViewInventory = canViewInventoryProp ?? (user ? hasPerm('inventory.view') : true);
  const canViewProducts = canViewProductsProp ?? (user ? hasPerm('products.view') : true);
  const afterActionOptions = AFTER_ACTION_OPTIONS.filter(opt => {
    if (!canViewOrders && opt.value === 'list') return false;
    if (!canViewInvoice && ['invoice', 'stay_invoice'].includes(opt.value)) return false;
    return true;
  });
  const methodLabels = paymentMethods || DEFAULT_PAYMENT_METHODS;
  const methodKeys = Object.keys(methodLabels);
  const activePrefill = reorderPrefill || customerPrefill;
  const prefillZone = reorderPrefill?.shipping_zone || 'inside_dhaka';
  const prefillMethod = reorderPrefill?.payment_method || 'cod';
  const prefillCartItems = (reorderPrefill?.items || []).map(({ product, variant, qty }) => {
    const variantLabel = variant || null;
    const priceBase = Math.max(0, parseFloat(product.price) || 0);
    const matched = (product.variants || []).find(v => v.label === variantLabel);
    const effectivePrice = Math.max(0, priceBase + (matched ? parseFloat(matched.price_delta || 0) : 0));
    return {
      ...product,
      lineKey: `${product.id}::${variantLabel || ''}`,
      variant: variantLabel,
      qty: Math.max(1, Number(qty || 1)),
      price_base: priceBase,
      price: effectivePrice,
    };
  });

  const initialFormState = {
    customer_name: activePrefill?.customer_name || '',
    customer_phone: activePrefill?.customer_phone || '',
    customer_email: activePrefill?.customer_email || '',
    shipping_address: activePrefill?.shipping_address || '',
    city: activePrefill?.city || '',
    postal_code: activePrefill?.postal_code || '',
    shipping_zone: prefillZone,
    payment_method: prefillMethod,
    payment_status: PAYMENT_FIELD_CONFIG[prefillMethod]?.defaultPaymentStatus || 'pending',
    payment_txn_id: '',
    payment_sender_number: '',
    status: 'confirmed',
    after_action: canViewOrders ? 'list' : 'stay',
    items: prefillCartItems.map(i => ({
      product_id: i.id,
      qty: i.qty,
      variant: i.variant || null,
      price: parseFloat(i.price) || 0,
    })),
    discount_amount: 0,
    shipping_charge: prefillZone === 'pickup' ? 0 : (prefillZone === 'outside_dhaka' ? shipOutside : shipInside),
    internal_note: reorderPrefill?.source_order_number ? `Reordered from ${reorderPrefill.source_order_number}` : '',
    delivery_note: reorderPrefill?.delivery_note || '',
  };

  const { data, setData, post, processing, errors } = useForm(initialFormState);

  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState('all');
  const inStockOnly = stockFilter === 'in_stock';
  const [searchResults, setSearchResults] = useState(initialProducts);
  const [searchTotal, setSearchTotal] = useState(initialTotalCount ?? initialProducts.length);
  const [searchHasMore, setSearchHasMore] = useState(
    initialTotalCount != null ? initialProducts.length < initialTotalCount : false
  );
  const [isSearching, setIsSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupNotice, setLookupNotice] = useState(null);
  const [lookupMeta, setLookupMeta] = useState(null);
  const [uiError, setUiError] = useState('');
  const [cashReceived, setCashReceived] = useState('');
  const [showPickupAddress, setShowPickupAddress] = useState(
    Boolean(prefillZone === 'pickup' && (reorderPrefill?.shipping_address || reorderPrefill?.city))
  );
  const [recentOrderBanner, setRecentOrderBanner] = useState(flash?.created_order || null);
  const searchTimeout = useRef(null);
  const searchAbortRef = useRef(null);
  const searchSeqRef = useRef(0);
  const searchContainerRef = useRef(null);
  const searchInputRef = useRef(null);
  const lastLoadedPhoneRef = useRef('');

  const [cartItems, setCartItems] = useState(prefillCartItems);

  const productHasReadyStock = p => Number(p?.stock_quantity || 0) > 0 || Number(p?.sourced_stock_quantity || 0) > 0;
  const productMatchesStockFilter = (p, filter = stockFilter) => {
    if (filter === 'in_stock') return productHasReadyStock(p);
    if (filter === 'orderable') return productHasReadyStock(p) || Boolean(p?.allow_backorder);
    if (filter === 'sourcing') return !productHasReadyStock(p) && Boolean(p?.allow_backorder);
    return true;
  };
  const filteredInitialProducts = initialProducts.filter(p => productMatchesStockFilter(p, stockFilter));

  useEffect(() => {
    if (!searchTerm.trim() && stockFilter === 'all') {
      setSearchResults(initialProducts);
      setSearchTotal(initialTotalCount ?? initialProducts.length);
      setSearchHasMore(initialTotalCount != null ? initialProducts.length < initialTotalCount : false);
    }
  }, [initialProducts, initialTotalCount, stockFilter, searchTerm]);

  useEffect(() => () => {
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    searchAbortRef.current?.abort?.();
  }, []);

  const subtotal = cartItems.reduce((acc, item) => acc + ((parseFloat(item.price) || 0) * item.qty), 0);
  const totalUnits = cartItems.reduce((acc, item) => acc + Number(item.qty || 0), 0);
  const allItemsFreeShipping = cartItems.length > 0 && cartItems.every(i => Boolean(i.is_free_shipping));
  const qualifiesFreeShipping = allItemsFreeShipping || (Number(freeShippingMinSubtotal || 0) > 0 && subtotal >= Number(freeShippingMinSubtotal || 0));

  useEffect(() => {
    setData('items', cartItems.map(i => ({
      product_id: i.id,
      qty: i.qty,
      variant: i.variant || null,
      price: parseFloat(i.price) || 0,
    })));
  }, [cartItems]);

  useEffect(() => {
    if (data.shipping_zone === 'pickup' || qualifiesFreeShipping) {
      setData('shipping_charge', 0);
    } else {
      setData('shipping_charge', data.shipping_zone === 'inside_dhaka' ? shipInside : shipOutside);
    }
  }, [data.shipping_zone, shipInside, shipOutside, qualifiesFreeShipping]);

  useEffect(() => {
    if (errors.shipping_address || errors.city || errors.postal_code) {
      setShowPickupAddress(true);
    }
  }, [errors.shipping_address, errors.city, errors.postal_code]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fetchProductSearch = async (term, filter = stockFilter, offset = 0, signal = undefined) => {
    const params = new URLSearchParams();
    if (term.trim()) params.set('q', term.trim());
    if (filter === 'in_stock') params.set('in_stock', '1');
    if (filter && filter !== 'all') params.set('stock_filter', filter);
    params.set('limit', '25');
    if (offset > 0) params.set('offset', String(offset));
    params.set('with_meta', '1');

    const res = await fetch(`/admin/orders/product-search?${params.toString()}`, {
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
    if (res && res.status === 401) {
      throw new Error('Your admin session expired. Refresh this page and sign in again.');
    }
    if (res && res.ok === false) {
      throw new Error('Could not load products. Please try again.');
    }
    return res.json();
  };

  const applySearchPayload = (payload, append = false, activeFilter = stockFilter) => {
    const rawItems = Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : []);
    const safeItems = rawItems.filter(p => productMatchesStockFilter(p, activeFilter));
    const nextTotal = typeof payload?.total === 'number'
      ? payload.total
      : (append ? undefined : safeItems.length);

    if (append) {
      setSearchResults(prev => {
        const seen = new Set(prev.map(i => i.id));
        const merged = [...prev, ...safeItems.filter(i => !seen.has(i.id))];
        if (typeof payload?.total === 'number') {
          setSearchTotal(payload.total);
        } else {
          setSearchTotal(merged.length);
        }
        return merged;
      });
    } else {
      setSearchResults(safeItems);
      setSearchTotal(nextTotal ?? safeItems.length);
    }
    setSearchHasMore(Boolean(payload?.has_more));
  };

  const handleSearch = (term, nextFilter = stockFilter, immediate = false) => {
    setSearchTerm(term);
    setDropdownOpen(true);
    setSearchError('');
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    searchAbortRef.current?.abort?.();

    if (!term.trim() && nextFilter === 'all') {
      searchSeqRef.current += 1;
      setSearchResults(initialProducts);
      setSearchTotal(initialTotalCount ?? initialProducts.length);
      setSearchHasMore(initialTotalCount != null ? initialProducts.length < initialTotalCount : false);
      setIsSearching(false);
      return;
    }

    if (!term.trim()) {
      const localMatches = initialProducts.filter(p => productMatchesStockFilter(p, nextFilter));
      setSearchResults(localMatches);
      if (nextFilter === 'in_stock' && initialInStockCount != null) {
        setSearchTotal(initialInStockCount);
        setSearchHasMore(localMatches.length < initialInStockCount);
      } else {
        setSearchTotal(localMatches.length);
        setSearchHasMore(false);
      }
    }

    const requestSeq = ++searchSeqRef.current;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    searchAbortRef.current = controller;
    setIsSearching(true);

    const runFetch = () => {
      fetchProductSearch(term, nextFilter, 0, controller?.signal)
        .then(payload => {
          if (requestSeq !== searchSeqRef.current || controller?.signal?.aborted) return;
          applySearchPayload(payload, false, nextFilter);
          setIsSearching(false);
        })
        .catch(err => {
          if (requestSeq !== searchSeqRef.current || controller?.signal?.aborted || err?.name === 'AbortError') return;
          setSearchError(err?.message || 'Could not load products. Please try again.');
          setIsSearching(false);
        });
    };

    if (immediate) {
      runFetch();
    } else {
      searchTimeout.current = setTimeout(runFetch, 200);
    }
  };

  const loadMoreProducts = () => {
    if (loadingMore || isSearching) return;
    const requestSeq = searchSeqRef.current;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    searchAbortRef.current = controller;
    setLoadingMore(true);
    setSearchError('');

    fetchProductSearch(searchTerm, stockFilter, searchResults.length, controller?.signal)
      .then(payload => {
        if (requestSeq !== searchSeqRef.current || controller?.signal?.aborted) return;
        applySearchPayload(payload, true, stockFilter);
        setLoadingMore(false);
      })
      .catch(err => {
        if (requestSeq !== searchSeqRef.current || controller?.signal?.aborted || err?.name === 'AbortError') return;
        setSearchError(err?.message || 'Could not load more products.');
        setLoadingMore(false);
      });
  };

  const addToCart = (product) => {
    const result = addProductToCart(cartItems, product);
    setCartItems(result.items);
    setUiError(result.error);
    if (!result.error) {
      setSearchTerm('');
      setSearchResults(filteredInitialProducts);
      setSearchTotal(
        stockFilter === 'all'
          ? (initialTotalCount ?? initialProducts.length)
          : (stockFilter === 'in_stock' && initialInStockCount != null ? initialInStockCount : filteredInitialProducts.length)
      );
      setDropdownOpen(false);
    }
  };

  const handleSearchKeyDown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const term = searchTerm.trim();
    if (!term) return;

    const lower = term.toLowerCase();
    const exactMatch = searchResults.find(p => String(p.sku || '').trim().toLowerCase() === lower)
      || filteredInitialProducts.find(p => String(p.sku || '').trim().toLowerCase() === lower);

    if (exactMatch) {
      addToCart(exactMatch);
      return;
    }

    if (searchResults.length === 1) {
      addToCart(searchResults[0]);
      return;
    }

    // Immediate lookup if barcode/Enter fired before debounce finished
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    searchAbortRef.current?.abort?.();
    const requestSeq = ++searchSeqRef.current;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    searchAbortRef.current = controller;
    setIsSearching(true);
    setSearchError('');

    fetchProductSearch(term, stockFilter, 0, controller?.signal)
      .then(payload => {
        if (requestSeq !== searchSeqRef.current || controller?.signal?.aborted) return;
        const list = (Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : []))
          .filter(p => productMatchesStockFilter(p, stockFilter));
        applySearchPayload(payload, false, stockFilter);
        setIsSearching(false);
        const exact = list.find(p => String(p.sku || '').trim().toLowerCase() === lower);
        if (exact) {
          addToCart(exact);
        } else if (list.length === 1) {
          addToCart(list[0]);
        } else {
          setDropdownOpen(true);
        }
      })
      .catch(err => {
        if (requestSeq !== searchSeqRef.current || controller?.signal?.aborted || err?.name === 'AbortError') return;
        setSearchError(err?.message || 'Could not load products.');
        setIsSearching(false);
      });
  };

  const updateQty = (lineKey, newQty) => {
    const result = updateCartItemQty(cartItems, lineKey, newQty);
    setCartItems(result.items);
    setUiError(result.error);
  };

  const updatePrice = (lineKey, newPrice) => {
    const p = parseFloat(newPrice);
    setCartItems(prev => prev.map(i => (
      i.lineKey === lineKey
        ? { ...i, price: Number.isNaN(p) ? 0 : Math.max(0, p) }
        : i
    )));
  };

  const updateVariant = (lineKey, nextVariantLabel) => {
    const result = changeCartItemVariant(cartItems, lineKey, nextVariantLabel);
    setCartItems(result.items);
    setUiError(result.error);
  };

  const removeFromCart = (lineKey) => {
    setUiError('');
    setCartItems(prev => prev.filter(i => i.lineKey !== lineKey));
  };

  const lookupCustomerByPhone = async () => {
    const phoneQuery = String(data.customer_phone || '').trim();
    const nameQuery = String(data.customer_name || '').trim();
    const query = phoneQuery || (nameQuery !== 'Walk-in Customer' ? nameQuery : '');
    if (!query) return;
    setLookupLoading(true);
    setLookupNotice(null);
    setLookupMeta(null);
    try {
      const res = await fetch(`/admin/orders/customer-lookup?q=${encodeURIComponent(query)}`);
      const payload = await res.json();
      if (payload?.found) {
        const replacePreviousProfile = !lastLoadedPhoneRef.current || lastLoadedPhoneRef.current !== payload.phone;
        lastLoadedPhoneRef.current = payload.phone || '';
        setData(curr => {
          const isGenericName = !curr.customer_name || curr.customer_name === 'Walk-in Customer';
          return {
            ...curr,
            customer_phone: payload.phone || curr.customer_phone,
            customer_name: (replacePreviousProfile || isGenericName) ? (payload.name || curr.customer_name || '') : curr.customer_name,
            customer_email: replacePreviousProfile ? (payload.email || '') : (curr.customer_email || payload.email || ''),
            shipping_address: replacePreviousProfile ? (payload.shipping_address || '') : (curr.shipping_address || payload.shipping_address || ''),
            city: replacePreviousProfile ? (payload.city || '') : (curr.city || payload.city || ''),
            postal_code: replacePreviousProfile ? (payload.postal_code || '') : (curr.postal_code || payload.postal_code || ''),
          };
        });
        if (payload.shipping_address || payload.city) {
          setShowPickupAddress(true);
        }
        setLookupMeta({
          is_blocked: Boolean(payload.is_blocked),
          orders_count: Number(payload.orders_count || 0),
          delivered_count: Number(payload.delivered_count || 0),
          cancelled_count: Number(payload.cancelled_count || 0),
          bdcourier: payload.bdcourier || null,
        });
        setLookupNotice(payload.is_blocked ? 'Customer loaded — phone is on Blocked Phones list.' : 'Returning customer details loaded.');
      } else {
        setLookupNotice('No previous customer record found.');
      }
    } catch {
      setLookupNotice('Could not check customer history right now.');
    } finally {
      setLookupLoading(false);
    }
  };

  const selectPaymentMethod = (methodKey) => {
    const config = PAYMENT_FIELD_CONFIG[methodKey] || {};
    setData(curr => ({
      ...curr,
      payment_method: methodKey,
      payment_status: config.defaultPaymentStatus || curr.payment_status,
      ...(methodKey === 'cash' || methodKey === 'cod' ? { payment_txn_id: '', payment_sender_number: '' } : {}),
    }));
    if (methodKey !== 'cash') {
      setCashReceived('');
    }
  };

  const applyCounterPosPreset = () => {
    setData(curr => ({
      ...curr,
      shipping_zone: pickupEnabled ? 'pickup' : 'inside_dhaka',
      shipping_charge: 0,
      payment_method: 'cash',
      payment_status: 'verified',
      payment_txn_id: '',
      payment_sender_number: '',
      status: 'delivered',
      after_action: canViewInvoice ? 'stay_invoice' : 'stay',
      customer_name: curr.customer_name || 'Walk-in Customer',
    }));
    setShowPickupAddress(false);
    searchInputRef.current?.focus();
  };

  const applyDeliveryPreset = () => {
    setData(curr => ({
      ...curr,
      shipping_zone: 'inside_dhaka',
      shipping_charge: qualifiesFreeShipping ? 0 : shipInside,
      payment_method: 'cod',
      payment_status: 'pending',
      payment_txn_id: '',
      payment_sender_number: '',
      status: 'confirmed',
      after_action: 'list',
      customer_name: curr.customer_name === 'Walk-in Customer' ? '' : curr.customer_name,
    }));
  };

  const resetPosForNextOrder = (keepMode = 'pos') => {
    setCartItems([]);
    setCashReceived('');
    setLookupNotice(null);
    setLookupMeta(null);
    lastLoadedPhoneRef.current = '';
    setUiError('');
    setShowPickupAddress(false);
    setData(curr => ({
      ...initialFormState,
      shipping_zone: curr.shipping_zone,
      shipping_charge: curr.shipping_zone === 'pickup' ? 0 : (curr.shipping_zone === 'inside_dhaka' ? shipInside : shipOutside),
      payment_method: keepMode === 'pos' ? curr.payment_method : 'cod',
      payment_status: (PAYMENT_FIELD_CONFIG[curr.payment_method]?.defaultPaymentStatus) || 'pending',
      status: curr.status,
      after_action: canViewInvoice ? curr.after_action : (['invoice', 'stay_invoice'].includes(curr.after_action) ? 'stay' : curr.after_action),
    }));
    searchInputRef.current?.focus();
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (cartItems.length === 0) {
      setUiError('Please select at least one product for this order.');
      return;
    }
    if (discount > subtotal) {
      setUiError(`Order discount (৳${discount.toLocaleString()}) cannot exceed product subtotal (৳${subtotal.toLocaleString()}).`);
      return;
    }
    setUiError('');
    post('/admin/orders', {
      preserveScroll: true,
      onSuccess: (page) => {
        const created = page?.props?.flash?.created_order;
        if (created) {
          setRecentOrderBanner(created);
          if (canViewInvoice && created.open_invoice && created.invoice_url && typeof window !== 'undefined') {
            window.open(created.invoice_url, '_blank', 'noopener,noreferrer');
          }
          resetPosForNextOrder('pos');
          router?.reload?.({ only: ['initialProducts'], preserveState: true, preserveScroll: true });
        }
      },
    });
  };

  // Totals
  const discount = Math.max(0, parseFloat(data.discount_amount || 0) || 0);
  const shipping = Math.max(0, parseFloat(data.shipping_charge || 0) || 0);
  const taxable = Math.max(0, subtotal - discount);
  const tax = Math.round((taxable * taxPercent / 100) * 100) / 100;
  const total = taxable + shipping + tax;

  const paymentConfig = PAYMENT_FIELD_CONFIG[data.payment_method] || PAYMENT_FIELD_CONFIG.other;
  const cashMetrics = calculateCashChange(total, cashReceived);
  const isPickup = data.shipping_zone === 'pickup';

  return (
    <>
      <Head title="Create Order / POS" />
      <AdminLayout>
        <div className="max-w-7xl mx-auto space-y-5 pb-24 lg:pb-0">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {canViewOrders && (
                <Link href="/admin/orders" className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 transition-colors" aria-label="Back to orders">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M19 12H5M12 19l-7-7 7-7"/>
                  </svg>
                </Link>
              )}
              <div>
                <h1 className="text-xl font-bold text-gray-900">Create Order / Counter POS</h1>
                <p className="text-xs text-gray-500 mt-0.5">Scan or search SKUs (press Enter for exact SKU match), pick payment &amp; reserve stock</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={applyCounterPosPreset}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-orange-200 bg-orange-50 text-xs font-bold text-orange-700 hover:bg-orange-100 transition-colors"
              >
                Walk-in POS Preset
              </button>
              <button
                type="button"
                onClick={applyDeliveryPreset}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Delivery Preset
              </button>
            </div>
          </div>

          {reorderPrefill && (
            <div className="rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs sm:text-sm text-orange-950">
              <p className="font-semibold">
                Reordering from <span className="font-mono font-bold">{reorderPrefill.source_order_number}</span> — customer details and available items have been prefilled.
              </p>
              {reorderPrefill.skipped_items?.length > 0 && (
                <p className="mt-1 text-xs text-amber-800">
                  Skipped unavailable/out-of-stock item(s): {reorderPrefill.skipped_items.join(', ')}.
                </p>
              )}
            </div>
          )}

          {recentOrderBanner && (
            <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${recentOrderBanner.awaiting_sourcing ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}>
              <div className={`text-sm font-semibold ${recentOrderBanner.awaiting_sourcing ? 'text-amber-950' : 'text-emerald-900'}`}>
                Order <span className="font-mono font-bold">{recentOrderBanner.order_number}</span> created{recentOrderBanner.awaiting_sourcing ? ' — kept Pending (Awaiting sourcing until stock is received).' : ' and ready for the next customer.'}
              </div>
              <div className="flex items-center gap-2">
                {canViewInvoice && recentOrderBanner.invoice_url && (
                  <a
                    href={recentOrderBanner.invoice_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors"
                  >
                    Open Invoice
                  </a>
                )}
                {canViewOrders && recentOrderBanner.show_url && (
                  <Link
                    href={recentOrderBanner.show_url}
                    className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-emerald-800 text-xs font-semibold hover:bg-emerald-100 transition-colors"
                  >
                    View Order
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setRecentOrderBanner(null)}
                  className="px-2 py-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {uiError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {uiError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

            {/* Left Workspace (7 cols): Products & Customer Details */}
            <div className="lg:col-span-7 space-y-5">

              {/* Product Selection Card */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-visible">
                <div className="p-5 border-b border-gray-50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-gray-900">Products &amp; Cart</h2>
                      <p className="text-xs text-gray-400 mt-0.5">Search name, SKU, variant, category, or supplier · Press Enter to quick-add SKU</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 cursor-pointer select-none py-1">
                        <input
                          type="checkbox"
                          checked={inStockOnly}
                          onChange={e => {
                            const nextFilter = e.target.checked ? 'in_stock' : 'all';
                            setStockFilter(nextFilter);
                            handleSearch(searchTerm, nextFilter, true);
                          }}
                          className="h-3.5 w-3.5 rounded accent-orange-500"
                        />
                        <span>In stock only</span>
                      </label>
                      <select
                        aria-label="Product stock filter"
                        value={stockFilter}
                        onChange={e => {
                          const nextFilter = e.target.value;
                          setStockFilter(nextFilter);
                          handleSearch(searchTerm, nextFilter, true);
                        }}
                        className="rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-700 focus:border-orange-500 focus:bg-white focus:outline-none"
                      >
                        {STOCK_FILTER_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      {cartItems.length > 0 && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs bg-orange-100 text-orange-700 font-bold px-2.5 py-1 rounded-full">
                            {cartItems.length} {cartItems.length === 1 ? 'line' : 'lines'} · {totalUnits} qty
                          </span>
                          <button
                            type="button"
                            onClick={() => { setCartItems([]); setUiError(''); }}
                            className="text-xs font-semibold text-gray-400 hover:text-red-600 transition-colors"
                          >
                            Clear
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Search and Product Selector */}
                  <div className="mt-4 relative" ref={searchContainerRef}>
                    <div className="relative">
                      <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                      </svg>
                      <input
                        ref={searchInputRef}
                        type="text"
                        placeholder="Scan barcode / enter SKU or search product name..."
                        value={searchTerm}
                        onFocus={() => setDropdownOpen(true)}
                        onChange={(e) => handleSearch(e.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        className="w-full pl-10 pr-10 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-orange-500 focus:border-orange-500 outline-none transition-all"
                      />
                      {isSearching ? (
                        <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
                          <svg className="animate-spin h-4 w-4 text-orange-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                          </svg>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDropdownOpen(!dropdownOpen)}
                          aria-label="Toggle product list"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <path d="M6 9l6 6 6-6"/>
                          </svg>
                        </button>
                      )}
                    </div>

                    {/* Search / Selection Dropdown */}
                    {dropdownOpen && (
                      <div className="absolute z-40 mt-2 w-full bg-white rounded-2xl shadow-2xl border border-gray-100 max-h-[55vh] sm:max-h-96 flex flex-col overflow-hidden">
                        <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-gray-100 bg-gray-50/80 text-[11px] text-gray-500 shrink-0">
                          <span className="truncate font-medium">
                            {isSearching
                              ? 'Searching products…'
                              : `Showing ${searchResults.length}${searchTotal != null ? ` of ${Number(searchTotal).toLocaleString()}` : ''} ${stockFilter === 'in_stock' ? 'in-stock' : stockFilter === 'sourcing' ? 'sourcing-only' : stockFilter === 'orderable' ? 'orderable' : 'published'} product(s)`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setDropdownOpen(false)}
                            className="font-semibold text-gray-600 hover:text-gray-900 px-1.5 py-0.5 rounded shrink-0"
                          >
                            Close
                          </button>
                        </div>

                        <div className="overflow-y-auto divide-y divide-gray-50 flex-1">
                          {searchError ? (
                            <div role="alert" className="p-4 text-center space-y-2">
                              <p className="text-xs font-semibold text-red-600">{searchError}</p>
                              <button
                                type="button"
                                onClick={() => handleSearch(searchTerm, stockFilter, true)}
                                className="px-3 py-1 rounded-lg bg-orange-50 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                              >
                                Retry
                              </button>
                            </div>
                          ) : searchResults.length === 0 ? (
                            <div className="p-4 text-center space-y-2">
                              <p className="text-xs text-gray-500">
                                {stockFilter === 'in_stock'
                                  ? (searchTerm ? `No physical in-stock products match "${searchTerm}".` : 'No physical in-stock products found right now.')
                                  : (searchTerm ? `No products found matching "${searchTerm}"` : 'No products found.')}
                              </p>
                              <div className="flex flex-wrap items-center justify-center gap-2">
                                {stockFilter === 'in_stock' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStockFilter('orderable');
                                      handleSearch(searchTerm, 'orderable', true);
                                    }}
                                    className="px-2.5 py-1 rounded-lg border border-orange-200 bg-orange-50 text-xs font-semibold text-orange-700 hover:bg-orange-100"
                                  >
                                    Include sourcing items
                                  </button>
                                )}
                                {stockFilter !== 'all' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStockFilter('all');
                                      handleSearch(searchTerm, 'all', true);
                                    }}
                                    className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                                  >
                                    Show all catalog
                                  </button>
                                )}
                                {canViewInventory && (
                                  <a
                                    href="/admin/inventory"
                                    className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                                  >
                                    Manage Inventory
                                  </a>
                                )}
                                {!canViewInventory && canViewProducts && (
                                  <a
                                    href="/admin/products"
                                    className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                                  >
                                    Manage Products
                                  </a>
                                )}
                              </div>
                            </div>
                          ) : (
                            searchResults.map(product => {
                              const isAdded = cartItems.some(i => i.id === product.id);
                              const thumbSrc = resolvePosImage(product);
                              const readyUnits = Number(product.stock_quantity || 0) + Number(product.sourced_stock_quantity || 0);
                              return (
                                <button
                                  key={product.id}
                                  type="button"
                                  onClick={() => addToCart(product)}
                                  className={`w-full flex items-start sm:items-center gap-3 p-3 sm:p-3.5 text-left hover:bg-orange-50/50 transition-colors ${
                                    isAdded ? 'bg-orange-50/30' : ''
                                  }`}
                                >
                                  <div className="h-11 w-11 rounded-xl bg-gray-100 flex-shrink-0 overflow-hidden border border-gray-100 flex items-center justify-center">
                                    {thumbSrc ? (
                                      <img
                                        src={thumbSrc}
                                        alt={product.name}
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      <svg className="h-5 w-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                      </svg>
                                    )}
                                  </div>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold text-gray-900 line-clamp-2 sm:truncate">{product.name}</p>
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                      <span className="text-xs text-gray-500 font-mono">SKU: {product.sku || 'N/A'}</span>
                                      {(product.category_name || product.supplier_name) && (
                                        <span className="text-[11px] text-gray-400">
                                          {[product.category_name, product.supplier_name].filter(Boolean).join(' · ')}
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-1">
                                      <span className={`text-xs font-semibold ${
                                        readyUnits > 5
                                          ? 'text-green-600'
                                          : readyUnits > 0
                                            ? 'text-amber-600'
                                            : product.allow_backorder
                                              ? 'text-amber-700'
                                              : 'text-red-500'
                                      }`}>
                                        {`Stock: ${product.stock_quantity} · Locally received: ${Number(product.sourced_stock_quantity || 0)}${product.allow_backorder ? ' · Sourcing enabled' : ''}`}
                                        {product.tracks_variant_stock && Array.isArray(product.variants) && product.variants.length > 0
                                          ? ` · ${product.variants.filter(v => Number(v.stock || 0) > 0).length}/${product.variants.length} variants`
                                          : ''}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0">
                                    <p className="text-sm font-extrabold text-gray-900">৳{Number(product.price).toLocaleString()}</p>
                                    {isAdded ? (
                                      <span className="text-[10px] text-green-600 font-bold bg-green-50 px-1.5 py-0.5 rounded">Added +</span>
                                    ) : (
                                      <span className="text-[10px] text-orange-600 font-bold bg-orange-50 px-1.5 py-0.5 rounded">+ Add</span>
                                    )}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>

                        {searchHasMore && !searchError && (
                          <div className="border-t border-gray-100 bg-gray-50/70 px-3.5 py-2 text-center shrink-0">
                            <button
                              type="button"
                              disabled={loadingMore}
                              onClick={loadMoreProducts}
                              className="text-xs font-semibold text-orange-600 hover:text-orange-700 disabled:opacity-50"
                            >
                              {loadingMore ? 'Loading more…' : `Load more (${Math.max(0, Number(searchTotal || 0) - searchResults.length)} remaining)`}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Selected Cart Items Table */}
                <div className="p-5">
                  {cartItems.length === 0 ? (
                    <div className="text-center py-9 text-gray-400 bg-gray-50/50 rounded-xl border border-dashed border-gray-200">
                      <svg className="mx-auto h-9 w-9 mb-2 opacity-40 text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/>
                      </svg>
                      <p className="text-sm font-medium text-gray-600">No products added to order yet</p>
                      <p className="text-xs text-gray-400 mt-1">Search by name or press Enter on an SKU to start building the order</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="hidden sm:grid sm:grid-cols-12 gap-3 text-xs font-semibold text-gray-400 uppercase pb-2 border-b border-gray-100">
                        <div className="col-span-5">Product</div>
                        <div className="col-span-3 text-center">Unit Price</div>
                        <div className="col-span-2 text-center">Quantity</div>
                        <div className="col-span-2 text-right">Subtotal</div>
                      </div>

                      {cartItems.map(item => (
                        <div key={item.lineKey} className="p-3 bg-gray-50/70 hover:bg-gray-50 rounded-xl border border-gray-100 flex flex-col sm:grid sm:grid-cols-12 sm:items-center gap-3 transition-colors">
                          <div className="sm:col-span-5 flex items-center gap-3 min-w-0">
                            <div className="h-10 w-10 rounded-lg bg-white overflow-hidden border border-gray-200 flex-shrink-0 flex items-center justify-center">
                              {resolvePosImage(item) ? (
                                <img
                                  src={resolvePosImage(item)}
                                  alt={item.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <svg className="h-5 w-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-semibold text-gray-900 truncate">{item.name}</p>
                              <p className="text-[11px] text-gray-400 font-mono">
                                {item.sku ? `SKU: ${item.sku} · ` : ''}Stock: {item.stock_quantity} · Locally received: {Number(item.sourced_stock_quantity || 0)}{item.allow_backorder ? ' · Sourcing enabled' : ''}
                              </p>
                              {Array.isArray(item.variants) && item.variants.length > 0 && (
                                <select
                                  value={item.variant || ''}
                                  onChange={e => updateVariant(item.lineKey, e.target.value)}
                                  className="mt-1.5 w-full rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700 focus:border-orange-500 focus:outline-none"
                                >
                                  {item.variants.map(v => (
                                    <option key={v.id} value={v.label}>
                                      {v.label}{item.tracks_variant_stock ? ` (Stock: ${v.stock})` : ''}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </div>

                          <div className="sm:col-span-3 flex items-center justify-between sm:justify-center gap-2">
                            <span className="sm:hidden text-xs text-gray-500">Price:</span>
                            <div className="flex items-center bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-orange-500/30 focus-within:border-orange-500 transition-all shadow-sm">
                              <span className="text-xs font-bold text-gray-400 mr-1">৳</span>
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={item.price}
                                onChange={e => updatePrice(item.lineKey, e.target.value)}
                                className="w-20 text-sm font-bold text-gray-900 bg-transparent border-none p-0 focus:outline-none"
                                title="Custom Unit Price"
                              />
                            </div>
                          </div>

                          <div className="sm:col-span-2 flex items-center justify-between sm:justify-center gap-2">
                            <span className="sm:hidden text-xs text-gray-500">Qty:</span>
                            <div className="flex items-center bg-white rounded-lg border border-gray-200 shadow-sm">
                              <button
                                type="button"
                                onClick={() => updateQty(item.lineKey, item.qty - 1)}
                                className="px-2.5 py-1 text-gray-600 hover:bg-gray-100 rounded-l-lg transition-colors font-bold text-sm"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min="1"
                                step="1"
                                aria-label={`Quantity for ${item.name}`}
                                value={item.qty}
                                onChange={e => updateQty(item.lineKey, parseInt(e.target.value, 10))}
                                className="w-11 text-sm font-bold text-center bg-transparent border-0 py-1 px-0 focus:outline-none focus:ring-0"
                              />
                              <button
                                type="button"
                                onClick={() => updateQty(item.lineKey, item.qty + 1)}
                                className="px-2.5 py-1 text-gray-600 hover:bg-gray-100 rounded-r-lg transition-colors font-bold text-sm"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div className="sm:col-span-2 flex items-center justify-between sm:justify-end gap-2">
                            <span className="sm:hidden text-xs text-gray-500">Subtotal:</span>
                            <span className="text-sm font-extrabold text-gray-900">
                              ৳{Number((parseFloat(item.price) || 0) * item.qty).toLocaleString()}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeFromCart(item.lineKey)}
                              className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors ml-1"
                              title="Remove item"
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
                              </svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {errors.items && <p className="mt-2 text-sm text-red-500">{errors.items}</p>}
                </div>
              </div>

              {/* Customer & Delivery Details Card */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-gray-900">Customer &amp; Delivery</h2>
                    <p className="text-xs text-gray-400 mt-0.5">Look up returning customers by phone number</p>
                  </div>
                  {isPickup && (
                    <button
                      type="button"
                      onClick={() => setShowPickupAddress(prev => !prev)}
                      className="text-xs font-semibold text-orange-600 hover:text-orange-700"
                    >
                      {showPickupAddress ? 'Hide optional address' : '+ Add optional address'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Phone + Lookup first for fast counter UX */}
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Phone Number *</label>
                    <div className="flex gap-2">
                      <input
                        type="tel"
                        required
                        placeholder="01XXXXXXXXX"
                        value={data.customer_phone}
                        onChange={e => setData('customer_phone', e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            lookupCustomerByPhone();
                          }
                        }}
                        className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                      />
                      <button
                        type="button"
                        disabled={lookupLoading || (!data.customer_phone && !data.customer_name)}
                        onClick={lookupCustomerByPhone}
                        className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 shrink-0"
                      >
                        {lookupLoading ? '...' : 'Lookup'}
                      </button>
                    </div>
                    {lookupNotice && <p className={`mt-1 text-xs ${lookupMeta?.is_blocked ? 'text-rose-600 font-semibold' : 'text-gray-500'}`}>{lookupNotice}</p>}
                    {lookupMeta && (
                      <div className={`mt-1.5 flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] ${lookupMeta.is_blocked ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
                        {lookupMeta.is_blocked && <span className="font-bold text-rose-700">BLOCKED PHONE</span>}
                        <span>{`${lookupMeta.orders_count} orders (${lookupMeta.delivered_count} delivered, ${lookupMeta.cancelled_count} cancelled)`}</span>
                        {canExecute && bdcourierConfigured && lookupMeta.bdcourier && (
                          <span className="font-semibold text-indigo-700">
                            {`· Courier ${Number(lookupMeta.bdcourier.success_ratio || 0).toFixed(0)}% (${lookupMeta.bdcourier.risk_level || 'checked'})`}
                          </span>
                        )}
                      </div>
                    )}
                    {errors.customer_phone && <p className="mt-1 text-xs text-red-500">{errors.customer_phone}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Full Name *</label>
                    <input
                      type="text"
                      required
                      value={data.customer_name}
                      onChange={e => setData('customer_name', e.target.value)}
                      placeholder="Customer Name"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    />
                    {errors.customer_name && <p className="mt-1 text-xs text-red-500">{errors.customer_name}</p>}
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Email Address (Optional)</label>
                    <input
                      type="email"
                      placeholder="customer@example.com"
                      value={data.customer_email}
                      onChange={e => setData('customer_email', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    />
                    {errors.customer_email && <p className="mt-1 text-xs text-red-500">{errors.customer_email}</p>}
                  </div>

                  {(!isPickup || showPickupAddress) && (
                    <>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                          Delivery Address {isPickup ? '(Optional for Store Pickup)' : '*'}
                        </label>
                        <textarea
                          required={!isPickup}
                          rows="2"
                          placeholder={isPickup ? 'Optional note or Store Pickup' : 'House, Road, Area, District...'}
                          value={data.shipping_address}
                          onChange={e => setData('shipping_address', e.target.value)}
                          className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all resize-none"
                        />
                        {errors.shipping_address && <p className="mt-1 text-xs text-red-500">{errors.shipping_address}</p>}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                          City {isPickup ? '(Optional)' : '*'}
                        </label>
                        <input
                          type="text"
                          required={!isPickup}
                          placeholder={isPickup ? 'Store Pickup' : 'e.g. Dhaka, Chittagong'}
                          value={data.city}
                          onChange={e => setData('city', e.target.value)}
                          className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                        />
                        {errors.city && <p className="mt-1 text-xs text-red-500">{errors.city}</p>}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Postal Code (Optional)</label>
                        <input
                          type="text"
                          placeholder="e.g. 1216"
                          value={data.postal_code}
                          onChange={e => setData('postal_code', e.target.value)}
                          className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                        />
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Internal Note (Optional)</label>
                    <input
                      type="text"
                      placeholder="Private note for staff"
                      value={data.internal_note}
                      onChange={e => setData('internal_note', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Customer Delivery Note (Optional)</label>
                    <input
                      type="text"
                      placeholder="Special delivery note"
                      value={data.delivery_note}
                      onChange={e => setData('delivery_note', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    />
                  </div>
                </div>
              </div>

            </div>

            {/* Right Sticky Checkout Panel (5 cols): Payment, Shipping, Totals */}
            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sticky top-20 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-gray-900">Payment &amp; Summary</h2>
                  {qualifiesFreeShipping && (
                    <span className="text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full">
                      Free shipping unlocked
                    </span>
                  )}
                </div>

                {/* Shipping Zone */}
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Shipping Method / Zone</label>
                  <select
                    aria-label="Shipping Zone"
                    value={data.shipping_zone}
                    onChange={e => setData('shipping_zone', e.target.value)}
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm font-medium focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                  >
                    <option value="inside_dhaka">Inside Dhaka (৳{qualifiesFreeShipping ? 0 : shipInside})</option>
                    <option value="outside_dhaka">Outside Dhaka (৳{qualifiesFreeShipping ? 0 : shipOutside})</option>
                    {pickupEnabled && <option value="pickup">{pickupLabel} (৳0)</option>}
                  </select>
                </div>

                {/* Payment Method Quick Pills */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Payment Method</label>
                    <span className="text-[11px] font-semibold text-gray-500">{methodLabels[data.payment_method] || data.payment_method}</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="group" aria-label="Payment method">
                    {methodKeys.map(key => {
                      const active = data.payment_method === key;
                      const label = PAYMENT_FIELD_CONFIG[key]?.shortLabel || methodLabels[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => selectPaymentMethod(key)}
                          className={`px-2 py-2 rounded-xl text-xs font-bold border transition-all text-center ${
                            active
                              ? 'border-orange-500 bg-orange-50 text-orange-700 shadow-xs'
                              : 'border-gray-200 bg-gray-50/70 text-gray-700 hover:bg-gray-100'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  {errors.payment_method && <p className="mt-1 text-xs text-red-500">{errors.payment_method}</p>}
                </div>

                {/* Contextual Payment Reference / Sender Fields */}
                {paymentConfig.showReference && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-gray-50 border border-gray-200/80">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 uppercase tracking-wider mb-1">
                        {paymentConfig.txnLabel}
                      </label>
                      <input
                        type="text"
                        placeholder={paymentConfig.txnPlaceholder}
                        value={data.payment_txn_id}
                        onChange={e => setData('payment_txn_id', e.target.value)}
                        className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-2 text-xs font-mono focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none"
                      />
                      {errors.payment_txn_id && <p className="mt-1 text-xs text-red-500">{errors.payment_txn_id}</p>}
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 uppercase tracking-wider mb-1">
                        {paymentConfig.senderLabel}
                      </label>
                      <input
                        type="text"
                        placeholder={paymentConfig.senderPlaceholder}
                        value={data.payment_sender_number}
                        onChange={e => setData('payment_sender_number', e.target.value)}
                        className="w-full bg-white border border-gray-200 rounded-lg px-2.5 py-2 text-xs focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none"
                      />
                      {errors.payment_sender_number && <p className="mt-1 text-xs text-red-500">{errors.payment_sender_number}</p>}
                    </div>
                  </div>
                )}

                {/* Cash Counter Tendered / Change Due Calculator */}
                {paymentConfig.showCashCalculator && (
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">Cash Received (Counter)</label>
                      <div className="w-32 relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-emerald-700 font-bold text-xs">৳</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          placeholder={String(total)}
                          value={cashReceived}
                          onChange={e => setCashReceived(e.target.value)}
                          className="w-full bg-white border border-emerald-300 rounded-lg pl-6 pr-2 py-1.5 text-right text-sm font-bold text-gray-900 focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCashReceived(String(total))}
                        className="px-2 py-1 rounded-md bg-white border border-emerald-200 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        Exact
                      </button>
                      {[500, 1000, 2000, 5000].map(note => (
                        <button
                          key={note}
                          type="button"
                          onClick={() => setCashReceived(String(note))}
                          className="px-2 py-1 rounded-md bg-white border border-emerald-200 text-[11px] font-semibold text-gray-700 hover:bg-emerald-100"
                        >
                          ৳{note}
                        </button>
                      ))}
                    </div>
                    {cashMetrics.hasInput && (
                      <div className="flex items-center justify-between text-xs pt-1 border-t border-emerald-200/80">
                        {cashMetrics.shortfall > 0 ? (
                          <>
                            <span className="font-semibold text-red-700">Remaining Due</span>
                            <span className="font-extrabold text-red-700">৳{Number(cashMetrics.shortfall).toLocaleString()}</span>
                          </>
                        ) : (
                          <>
                            <span className="font-semibold text-emerald-800">Change Due</span>
                            <span className="font-extrabold text-emerald-800 text-sm">৳{Number(cashMetrics.changeDue).toLocaleString()}</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Payment Status & Initial Order Status */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Payment Status</label>
                    <select
                      aria-label="Payment Status"
                      value={data.payment_status}
                      onChange={e => setData('payment_status', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none"
                    >
                      <option value="pending">Pending</option>
                      <option value="verified">Verified / Paid</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Order Status</label>
                    <select
                      aria-label="Initial Order Status"
                      value={data.status}
                      onChange={e => setData('status', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none"
                    >
                      <option value="confirmed">Confirmed</option>
                      <option value="processing">Processing</option>
                      <option value="delivered">Delivered (POS)</option>
                      <option value="pending">Pending Review</option>
                    </select>
                  </div>
                </div>

                {/* Money Totals */}
                <div className="space-y-2.5 text-sm pt-2 border-t border-gray-100">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal ({cartItems.length} {cartItems.length === 1 ? 'line' : 'lines'})</span>
                    <span className="font-semibold text-gray-900">৳{Number(subtotal).toLocaleString()}</span>
                  </div>

                  <div className="flex justify-between items-center text-gray-600">
                    <span>Discount</span>
                    <div className="w-28 relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-xs">৳</span>
                      <input
                        type="number"
                        min="0"
                        max={subtotal}
                        step="any"
                        aria-label="Order discount"
                        value={data.discount_amount}
                        onChange={e => setData('discount_amount', e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg pl-6 pr-2 py-1 text-right text-sm font-semibold focus:bg-white focus:ring-1 focus:ring-orange-500 focus:border-orange-500 outline-none"
                      />
                    </div>
                  </div>
                  {(errors.discount_amount || discount > subtotal) && (
                    <p className="text-xs text-red-500 text-right">
                      {errors.discount_amount || 'Order discount cannot exceed product subtotal.'}
                    </p>
                  )}

                  <div className="flex justify-between items-center text-gray-600">
                    <span>Shipping</span>
                    <div className="w-28 relative">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-xs">৳</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label="Shipping charge"
                        value={data.shipping_charge}
                        onChange={e => setData('shipping_charge', e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg pl-6 pr-2 py-1 text-right text-sm font-semibold focus:bg-white focus:ring-1 focus:ring-orange-500 focus:border-orange-500 outline-none"
                      />
                    </div>
                  </div>

                  {taxPercent > 0 && (
                    <div className="flex justify-between text-gray-600">
                      <span>Tax ({taxPercent}%)</span>
                      <span className="font-semibold text-gray-900">৳{Number(tax).toLocaleString()}</span>
                    </div>
                  )}

                  <div className="border-t border-gray-100 pt-3 mt-1 flex justify-between items-center">
                    <span className="font-bold text-gray-900 text-base">Grand Total</span>
                    <span className="text-2xl font-black text-orange-600">৳{Number(total).toLocaleString()}</span>
                  </div>
                </div>

                {/* After-action & Submit */}
                <div className="pt-2 space-y-2.5 border-t border-gray-100">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">After Creating</label>
                    <select
                      aria-label="After Creating Action"
                      value={data.after_action}
                      onChange={e => setData('after_action', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-semibold text-gray-700 focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none"
                    >
                      {afterActionOptions.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={processing || cartItems.length === 0 || discount > subtotal}
                    className="w-full py-3.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold rounded-xl transition-all shadow-sm shadow-orange-200 flex items-center justify-center gap-2"
                  >
                    {processing ? (
                      <>
                        <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                        </svg>
                        Creating Order...
                      </>
                    ) : (
                      `Create Order · ৳${Number(total).toLocaleString()}`
                    )}
                  </button>
                  <p className="text-center text-xs text-gray-400">
                    {methodLabels[data.payment_method] || data.payment_method} · {data.payment_status === 'verified' ? 'Paid' : 'Payment pending'} · {data.status}
                  </p>
                </div>
              </div>
            </div>

            {/* Mobile / Tablet Sticky Bottom Checkout Bar */}
            <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-gray-200 bg-white/95 backdrop-blur px-4 py-3 shadow-lg flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-gray-500">{`${cartItems.length} ${cartItems.length === 1 ? 'line' : 'lines'} · ${totalUnits} qty`}</p>
                <p className="text-base font-black text-orange-600 truncate">{`৳${Number(total).toLocaleString()}`}</p>
              </div>
              <button
                type="submit"
                disabled={processing || cartItems.length === 0 || discount > subtotal}
                className="px-4 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold rounded-xl transition-colors shrink-0"
              >
                {processing ? 'Creating...' : 'Create Order'}
              </button>
            </div>

          </form>
        </div>
      </AdminLayout>
    </>
  );
}
