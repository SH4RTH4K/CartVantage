import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, useForm, usePage } from '@inertiajs/react';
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

export default function OrderCreate({
  initialProducts = [],
  paymentMethods = null,
  shipInside = 60,
  shipOutside = 120,
  pickupEnabled = true,
  pickupLabel = 'Store Pickup',
  freeShippingMinSubtotal = 0,
  taxPercent = 0,
}) {
  const { flash = {} } = usePage().props;
  const methodLabels = paymentMethods || DEFAULT_PAYMENT_METHODS;
  const methodKeys = Object.keys(methodLabels);

  const initialFormState = {
    customer_name: '',
    customer_phone: '',
    customer_email: '',
    shipping_address: '',
    city: '',
    postal_code: '',
    shipping_zone: 'inside_dhaka',
    payment_method: 'cod',
    payment_status: 'pending',
    payment_txn_id: '',
    payment_sender_number: '',
    status: 'confirmed',
    after_action: 'list',
    items: [],
    discount_amount: 0,
    shipping_charge: shipInside,
    internal_note: '',
    delivery_note: '',
  };

  const { data, setData, post, processing, errors } = useForm(initialFormState);

  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState(initialProducts);
  const [isSearching, setIsSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupNotice, setLookupNotice] = useState(null);
  const [uiError, setUiError] = useState('');
  const [cashReceived, setCashReceived] = useState('');
  const [showPickupAddress, setShowPickupAddress] = useState(false);
  const [recentOrderBanner, setRecentOrderBanner] = useState(flash?.created_order || null);
  const searchTimeout = useRef(null);
  const searchContainerRef = useRef(null);
  const searchInputRef = useRef(null);

  const [cartItems, setCartItems] = useState([]);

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

  const handleSearch = (term) => {
    setSearchTerm(term);
    setDropdownOpen(true);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);

    if (!term.trim()) {
      setSearchResults(initialProducts);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimeout.current = setTimeout(() => {
      fetch(`/admin/orders/product-search?q=${encodeURIComponent(term.trim())}`)
        .then(res => res.json())
        .then(results => {
          setSearchResults(Array.isArray(results) ? results : []);
          setIsSearching(false);
        })
        .catch(() => setIsSearching(false));
    }, 220);
  };

  const addToCart = (product) => {
    const result = addProductToCart(cartItems, product);
    setCartItems(result.items);
    setUiError(result.error);
    if (!result.error) {
      setSearchTerm('');
      setSearchResults(initialProducts);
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
      || initialProducts.find(p => String(p.sku || '').trim().toLowerCase() === lower);

    if (exactMatch) {
      addToCart(exactMatch);
      return;
    }

    if (searchResults.length === 1) {
      addToCart(searchResults[0]);
      return;
    }

    // Immediate lookup if barcode/Enter fired before debounce finished
    setIsSearching(true);
    fetch(`/admin/orders/product-search?q=${encodeURIComponent(term)}`)
      .then(res => res.json())
      .then(results => {
        const list = Array.isArray(results) ? results : [];
        setSearchResults(list);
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
      .catch(() => setIsSearching(false));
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
    const phone = String(data.customer_phone || '').trim();
    if (!phone) return;
    setLookupLoading(true);
    setLookupNotice(null);
    try {
      const res = await fetch(`/admin/orders/customer-lookup?phone=${encodeURIComponent(phone)}`);
      const payload = await res.json();
      if (payload?.found) {
        setData(curr => ({
          ...curr,
          customer_phone: payload.phone || curr.customer_phone,
          customer_name: curr.customer_name || payload.name || '',
          customer_email: curr.customer_email || payload.email || '',
          shipping_address: curr.shipping_address || payload.shipping_address || '',
          city: curr.city || payload.city || '',
          postal_code: curr.postal_code || payload.postal_code || '',
        }));
        if (payload.shipping_address || payload.city) {
          setShowPickupAddress(true);
        }
        setLookupNotice('Returning customer details loaded.');
      } else {
        setLookupNotice('No previous customer record found for this phone.');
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
      after_action: 'stay_invoice',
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
    setUiError('');
    setShowPickupAddress(false);
    setData(curr => ({
      ...initialFormState,
      shipping_zone: curr.shipping_zone,
      shipping_charge: curr.shipping_zone === 'pickup' ? 0 : (curr.shipping_zone === 'inside_dhaka' ? shipInside : shipOutside),
      payment_method: keepMode === 'pos' ? curr.payment_method : 'cod',
      payment_status: (PAYMENT_FIELD_CONFIG[curr.payment_method]?.defaultPaymentStatus) || 'pending',
      status: curr.status,
      after_action: curr.after_action,
    }));
    searchInputRef.current?.focus();
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (cartItems.length === 0) {
      setUiError('Please select at least one product for this order.');
      return;
    }
    setUiError('');
    post('/admin/orders', {
      preserveScroll: true,
      onSuccess: (page) => {
        const created = page?.props?.flash?.created_order;
        if (created) {
          setRecentOrderBanner(created);
          if (created.open_invoice && created.invoice_url && typeof window !== 'undefined') {
            window.open(created.invoice_url, '_blank', 'noopener,noreferrer');
          }
          resetPosForNextOrder('pos');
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
        <div className="max-w-7xl mx-auto space-y-5">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link href="/admin/orders" className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 transition-colors" aria-label="Back to orders">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
              </Link>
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

          {recentOrderBanner && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold text-emerald-900">
                Order <span className="font-mono font-bold">{recentOrderBanner.order_number}</span> created and ready for the next customer.
              </div>
              <div className="flex items-center gap-2">
                {recentOrderBanner.invoice_url && (
                  <a
                    href={recentOrderBanner.invoice_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors"
                  >
                    Open Invoice
                  </a>
                )}
                {recentOrderBanner.show_url && (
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
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-gray-900">Products &amp; Cart</h2>
                      <p className="text-xs text-gray-400 mt-0.5">Type SKU or product name · Press Enter to quick-add exact SKU</p>
                    </div>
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
                      <div className="absolute z-20 mt-2 w-full bg-white rounded-2xl shadow-2xl border border-gray-100 max-h-80 overflow-y-auto divide-y divide-gray-50">
                        {searchResults.length === 0 ? (
                          <div className="p-4 text-center text-xs text-gray-400">
                            No products found matching &ldquo;{searchTerm}&rdquo;
                          </div>
                        ) : (
                          searchResults.map(product => {
                            const isAdded = cartItems.some(i => i.id === product.id);
                            return (
                              <button
                                key={product.id}
                                type="button"
                                onClick={() => addToCart(product)}
                                className={`w-full flex items-center gap-3.5 p-3.5 text-left hover:bg-orange-50/50 transition-colors ${
                                  isAdded ? 'bg-orange-50/30' : ''
                                }`}
                              >
                                <div className="h-11 w-11 rounded-xl bg-gray-100 flex-shrink-0 overflow-hidden border border-gray-100 flex items-center justify-center">
                                  {product.image ? (
                                    <img
                                      src={product.image.startsWith('http') ? product.image : `/${product.image}`}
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
                                  <p className="text-sm font-semibold text-gray-900 truncate">{product.name}</p>
                                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                                    <span className="text-xs text-gray-400 font-mono">SKU: {product.sku || 'N/A'}</span>
                                    <span className="text-xs text-gray-300">•</span>
                                    <span className={`text-xs font-semibold ${product.stock_quantity > 5 ? 'text-green-600' : product.stock_quantity > 0 ? 'text-amber-600' : 'text-red-500'}`}>
                                      Stock: {product.stock_quantity} · Locally received: {Number(product.sourced_stock_quantity || 0)}{product.allow_backorder ? ' · Sourcing enabled' : ''}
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
                              {item.image ? (
                                <img
                                  src={item.image.startsWith('http') ? item.image : `/${item.image}`}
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
                                Stock: {item.stock_quantity} · Locally received: {Number(item.sourced_stock_quantity || 0)}{item.allow_backorder ? ' · Sourcing enabled' : ''}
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
                              <span className="text-sm font-bold w-7 text-center">{item.qty}</span>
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
                        disabled={lookupLoading || !data.customer_phone}
                        onClick={lookupCustomerByPhone}
                        className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 shrink-0"
                      >
                        {lookupLoading ? '...' : 'Lookup'}
                      </button>
                    </div>
                    {lookupNotice && <p className="mt-1 text-xs text-gray-500">{lookupNotice}</p>}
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
                  <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Payment method">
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
                        step="any"
                        aria-label="Order discount"
                        value={data.discount_amount}
                        onChange={e => setData('discount_amount', e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-lg pl-6 pr-2 py-1 text-right text-sm font-semibold focus:bg-white focus:ring-1 focus:ring-orange-500 focus:border-orange-500 outline-none"
                      />
                    </div>
                  </div>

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
                      {AFTER_ACTION_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={processing || cartItems.length === 0}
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

          </form>
        </div>
      </AdminLayout>
    </>
  );
}
