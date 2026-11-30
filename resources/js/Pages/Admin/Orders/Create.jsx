import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, useForm } from '@inertiajs/react';
import { useState, useEffect, useRef } from 'react';
import { orderQuantityLimit } from '@/lib/productAvailability';

export default function OrderCreate({
  initialProducts = [],
  shipInside = 60,
  shipOutside = 120,
  pickupEnabled = true,
  pickupLabel = 'Store Pickup',
  freeShippingMinSubtotal = 0,
  taxPercent = 0,
}) {
  const { data, setData, post, processing, errors } = useForm({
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
    status: 'confirmed',
    after_action: 'list',
    items: [],
    discount_amount: 0,
    shipping_charge: shipInside,
    internal_note: '',
    delivery_note: '',
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState(initialProducts);
  const [isSearching, setIsSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupNotice, setLookupNotice] = useState(null);
  const [uiError, setUiError] = useState('');
  const searchTimeout = useRef(null);
  const searchContainerRef = useRef(null);

  // Cart state helper (keyed by `${id}::${variant || ''}` so multiple variants of one SKU stay distinct)
  const [cartItems, setCartItems] = useState([]);

  const subtotal = cartItems.reduce((acc, item) => acc + ((parseFloat(item.price) || 0) * item.qty), 0);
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

  // Close dropdown on outside click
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
      return;
    }

    setIsSearching(true);
    searchTimeout.current = setTimeout(() => {
      fetch(`/admin/orders/product-search?q=${encodeURIComponent(term)}`)
        .then(res => res.json())
        .then(results => {
          setSearchResults(results);
          setIsSearching(false);
        })
        .catch(() => setIsSearching(false));
    }, 250);
  };

  const lineStockLimit = (product, variantLabel) => {
    if (product.allow_backorder) {
      return 9999;
    }
    if (variantLabel && Array.isArray(product.variants) && product.tracks_variant_stock) {
      const match = product.variants.find(v => v.label === variantLabel);
      if (match) {
        return Math.min(orderQuantityLimit(product), Math.max(0, Number(match.stock || 0)));
      }
    }
    return orderQuantityLimit(product);
  };

  const addToCart = (product) => {
    const defaultVariant = Array.isArray(product.variants) && product.variants.length > 0 ? product.variants[0] : null;
    const variantLabel = defaultVariant ? defaultVariant.label : null;
    const maxQty = lineStockLimit(product, variantLabel);

    if (maxQty < 1) {
      setUiError(`"${product.name}"${variantLabel ? ` (${variantLabel})` : ''} is out of stock.`);
      return;
    }

    setUiError('');
    const lineKey = `${product.id}::${variantLabel || ''}`;
    const initialPrice = Math.max(0, (parseFloat(product.price) || 0) + (defaultVariant ? parseFloat(defaultVariant.price_delta || 0) : 0));

    setCartItems(prev => {
      const exists = prev.find(i => i.lineKey === lineKey);
      if (exists) {
        if (exists.qty + 1 > maxQty) {
          setUiError(`Cannot add more than available stock (${maxQty}).`);
          return prev;
        }
        return prev.map(i => i.lineKey === lineKey ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { ...product, lineKey, variant: variantLabel, qty: 1, price: initialPrice }];
    });

    setSearchTerm('');
    setDropdownOpen(false);
  };

  const updateQty = (lineKey, newQty) => {
    if (newQty < 1) return;
    setUiError('');
    setCartItems(prev => prev.map(i => {
      if (i.lineKey === lineKey) {
        const limit = lineStockLimit(i, i.variant);
        if (newQty > limit) {
          setUiError(`Cannot exceed available stock (${limit}).`);
          return i;
        }
        return { ...i, qty: newQty };
      }
      return i;
    }));
  };

  const updatePrice = (lineKey, newPrice) => {
    const p = parseFloat(newPrice);
    setCartItems(prev => prev.map(i => {
      if (i.lineKey === lineKey) {
        return { ...i, price: isNaN(p) ? 0 : Math.max(0, p) };
      }
      return i;
    }));
  };

  const updateVariant = (lineKey, nextVariantLabel) => {
    setUiError('');
    setCartItems(prev => prev.map(i => {
      if (i.lineKey !== lineKey) return i;
      const matched = (i.variants || []).find(v => v.label === nextVariantLabel);
      const nextPrice = Math.max(0, (parseFloat(i.price_base ?? i.price) || 0) + (matched ? parseFloat(matched.price_delta || 0) : 0));
      const nextKey = `${i.id}::${nextVariantLabel || ''}`;
      return { ...i, lineKey: nextKey, variant: nextVariantLabel || null, price_base: i.price_base ?? i.price, price: nextPrice };
    }));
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

  const applyCounterPosPreset = () => {
    setData(curr => ({
      ...curr,
      shipping_zone: pickupEnabled ? 'pickup' : 'inside_dhaka',
      shipping_charge: 0,
      payment_method: 'cash',
      payment_status: 'verified',
      status: 'delivered',
      after_action: 'invoice',
      customer_name: curr.customer_name || 'Walk-in Customer',
    }));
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
    });
  };

  // Calculate Totals
  const discount = parseFloat(data.discount_amount || 0);
  const shipping = parseFloat(data.shipping_charge || 0);
  const taxable  = Math.max(0, subtotal - discount);
  const tax      = Math.round(taxable * taxPercent / 100);
  const total    = taxable + shipping + tax;

  return (
    <>
      <Head title="Create Order / POS" />
      <AdminLayout>
        <div className="max-w-5xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Link href="/admin/orders" className="p-2 rounded-xl hover:bg-gray-100 text-gray-500 transition-colors">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
              </Link>
              <div>
                <h1 className="text-xl font-bold text-gray-900">Create Order / Counter POS</h1>
                <p className="text-sm text-gray-500 mt-0.5">Search SKUs, choose variants, record cash/digital payment &amp; reserve stock</p>
              </div>
            </div>
            <button
              type="button"
              onClick={applyCounterPosPreset}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-orange-200 bg-orange-50 text-xs font-bold text-orange-700 hover:bg-orange-100 transition-colors self-start sm:self-auto"
            >
              Walk-in POS Preset (Paid + Pickup)
            </button>
          </div>

          {uiError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {uiError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Left Column: Products & Customer Details */}
            <div className="lg:col-span-2 space-y-6">

              {/* Product Selection Card */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-visible">
                <div className="p-5 border-b border-gray-50">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-gray-900">Select Products</h2>
                      <p className="text-xs text-gray-400 mt-0.5">Search or click to select products and customize prices</p>
                    </div>
                    {cartItems.length > 0 && (
                      <span className="text-xs bg-orange-100 text-orange-700 font-bold px-2.5 py-1 rounded-full">
                        {cartItems.length} {cartItems.length === 1 ? 'item' : 'items'} in order
                      </span>
                    )}
                  </div>

                  {/* Search and Product Selector */}
                  <div className="mt-4 relative" ref={searchContainerRef}>
                    <div className="relative">
                      <svg className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                      </svg>
                      <input
                        type="text"
                        placeholder="Click to browse or search products by name / SKU..."
                        value={searchTerm}
                        onFocus={() => setDropdownOpen(true)}
                        onChange={(e) => handleSearch(e.target.value)}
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
                                  <div className="flex items-center gap-2 mt-0.5">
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
                    <div className="text-center py-10 text-gray-400 bg-gray-50/50 rounded-xl border border-dashed border-gray-200">
                      <svg className="mx-auto h-10 w-10 mb-2 opacity-40 text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/>
                      </svg>
                      <p className="text-sm font-medium text-gray-600">No products added to order yet</p>
                      <p className="text-xs text-gray-400 mt-1">Search or select from the dropdown above to add products</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="hidden sm:grid sm:grid-cols-12 gap-3 text-xs font-semibold text-gray-400 uppercase pb-2 border-b border-gray-100">
                        <div className="col-span-5">Product</div>
                        <div className="col-span-3 text-center">Unit Price (Editable)</div>
                        <div className="col-span-2 text-center">Quantity</div>
                        <div className="col-span-2 text-right">Subtotal</div>
                      </div>

                      {cartItems.map(item => (
                        <div key={item.lineKey} className="p-3 bg-gray-50/70 hover:bg-gray-50 rounded-xl border border-gray-100 flex flex-col sm:grid sm:grid-cols-12 sm:items-center gap-3 transition-colors">
                          {/* Product Info */}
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
                              <p className="text-xs text-gray-400 font-mono">Stock: {item.stock_quantity} · Locally received: {Number(item.sourced_stock_quantity || 0)}{item.allow_backorder ? ' · Sourcing enabled' : ''}</p>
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

                          {/* Editable Price Option */}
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

                          {/* Quantity Controls */}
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

                          {/* Subtotal & Delete */}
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

              {/* Customer Details Form Card */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <h2 className="text-base font-semibold text-gray-900">Customer Details</h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Phone Number *</label>
                    <div className="flex gap-2">
                      <input
                        type="tel"
                        required
                        placeholder="01XXXXXXXXX"
                        value={data.customer_phone}
                        onChange={e => setData('customer_phone', e.target.value)}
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

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                      Delivery Address {data.shipping_zone === 'pickup' ? '(Optional for Store Pickup)' : '*'}
                    </label>
                    <textarea
                      required={data.shipping_zone !== 'pickup'}
                      rows="2"
                      placeholder={data.shipping_zone === 'pickup' ? 'Optional note or Store Pickup' : 'House, Road, Area, District...'}
                      value={data.shipping_address}
                      onChange={e => setData('shipping_address', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all resize-none"
                    />
                    {errors.shipping_address && <p className="mt-1 text-xs text-red-500">{errors.shipping_address}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">
                      City {data.shipping_zone === 'pickup' ? '(Optional)' : '*'}
                    </label>
                    <input
                      type="text"
                      required={data.shipping_zone !== 'pickup'}
                      placeholder={data.shipping_zone === 'pickup' ? 'Store Pickup' : 'e.g. Dhaka, Chittagong'}
                      value={data.city}
                      onChange={e => setData('city', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    />
                    {errors.city && <p className="mt-1 text-xs text-red-500">{errors.city}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Shipping Zone</label>
                    <select
                      value={data.shipping_zone}
                      onChange={e => setData('shipping_zone', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    >
                      <option value="inside_dhaka">Inside Dhaka (৳{qualifiesFreeShipping ? 0 : shipInside})</option>
                      <option value="outside_dhaka">Outside Dhaka (৳{qualifiesFreeShipping ? 0 : shipOutside})</option>
                      {pickupEnabled && <option value="pickup">{pickupLabel} (৳0)</option>}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Payment Method</label>
                    <select
                      value={data.payment_method}
                      onChange={e => setData(curr => ({
                        ...curr,
                        payment_method: e.target.value,
                        payment_status: e.target.value === 'cash' ? 'verified' : curr.payment_status,
                      }))}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    >
                      <option value="cod">Cash on Delivery (COD)</option>
                      <option value="cash">Cash (Counter POS)</option>
                      <option value="bkash">bKash</option>
                      <option value="nagad">Nagad</option>
                      <option value="rocket">Rocket</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Payment Status</label>
                    <select
                      value={data.payment_status}
                      onChange={e => setData('payment_status', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    >
                      <option value="pending">Pending</option>
                      <option value="verified">Verified / Paid</option>
                    </select>
                  </div>

                  {['bkash', 'nagad', 'rocket'].includes(data.payment_method) && (
                    <div>
                      <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Transaction ID (Optional)</label>
                      <input
                        type="text"
                        placeholder="e.g. TXN123456"
                        value={data.payment_txn_id}
                        onChange={e => setData('payment_txn_id', e.target.value)}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5">Initial Order Status</label>
                    <select
                      value={data.status}
                      onChange={e => setData('status', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    >
                      <option value="confirmed">Confirmed (Ready to Ship)</option>
                      <option value="delivered">Delivered (Counter Pickup Done)</option>
                      <option value="pending">Pending Review</option>
                    </select>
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
                      placeholder="Special delivery note from customer"
                      value={data.delivery_note}
                      onChange={e => setData('delivery_note', e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500 outline-none transition-all"
                    />
                  </div>
                </div>
              </div>

            </div>

            {/* Right Column: Order Summary */}
            <div className="space-y-6">
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 sticky top-24 space-y-4">
                <h2 className="text-base font-semibold text-gray-900">Order Summary</h2>

                <div className="space-y-3 text-sm">
                  <div className="flex justify-between text-gray-600">
                    <span>Subtotal ({cartItems.length} {cartItems.length === 1 ? 'item' : 'items'})</span>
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

                  <div className="border-t border-gray-100 pt-3 mt-3 flex justify-between items-center">
                    <span className="font-bold text-gray-900 text-base">Grand Total</span>
                    <span className="text-xl font-black text-orange-600">৳{Number(total).toLocaleString()}</span>
                  </div>
                </div>

                <div className="pt-2 space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={data.after_action === 'invoice'}
                      onChange={e => setData('after_action', e.target.checked ? 'invoice' : 'list')}
                      className="h-4 w-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500"
                    />
                    <span>Open printable invoice right after creating</span>
                  </label>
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
                      'Create Order'
                    )}
                  </button>
                  <p className="text-center text-xs text-gray-400">
                    {data.payment_status === 'verified' ? 'Marked paid' : 'Payment pending'} · {data.status}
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
