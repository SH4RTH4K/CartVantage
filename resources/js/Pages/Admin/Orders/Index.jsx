import AdminLayout from '@/Layouts/AdminLayout';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { useState, useEffect } from 'react';
import OrderSegments from '@/Components/Admin/OrderSegments';
import { orderSegments, orderDetailHref } from '@/lib/orderSegments';

/* ─── Badges ─────────────────────────────────────────────────────── */
function StatusBadge({ status }) {
  const map = {
    pending:   'bg-amber-100 text-amber-700',
    confirmed: 'bg-blue-100 text-blue-700',
    processing: 'bg-indigo-100 text-indigo-700',
    shipped:   'bg-purple-100 text-purple-700',
    delivered: 'bg-green-100 text-green-700',
    cancelled: 'bg-red-100 text-red-700',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold rounded-full capitalize ${map[status] || 'bg-gray-100 text-gray-600'}`}>
      {status}
    </span>
  );
}

function PaymentBadge({ status }) {
  const map = {
    pending:  'bg-amber-100 text-amber-700',
    verified: 'bg-green-100 text-green-700',
    rejected: 'bg-red-100 text-red-700',
    cod:      'bg-gray-100 text-gray-600',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold rounded-full capitalize ${map[status] || 'bg-gray-100 text-gray-600'}`}>
      {status}
    </span>
  );
}

function normalizeRiskLevel(level) {
  const normalized = String(level || 'unknown')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_');

  if (normalized.includes('danger')) return 'danger';
  if (normalized.includes('high')) return 'high';
  if (normalized.includes('medium') || normalized.includes('moderate')) return 'medium';
  if (normalized.includes('low')) return 'low';
  if (normalized.includes('safe') || normalized.includes('good')) return 'safe';
  return normalized;
}

function resolveRiskLevel(level, label) {
  const knownLevels = ['safe', 'low', 'medium', 'high', 'danger'];
  const normalizedLevel = normalizeRiskLevel(level);
  if (knownLevels.includes(normalizedLevel)) return normalizedLevel;

  const normalizedLabel = normalizeRiskLevel(label);
  return knownLevels.includes(normalizedLabel) ? normalizedLabel : normalizedLevel;
}

function RiskBadge({ level, label }) {
  const norm = resolveRiskLevel(level, label);
  const map = {
    safe:   'bg-green-100 text-green-700 border-green-200',
    low:    'bg-blue-100 text-blue-700 border-blue-200',
    medium: 'bg-amber-100 text-amber-700 border-amber-200',
    high:   'bg-red-100 text-red-700 border-red-200',
    danger: 'bg-rose-100 text-rose-700 border-rose-200',
  };
  const cls = map[norm] || 'bg-gray-100 text-gray-600 border-gray-200';
  const icon = norm === 'danger' || norm === 'high' ? '⚠ ' : norm === 'safe' ? '✓ ' : '● ';
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wide border ${cls}`}>
      {icon}{label || level}
    </span>
  );
}

function getCsrfToken() {
  const meta = document.querySelector('meta[name="csrf-token"]');
  return meta ? meta.content : '';
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D+/g, '');
  return digits.length === 13 && digits.startsWith('88') ? digits.slice(2) : digits;
}

function CourierRatioButton({ ratio, loading, onClick }) {
  const value = ratio?.success_ratio;
  const numericValue = Number(value);
  const hasValue = Number.isFinite(numericValue);
  const risk = resolveRiskLevel(ratio?.risk_level);
  const tone = risk === 'danger'
    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-100'
    : risk === 'high'
      ? 'bg-red-50 hover:bg-red-100 text-red-700 border-red-100'
      : risk === 'medium'
        ? 'bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-100'
        : risk === 'low'
          ? 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-100'
          : !hasValue
    ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-100'
    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-100';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg ${tone} text-[10px] font-bold transition-colors border cursor-pointer`}
      title="Click to view the saved courier result and customer order history"
    >
      <svg className="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
      </svg>
      <span className="flex flex-col items-start leading-tight">
        <span>Courier ratio</span>
        <span className="text-[11px] font-extrabold">
          {loading ? 'Loading…' : hasValue ? `${numericValue.toFixed(0)}% success` : 'No saved check'}
        </span>
      </span>
      <svg className="w-3 h-3 ml-0.5 opacity-60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}

/* ─── Tab config ─────────────────────────────────────────────────── */


/* ─── Main page ──────────────────────────────────────────────────── */
export default function OrdersIndex({ 
  orders, 
  status = 'all',
  counts = {},
  method: methodFilter, 
  paymentStatus: paymentStatusProp = '',
  shippingZone: shippingZoneProp = '',
  dateFilter: dateFilterProp = 'all',
  fromDate: fromDateProp = '',
  toDate: toDateProp = '',
  q,
  sort = 'newest',
  per_page = 15,
  listedTotal = 0,
  paymentMethods = null,
  bdcourierConfigured = false,
  courierRatios: courierRatiosProp = {},
}) {
  const methodOptions = paymentMethods || {
    cod: 'Cash on Delivery',
    cash: 'Cash (Counter)',
    card: 'Card (POS / Bank Card)',
    bank: 'Bank Transfer',
    bkash: 'bKash',
    nagad: 'Nagad',
    rocket: 'Rocket',
    other: 'Other',
  };
  const { url } = usePage();
  const { auth, errors = {} } = usePage().props;
  const user = auth?.user;
  const canDelete = user?.is_super_admin || user?.role === 'admin' || (user?.permissions || []).includes('orders.delete');
  const canManage = user?.is_super_admin || user?.role === 'admin' || (user?.permissions || []).includes('orders.execute');

  const [search, setSearch]                         = useState(q || '');
  const [selectedMethod, setSelectedMethod]         = useState(methodFilter || '');
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState(paymentStatusProp || '');
  const [selectedShippingZone, setSelectedShippingZone]   = useState(shippingZoneProp || '');
  const [selectedDateFilter, setSelectedDateFilter] = useState(dateFilterProp || 'all');
  const [customFromDate, setCustomFromDate]         = useState(fromDateProp || '');
  const [customToDate, setCustomToDate]             = useState(toDateProp || '');
  const [selected, setSelected]                     = useState([]);
  const [bulkAction, setBulkAction]                 = useState('');
  const [loading, setLoading] = useState(false);
  const [noteModal, setNoteModal]                   = useState({ open: false, order: null, note: '' });

  // ── Quick Courier Ratio / Score Checker Modal ──
  const [courierModal, setCourierModal] = useState({ open: false, phone: '', customerName: '', loading: false, data: null, history: null, error: null });
  const [courierRatios, setCourierRatios] = useState(courierRatiosProp || {});

  const saveCourierRatio = (phone, result) => {
    const summary = result?.data?.summary || {};
    const total = Number(summary.total_parcel ?? 0);
    const success = Number(summary.success_parcel ?? 0);
    const ratio = Number(result?._success_ratio ?? summary.success_ratio ?? (total > 0 ? (success / total) * 100 : 0));
    const key = normalizePhone(phone);
    const resolvedRisk = resolveRiskLevel(result?._risk_level, result?._risk_label);

    if (!key || !Number.isFinite(ratio)) return;

    setCourierRatios(prev => ({
      ...prev,
      [key]: {
        ...(prev[key] || {}),
        success_ratio: ratio,
        risk_level: resolvedRisk !== 'unknown' ? resolvedRisk : (prev[key]?.risk_level || 'unknown'),
        total_parcels: total,
        successful_parcels: success,
        cancelled_parcels: Number(summary.cancelled_parcel ?? 0),
        last_checked_at: new Date().toISOString(),
      },
    }));
  };

  const openCourierModal = async (phone, name = '') => {
    if (!phone) return;
    setCourierModal({ open: true, phone, customerName: name, loading: true, data: null, history: null, error: null });

    try {
      const [fraudRes, histRes] = await Promise.all([
        fetch('/admin/orders/check-fraud', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': getCsrfToken(), 'Accept': 'application/json' },
          body: JSON.stringify({ phone }),
        }).then(r => r.json()),
        fetch(`/admin/orders/customer-history?phone=${encodeURIComponent(phone)}`, {
          headers: { 'Accept': 'application/json' },
        }).then(r => r.json()),
      ]);

      setCourierModal(prev => ({
        ...prev,
        loading: false,
        data: fraudRes.error ? null : fraudRes,
        history: histRes,
        error: fraudRes.error || null,
      }));
      if (!fraudRes.error) saveCourierRatio(phone, fraudRes);
    } catch (err) {
      setCourierModal(prev => ({ ...prev, loading: false, error: 'Could not fetch courier data. Check API settings.' }));
    }
  };

  const resultIds = (orders.data || []).map(order => order.id).join(',');
  useEffect(() => {
    setSearch(q || ''); setSelectedMethod(methodFilter || '');
    setSelectedPaymentStatus(paymentStatusProp || ''); setSelectedShippingZone(shippingZoneProp || '');
    setSelectedDateFilter(dateFilterProp); setCustomFromDate(fromDateProp || ''); setCustomToDate(toDateProp || '');
  }, [q, methodFilter, paymentStatusProp, shippingZoneProp, dateFilterProp, fromDateProp, toDateProp]);
  useEffect(() => { setSelected([]); setBulkAction(''); }, [status, q, methodFilter, paymentStatusProp, shippingZoneProp, dateFilterProp, fromDateProp, toDateProp, sort, per_page, orders.current_page, resultIds]);

  const handleFilter = (overrides = {}) => {
    setSelected([]); setBulkAction('');
    const nextPaymentStatus = Object.hasOwn(overrides, 'payment_status') ? overrides.payment_status : selectedPaymentStatus;
    const nextShippingZone = Object.hasOwn(overrides, 'shipping_zone') ? overrides.shipping_zone : selectedShippingZone;
    const params = {
      status, q: search, method: selectedMethod, date_filter: selectedDateFilter,
      from_date: selectedDateFilter === 'custom' ? customFromDate : '',
      to_date: selectedDateFilter === 'custom' ? customToDate : '', sort, per_page, ...overrides,
    };
    if (nextPaymentStatus) {
      params.payment_status = nextPaymentStatus;
    } else {
      delete params.payment_status;
    }
    if (nextShippingZone) {
      params.shipping_zone = nextShippingZone;
    } else {
      delete params.shipping_zone;
    }
    router.get('/admin/orders', params, {
      preserveState: true, preserveScroll: true,
      onStart: () => setLoading(true), onFinish: () => setLoading(false),
    });
  };
  const handleSearch = event => { event?.preventDefault(); handleFilter(); };
  const handleClear = () => {
    setSearch(''); setSelectedMethod(''); setSelectedPaymentStatus(''); setSelectedShippingZone(''); setSelectedDateFilter('all'); setCustomFromDate(''); setCustomToDate('');
    handleFilter({ q: '', method: '', payment_status: '', shipping_zone: '', date_filter: 'all', from_date: '', to_date: '' });
  };
  const handleTabChange = key => handleFilter({ status: key });

  const toggleSelect  = (id) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleAll     = (e) => setSelected(e.target.checked ? orders.data.map(o => o.id) : []);

  const handleBulkApply = () => {
    if (!bulkAction || selected.length === 0) return;
    if (bulkAction === 'invoice') {
      window.open(`/admin/orders/invoices/bulk?ids=${selected.join(',')}`, '_blank');
      return;
    }
    window.showConfirm(
      `${bulkAction === 'delete' ? 'Delete' : bulkAction === 'verify' ? 'Verify' : 'Reject'} ${selected.length} order(s)?`,
      () => {
        router.post('/admin/orders/bulk', { ids: selected, bulk_action: bulkAction }, {
          onSuccess: () => { setSelected([]); setBulkAction(''); }
        });
      }
    );
  };

  const handleVerify = (orderId) => router.post(`/admin/orders/${orderId}/verify`);
  const handleReject = (orderId) => {
    window.showConfirm('Reject payment for this order?', () => router.post(`/admin/orders/${orderId}/reject`));
  };
  const handleDelete = (order) => {
    window.showConfirm(`Delete order ${order.order_number} permanently?`, () => router.delete(`/admin/orders/${order.id}`));
  };

  const [savingNote, setSavingNote] = useState(false);
  const handleSaveNote = (e) => {
    e?.preventDefault();
    if (!noteModal.order) return;
    setSavingNote(true);
    router.patch(`/admin/orders/${noteModal.order.id}`, {
      internal_note: noteModal.note,
    }, {
      preserveScroll: true,
      onSuccess: () => {
        setSavingNote(false);
        setNoteModal({ open: false, order: null, note: '' });
      },
      onError: () => {
        setSavingNote(false);
      }
    });
  };

  const activeSegment = orderSegments.find(segment => segment.key === status) || orderSegments[0];

  return (
    <>
      <Head title={activeSegment.label} />
      <AdminLayout title="">
        <div className="space-y-5 max-w-7xl mx-auto">

          {/* ── Header ── */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-orange-600 mb-1">Order management</p>
              <h1 className="text-2xl font-bold text-gray-900">{activeSegment.key === 'all' || activeSegment.key === 'pending_verification' ? activeSegment.label : `${activeSegment.label} Orders`}</h1>
              <p className="text-xs text-gray-500 mt-0.5">{activeSegment.description}</p>
            </div>
            <div className="flex items-center gap-2">
              <a href="/admin/orders/create"
                className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm shadow-orange-200">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M12 5v14M5 12h14"/>
                </svg>
                Create Order
              </a>
            </div>
          </div>

          <OrderSegments status={status} counts={counts} onChange={handleTabChange} loading={loading} />

          {/* ── Main Orders Table Card ── */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden" aria-busy={loading}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 border-b border-gray-100">
              <div><h2 className="text-sm font-semibold text-gray-900">{Number(orders.total || 0).toLocaleString()} orders in this view</h2><p className="text-xs text-gray-400 mt-1">Listed order value: ৳{Number(listedTotal).toLocaleString('en-US', { maximumFractionDigits: 2 })}</p></div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="text-xs text-gray-500">Sort <select aria-label="Sort orders" value={sort} onChange={event => handleFilter({ sort: event.target.value })} disabled={loading} className="ml-1 rounded-lg border border-gray-200 px-2 py-2 text-xs"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="total_desc">Value: high to low</option><option value="total_asc">Value: low to high</option></select></label>
                <label className="text-xs text-gray-500">Rows <select aria-label="Orders per page" value={per_page} onChange={event => handleFilter({ per_page: event.target.value })} disabled={loading} className="ml-1 rounded-lg border border-gray-200 px-2 py-2 text-xs">{[15, 25, 50, 100].map(value => <option key={value}>{value}</option>)}</select></label>
              </div>
            </div>

            {/* Filter toolbar */}
            <form onSubmit={handleSearch} className="p-3.5 sm:p-4 border-b border-gray-50 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <svg className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                </svg>
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  aria-label="Search orders" placeholder="Order #, customer, phone, tracking #, TrxID, item…"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-300"
                />
              </div>

              <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                {/* Date Filter Dropdown */}
                <select
                  aria-label="Order date range" value={selectedDateFilter}
                  onChange={e => {
                    const val = e.target.value;
                    setSelectedDateFilter(val);
                    if (val !== 'custom') {
                      handleFilter({ date_filter: val, from_date: '', to_date: '' });
                    }
                  }}
                  className="flex-1 sm:flex-none text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300 font-medium"
                >
                  <option value="all">All Time (Lifetime)</option>
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="7days">Last 7 Days</option>
                  <option value="30days">Last 30 Days</option>
                  <option value="this_month">This Month</option>
                  <option value="last_month">Last Month</option>
                  <option value="this_year">This Year</option>
                  <option value="1year">Last 1 Year</option>
                  <option value="custom">Custom Range…</option>
                </select>

                {/* Payment Method Filter */}
                <select
                  aria-label="Payment method" value={selectedMethod}
                  onChange={e => { setSelectedMethod(e.target.value); handleFilter({ method: e.target.value }); }}
                  className="flex-1 sm:flex-none text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Methods</option>
                  {Object.entries(methodOptions).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>

                {/* Payment Status Filter */}
                <select
                  aria-label="Payment status" value={selectedPaymentStatus}
                  onChange={e => { setSelectedPaymentStatus(e.target.value); handleFilter({ payment_status: e.target.value }); }}
                  className="flex-1 sm:flex-none text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Payment Status</option>
                  <option value="pending">Pending Payment</option>
                  <option value="verified">Verified / Paid</option>
                  <option value="rejected">Rejected</option>
                </select>

                {/* Shipping Zone Filter */}
                <select
                  aria-label="Shipping zone" value={selectedShippingZone}
                  onChange={e => { setSelectedShippingZone(e.target.value); handleFilter({ shipping_zone: e.target.value }); }}
                  className="flex-1 sm:flex-none text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Zones</option>
                  <option value="inside_dhaka">Inside Dhaka</option>
                  <option value="outside_dhaka">Outside Dhaka</option>
                  <option value="pickup">Store Pickup</option>
                </select>
              </div>

              {/* Custom Date Range Inputs if Custom Range selected */}
              {selectedDateFilter === 'custom' && (
                <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-1.5 text-xs w-full sm:w-auto">
                  <input
                    type="date"
                    value={customFromDate}
                    onChange={e => setCustomFromDate(e.target.value)}
                    className="bg-transparent border-0 p-0.5 text-xs text-gray-700 focus:ring-0 focus:outline-none flex-1"
                    aria-label="From date" title="From Date"
                  />
                  <span className="text-gray-400 text-xs">to</span>
                  <input
                    type="date"
                    value={customToDate}
                    onChange={e => setCustomToDate(e.target.value)}
                    className="bg-transparent border-0 p-0.5 text-xs text-gray-700 focus:ring-0 focus:outline-none flex-1"
                    aria-label="To date" title="To Date"
                  />
                  <button
                    type="button"
                    onClick={() => handleFilter({ date_filter: 'custom', from_date: customFromDate, to_date: customToDate })}
                    className="px-2.5 py-1 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button type="submit" disabled={loading}
                  className="flex-1 sm:flex-none px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer text-center">
                  Search
                </button>
                {(search || selectedMethod || selectedPaymentStatus || selectedShippingZone || (selectedDateFilter && selectedDateFilter !== 'all')) && (
                  <button type="button" onClick={handleClear}
                    className="px-3 py-2 border border-gray-200 text-gray-500 hover:text-gray-700 rounded-xl text-xs font-medium transition-colors cursor-pointer">
                    Clear
                  </button>
                )}
              </div>
            </form>

            {Object.entries(errors).filter(([key]) => ['q', 'method', 'status', 'date_filter', 'from_date', 'to_date', 'sort', 'per_page'].includes(key)).map(([key, message]) => <p key={key} role="alert" className="px-4 py-2 text-xs text-red-600">{message}</p>)}

            {/* Bulk action bar */}
            {selected.length > 0 && (
              <div className="px-4 sm:px-5 py-3 border-b border-gray-50 bg-orange-50 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-sm font-semibold text-orange-700">{selected.length} selected on this page</span>
                  <select value={bulkAction} onChange={e => setBulkAction(e.target.value)}
                    className="border border-orange-200 rounded-xl px-3 py-1.5 text-xs sm:text-sm bg-white focus:outline-none font-medium">
                    <option value="">Choose action…</option>
                    <option value="invoice">📄 Print Selected Invoices / Packing Slips</option>
                    {canManage && <option value="verify">✓ Verify payment</option>}
                    {canManage && <option value="reject">✕ Reject payment</option>}
                    {canDelete && <option value="delete">🗑 Delete</option>}
                  </select>
                  <button onClick={handleBulkApply} disabled={!bulkAction}
                    className="px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer">
                    Apply
                  </button>
                </div>
                <button onClick={() => setSelected([])} className="text-xs text-gray-500 hover:text-gray-700 cursor-pointer">
                  Clear selection
                </button>
              </div>
            )}

            {/* ── Mobile Order Cards (block md:hidden) ── */}
            <div className="block md:hidden divide-y divide-gray-100">
              {orders.data?.length === 0 ? (
                <div className="text-center py-12 text-gray-400 text-xs">
                  No orders found in this section.
                </div>
              ) : (
                orders.data?.map(order => (
                  <div key={order.id} className="p-4 space-y-3 hover:bg-gray-50/50 transition-colors">
                    {/* Row 1: Checkbox + Order ID + Status Badge */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <input 
                          type="checkbox" 
                          disabled={loading} aria-label={`Select ${order.order_number}`} checked={selected.includes(order.id)}
                          onChange={() => toggleSelect(order.id)}
                          className="h-4 w-4 accent-orange-500 rounded cursor-pointer" 
                        />
                        <a href={orderDetailHref(order.id, url)} className="font-bold text-orange-600 hover:underline font-mono text-sm">
                          {order.order_number}
                        </a>
                      </div>
                      <StatusBadge status={order.status} />{order.awaiting_sourcing && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-1 text-[10px] font-semibold text-amber-800">Awaiting sourcing</span>}
                    </div>

                    {/* Row 2: Customer info + Phone with Click to Call */}
                    <div className="bg-gray-50/80 rounded-xl p-2.5 border border-gray-100/80 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-gray-900 text-xs truncate">{order.customer_name}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          <a href={`tel:${order.customer_phone}`} className="text-gray-600 hover:text-orange-600 text-xs font-mono flex items-center gap-1 font-medium">
                            <svg className="w-3 h-3 text-gray-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                            </svg>
                            {order.customer_phone}
                          </a>
                        </div>
                      </div>

                      {bdcourierConfigured && (
                        <CourierRatioButton
                          ratio={courierRatios[normalizePhone(order.customer_phone)]}
                          loading={false}
                          onClick={() => openCourierModal(order.customer_phone, order.customer_name)}
                        />
                      )}
                    </div>

                    {/* Row 3: Order Summary (Items, Total, Payment, Date/Time) */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-gray-400 text-[11px] block">Items &amp; Total</span>
                        <div className="font-extrabold text-gray-900 text-sm mt-0.5">
                          ৳{Number(order.total).toLocaleString()} 
                          <span className="text-gray-400 text-[11px] font-normal ml-1.5">({order.items_count} items)</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className="text-[11px] text-gray-500">{order.payment_method_label || order.payment_method}</span>
                          <PaymentBadge status={order.payment_status} />
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-gray-400 text-[11px] block">Date &amp; Time</span>
                        <div className="font-bold text-gray-800 text-xs mt-0.5">{order.created_at_formatted}</div>
                        <div className="text-[11px] text-gray-500 font-mono flex items-center justify-end gap-1 mt-0.5 font-medium">
                          <svg className="w-3.5 h-3.5 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          <span>{order.created_at_time || '—'}</span>
                        </div>
                        {order.created_at_human && (
                          <div className="text-[10px] text-gray-400 mt-0.5">{order.created_at_human}</div>
                        )}
                      </div>
                    </div>

                    {/* Courier tracking */}
                    {order.courier_tracking_code && (
                      <div className="flex items-center gap-1.5 text-xs text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-100">
                        <span className="font-bold uppercase text-[10px]">{order.courier_provider}:</span>
                        <span className="font-mono text-[11px]">{order.courier_tracking_code}</span>
                      </div>
                    )}

                    {/* Internal Note */}
                    {order.internal_note && (
                      <div 
                        onClick={() => setNoteModal({ open: true, order: order, note: order.internal_note || '' })}
                        className="p-2 bg-amber-50 rounded-lg border border-amber-100 text-amber-800 text-xs leading-snug flex items-start gap-1.5 cursor-pointer hover:bg-amber-100/80 transition-colors"
                        title="Click to edit staff note"
                      >
                        <svg className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                        </svg>
                        <span className="flex-1 line-clamp-2">{order.internal_note}</span>
                      </div>
                    )}

                    {/* Customer Delivery Note */}
                    {order.delivery_note && (
                      <div className="p-2 bg-yellow-50/80 rounded-lg border border-yellow-200 text-yellow-900 text-xs leading-snug flex items-start gap-1.5">
                        <svg className="w-3.5 h-3.5 shrink-0 mt-0.5 text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                        </svg>
                        <span className="flex-1 line-clamp-2"><strong className="font-bold text-yellow-800">Note:</strong> {order.delivery_note}</span>
                      </div>
                    )}

                    {/* Row 4: Action buttons */}
                    <div className="pt-2 border-t border-gray-100 flex items-center gap-1.5 flex-wrap">
                      {order.payment_status === 'pending' && !['delivered', 'cancelled'].includes(order.status) && canManage && (
                        <>
                          {canManage && <button onClick={() => handleVerify(order.id)} className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                            Verify
                          </button>}
                          {canManage && <button onClick={() => handleReject(order.id)} className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-semibold transition-colors text-center cursor-pointer">
                            Reject
                          </button>}
                        </>
                      )}
                      <a href={orderDetailHref(order.id, url)} className="flex-1 min-w-[55px] py-1.5 px-2 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-semibold transition-colors text-center">
                        View
                      </a>
                      <a href={`/admin/orders/${order.id}/invoice`} target="_blank" rel="noreferrer" className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition-colors text-center flex items-center justify-center gap-1">
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                        </svg>
                        Invoice
                      </a>
                      {canManage && !order.awaiting_sourcing && order.status !== 'delivered' && order.status !== 'cancelled' && !order.courier_tracking_code && (
                        <a href={orderDetailHref(order.id, url, true)} className="flex-1 min-w-[55px] py-1.5 px-2 text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200 rounded-lg font-semibold transition-colors text-center flex items-center justify-center gap-1">
                          Ship
                        </a>
                      )}
                      <button 
                        onClick={() => setNoteModal({ open: true, order: order, note: order.internal_note || '' })}
                        className={`py-1.5 px-2.5 text-xs rounded-lg font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer ${order.internal_note ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600 border border-gray-200'}`}
                        title="Staff Note"
                      >
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                        </svg>
                        Note
                      </button>
                      {canDelete && (
                        <button onClick={() => handleDelete(order)} className="py-1.5 px-2 text-xs bg-red-50 hover:bg-red-100 text-red-500 border border-red-200 rounded-lg font-semibold transition-colors cursor-pointer" title="Delete Order">
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* ── Desktop Orders Table (hidden md:block) ── */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left bg-gray-50/60 border-b border-gray-100">
                    <th className="px-5 py-3.5 w-10">
                      <input type="checkbox" aria-label="Select orders on this page" disabled={loading} onChange={toggleAll}
                        checked={selected.length === orders.data?.length && orders.data?.length > 0}
                        className="h-4 w-4 accent-orange-500 rounded cursor-pointer" />
                    </th>
                    {['ORDER ID', 'CUSTOMER', 'ITEMS', 'TOTAL', 'PAYMENT', 'STATUS', 'DATE', 'ACTIONS'].map(h => (
                      <th key={h} className={`px-5 py-3.5 text-[11px] font-bold text-gray-400 uppercase tracking-wider ${h === 'ACTIONS' ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {orders.data?.length === 0 && (
                    <tr>
                      <td colSpan={8} className="text-center py-16 text-gray-400 text-xs">
                        No orders found in this section.
                      </td>
                    </tr>
                  )}
                  {orders.data?.map(order => (
                    <tr key={order.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-5 py-3.5">
                        <input type="checkbox" disabled={loading} aria-label={`Select ${order.order_number}`} checked={selected.includes(order.id)} onChange={() => toggleSelect(order.id)}
                          className="h-4 w-4 accent-orange-500 rounded cursor-pointer" />
                      </td>
                      <td className="px-5 py-3.5">
                        <a href={orderDetailHref(order.id, url)} className="font-bold text-orange-600 hover:underline font-mono text-xs sm:text-sm">
                          {order.order_number}
                        </a>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-gray-900 text-xs sm:text-sm">{order.customer_name}</p>
                        <p className="text-gray-500 text-xs font-mono">{order.customer_phone}</p>
                        
                        {/* Courier / Fraud Ratio Badge & Checker if BD Courier is Configured */}
                        {bdcourierConfigured && (
                          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                            <CourierRatioButton
                              ratio={courierRatios[normalizePhone(order.customer_phone)]}
                              loading={false}
                              onClick={() => openCourierModal(order.customer_phone, order.customer_name)}
                            />
                          </div>
                        )}

                        {order.courier_tracking_code && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-100">
                            {order.courier_provider}
                          </span>
                        )}

                        {order.internal_note && (
                          <div 
                            onClick={() => setNoteModal({ open: true, order: order, note: order.internal_note || '' })}
                            className="mt-1.5 p-1.5 bg-amber-50 rounded border border-amber-100 text-amber-800 text-[11px] leading-tight flex items-start gap-1 max-w-[200px] cursor-pointer hover:bg-amber-100/80 transition-colors" 
                            title={order.internal_note}
                          >
                            <svg className="w-3 h-3 shrink-0 mt-px opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                            </svg>
                            <span className="line-clamp-2">{order.internal_note}</span>
                          </div>
                        )}

                        {order.delivery_note && (
                          <div 
                            className="mt-1.5 p-1.5 bg-yellow-50/80 rounded border border-yellow-200 text-yellow-900 text-[11px] leading-tight flex items-start gap-1 max-w-[200px]" 
                            title={`Delivery Note: ${order.delivery_note}`}
                          >
                            <svg className="w-3 h-3 shrink-0 mt-px text-yellow-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/>
                            </svg>
                            <span className="line-clamp-2"><strong className="font-bold text-yellow-800">Note:</strong> {order.delivery_note}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-gray-500 text-xs">
                        {order.items_count} item(s)
                      </td>
                      <td className="px-5 py-3.5 font-bold text-gray-900">
                        ৳{Number(order.total).toLocaleString()}
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="text-gray-500 text-xs mb-1">{order.payment_method_label || order.payment_method}</p>
                        <PaymentBadge status={order.payment_status} />
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={order.status} />{order.awaiting_sourcing && <span className="ml-1 inline-flex rounded-full bg-amber-100 px-2 py-1 text-[10px] font-semibold text-amber-800">Awaiting sourcing</span>}
                      </td>
                      <td className="px-5 py-3.5 text-xs whitespace-nowrap">
                        <div className="font-bold text-gray-900 text-xs">{order.created_at_formatted}</div>
                        <div className="text-[11px] text-gray-600 font-mono flex items-center gap-1 mt-0.5 font-medium">
                          <svg className="w-3.5 h-3.5 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          <span>{order.created_at_time || '—'}</span>
                        </div>
                        {order.created_at_human && (
                          <div className="text-[10px] text-gray-400 mt-0.5 font-normal">{order.created_at_human}</div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {order.payment_status === 'pending' && !['delivered', 'cancelled'].includes(order.status) && canManage && (
                            <>
                              {canManage && <button onClick={() => handleVerify(order.id)}
                                className="px-2.5 py-1 text-xs bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                                Verify
                              </button>}
                              {canManage && <button onClick={() => handleReject(order.id)}
                                className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-semibold transition-colors cursor-pointer">
                                Reject
                              </button>}
                            </>
                          )}
                          <a href={orderDetailHref(order.id, url)}
                            className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg font-semibold transition-colors">
                            View
                          </a>
                          <a href={`/admin/orders/${order.id}/invoice`} target="_blank" rel="noreferrer"
                            className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition-colors flex items-center gap-1"
                            title="Print Invoice / Packing Slip">
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                            </svg>
                            Invoice
                          </a>
                          {canManage && !order.awaiting_sourcing && order.status !== 'delivered' && order.status !== 'cancelled' && !order.courier_tracking_code && (
                            <a href={orderDetailHref(order.id, url, true)}
                              className="px-2.5 py-1 text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200 rounded-lg font-semibold transition-colors flex items-center gap-1">
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8l1 12a2 2 0 002 2h8a2 2 0 002-2l1-12"/>
                              </svg>
                              Ship
                            </a>
                          )}
                          <button onClick={() => setNoteModal({ open: true, order: order, note: order.internal_note || '' })}
                            className={`px-2.5 py-1 text-xs rounded-lg font-semibold transition-colors flex items-center gap-1 cursor-pointer ${order.internal_note ? 'bg-amber-100 hover:bg-amber-200 text-amber-800' : 'bg-gray-100 hover:bg-gray-200 text-gray-600 border border-gray-200'}`}>
                            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                            </svg>
                            Note
                          </button>
                          {canDelete && (
                            <button onClick={() => handleDelete(order)}
                              className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-500 border border-red-200 rounded-lg font-semibold transition-colors cursor-pointer">
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <footer className="p-4 border-t border-gray-100 flex flex-wrap gap-3 items-center justify-between">
              <p className="text-xs text-gray-400">{orders.from ? `${orders.from}–${orders.to} of ${Number(orders.total).toLocaleString()} orders` : '0 results'}</p>
              <nav aria-label="Order pagination" className="flex flex-wrap gap-1.5">{(orders.links || []).map((link, index) => <button
                key={index} type="button" disabled={!link.url || loading} aria-current={link.active ? 'page' : undefined}
                onClick={() => { setSelected([]); setBulkAction(''); router.get(link.url, {}, { preserveState: true, preserveScroll: true, onStart: () => setLoading(true), onFinish: () => setLoading(false) }); }}
                dangerouslySetInnerHTML={{ __html: link.label }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-40 ${link.active ? 'bg-orange-500 text-white' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'}`} />)}</nav>
            </footer>
          </div>

        </div>

        {/* ── 🔍 LIVE BD COURIER RATIO & FRAUD SCORE MODAL ── */}
        {courierModal.open && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl border border-gray-100 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 text-sm">BD Courier Ratio &amp; Delivery Intelligence</h3>
                    <p className="text-xs text-gray-500">Phone: <strong className="text-gray-900 font-mono">{courierModal.phone}</strong> {courierModal.customerName && `(${courierModal.customerName})`}</p>
                  </div>
                </div>
                <button onClick={() => setCourierModal(prev => ({ ...prev, open: false }))} className="text-gray-400 hover:text-gray-600 text-sm p-1">✕</button>
              </div>

              {courierModal.loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-3 text-gray-400">
                  <svg className="animate-spin w-8 h-8 text-indigo-600" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"/>
                  </svg>
                  <span className="text-xs font-semibold text-gray-600">Querying BD Courier databases (Steadfast, Pathao, RedX, Paperfly)...</span>
                </div>
              ) : courierModal.error ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-800 space-y-2">
                  <p className="font-bold">Notice:</p>
                  <p>{courierModal.error}</p>
                  {!bdcourierConfigured && (
                    <p className="text-gray-600">You can configure your BD Courier API Key under <strong>Settings → Fraud Guard</strong> to enable full network-wide courier history checks.</p>
                  )}
                </div>
              ) : courierModal.data ? (() => {
                const dataMap = courierModal.data.data || {};
                const summary = dataMap.summary || {};
                const courierKeys = ['steadfast', 'pathao', 'redx', 'paperfly', 'parceldex', 'courrierfast', 'carrybee'];
                const couriers = courierKeys.map(k => dataMap[k]).filter(c => c && typeof c === 'object');
                
                const total = summary.total_parcel ?? 0;
                const success = summary.success_parcel ?? 0;
                const cancelled = summary.cancelled_parcel ?? 0;
                const ratio = courierModal.data._success_ratio ?? (total > 0 ? (success / total) * 100 : 0);
                const level = courierModal.data.risk_verdict?.level || courierModal.data._risk_level || 'safe';
                const label = courierModal.data.risk_verdict?.label || courierModal.data._risk_label || 'Safe';
                const action = courierModal.data.risk_verdict?.action || '';
                const reasons = courierModal.data.risk_verdict?.reasons || [];
                const reports = courierModal.data.reports || [];

                return (
                  <div className="space-y-4">
                    {/* Score Hero Banner */}
                    <div className="bg-gradient-to-r from-slate-900 to-indigo-950 rounded-xl p-4 text-white flex items-center justify-between shadow-sm">
                      <div>
                        <p className="text-xs text-slate-300 font-semibold mb-1">Courier Risk Score</p>
                        <RiskBadge level={level} label={label} />
                        {action && <p className="text-[11px] text-slate-300 mt-1 font-medium">{action}</p>}
                      </div>
                      <div className="text-right">
                        <div className={`text-3xl font-black ${ratio < 50 ? 'text-rose-400' : ratio < 75 ? 'text-amber-400' : 'text-emerald-400'}`}>
                          {Number(ratio).toFixed(0)}%
                        </div>
                        <p className="text-[10px] text-slate-300 font-medium">Overall Delivery Ratio</p>
                      </div>
                    </div>

                    {/* Stats Grid */}
                    <div className="grid grid-cols-3 gap-3">
                      <div className="bg-gray-50 rounded-xl p-3 text-center border border-gray-100">
                        <p className="text-lg font-black text-gray-800">{total}</p>
                        <p className="text-[11px] text-gray-400 font-medium mt-0.5">Total Parcels</p>
                      </div>
                      <div className="bg-emerald-50 rounded-xl p-3 text-center border border-emerald-100">
                        <p className="text-lg font-black text-emerald-600">{success}</p>
                        <p className="text-[11px] text-emerald-700 font-medium mt-0.5">Delivered</p>
                      </div>
                      <div className="bg-rose-50 rounded-xl p-3 text-center border border-rose-100">
                        <p className="text-lg font-black text-rose-600">{cancelled}</p>
                        <p className="text-[11px] text-rose-700 font-medium mt-0.5">Cancelled / Returned</p>
                      </div>
                    </div>

                    {/* Breakdown by Couriers in BD */}
                    {couriers.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-gray-700 uppercase tracking-wide">Breakdown by Courier Services</p>
                        <div className="border border-gray-100 rounded-xl overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-gray-50 text-gray-500 font-semibold border-b border-gray-100">
                                <th className="px-3 py-2 text-left">Courier</th>
                                <th className="px-3 py-2 text-center">Total</th>
                                <th className="px-3 py-2 text-center">Delivered</th>
                                <th className="px-3 py-2 text-center">Returned</th>
                                <th className="px-3 py-2 text-right">Success %</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50">
                              {couriers.map((c, i) => {
                                const cTot = c.total_parcel || 0;
                                const cDel = c.success_parcel || 0;
                                const cRet = c.cancelled_parcel || 0;
                                const cRatio = c.success_ratio ?? (cTot > 0 ? Math.round((cDel / cTot) * 100) : 0);
                                return (
                                  <tr key={i} className="hover:bg-gray-50/50">
                                    <td className="px-3 py-2 font-bold text-gray-800 capitalize">{c.name || c.courier_name || 'Courier'}</td>
                                    <td className="px-3 py-2 text-center text-gray-600">{cTot}</td>
                                    <td className="px-3 py-2 text-center text-emerald-600 font-bold">{cDel}</td>
                                    <td className="px-3 py-2 text-center text-rose-500 font-bold">{cRet}</td>
                                    <td className="px-3 py-2 text-right font-bold text-gray-800">{cRatio}%</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Reasons / Fraud Reports */}
                    {(reports.length > 0 || reasons.length > 0) && (
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1.5">
                        <p className="font-bold flex items-center gap-1.5 text-amber-800">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          Risk Notes &amp; Fraud Reports
                        </p>
                        {reasons.map((rsn, idx) => (
                          <p key={idx} className="text-xs text-amber-800 bg-white/60 p-1.5 rounded border border-amber-100">
                            • {rsn}
                          </p>
                        ))}
                        {reports.map((r, i) => (
                          <div key={i} className="bg-white/80 rounded p-1.5 border border-red-100 text-red-700">
                            {r.details} <span className="text-red-500 font-medium">({r.courierName})</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })() : null}

              {/* Shop Internal Order History */}
              {courierModal.history && (() => {
                const histSummary = courierModal.history?.summary || {};
                const histTotal = histSummary.total ?? (courierModal.history?.orders?.length ?? 0);
                const histDelivered = histSummary.delivered ?? 0;
                const histCancelled = histSummary.cancelled ?? 0;
                const histSuccessRate = histSummary.success_rate ?? (histTotal > 0 ? Math.round((histDelivered / histTotal) * 100) : 0);

                return (
                  <div className="pt-3 border-t border-gray-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-700 uppercase">Your Store Order History</span>
                      <span className="text-xs text-gray-500 font-medium">
                        {histTotal} order(s) placed with you
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="px-2.5 py-1 rounded-lg bg-green-50 text-green-700 font-bold border border-green-100">
                        {histDelivered} Delivered ({histSuccessRate}%)
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 font-bold border border-red-100">
                        {histCancelled} Cancelled
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setCourierModal(prev => ({ ...prev, open: false }))}
                  className="px-5 py-2 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Internal Note Modal ── */}
        {noteModal.open && noteModal.order && (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-gray-100 p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold text-sm">
                    ✎
                  </div>
                  <div>
                    <h3 className="font-bold text-gray-900 text-sm">
                      Internal Note &mdash; <span className="font-mono text-orange-600">{noteModal.order.order_number}</span>
                    </h3>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {noteModal.order.customer_name} ({noteModal.order.customer_phone})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNoteModal({ open: false, order: null, note: '' })}
                  className="w-7 h-7 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveNote} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
                    Staff / Internal Note
                  </label>
                  <textarea
                    rows={4}
                    value={noteModal.note}
                    onChange={(e) => setNoteModal(prev => ({ ...prev, note: e.target.value }))}
                    placeholder="Write a private note for staff (e.g., Customer requested delivery after 5 PM, payment verified manually, etc.)..."
                    className="w-full border border-gray-200 rounded-xl p-3 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300 resize-y"
                    autoFocus
                  />
                  <p className="text-[11px] text-gray-400 mt-1">
                    * This note is visible only to store admins and staff. Not shown to customers.
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                  {noteModal.order.internal_note ? (
                    <button
                      type="button"
                      onClick={() => {
                        setNoteModal(prev => ({ ...prev, note: '' }));
                      }}
                      className="text-xs text-rose-500 hover:text-rose-700 font-medium cursor-pointer"
                    >
                      Clear Note
                    </button>
                  ) : <div />}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setNoteModal({ open: false, order: null, note: '' })}
                      className="px-4 py-2 border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingNote}
                      className="px-5 py-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white rounded-xl text-xs font-bold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      {savingNote ? (
                        <>
                          <span className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></span>
                          <span>Saving...</span>
                        </>
                      ) : (
                        <span>Save Note</span>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

      </AdminLayout>
    </>
  );
}
