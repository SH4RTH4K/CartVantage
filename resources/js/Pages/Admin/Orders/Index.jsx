import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router, usePage } from '@inertiajs/react';
import { useState, useEffect } from 'react';
import OrderSegments from '@/Components/Admin/OrderSegments';
import { orderSegments, orderDetailHref } from '@/lib/orderSegments';
import CourierShipModal from '@/Components/CourierShipModal';

/* ─── Badges ─────────────────────────────────────────────────────── */
function StatusBadge({ status }) {
  const map = {
    pending:    'bg-amber-100 text-amber-700',
    confirmed:  'bg-blue-100 text-blue-700',
    processing: 'bg-indigo-100 text-indigo-700',
    shipped:    'bg-purple-100 text-purple-700',
    delivered:  'bg-green-100 text-green-700',
    cancelled:  'bg-red-100 text-red-700',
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
  const meta = typeof document !== 'undefined' ? document.querySelector('meta[name="csrf-token"]') : null;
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

const courierLabels = {
  unassigned: 'Unassigned',
  dispatched: 'Any Dispatched',
  steadfast: 'Steadfast',
  pathao: 'Pathao',
  redx: 'RedX',
};

const zoneLabels = {
  inside_dhaka: 'Inside Dhaka',
  outside_dhaka: 'Outside Dhaka',
  pickup: 'Store Pickup',
};

const sourcingLabels = {
  ready: 'Ready to confirm',
  awaiting: 'Awaiting sourcing',
};

const allocationLabels = {
  partial: 'Partially allocated',
  unallocated: 'Unallocated (0 reserved)',
};

const slaLabels = {
  over_24h: 'Over 24h SLA',
  over_72h: 'Over 72h SLA',
};

const dispatchLabels = {
  ready_to_ship: 'Ready to ship',
  pickup_ready: 'Store pickup ready',
  payment_hold: 'Payment hold',
  assigned: 'Courier booked',
};

const transitLabels = {
  tracked: 'Tracked parcel',
  manual: 'Untracked / manual',
  cod_due: 'COD / due in transit',
  hold: 'Hold / issue / aged',
};

const settlementLabels = {
  settled: 'Settled / Paid',
  unsettled: 'Unsettled payment',
  unsettled_cod: 'Unsettled COD',
  courier: 'Courier delivered',
  pickup: 'Store pickup',
};

const closureLabels = {
  refund_review: 'Prepaid / Refund Review',
  courier_return: 'Courier Returned',
  payment_rejected: 'Payment Rejected',
  manual: 'Cancelled Pre-Dispatch',
};

const verificationLabels = {
  has_trx: 'TrxID submitted',
  missing_trx: 'Missing TrxID',
  duplicate_trx: 'Duplicate TrxID',
  in_fulfilment: 'In fulfilment (unpaid)',
};

const packSizeLabels = {
  single: 'Single item (1)',
  multi: 'Multi-item (2+)',
};

const sortLabels = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  total_desc: 'Value: high to low',
  total_asc: 'Value: low to high',
};

function ItemsSummary({ order, showSourcingDetails = false, showSku = false }) {
  const [expanded, setExpanded] = useState(false);
  const preview = Array.isArray(order.items_preview) ? order.items_preview : [];
  if (preview.length === 0) {
    return <span>{order.items_count} item(s)</span>;
  }
  const visible = expanded ? preview : preview.slice(0, 2);
  const hiddenPreview = Math.max(0, preview.length - 2);
  const unloadedExtra = Math.max(0, Number(order.items_count || 0) - preview.length);
  return (
    <div className="space-y-1">
      {visible.map((item, idx) => (
        <div key={item.id ?? idx} className="space-y-0.5">
          <p className="text-xs text-gray-700 truncate max-w-[220px]" title={`${item.name}${item.variant ? ` (${item.variant})` : ''} × ${item.qty}`}>
            <span className="font-semibold text-gray-900">{item.qty}×</span> {item.name}
            {item.variant ? <span className="text-gray-400"> ({item.variant})</span> : null}
          </p>
          {(showSourcingDetails || showSku || Number(item.sourcing_outstanding || 0) > 0) && (item.sku || (showSourcingDetails && item.supplier_name) || Number(item.sourcing_outstanding || 0) > 0) && (
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              {item.sku && <span className="font-mono text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">{item.sku}</span>}
              {showSourcingDetails && item.supplier_name && <span className="text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded font-medium">{item.supplier_name}</span>}
              {Number(item.sourcing_outstanding || 0) > 0 && (
                <span className="text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-semibold">
                  {Number(item.reserved_stock_quantity || 0)}/{item.qty} allocated · {item.sourcing_outstanding} short
                </span>
              )}
            </div>
          )}
        </div>
      ))}
      {hiddenPreview > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(prev => !prev)}
          className="text-[11px] font-semibold text-orange-600 hover:underline cursor-pointer"
        >
          {expanded ? 'Hide extra items' : `+${hiddenPreview} more item(s)`}
        </button>
      )}
      {unloadedExtra > 0 && (expanded || hiddenPreview === 0) && (
        <p className="text-[11px] text-gray-400">+{unloadedExtra} more item(s)</p>
      )}
    </div>
  );
}

function CourierTrackingBadge({ order }) {
  if (!order.courier_provider && !order.courier_tracking_code && !order.courier_consignment_id) {
    return null;
  }
  const consignmentDiff = order.courier_consignment_id && String(order.courier_consignment_id) !== String(order.courier_tracking_code || '');
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
      {order.courier_provider && (
        <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 font-bold text-blue-700 border border-blue-100 uppercase text-[10px]">
          <span>{order.courier_provider}</span>
          {order.courier_status ? <span className="font-normal normal-case text-blue-600">· {order.courier_status}</span> : null}
        </span>
      )}
      {order.courier_tracking_code && (
        <span className="font-mono text-[11px] bg-slate-100 text-slate-800 px-1.5 py-0.5 rounded select-all" title="Tracking Code">
          {order.courier_tracking_code}
        </span>
      )}
      {consignmentDiff && (
        <span className="font-mono text-[10px] text-gray-500 bg-gray-50 border border-gray-200 px-1.5 py-0.5 rounded select-all" title="Consignment ID">
          CID: {order.courier_consignment_id}
        </span>
      )}
    </div>
  );
}

function PaymentProofDetails({ order }) {
  const hasTxn = Boolean(order.payment_txn_id && String(order.payment_txn_id).trim());
  const hasSender = Boolean(order.payment_sender_number && String(order.payment_sender_number).trim());
  const expectsProof = order.payment_status === 'pending' && ['bkash', 'nagad', 'rocket', 'bank', 'card', 'other'].includes(order.payment_method);
  const dupCount = Number(order.duplicate_txn_count || 0);

  if (!hasTxn && !hasSender && !expectsProof) {
    return null;
  }

  return (
    <div className="mt-1.5 flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        {hasTxn ? (
          <span
            className={`font-mono text-[10px] px-1.5 py-0.5 rounded border select-all ${
              dupCount > 1
                ? 'bg-rose-50 border-rose-200 text-rose-800 font-bold'
                : 'bg-amber-50 border-amber-200 text-amber-900 font-semibold'
            }`}
            title="Submitted Payment Transaction ID"
          >
            {`TrxID: ${order.payment_txn_id}`}
          </span>
        ) : expectsProof ? (
          <span className="inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            Missing TrxID
          </span>
        ) : null}
        {hasTxn && dupCount > 1 && (
          <span className="inline-flex rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700" title={`Same TrxID appears on ${dupCount} orders`}>
            {`Duplicate (${dupCount}x)`}
          </span>
        )}
      </div>
      {hasSender && (
        <a
          href={`tel:${order.payment_sender_number}`}
          className="font-mono text-[10px] text-gray-600 hover:text-orange-600 hover:underline w-fit"
          title="Payment sender phone"
        >
          {`From: ${order.payment_sender_number}`}
        </a>
      )}
    </div>
  );
}

/* ─── Main page ──────────────────────────────────────────────────── */
export default function OrdersIndex({
  orders,
  status = 'all',
  counts = {},
  method: methodFilter,
  paymentStatus: paymentStatusProp = '',
  shippingZone: shippingZoneProp = '',
  courier: courierProp = '',
  sourcing: sourcingProp = '',
  supplierId: supplierIdProp = '',
  allocation: allocationProp = '',
  sla: slaProp = '',
  dispatch: dispatchProp = '',
  transit: transitProp = '',
  settlement: settlementProp = '',
  closure: closureProp = '',
  verification: verificationProp = '',
  packSize: packSizeProp = '',
  pendingSummary = null,
  sourcingSummary = null,
  confirmedSummary = null,
  processingSummary = null,
  shippedSummary = null,
  deliveredSummary = null,
  cancelledSummary = null,
  verificationSummary = null,
  suppliers = [],
  dateFilter: dateFilterProp = 'all',
  fromDate: fromDateProp = '',
  toDate: toDateProp = '',
  q,
  sort = 'newest',
  per_page = 15,
  listedTotal = 0,
  paymentMethods = null,
  courierStats = null,
  bdcourierConfigured = false,
  courierRatios: courierRatiosProp = {},
  canAdd: canAddProp,
  canEdit: canEditProp,
  canExecute: canExecuteProp,
  canReceiveStock: canReceiveStockProp,
  canDelete: canDeleteProp,
  canViewInvoice: canViewInvoiceProp,
  canBulkInvoice: canBulkInvoiceProp,
  canExport: canExportProp,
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
  const isAdminFallback = Boolean(user?.is_super_admin || user?.role === 'admin');
  const hasPerm = perm => Boolean(isAdminFallback || (user?.permissions || []).includes(perm));

  const canAdd = canAddProp ?? hasPerm('orders.add');
  const canEdit = canEditProp ?? hasPerm('orders.edit');
  const canExecute = canExecuteProp ?? hasPerm('orders.execute');
  const canReceiveStock = canReceiveStockProp ?? (hasPerm('orders.execute') && hasPerm('inventory.edit'));
  const canDelete = canDeleteProp ?? hasPerm('orders.delete');
  const canViewInvoice = canViewInvoiceProp ?? hasPerm('invoices.view');
  const canBulkInvoice = canBulkInvoiceProp ?? hasPerm('invoices.execute');
  const canExport = canExportProp ?? hasPerm('orders.execute');
  const showCheckboxes = status === 'cancelled'
    ? Boolean(canDelete)
    : Boolean(canBulkInvoice || canExecute || canEdit || canDelete);

  const [search, setSearch]                         = useState(q || '');
  const [selectedMethod, setSelectedMethod]         = useState(methodFilter || '');
  const [selectedPaymentStatus, setSelectedPaymentStatus] = useState(paymentStatusProp || '');
  const [selectedShippingZone, setSelectedShippingZone]   = useState(shippingZoneProp || '');
  const [selectedCourier, setSelectedCourier]       = useState(courierProp || '');
  const [selectedSourcing, setSelectedSourcing]     = useState(sourcingProp || '');
  const [selectedSupplierId, setSelectedSupplierId] = useState(supplierIdProp || '');
  const [selectedAllocation, setSelectedAllocation] = useState(allocationProp || '');
  const [selectedSla, setSelectedSla]               = useState(slaProp || '');
  const [selectedDispatch, setSelectedDispatch]     = useState(dispatchProp || '');
  const [selectedTransit, setSelectedTransit]       = useState(transitProp || '');
  const [selectedSettlement, setSelectedSettlement] = useState(settlementProp || '');
  const [selectedClosure, setSelectedClosure]       = useState(closureProp || '');
  const [selectedVerification, setSelectedVerification] = useState(verificationProp || '');
  const [selectedPackSize, setSelectedPackSize]     = useState(packSizeProp || '');
  const [selectedDateFilter, setSelectedDateFilter] = useState(dateFilterProp || 'all');
  const [customFromDate, setCustomFromDate]         = useState(fromDateProp || '');
  const [customToDate, setCustomToDate]             = useState(toDateProp || '');
  const [filtersOpen, setFiltersOpen]               = useState(false);
  const [selected, setSelected]                     = useState([]);
  const [bulkAction, setBulkAction]                 = useState('');
  const [loading, setLoading] = useState(false);
  const [noteModal, setNoteModal]                   = useState({ open: false, order: null, note: '' });
  const [shipOrder, setShipOrder]                   = useState(null);
  const [receiveModal, setReceiveModal]             = useState({ open: false, order: null, quantities: {}, references: {}, submittingItemId: null, error: null });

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
    if (!phone || !canExecute) return;
    setCourierModal({ open: true, phone, customerName: name, loading: true, data: null, history: null, error: null });

    try {
      const [fraudResp, histResp] = await Promise.all([
        fetch('/admin/orders/check-fraud', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-TOKEN': getCsrfToken(), Accept: 'application/json' },
          body: JSON.stringify({ phone }),
        }),
        fetch(`/admin/orders/customer-history?phone=${encodeURIComponent(phone)}`, {
          headers: { Accept: 'application/json' },
        }),
      ]);

      const [fraudRes, histRes] = await Promise.all([
        fraudResp.json().catch(() => null),
        histResp.json().catch(() => null),
      ]);

      if (!fraudResp.ok) {
        setCourierModal(prev => ({
          ...prev,
          loading: false,
          data: null,
          history: histResp.ok ? histRes : null,
          error: fraudRes?.error || fraudRes?.message || 'Unable to load saved courier result.',
        }));
        return;
      }

      setCourierModal(prev => ({
        ...prev,
        loading: false,
        data: fraudRes?.error ? null : fraudRes,
        history: histResp.ok ? histRes : null,
        error: fraudRes?.error || null,
      }));
      if (fraudRes && !fraudRes.error) saveCourierRatio(phone, fraudRes);
    } catch {
      setCourierModal(prev => ({ ...prev, loading: false, error: 'Could not fetch courier data. Check API settings.' }));
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    if (!courierModal.open && !noteModal.open && !receiveModal.open) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        if (noteModal.open) setNoteModal({ open: false, order: null, note: '' });
        if (courierModal.open) setCourierModal(prev => ({ ...prev, open: false }));
        if (receiveModal.open && !receiveModal.submittingItemId) setReceiveModal(prev => ({ ...prev, open: false, order: null, error: null }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [courierModal.open, noteModal.open, receiveModal.open, receiveModal.submittingItemId]);

  const resultIds = (orders.data || []).map(order => order.id).join(',');
  useEffect(() => {
    setSearch(q || '');
    setSelectedMethod(methodFilter || '');
    setSelectedPaymentStatus(paymentStatusProp || '');
    setSelectedShippingZone(shippingZoneProp || '');
    setSelectedCourier(courierProp || '');
    setSelectedSourcing(sourcingProp || '');
    setSelectedSupplierId(supplierIdProp || '');
    setSelectedAllocation(allocationProp || '');
    setSelectedSla(slaProp || '');
    setSelectedDispatch(dispatchProp || '');
    setSelectedTransit(transitProp || '');
    setSelectedSettlement(settlementProp || '');
    setSelectedClosure(closureProp || '');
    setSelectedVerification(verificationProp || '');
    setSelectedPackSize(packSizeProp || '');
    setSelectedDateFilter(dateFilterProp);
    setCustomFromDate(fromDateProp || '');
    setCustomToDate(toDateProp || '');
  }, [q, methodFilter, paymentStatusProp, shippingZoneProp, courierProp, sourcingProp, supplierIdProp, allocationProp, slaProp, dispatchProp, transitProp, settlementProp, closureProp, verificationProp, packSizeProp, dateFilterProp, fromDateProp, toDateProp]);

  useEffect(() => {
    if (!receiveModal.open || !receiveModal.order) return;
    const freshOrder = (orders.data || []).find(o => o.id === receiveModal.order.id);
    if (!freshOrder || !freshOrder.sourcing_items?.length) {
      setReceiveModal(prev => ({ ...prev, open: false, order: null, submittingItemId: null, error: null }));
      return;
    }
    const nextQuantities = {};
    freshOrder.sourcing_items.forEach(item => {
      nextQuantities[item.id] = item.sourcing_outstanding;
    });
    setReceiveModal(prev => ({ ...prev, order: freshOrder, quantities: nextQuantities, submittingItemId: null }));
  }, [orders.data]);

  useEffect(() => {
    setSelected([]);
    setBulkAction('');
  }, [status, q, methodFilter, paymentStatusProp, shippingZoneProp, courierProp, sourcingProp, supplierIdProp, allocationProp, slaProp, dispatchProp, transitProp, settlementProp, closureProp, verificationProp, packSizeProp, dateFilterProp, fromDateProp, toDateProp, sort, per_page, orders.current_page, resultIds]);

  const handleFilter = (overrides = {}) => {
    setSelected([]);
    setBulkAction('');
    const nextPaymentStatus = Object.hasOwn(overrides, 'payment_status') ? overrides.payment_status : selectedPaymentStatus;
    const nextShippingZone = Object.hasOwn(overrides, 'shipping_zone') ? overrides.shipping_zone : selectedShippingZone;
    const nextCourier = Object.hasOwn(overrides, 'courier') ? overrides.courier : selectedCourier;
    const nextSourcing = Object.hasOwn(overrides, 'sourcing') ? overrides.sourcing : selectedSourcing;
    const nextSupplierId = Object.hasOwn(overrides, 'supplier_id') ? overrides.supplier_id : selectedSupplierId;
    const nextAllocation = Object.hasOwn(overrides, 'allocation') ? overrides.allocation : selectedAllocation;
    const nextSla = Object.hasOwn(overrides, 'sla') ? overrides.sla : selectedSla;
    const nextDispatch = Object.hasOwn(overrides, 'dispatch') ? overrides.dispatch : selectedDispatch;
    const nextTransit = Object.hasOwn(overrides, 'transit') ? overrides.transit : selectedTransit;
    const nextSettlement = Object.hasOwn(overrides, 'settlement') ? overrides.settlement : selectedSettlement;
    const nextClosure = Object.hasOwn(overrides, 'closure') ? overrides.closure : selectedClosure;
    const nextVerification = Object.hasOwn(overrides, 'verification') ? overrides.verification : selectedVerification;
    const nextPackSize = Object.hasOwn(overrides, 'pack_size') ? overrides.pack_size : selectedPackSize;
    const params = {
      status,
      q: search,
      method: selectedMethod,
      date_filter: selectedDateFilter,
      from_date: selectedDateFilter === 'custom' ? customFromDate : '',
      to_date: selectedDateFilter === 'custom' ? customToDate : '',
      sort,
      per_page,
      ...overrides,
    };
    const optionalFilters = {
      payment_status: nextPaymentStatus,
      shipping_zone: nextShippingZone,
      courier: nextCourier,
      sourcing: nextSourcing,
      supplier_id: nextSupplierId,
      allocation: nextAllocation,
      sla: nextSla,
      dispatch: nextDispatch,
      transit: nextTransit,
      settlement: nextSettlement,
      closure: nextClosure,
      verification: nextVerification,
      pack_size: nextPackSize,
    };
    Object.entries(optionalFilters).forEach(([key, value]) => {
      if (value) {
        params[key] = value;
      } else {
        delete params[key];
      }
    });
    router.get('/admin/orders', params, {
      preserveState: true,
      preserveScroll: true,
      onStart: () => setLoading(true),
      onFinish: () => setLoading(false),
    });
  };
  const handleSearch = event => { event?.preventDefault(); handleFilter(); };
  const handleClear = () => {
    setSearch('');
    setSelectedMethod('');
    setSelectedPaymentStatus('');
    setSelectedShippingZone('');
    setSelectedCourier('');
    setSelectedSourcing('');
    setSelectedSupplierId('');
    setSelectedAllocation('');
    setSelectedSla('');
    setSelectedDispatch('');
    setSelectedTransit('');
    setSelectedSettlement('');
    setSelectedClosure('');
    setSelectedVerification('');
    setSelectedPackSize('');
    setSelectedDateFilter('all');
    setCustomFromDate('');
    setCustomToDate('');
    handleFilter({ q: '', method: '', payment_status: '', shipping_zone: '', courier: '', sourcing: '', supplier_id: '', allocation: '', sla: '', dispatch: '', transit: '', settlement: '', closure: '', verification: '', pack_size: '', date_filter: 'all', from_date: '', to_date: '' });
  };
  const handleConfirm = orderId => canEdit && router.patch(`/admin/orders/${orderId}`, { status: 'confirmed' }, { preserveScroll: true });
  const handleProcess = orderId => canEdit && router.patch(`/admin/orders/${orderId}`, { status: 'processing' }, { preserveScroll: true });
  const handleMarkShipped = orderId => canEdit && router.patch(`/admin/orders/${orderId}`, { status: 'shipped' }, { preserveScroll: true });
  const handleDeliver = orderId => canEdit && router.patch(`/admin/orders/${orderId}`, { status: 'delivered' }, { preserveScroll: true });
  const handleSyncCourier = orderId => canExecute && router.post(`/admin/orders/${orderId}/sync-courier-status`, {}, { preserveScroll: true });
  const handleReturnCancel = order => {
    if (!canEdit) return;
    window.showConfirm(`Mark ${order.order_number} as Returned / Cancelled and restore stock?`, () => router.patch(`/admin/orders/${order.id}`, { status: 'cancelled' }, { preserveScroll: true }));
  };
  const handleTabChange = key => {
    const overrides = { status: key };
    if (key === 'awaiting_sourcing' && selectedSourcing === 'ready') {
      setSelectedSourcing('');
      overrides.sourcing = '';
    }
    if (['confirmed', 'processing', 'shipped', 'delivered', 'cancelled'].includes(key) && selectedSourcing === 'awaiting') {
      setSelectedSourcing('');
      overrides.sourcing = '';
    }
    if (key !== 'awaiting_sourcing' && selectedAllocation) {
      setSelectedAllocation('');
      overrides.allocation = '';
    }
    if (!['confirmed', 'processing'].includes(key) && selectedDispatch) {
      setSelectedDispatch('');
      overrides.dispatch = '';
    }
    if (key !== 'shipped' && selectedTransit) {
      setSelectedTransit('');
      overrides.transit = '';
    }
    if (key !== 'delivered' && selectedSettlement) {
      setSelectedSettlement('');
      overrides.settlement = '';
    }
    if (key !== 'cancelled' && selectedClosure) {
      setSelectedClosure('');
      overrides.closure = '';
    }
    if (key !== 'pending_verification' && selectedVerification) {
      setSelectedVerification('');
      overrides.verification = '';
    }
    if (key === 'pending_verification' && selectedPaymentStatus) {
      setSelectedPaymentStatus('');
      overrides.payment_status = '';
    }
    handleFilter(overrides);
  };

  const openReceiveModal = order => {
    if (!canReceiveStock) return;
    const quantities = {};
    const references = {};
    (order.sourcing_items || []).forEach(item => {
      quantities[item.id] = item.sourcing_outstanding;
      references[item.id] = '';
    });
    setReceiveModal({ open: true, order, quantities, references, submittingItemId: null, error: null });
  };

  const handleReceiveItemSubmit = (event, item) => {
    event.preventDefault();
    if (!canReceiveStock || !receiveModal.order) return;
    const qty = Number(receiveModal.quantities[item.id]);
    if (!Number.isInteger(qty) || qty < 1 || qty > Number(item.sourcing_outstanding)) {
      setReceiveModal(prev => ({ ...prev, error: `Enter a whole quantity between 1 and ${item.sourcing_outstanding}.` }));
      return;
    }
    setReceiveModal(prev => ({ ...prev, submittingItemId: item.id, error: null }));
    router.post(
      `/admin/orders/${receiveModal.order.id}/items/${item.id}/receive-stock`,
      {
        quantity: qty,
        expected_outstanding: Number(item.sourcing_outstanding),
        reference: receiveModal.references[item.id] || '',
      },
      {
        preserveScroll: true,
        preserveState: true,
        onError: formErrors => {
          const message = Object.values(formErrors || {})[0] || 'Unable to allocate received stock.';
          setReceiveModal(prev => ({ ...prev, submittingItemId: null, error: String(message) }));
        },
        onFinish: () => {
          setReceiveModal(prev => ({ ...prev, submittingItemId: null }));
        },
      },
    );
  };

  const toggleSelect = id => setSelected(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const toggleAll = e => setSelected(e.target.checked ? (orders.data || []).map(o => o.id) : []);

  const handleBulkApply = () => {
    if (!bulkAction || selected.length === 0) return;
    if (bulkAction === 'invoice' && canBulkInvoice) {
      window.open(`/admin/orders/invoices/bulk?ids=${selected.join(',')}`, '_blank');
      return;
    }
    if (bulkAction === 'sync_courier' && canExecute) {
      window.showConfirm(
        `Sync live courier status for ${selected.length} order(s)?`,
        () => {
          router.post('/admin/orders/courier-bulk-sync', { ids: selected }, {
            preserveScroll: true,
            onSuccess: () => { setSelected([]); setBulkAction(''); },
          });
        },
      );
      return;
    }
    const actionPhrases = {
      delete: 'Delete',
      verify: 'Verify payment for',
      reject: 'Reject payment for',
      status_confirmed: 'Mark Confirmed for',
      status_processing: 'Mark Processing for',
      status_shipped: 'Mark Shipped for',
      status_delivered: 'Mark Delivered for',
    };
    const promptPrefix = actionPhrases[bulkAction] || 'Apply action to';
    window.showConfirm(
      `${promptPrefix} ${selected.length} order(s)?`,
      () => {
        router.post('/admin/orders/bulk', { ids: selected, bulk_action: bulkAction }, {
          onSuccess: () => { setSelected([]); setBulkAction(''); },
        });
      },
    );
  };

  const handleVerify = orderId => canExecute && router.post(`/admin/orders/${orderId}/verify`);
  const handleReject = orderId => {
    if (!canExecute) return;
    window.showConfirm('Reject payment for this order?', () => router.post(`/admin/orders/${orderId}/reject`));
  };
  const handleDelete = order => {
    if (!canDelete) return;
    window.showConfirm(`Delete order ${order.order_number} permanently?`, () => router.delete(`/admin/orders/${order.id}`));
  };

  const [savingNote, setSavingNote] = useState(false);
  const handleSaveNote = e => {
    e?.preventDefault();
    if (!noteModal.order || !canEdit) return;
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
      },
    });
  };

  const exportParams = Object.entries({
    status,
    q: search,
    method: selectedMethod,
    payment_status: selectedPaymentStatus,
    shipping_zone: selectedShippingZone,
    courier: selectedCourier,
    sourcing: selectedSourcing,
    supplier_id: selectedSupplierId,
    allocation: selectedAllocation,
    sla: selectedSla,
    dispatch: selectedDispatch,
    transit: selectedTransit,
    settlement: selectedSettlement,
    closure: selectedClosure,
    verification: selectedVerification,
    pack_size: selectedPackSize,
    date_filter: selectedDateFilter,
    from_date: selectedDateFilter === 'custom' ? customFromDate : '',
    to_date: selectedDateFilter === 'custom' ? customToDate : '',
    sort,
  })
    .filter(([, value]) => value !== '' && value != null && value !== 'all')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
  const exportHref = `/admin/orders/export${exportParams ? `?${exportParams}` : ''}`;

  const selectedSupplierLabel = selectedSupplierId === 'unassigned'
    ? 'No Assigned Supplier'
    : (suppliers.find(s => String(s.id) === String(selectedSupplierId))?.name || `#${selectedSupplierId}`);

  const activeFilterCount = [
    selectedMethod,
    selectedPaymentStatus,
    selectedShippingZone,
    selectedCourier,
    selectedSourcing,
    selectedSupplierId,
    selectedAllocation,
    selectedSla,
    selectedDispatch,
    selectedTransit,
    selectedSettlement,
    selectedClosure,
    selectedVerification,
    selectedPackSize,
    selectedDateFilter && selectedDateFilter !== 'all' ? selectedDateFilter : '',
  ].filter(Boolean).length;

  const chips = [
    search ? { key: 'q', label: `Search: "${search}"`, clear: () => { setSearch(''); handleFilter({ q: '' }); } } : null,
    selectedDateFilter && selectedDateFilter !== 'all'
      ? {
          key: 'date',
          label: selectedDateFilter === 'custom'
            ? `Dates: ${customFromDate || '…'} → ${customToDate || '…'}`
            : `Date: ${selectedDateFilter}`,
          clear: () => {
            setSelectedDateFilter('all');
            setCustomFromDate('');
            setCustomToDate('');
            handleFilter({ date_filter: 'all', from_date: '', to_date: '' });
          },
        }
      : null,
    selectedMethod
      ? { key: 'method', label: `Method: ${methodOptions[selectedMethod] || selectedMethod}`, clear: () => { setSelectedMethod(''); handleFilter({ method: '' }); } }
      : null,
    selectedPaymentStatus
      ? { key: 'payment', label: `Payment: ${selectedPaymentStatus}`, clear: () => { setSelectedPaymentStatus(''); handleFilter({ payment_status: '' }); } }
      : null,
    selectedShippingZone
      ? { key: 'zone', label: `Zone: ${zoneLabels[selectedShippingZone] || selectedShippingZone}`, clear: () => { setSelectedShippingZone(''); handleFilter({ shipping_zone: '' }); } }
      : null,
    selectedCourier
      ? { key: 'courier', label: `Courier: ${courierLabels[selectedCourier] || selectedCourier}`, clear: () => { setSelectedCourier(''); handleFilter({ courier: '' }); } }
      : null,
    selectedSourcing
      ? { key: 'sourcing', label: `Stock: ${sourcingLabels[selectedSourcing] || selectedSourcing}`, clear: () => { setSelectedSourcing(''); handleFilter({ sourcing: '' }); } }
      : null,
    selectedSupplierId
      ? { key: 'supplier', label: `Supplier: ${selectedSupplierLabel}`, clear: () => { setSelectedSupplierId(''); handleFilter({ supplier_id: '' }); } }
      : null,
    selectedAllocation
      ? { key: 'allocation', label: `Allocation: ${allocationLabels[selectedAllocation] || selectedAllocation}`, clear: () => { setSelectedAllocation(''); handleFilter({ allocation: '' }); } }
      : null,
    selectedSla
      ? { key: 'sla', label: slaLabels[selectedSla] || selectedSla, clear: () => { setSelectedSla(''); handleFilter({ sla: '' }); } }
      : null,
    selectedDispatch
      ? { key: 'dispatch', label: `Dispatch: ${dispatchLabels[selectedDispatch] || selectedDispatch}`, clear: () => { setSelectedDispatch(''); handleFilter({ dispatch: '' }); } }
      : null,
    selectedTransit
      ? { key: 'transit', label: `Transit: ${transitLabels[selectedTransit] || selectedTransit}`, clear: () => { setSelectedTransit(''); handleFilter({ transit: '' }); } }
      : null,
    selectedSettlement
      ? { key: 'settlement', label: `Settlement: ${settlementLabels[selectedSettlement] || selectedSettlement}`, clear: () => { setSelectedSettlement(''); handleFilter({ settlement: '' }); } }
      : null,
    selectedClosure
      ? { key: 'closure', label: `Outcome: ${closureLabels[selectedClosure] || selectedClosure}`, clear: () => { setSelectedClosure(''); handleFilter({ closure: '' }); } }
      : null,
    selectedVerification
      ? { key: 'verification', label: `Verification: ${verificationLabels[selectedVerification] || selectedVerification}`, clear: () => { setSelectedVerification(''); handleFilter({ verification: '' }); } }
      : null,
    selectedPackSize
      ? { key: 'pack_size', label: `Pack: ${packSizeLabels[selectedPackSize] || selectedPackSize}`, clear: () => { setSelectedPackSize(''); handleFilter({ pack_size: '' }); } }
      : null,
    sort && sort !== 'newest'
      ? { key: 'sort', label: `Sort: ${sortLabels[sort] || sort}`, clear: () => handleFilter({ sort: 'newest' }) }
      : null,
  ].filter(Boolean);

  const activeSegment = orderSegments.find(segment => segment.key === status) || orderSegments[0];
  const pageHeading = activeSegment.key === 'awaiting_sourcing'
    ? 'Orders Awaiting Sourcing'
    : activeSegment.key === 'all' || activeSegment.key === 'pending_verification'
      ? activeSegment.label
      : `${activeSegment.label} Orders`;

  return (
    <>
      <Head title={pageHeading} />
      <AdminLayout title="">
        <div className="space-y-5 max-w-7xl mx-auto">

          {/* ── Header ── */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-orange-600 mb-1">Order management</p>
              <h1 className="text-2xl font-bold text-gray-900">{pageHeading}</h1>
              <p className="text-xs text-gray-500 mt-0.5">{activeSegment.description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canExport && (
                <a
                  href={exportHref}
                  className="px-3.5 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-semibold transition-colors"
                >
                  Export CSV
                </a>
              )}
              {canAdd && (
                <a href="/admin/orders/create"
                  className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl text-xs font-semibold transition-colors flex items-center gap-1.5 shadow-sm shadow-orange-200">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M12 5v14M5 12h14"/>
                  </svg>
                  Create Order
                </a>
              )}
            </div>
          </div>

          <OrderSegments status={status} counts={counts} onChange={handleTabChange} loading={loading} />

          {status === 'pending' && pendingSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  const next = selectedSourcing === 'ready' ? '' : 'ready';
                  setSelectedSourcing(next);
                  handleFilter({ sourcing: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSourcing === 'ready'
                    ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200'
                    : 'border-gray-100 bg-white hover:border-emerald-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Ready to confirm</p>
                <p className="mt-1 text-xl font-bold text-emerald-700">{Number(pendingSummary.ready || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Stock reserved / eligible</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSourcing === 'awaiting' ? '' : 'awaiting';
                  setSelectedSourcing(next);
                  handleFilter({ sourcing: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSourcing === 'awaiting'
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Awaiting sourcing</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(pendingSummary.awaiting_sourcing || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Blocked until stock received</p>
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('pending_verification')}
                className="rounded-2xl border border-gray-100 bg-white p-3.5 text-left transition hover:border-orange-200 cursor-pointer"
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Payment unverified</p>
                <p className="mt-1 text-xl font-bold text-orange-600">{Number(pendingSummary.unverified_mobile || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Mobile banking review →</p>
              </button>
              <button
                type="button"
                onClick={() => handleFilter({ sort: sort === 'oldest' ? 'newest' : 'oldest' })}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  sort === 'oldest'
                    ? 'border-rose-300 bg-rose-50 ring-1 ring-rose-200'
                    : 'border-gray-100 bg-white hover:border-rose-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Over 24h SLA</p>
                <p className={`mt-1 text-xl font-bold ${(pendingSummary.over_24h || 0) > 0 ? 'text-rose-600' : 'text-gray-700'}`}>
                  {Number(pendingSummary.over_24h || 0).toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">{sort === 'oldest' ? 'Sorted oldest first' : 'Sort oldest first →'}</p>
              </button>
            </div>
          )}

          {status === 'awaiting_sourcing' && sourcingSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedAllocation('');
                  setSelectedSla('');
                  handleFilter({ allocation: '', sla: '' });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  !selectedAllocation && !selectedSla
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Units to source</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(sourcingSummary.outstanding_units || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">{Number(sourcingSummary.total_orders || 0).toLocaleString()} awaiting order(s)</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedAllocation === 'partial' ? '' : 'partial';
                  setSelectedAllocation(next);
                  handleFilter({ allocation: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedAllocation === 'partial'
                    ? 'border-blue-400 bg-blue-50 ring-1 ring-blue-200'
                    : 'border-gray-100 bg-white hover:border-blue-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Partially allocated</p>
                <p className="mt-1 text-xl font-bold text-blue-700">{Number(sourcingSummary.partially_allocated || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Mixed / partial stock ready</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedPaymentStatus === 'verified' ? '' : 'verified';
                  setSelectedPaymentStatus(next);
                  handleFilter({ payment_status: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedPaymentStatus === 'verified'
                    ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200'
                    : 'border-gray-100 bg-white hover:border-emerald-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Payment verified</p>
                <p className="mt-1 text-xl font-bold text-emerald-700">{Number(sourcingSummary.payment_verified || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Cleared to procure</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSla === 'over_24h' ? '' : 'over_24h';
                  setSelectedSla(next);
                  handleFilter({ sla: next, ...(next ? { sort: 'oldest' } : {}) });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSla === 'over_24h'
                    ? 'border-rose-300 bg-rose-50 ring-1 ring-rose-200'
                    : 'border-gray-100 bg-white hover:border-rose-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Over 24h SLA</p>
                <p className={`mt-1 text-xl font-bold ${(sourcingSummary.over_24h || 0) > 0 ? 'text-rose-600' : 'text-gray-700'}`}>
                  {Number(sourcingSummary.over_24h || 0).toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">{selectedSla === 'over_24h' ? 'Filtered > 24h' : 'Isolate aged backlog →'}</p>
              </button>
            </div>
          )}

          {status === 'confirmed' && confirmedSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  const next = selectedDispatch === 'ready_to_ship' ? '' : 'ready_to_ship';
                  setSelectedDispatch(next);
                  handleFilter({ dispatch: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedDispatch === 'ready_to_ship'
                    ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200'
                    : 'border-gray-100 bg-white hover:border-emerald-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Ready to ship</p>
                <p className="mt-1 text-xl font-bold text-emerald-700">{Number(confirmedSummary.ready_to_ship || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">{Number(confirmedSummary.total_confirmed || 0).toLocaleString()} confirmed total</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedCourier === 'unassigned' ? '' : 'unassigned';
                  setSelectedCourier(next);
                  handleFilter({ courier: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedCourier === 'unassigned'
                    ? 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200'
                    : 'border-gray-100 bg-white hover:border-indigo-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Courier unassigned</p>
                <p className="mt-1 text-xl font-bold text-indigo-700">{Number(confirmedSummary.unassigned_courier || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Needs parcel booking</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedDispatch === 'payment_hold' ? '' : 'payment_hold';
                  setSelectedDispatch(next);
                  handleFilter({ dispatch: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedDispatch === 'payment_hold'
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Payment hold</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(confirmedSummary.payment_hold || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Prepaid awaiting verify</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSla === 'over_24h' ? '' : 'over_24h';
                  setSelectedSla(next);
                  handleFilter({ sla: next, ...(next ? { sort: 'oldest' } : {}) });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSla === 'over_24h'
                    ? 'border-rose-300 bg-rose-50 ring-1 ring-rose-200'
                    : 'border-gray-100 bg-white hover:border-rose-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Over 24h SLA</p>
                <p className={`mt-1 text-xl font-bold ${(confirmedSummary.over_24h || 0) > 0 ? 'text-rose-600' : 'text-gray-700'}`}>
                  {Number(confirmedSummary.over_24h || 0).toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">{selectedSla === 'over_24h' ? 'Filtered > 24h' : 'Waiting to pack →'}</p>
              </button>
            </div>
          )}

          {status === 'processing' && processingSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  const next = selectedDispatch === 'ready_to_ship' ? '' : 'ready_to_ship';
                  setSelectedDispatch(next);
                  handleFilter({ dispatch: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedDispatch === 'ready_to_ship'
                    ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200'
                    : 'border-gray-100 bg-white hover:border-emerald-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Ready for courier</p>
                <p className="mt-1 text-xl font-bold text-emerald-700">{Number(processingSummary.ready_to_ship || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">{Number(processingSummary.total_processing || 0).toLocaleString()} processing total</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedDispatch === 'pickup_ready' ? '' : 'pickup_ready';
                  setSelectedDispatch(next);
                  handleFilter({ dispatch: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedDispatch === 'pickup_ready'
                    ? 'border-teal-400 bg-teal-50 ring-1 ring-teal-200'
                    : 'border-gray-100 bg-white hover:border-teal-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Store pickup ready</p>
                <p className="mt-1 text-xl font-bold text-teal-700">{Number(processingSummary.pickup_ready || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Counter handoff</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedDispatch === 'payment_hold' ? '' : 'payment_hold';
                  setSelectedDispatch(next);
                  handleFilter({ dispatch: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedDispatch === 'payment_hold'
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Payment hold</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(processingSummary.payment_hold || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Prepaid awaiting verify</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSla === 'over_24h' ? '' : 'over_24h';
                  setSelectedSla(next);
                  handleFilter({ sla: next, ...(next ? { sort: 'oldest' } : {}) });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSla === 'over_24h'
                    ? 'border-rose-300 bg-rose-50 ring-1 ring-rose-200'
                    : 'border-gray-100 bg-white hover:border-rose-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Over 24h SLA</p>
                <p className={`mt-1 text-xl font-bold ${(processingSummary.over_24h || 0) > 0 ? 'text-rose-600' : 'text-gray-700'}`}>
                  {Number(processingSummary.over_24h || 0).toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">{selectedSla === 'over_24h' ? 'Filtered > 24h' : 'Waiting to dispatch →'}</p>
              </button>
            </div>
          )}

          {status === 'shipped' && shippedSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedTransit('');
                  setSelectedSla('');
                  handleFilter({ transit: '', sla: '' });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  !selectedTransit && !selectedSla
                    ? 'border-purple-400 bg-purple-50 ring-1 ring-purple-200'
                    : 'border-gray-100 bg-white hover:border-purple-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">In transit</p>
                <p className="mt-1 text-xl font-bold text-purple-700">{Number(shippedSummary.total_shipped || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">All shipped orders</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedTransit === 'cod_due' ? '' : 'cod_due';
                  setSelectedTransit(next);
                  handleFilter({ transit: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedTransit === 'cod_due'
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">COD in custody</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(shippedSummary.cod_in_custody || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Pending COD / due</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedTransit === 'manual' ? '' : 'manual';
                  setSelectedTransit(next);
                  handleFilter({ transit: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedTransit === 'manual'
                    ? 'border-slate-400 bg-slate-50 ring-1 ring-slate-200'
                    : 'border-gray-100 bg-white hover:border-slate-300'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Untracked / manual</p>
                <p className="mt-1 text-xl font-bold text-slate-700">{Number(shippedSummary.untracked || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">No tracking code</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSla === 'over_72h' ? '' : 'over_72h';
                  setSelectedSla(next);
                  handleFilter({ sla: next, ...(next ? { sort: 'oldest' } : {}) });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSla === 'over_72h'
                    ? 'border-rose-300 bg-rose-50 ring-1 ring-rose-200'
                    : 'border-gray-100 bg-white hover:border-rose-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Over 72h SLA</p>
                <p className={`mt-1 text-xl font-bold ${(shippedSummary.over_72h || 0) > 0 ? 'text-rose-600' : 'text-gray-700'}`}>
                  {Number(shippedSummary.over_72h || 0).toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">{selectedSla === 'over_72h' ? 'Filtered > 72h' : 'Aged transit follow-up →'}</p>
              </button>
            </div>
          )}

          {status === 'delivered' && deliveredSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedSettlement('');
                  handleFilter({ settlement: '' });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  !selectedSettlement
                    ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200'
                    : 'border-gray-100 bg-white hover:border-emerald-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Delivered orders</p>
                <p className="mt-1 text-xl font-bold text-emerald-700">{Number(deliveredSummary.total_delivered || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">{Number(deliveredSummary.courier_delivered || 0).toLocaleString()} courier · {Number(deliveredSummary.pickup_delivered || 0).toLocaleString()} pickup</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSettlement === 'settled' ? '' : 'settled';
                  setSelectedSettlement(next);
                  handleFilter({ settlement: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSettlement === 'settled'
                    ? 'border-green-400 bg-green-50 ring-1 ring-green-200'
                    : 'border-gray-100 bg-white hover:border-green-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Settled / Paid</p>
                <p className="mt-1 text-xl font-bold text-green-700">{Number(deliveredSummary.settled || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Payment verified</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSettlement === 'unsettled' ? '' : 'unsettled';
                  setSelectedSettlement(next);
                  handleFilter({ settlement: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSettlement === 'unsettled'
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Unsettled COD / due</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(deliveredSummary.unsettled || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">৳{Number(deliveredSummary.unsettled_amount || 0).toLocaleString()} · {Number(deliveredSummary.unsettled_cod || 0).toLocaleString()} COD</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedSettlement === 'pickup' ? '' : 'pickup';
                  setSelectedSettlement(next);
                  handleFilter({ settlement: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedSettlement === 'pickup'
                    ? 'border-teal-400 bg-teal-50 ring-1 ring-teal-200'
                    : 'border-gray-100 bg-white hover:border-teal-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Store pickup</p>
                <p className="mt-1 text-xl font-bold text-teal-700">{Number(deliveredSummary.pickup_delivered || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Completed counter orders</p>
              </button>
            </div>
          )}

          {status === 'cancelled' && cancelledSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedClosure('');
                  handleFilter({ closure: '' });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  !selectedClosure
                    ? 'border-rose-400 bg-rose-50 ring-1 ring-rose-200'
                    : 'border-gray-100 bg-white hover:border-rose-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Cancelled orders</p>
                <p className="mt-1 text-xl font-bold text-rose-700">{Number(cancelledSummary.total_cancelled || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">৳{Number(cancelledSummary.cancelled_value || 0).toLocaleString()} gross value</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedClosure === 'refund_review' ? '' : 'refund_review';
                  setSelectedClosure(next);
                  handleFilter({ closure: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedClosure === 'refund_review'
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Refund review</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(cancelledSummary.refund_review || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">৳{Number(cancelledSummary.refund_review_amount || 0).toLocaleString()} prepaid</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedClosure === 'courier_return' ? '' : 'courier_return';
                  setSelectedClosure(next);
                  handleFilter({ closure: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedClosure === 'courier_return'
                    ? 'border-orange-400 bg-orange-50 ring-1 ring-orange-200'
                    : 'border-gray-100 bg-white hover:border-orange-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Courier returned</p>
                <p className="mt-1 text-xl font-bold text-orange-700">{Number(cancelledSummary.courier_return || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Returned or failed in transit</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedClosure === 'payment_rejected' ? '' : 'payment_rejected';
                  setSelectedClosure(next);
                  handleFilter({ closure: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedClosure === 'payment_rejected'
                    ? 'border-red-400 bg-red-50 ring-1 ring-red-200'
                    : 'border-gray-100 bg-white hover:border-red-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Payment rejected</p>
                <p className="mt-1 text-xl font-bold text-red-700">{Number(cancelledSummary.payment_rejected || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">Failed payment review</p>
              </button>
            </div>
          )}

          {status === 'pending_verification' && verificationSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedVerification('');
                  handleFilter({ verification: '' });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  !selectedVerification
                    ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-200'
                    : 'border-gray-100 bg-white hover:border-amber-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Pending review</p>
                <p className="mt-1 text-xl font-bold text-amber-700">{Number(verificationSummary.total_pending || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  ৳{Number(verificationSummary.pending_amount || 0).toLocaleString()} · {Number(verificationSummary.bkash_count || 0)} bKash · {Number(verificationSummary.nagad_count || 0)} Nagad · {Number(verificationSummary.rocket_count || 0)} Rocket
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedVerification === 'has_trx' ? '' : 'has_trx';
                  setSelectedVerification(next);
                  handleFilter({ verification: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedVerification === 'has_trx'
                    ? 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200'
                    : 'border-gray-100 bg-white hover:border-emerald-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">TrxID submitted</p>
                <p className="mt-1 text-xl font-bold text-emerald-700">{Number(verificationSummary.with_trx || 0).toLocaleString()}</p>
                <p className="mt-0.5 text-[11px] text-gray-500">{Number(verificationSummary.missing_trx || 0).toLocaleString()} missing TrxID</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedVerification === 'duplicate_trx' ? '' : 'duplicate_trx';
                  setSelectedVerification(next);
                  handleFilter({ verification: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedVerification === 'duplicate_trx'
                    ? 'border-rose-400 bg-rose-50 ring-1 ring-rose-200'
                    : 'border-gray-100 bg-white hover:border-rose-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Duplicate TrxID</p>
                <p className={`mt-1 text-xl font-bold ${(verificationSummary.duplicate_trx || 0) > 0 ? 'text-rose-700' : 'text-gray-700'}`}>
                  {Number(verificationSummary.duplicate_trx || 0).toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">
                  {(verificationSummary.duplicate_trx || 0) > 0 ? 'Reused TrxID risk →' : 'No TrxID collisions'}
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = selectedVerification === 'in_fulfilment' ? '' : 'in_fulfilment';
                  setSelectedVerification(next);
                  handleFilter({ verification: next });
                }}
                className={`rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                  selectedVerification === 'in_fulfilment'
                    ? 'border-orange-400 bg-orange-50 ring-1 ring-orange-200'
                    : 'border-gray-100 bg-white hover:border-orange-200'
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">In fulfilment unpaid</p>
                <p className={`mt-1 text-xl font-bold ${(verificationSummary.in_fulfilment || 0) > 0 ? 'text-orange-700' : 'text-gray-700'}`}>
                  {Number(verificationSummary.in_fulfilment || 0).toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-gray-500">{Number(verificationSummary.over_24h || 0).toLocaleString()} aged &gt; 24h</p>
              </button>
            </div>
          )}

          {!['awaiting_sourcing', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'pending_verification'].includes(status) && courierStats && (courierStats.total_shipped > 0 || courierStats.total_unassigned > 0) && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-gray-100 bg-white px-4 py-3 text-xs shadow-sm">
              <span className="font-semibold text-gray-500 mr-1">Courier dispatch:</span>
              {[
                ['dispatched', `Dispatched (${Number(courierStats.total_shipped || 0).toLocaleString()})`],
                ['unassigned', `Unassigned (${Number(courierStats.total_unassigned || 0).toLocaleString()})`],
                ['steadfast', `Steadfast (${Number(courierStats.providers?.steadfast?.total || 0).toLocaleString()})`],
                ['pathao', `Pathao (${Number(courierStats.providers?.pathao?.total || 0).toLocaleString()})`],
                ['redx', `RedX (${Number(courierStats.providers?.redx?.total || 0).toLocaleString()})`],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    const next = selectedCourier === key ? '' : key;
                    setSelectedCourier(next);
                    handleFilter({ courier: next });
                  }}
                  className={`rounded-full px-3 py-1 font-semibold transition cursor-pointer ${
                    selectedCourier === key
                      ? 'bg-gray-900 text-white'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {/* ── Main Orders Table Card ── */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden" aria-busy={loading}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 border-b border-gray-100">
              <div>
                <h2 className="text-sm font-semibold text-gray-900">{Number(orders.total || 0).toLocaleString()} orders in this view</h2>
                <p className="text-xs text-gray-400 mt-1">Listed order value: ৳{Number(listedTotal).toLocaleString('en-US', { maximumFractionDigits: 2 })}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {showCheckboxes && (orders.data || []).length > 0 && (
                  <label className="flex items-center gap-1.5 text-xs text-gray-600 lg:hidden cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Select orders on mobile page"
                      disabled={loading}
                      onChange={toggleAll}
                      checked={selected.length === orders.data?.length && orders.data?.length > 0}
                      className="h-4 w-4 accent-orange-500 rounded"
                    />
                    Select page
                  </label>
                )}
                <label className="text-xs text-gray-500">
                  Sort{' '}
                  <select aria-label="Sort orders" value={sort} onChange={event => handleFilter({ sort: event.target.value })} disabled={loading} className="ml-1 rounded-lg border border-gray-200 px-2 py-2 text-xs">
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="total_desc">Value: high to low</option>
                    <option value="total_asc">Value: low to high</option>
                  </select>
                </label>
                <label className="text-xs text-gray-500">
                  Rows{' '}
                  <select aria-label="Orders per page" value={per_page} onChange={event => handleFilter({ per_page: event.target.value })} disabled={loading} className="ml-1 rounded-lg border border-gray-200 px-2 py-2 text-xs">
                    {[15, 25, 50, 100].map(value => <option key={value}>{value}</option>)}
                  </select>
                </label>
              </div>
            </div>

            {/* Filter toolbar */}
            <form onSubmit={handleSearch} className="p-3.5 sm:p-4 border-b border-gray-50 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <svg className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                  </svg>
                  <input
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    aria-label="Search orders"
                    placeholder="Order #, customer, phone, TrxID, sender #, item, SKU, courier, coupon…"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-300"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(open => !open)}
                    className="px-3 py-2 border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 rounded-xl text-xs font-semibold sm:hidden"
                  >
                    Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                  </button>
                  <button type="submit" disabled={loading}
                    className="flex-1 sm:flex-none px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white rounded-xl text-xs font-semibold transition-colors cursor-pointer text-center">
                    Search
                  </button>
                  {(search || activeFilterCount > 0) && (
                    <button type="button" onClick={handleClear}
                      className="px-3 py-2 border border-gray-200 text-gray-500 hover:text-gray-700 rounded-xl text-xs font-medium transition-colors cursor-pointer">
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className={`${filtersOpen ? 'grid' : 'hidden sm:grid'} grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5`}>
                {/* Date Filter Dropdown */}
                <select
                  aria-label="Order date range"
                  value={selectedDateFilter}
                  onChange={e => {
                    const val = e.target.value;
                    setSelectedDateFilter(val);
                    if (val !== 'custom') {
                      handleFilter({ date_filter: val, from_date: '', to_date: '' });
                    }
                  }}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300 font-medium"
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
                  aria-label="Payment method"
                  value={selectedMethod}
                  onChange={e => { setSelectedMethod(e.target.value); handleFilter({ method: e.target.value }); }}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">{status === 'pending_verification' ? 'All Mobile Wallets' : 'All Methods'}</option>
                  {Object.entries(methodOptions)
                    .filter(([value]) => status !== 'pending_verification' || ['bkash', 'nagad', 'rocket'].includes(value))
                    .map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                </select>

                {/* Payment Status Filter */}
                {status !== 'pending_verification' && (
                  <select
                    aria-label="Payment status"
                    value={selectedPaymentStatus}
                    onChange={e => { setSelectedPaymentStatus(e.target.value); handleFilter({ payment_status: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Payment Status</option>
                    <option value="pending">Pending Payment</option>
                    <option value="verified">Verified / Paid</option>
                    <option value="rejected">Rejected</option>
                  </select>
                )}

                {/* Shipping Zone Filter */}
                <select
                  aria-label="Shipping zone"
                  value={selectedShippingZone}
                  onChange={e => { setSelectedShippingZone(e.target.value); handleFilter({ shipping_zone: e.target.value }); }}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Zones</option>
                  <option value="inside_dhaka">Inside Dhaka</option>
                  <option value="outside_dhaka">Outside Dhaka</option>
                  <option value="pickup">Store Pickup</option>
                </select>

                {/* Courier Provider Filter */}
                <select
                  aria-label="Courier provider"
                  value={selectedCourier}
                  onChange={e => { setSelectedCourier(e.target.value); handleFilter({ courier: e.target.value }); }}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Couriers</option>
                  <option value="unassigned">Unassigned</option>
                  <option value="dispatched">Any Dispatched</option>
                  <option value="steadfast">Steadfast</option>
                  <option value="pathao">Pathao</option>
                  <option value="redx">RedX</option>
                </select>

                {/* Supplier Filter */}
                <select
                  aria-label="Supplier"
                  value={selectedSupplierId}
                  onChange={e => { setSelectedSupplierId(e.target.value); handleFilter({ supplier_id: e.target.value }); }}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Suppliers</option>
                  <option value="unassigned">No Assigned Supplier</option>
                  {suppliers.map(supplier => (
                    <option key={supplier.id} value={String(supplier.id)}>{supplier.name}</option>
                  ))}
                </select>

                {/* Stock / Allocation / Dispatch Filter */}
                {status === 'awaiting_sourcing' ? (
                  <select
                    aria-label="Allocation state"
                    value={selectedAllocation}
                    onChange={e => { setSelectedAllocation(e.target.value); handleFilter({ allocation: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Shortages</option>
                    <option value="partial">Partially allocated</option>
                    <option value="unallocated">Unallocated (0 reserved)</option>
                  </select>
                ) : ['confirmed', 'processing'].includes(status) ? (
                  <select
                    aria-label="Dispatch readiness"
                    value={selectedDispatch}
                    onChange={e => { setSelectedDispatch(e.target.value); handleFilter({ dispatch: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Dispatch States</option>
                    <option value="ready_to_ship">Ready to ship</option>
                    <option value="pickup_ready">Store pickup ready</option>
                    <option value="payment_hold">Payment hold</option>
                    <option value="assigned">Courier booked</option>
                  </select>
                ) : status === 'shipped' ? (
                  <select
                    aria-label="Transit state"
                    value={selectedTransit}
                    onChange={e => { setSelectedTransit(e.target.value); handleFilter({ transit: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Transit States</option>
                    <option value="tracked">Tracked parcel</option>
                    <option value="manual">Untracked / manual</option>
                    <option value="cod_due">COD / due in transit</option>
                    <option value="hold">Hold / issue / aged</option>
                  </select>
                ) : status === 'delivered' ? (
                  <select
                    aria-label="Settlement state"
                    value={selectedSettlement}
                    onChange={e => { setSelectedSettlement(e.target.value); handleFilter({ settlement: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Settlement States</option>
                    <option value="settled">Settled / Paid</option>
                    <option value="unsettled">Unsettled payment</option>
                    <option value="unsettled_cod">Unsettled COD</option>
                    <option value="courier">Courier delivered</option>
                    <option value="pickup">Store pickup</option>
                  </select>
                ) : status === 'cancelled' ? (
                  <select
                    aria-label="Cancellation outcome"
                    value={selectedClosure}
                    onChange={e => { setSelectedClosure(e.target.value); handleFilter({ closure: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Cancellation Reasons</option>
                    <option value="refund_review">Prepaid / Refund Review</option>
                    <option value="courier_return">Courier Returned</option>
                    <option value="payment_rejected">Payment Rejected</option>
                    <option value="manual">Cancelled Pre-Dispatch</option>
                  </select>
                ) : status === 'pending_verification' ? (
                  <select
                    aria-label="Verification signal"
                    value={selectedVerification}
                    onChange={e => { setSelectedVerification(e.target.value); handleFilter({ verification: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Verification States</option>
                    <option value="has_trx">TrxID submitted</option>
                    <option value="missing_trx">Missing TrxID</option>
                    <option value="duplicate_trx">Duplicate TrxID</option>
                    <option value="in_fulfilment">In fulfilment (unpaid)</option>
                  </select>
                ) : (
                  <select
                    aria-label="Stock readiness"
                    value={selectedSourcing}
                    onChange={e => { setSelectedSourcing(e.target.value); handleFilter({ sourcing: e.target.value }); }}
                    className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                  >
                    <option value="">All Stock States</option>
                    <option value="ready">Ready to confirm</option>
                    <option value="awaiting">Awaiting sourcing</option>
                  </select>
                )}

                {/* SLA Aging Filter */}
                <select
                  aria-label="SLA aging"
                  value={selectedSla}
                  onChange={e => { setSelectedSla(e.target.value); handleFilter({ sla: e.target.value }); }}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Order Ages</option>
                  <option value="over_24h">Over 24h SLA</option>
                  <option value="over_72h">Over 72h SLA</option>
                </select>

                {/* Pack Size Filter */}
                <select
                  aria-label="Pack size"
                  value={selectedPackSize}
                  onChange={e => { setSelectedPackSize(e.target.value); handleFilter({ pack_size: e.target.value }); }}
                  className="text-xs border border-gray-200 rounded-xl px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="">All Pack Sizes</option>
                  <option value="single">Single item (1)</option>
                  <option value="multi">Multi-item (2+)</option>
                </select>
              </div>

              {/* Custom Date Range Inputs if Custom Range selected */}
              {selectedDateFilter === 'custom' && (
                <div className="flex flex-wrap items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs">
                  <input
                    type="date"
                    value={customFromDate}
                    onChange={e => setCustomFromDate(e.target.value)}
                    className="bg-transparent border-0 p-0.5 text-xs text-gray-700 focus:ring-0 focus:outline-none"
                    aria-label="From date"
                    title="From Date"
                  />
                  <span className="text-gray-400 text-xs">to</span>
                  <input
                    type="date"
                    value={customToDate}
                    onChange={e => setCustomToDate(e.target.value)}
                    className="bg-transparent border-0 p-0.5 text-xs text-gray-700 focus:ring-0 focus:outline-none"
                    aria-label="To date"
                    title="To Date"
                  />
                  <button
                    type="button"
                    onClick={() => handleFilter({ date_filter: 'custom', from_date: customFromDate, to_date: customToDate })}
                    className="ml-auto px-3 py-1 bg-orange-500 hover:bg-orange-600 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
              )}

              {chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {chips.map(chip => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.clear}
                      className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-3 py-1 text-[11px] font-semibold text-orange-800 hover:bg-orange-100 cursor-pointer"
                    >
                      <span>{chip.label}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}
            </form>

            {Object.entries(errors).filter(([key]) => ['q', 'method', 'courier', 'sourcing', 'supplier_id', 'allocation', 'sla', 'dispatch', 'transit', 'settlement', 'closure', 'verification', 'pack_size', 'status', 'date_filter', 'from_date', 'to_date', 'sort', 'per_page'].includes(key)).map(([key, message]) => (
              <p key={key} role="alert" className="px-4 py-2 text-xs text-red-600">{message}</p>
            ))}

            {/* Bulk action bar */}
            {showCheckboxes && selected.length > 0 && (
              <div className="px-4 sm:px-5 py-3 border-b border-gray-50 bg-orange-50 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs sm:text-sm font-semibold text-orange-700">{selected.length} selected on this page</span>
                  <select
                    aria-label="Bulk order action"
                    value={bulkAction}
                    onChange={e => setBulkAction(e.target.value)}
                    className="border border-orange-200 rounded-xl px-3 py-1.5 text-xs sm:text-sm bg-white focus:outline-none font-medium"
                  >
                    <option value="">Choose action…</option>
                    {canBulkInvoice && status !== 'cancelled' && <option value="invoice">📄 Print Selected Invoices / Packing Slips</option>}
                    {canExecute && status === 'shipped' && <option value="sync_courier">↻ Sync Courier Status</option>}
                    {canExecute && status !== 'cancelled' && <option value="verify">{status === 'delivered' ? '✓ Settle / Verify payment' : '✓ Verify payment'}</option>}
                    {canExecute && !['delivered', 'cancelled'].includes(status) && <option value="reject">✕ Reject payment</option>}
                    {canEdit && !['awaiting_sourcing', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'pending_verification'].includes(status) && <option value="status_confirmed">→ Mark Confirmed</option>}
                    {canEdit && !['awaiting_sourcing', 'processing', 'shipped', 'delivered', 'cancelled', 'pending_verification'].includes(status) && <option value="status_processing">→ Mark Processing</option>}
                    {canEdit && !['awaiting_sourcing', 'shipped', 'delivered', 'cancelled', 'pending_verification'].includes(status) && <option value="status_shipped">→ Mark Shipped</option>}
                    {canEdit && !['awaiting_sourcing', 'delivered', 'cancelled', 'pending_verification'].includes(status) && <option value="status_delivered">→ Mark Delivered</option>}
                    {canDelete && <option value="delete">🗑 Delete</option>}
                  </select>
                  <button
                    onClick={handleBulkApply}
                    disabled={!bulkAction}
                    className="px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
                <button onClick={() => setSelected([])} className="text-xs text-gray-500 hover:text-gray-700 cursor-pointer">
                  Clear selection
                </button>
              </div>
            )}

            {/* ── Mobile & Tablet Order Cards (block lg:hidden) ── */}
            <div className="block lg:hidden">
              {orders.data?.length === 0 ? (
                <div className="text-center py-12 text-gray-400 text-xs">
                  No orders found in this section.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 sm:p-4 bg-gray-50/40">
                  {orders.data?.map(order => (
                    <div key={order.id} className="rounded-2xl border border-gray-100 bg-white p-4 space-y-3 shadow-xs hover:border-orange-200 transition-colors">
                      {/* Row 1: Checkbox + Order ID + Status Badge */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {showCheckboxes && (
                            <input
                              type="checkbox"
                              disabled={loading}
                              aria-label={`Select ${order.order_number}`}
                              checked={selected.includes(order.id)}
                              onChange={() => toggleSelect(order.id)}
                              className="h-4 w-4 accent-orange-500 rounded cursor-pointer shrink-0"
                            />
                          )}
                          <a href={orderDetailHref(order.id, url)} className="font-bold text-orange-600 hover:underline font-mono text-sm truncate">
                            {order.order_number}
                          </a>
                        </div>
                        <div className="flex flex-wrap items-center gap-1 justify-end">
                          <StatusBadge status={order.status} />
                          {order.payment_status === 'pending' && ['bkash', 'nagad', 'rocket'].includes(order.payment_method) && ['confirmed', 'processing', 'shipped'].includes(order.status) && (
                            <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                              Unpaid in fulfilment
                            </span>
                          )}
                          {order.status === 'cancelled' && order.payment_status === 'verified' && (
                            <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              Refund Review
                            </span>
                          )}
                          {order.awaiting_sourcing && (
                            <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              {Number(order.sourcing_outstanding_units || 0) > 0
                                ? `Awaiting sourcing · ${order.sourcing_outstanding_units} short`
                                : 'Awaiting sourcing'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Row 2: Customer info + Phone with Click to Call */}
                      <div className="bg-gray-50/80 rounded-xl p-2.5 border border-gray-100/80 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-gray-900 text-xs truncate">{order.customer_name}</p>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <a href={`tel:${order.customer_phone}`} className="text-gray-600 hover:text-orange-600 text-xs font-mono flex items-center gap-1 font-medium">
                              <svg className="w-3 h-3 text-gray-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                              </svg>
                              {order.customer_phone}
                            </a>
                            {order.shipping_zone && (
                              <span className="rounded bg-gray-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-gray-700">
                                {zoneLabels[order.shipping_zone] || order.shipping_zone}
                              </span>
                            )}
                            {order.city && <span className="text-[11px] text-gray-400">{order.city}</span>}
                          </div>
                          {order.shipping_address && (
                            <p className="mt-1 truncate text-[11px] text-gray-500" title={order.shipping_address}>
                              {order.shipping_address}
                            </p>
                          )}
                        </div>

                        {bdcourierConfigured && canExecute && (
                          <CourierRatioButton
                            ratio={courierRatios[normalizePhone(order.customer_phone)]}
                            loading={false}
                            onClick={() => openCourierModal(order.customer_phone, order.customer_name)}
                          />
                        )}
                      </div>

                      {/* Row 3: Order Summary */}
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-gray-400 text-[11px] block">Items &amp; Total</span>
                          <div className="font-extrabold text-gray-900 text-sm mt-0.5">
                            ৳{Number(order.total).toLocaleString()}
                            <span className="text-gray-400 text-[11px] font-normal ml-1.5">({order.items_count} items)</span>
                          </div>
                          <div className="mt-1">
                            <ItemsSummary order={order} showSourcingDetails={status === 'awaiting_sourcing'} showSku={status === 'confirmed' || status === 'processing'} />
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="text-[11px] text-gray-500">{order.payment_method_label || order.payment_method}</span>
                            <PaymentBadge status={order.payment_status} />
                          </div>
                          <PaymentProofDetails order={order} />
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

                      <CourierTrackingBadge order={order} />

                      {order.internal_note && (
                        canEdit ? (
                          <button
                            type="button"
                            onClick={() => setNoteModal({ open: true, order, note: order.internal_note || '' })}
                            className="w-full text-left p-2 bg-amber-50 rounded-lg border border-amber-100 text-amber-800 text-xs leading-snug flex items-start gap-1.5 cursor-pointer hover:bg-amber-100/80 transition-colors"
                            title="Click to edit staff note"
                          >
                            <svg className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                            </svg>
                            <span className="flex-1 line-clamp-2">{order.internal_note}</span>
                          </button>
                        ) : (
                          <div className="p-2 bg-amber-50 rounded-lg border border-amber-100 text-amber-800 text-xs leading-snug flex items-start gap-1.5">
                            <span className="flex-1 line-clamp-2">{order.internal_note}</span>
                          </div>
                        )
                      )}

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
                        {canReceiveStock && order.status === 'pending' && order.awaiting_sourcing && (order.sourcing_items || []).length > 0 && (
                          <button type="button" onClick={() => openReceiveModal(order)} className="flex-1 min-w-[92px] py-1.5 px-2 text-xs bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                            Receive Stock
                          </button>
                        )}
                        {canEdit && order.status === 'pending' && !order.awaiting_sourcing && (
                          <button type="button" onClick={() => handleConfirm(order.id)} className="flex-1 min-w-[68px] py-1.5 px-2 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                            Confirm
                          </button>
                        )}
                        {canEdit && order.status === 'confirmed' && !order.awaiting_sourcing && (
                          <button type="button" onClick={() => handleProcess(order.id)} className="flex-1 min-w-[68px] py-1.5 px-2 text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                            Process
                          </button>
                        )}
                        {canEdit && order.status === 'processing' && !order.awaiting_sourcing && order.shipping_zone === 'pickup' && (
                          <button type="button" onClick={() => handleDeliver(order.id)} className="flex-1 min-w-[96px] py-1.5 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                            Complete Pickup
                          </button>
                        )}
                        {canEdit && order.status === 'processing' && !order.awaiting_sourcing && order.shipping_zone !== 'pickup' && (!canExecute || order.courier_tracking_code) && (
                          <button type="button" onClick={() => handleMarkShipped(order.id)} className="flex-1 min-w-[92px] py-1.5 px-2 text-xs bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                            Mark Shipped
                          </button>
                        )}
                        {order.status === 'shipped' && (
                          <>
                            {canExecute && order.courier_provider && (order.courier_tracking_code || order.courier_consignment_id) && (
                              <button type="button" onClick={() => handleSyncCourier(order.id)} className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                                Sync
                              </button>
                            )}
                            {canEdit && (
                              <>
                                <button type="button" onClick={() => handleDeliver(order.id)} className="flex-1 min-w-[80px] py-1.5 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                                  Delivered
                                </button>
                                <button type="button" onClick={() => handleReturnCancel(order)} className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg font-semibold transition-colors text-center cursor-pointer">
                                  Return
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {order.status === 'delivered' && (
                          <>
                            {canExecute && order.payment_status === 'pending' && (
                              <button type="button" onClick={() => handleVerify(order.id)} className="flex-1 min-w-[82px] py-1.5 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer">
                                {['cod', 'cash'].includes(order.payment_method) ? 'Settle COD' : 'Mark Paid'}
                              </button>
                            )}
                            {canEdit && (
                              <button type="button" onClick={() => handleReturnCancel(order)} className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg font-semibold transition-colors text-center cursor-pointer">
                                Return
                              </button>
                            )}
                          </>
                        )}
                        {order.payment_status === 'pending' && !['delivered', 'cancelled'].includes(order.status) && canExecute && (
                          <>
                            <button
                              onClick={() => handleVerify(order.id)}
                              title={order.status === 'pending' && !order.awaiting_sourcing ? 'Verify payment and mark Confirmed' : order.awaiting_sourcing ? 'Verify payment (stays pending awaiting sourcing)' : 'Verify payment'}
                              className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-semibold transition-colors text-center cursor-pointer"
                            >
                              Verify
                            </button>
                            <button onClick={() => handleReject(order.id)} className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-semibold transition-colors text-center cursor-pointer">
                              Reject
                            </button>
                          </>
                        )}
                        <a href={orderDetailHref(order.id, url)} className="flex-1 min-w-[55px] py-1.5 px-2 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-semibold transition-colors text-center">
                          View
                        </a>
                        {canAdd && order.status === 'cancelled' && (
                          <a href={`/admin/orders/create?from_order=${order.id}`} className="flex-1 min-w-[68px] py-1.5 px-2 text-xs bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-lg font-semibold transition-colors text-center">
                            Reorder
                          </a>
                        )}
                        {canViewInvoice && order.status !== 'cancelled' && (
                          <a href={`/admin/orders/${order.id}/invoice`} target="_blank" rel="noreferrer" className="flex-1 min-w-[65px] py-1.5 px-2 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition-colors text-center flex items-center justify-center gap-1">
                            Invoice
                          </a>
                        )}
                        {canBulkInvoice && order.status === 'delivered' && (
                          <a href={`/admin/orders/${order.id}/invoice/pdf`} target="_blank" rel="noreferrer" className="py-1.5 px-2.5 text-xs bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg font-semibold transition-colors text-center">
                            PDF
                          </a>
                        )}
                        {canExecute && !order.awaiting_sourcing && order.shipping_zone !== 'pickup' && order.status !== 'delivered' && order.status !== 'cancelled' && !order.courier_tracking_code && (
                          <button type="button" onClick={() => setShipOrder(order)} className="flex-1 min-w-[55px] py-1.5 px-2 text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200 rounded-lg font-semibold transition-colors text-center flex items-center justify-center gap-1 cursor-pointer">
                            Ship
                          </button>
                        )}
                        {canEdit && (
                          <button
                            onClick={() => setNoteModal({ open: true, order, note: order.internal_note || '' })}
                            className={`py-1.5 px-2.5 text-xs rounded-lg font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer ${order.internal_note ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600 border border-gray-200'}`}
                            title="Staff Note"
                          >
                            Note
                          </button>
                        )}
                        {canDelete && (
                          <button onClick={() => handleDelete(order)} className="py-1.5 px-2 text-xs bg-red-50 hover:bg-red-100 text-red-500 border border-red-200 rounded-lg font-semibold transition-colors cursor-pointer" title="Delete Order">
                            ✕
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ── Desktop Orders Table (hidden lg:block) ── */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left bg-gray-50/60 border-b border-gray-100">
                    {showCheckboxes && (
                      <th className="px-4 py-3.5 w-10">
                        <input
                          type="checkbox"
                          aria-label="Select orders on this page"
                          disabled={loading}
                          onChange={toggleAll}
                          checked={selected.length === orders.data?.length && orders.data?.length > 0}
                          className="h-4 w-4 accent-orange-500 rounded cursor-pointer"
                        />
                      </th>
                    )}
                    {['ORDER ID', 'CUSTOMER', 'ITEMS', 'TOTAL', 'PAYMENT', 'STATUS', 'DATE', 'ACTIONS'].map(h => (
                      <th key={h} className={`px-4 py-3.5 text-[11px] font-bold text-gray-400 uppercase tracking-wider ${h === 'ACTIONS' ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {orders.data?.length === 0 && (
                    <tr>
                      <td colSpan={showCheckboxes ? 9 : 8} className="text-center py-16 text-gray-400 text-xs">
                        No orders found in this section.
                      </td>
                    </tr>
                  )}
                  {orders.data?.map(order => (
                    <tr key={order.id} className="hover:bg-gray-50/50 transition-colors">
                      {showCheckboxes && (
                        <td className="px-4 py-3.5">
                          <input
                            type="checkbox"
                            disabled={loading}
                            aria-label={`Select ${order.order_number}`}
                            checked={selected.includes(order.id)}
                            onChange={() => toggleSelect(order.id)}
                            className="h-4 w-4 accent-orange-500 rounded cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="px-4 py-3.5">
                        <a href={orderDetailHref(order.id, url)} className="font-bold text-orange-600 hover:underline font-mono text-xs sm:text-sm">
                          {order.order_number}
                        </a>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-gray-900 text-xs sm:text-sm">{order.customer_name}</p>
                        <p className="text-gray-500 text-xs font-mono flex flex-wrap items-center gap-1.5">
                          <span>{order.customer_phone}</span>
                          {order.shipping_zone && (
                            <span className="rounded bg-gray-100 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-gray-600">
                              {zoneLabels[order.shipping_zone] || order.shipping_zone}
                            </span>
                          )}
                          {order.city ? <span className="font-sans text-gray-400">· {order.city}</span> : null}
                        </p>
                        {order.shipping_address && (
                          <p className="mt-0.5 truncate max-w-[220px] text-[11px] text-gray-500" title={order.shipping_address}>
                            {order.shipping_address}
                          </p>
                        )}

                        {bdcourierConfigured && canExecute && (
                          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                            <CourierRatioButton
                              ratio={courierRatios[normalizePhone(order.customer_phone)]}
                              loading={false}
                              onClick={() => openCourierModal(order.customer_phone, order.customer_name)}
                            />
                          </div>
                        )}

                        <CourierTrackingBadge order={order} />

                        {order.internal_note && (
                          canEdit ? (
                            <button
                              type="button"
                              onClick={() => setNoteModal({ open: true, order, note: order.internal_note || '' })}
                              className="mt-1.5 text-left p-1.5 bg-amber-50 rounded border border-amber-100 text-amber-800 text-[11px] leading-tight flex items-start gap-1 max-w-[200px] cursor-pointer hover:bg-amber-100/80 transition-colors"
                              title={order.internal_note}
                            >
                              <svg className="w-3 h-3 shrink-0 mt-px opacity-70" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                              </svg>
                              <span className="line-clamp-2">{order.internal_note}</span>
                            </button>
                          ) : (
                            <div className="mt-1.5 p-1.5 bg-amber-50 rounded border border-amber-100 text-amber-800 text-[11px] leading-tight flex items-start gap-1 max-w-[200px]" title={order.internal_note}>
                              <span className="line-clamp-2">{order.internal_note}</span>
                            </div>
                          )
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
                      <td className="px-4 py-3.5 text-gray-500 text-xs">
                        <ItemsSummary order={order} showSourcingDetails={status === 'awaiting_sourcing'} showSku={status === 'confirmed' || status === 'processing'} />
                      </td>
                      <td className="px-4 py-3.5 font-bold text-gray-900 whitespace-nowrap">
                        ৳{Number(order.total).toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-gray-500 text-xs mb-1">{order.payment_method_label || order.payment_method}</p>
                        <PaymentBadge status={order.payment_status} />
                        <PaymentProofDetails order={order} />
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <StatusBadge status={order.status} />
                          {order.payment_status === 'pending' && ['bkash', 'nagad', 'rocket'].includes(order.payment_method) && ['confirmed', 'processing', 'shipped'].includes(order.status) && (
                            <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                              Unpaid in fulfilment
                            </span>
                          )}
                          {order.status === 'cancelled' && order.payment_status === 'verified' && (
                            <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              Refund Review
                            </span>
                          )}
                          {order.awaiting_sourcing && (
                            <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              {Number(order.sourcing_outstanding_units || 0) > 0
                                ? `Awaiting sourcing · ${order.sourcing_outstanding_units} short`
                                : 'Awaiting sourcing'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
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
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {canReceiveStock && order.status === 'pending' && order.awaiting_sourcing && (order.sourcing_items || []).length > 0 && (
                            <button type="button" onClick={() => openReceiveModal(order)}
                              className="px-2.5 py-1 text-xs bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                              Receive Stock
                            </button>
                          )}
                          {canEdit && order.status === 'pending' && !order.awaiting_sourcing && (
                            <button type="button" onClick={() => handleConfirm(order.id)}
                              className="px-2.5 py-1 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                              Confirm
                            </button>
                          )}
                          {canEdit && order.status === 'confirmed' && !order.awaiting_sourcing && (
                            <button type="button" onClick={() => handleProcess(order.id)}
                              className="px-2.5 py-1 text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                              Process
                            </button>
                          )}
                          {canEdit && order.status === 'processing' && !order.awaiting_sourcing && order.shipping_zone === 'pickup' && (
                            <button type="button" onClick={() => handleDeliver(order.id)}
                              className="px-2.5 py-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                              Complete Pickup
                            </button>
                          )}
                          {canEdit && order.status === 'processing' && !order.awaiting_sourcing && order.shipping_zone !== 'pickup' && (!canExecute || order.courier_tracking_code) && (
                            <button type="button" onClick={() => handleMarkShipped(order.id)}
                              className="px-2.5 py-1 text-xs bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                              Mark Shipped
                            </button>
                          )}
                          {order.status === 'shipped' && (
                            <>
                              {canExecute && order.courier_provider && (order.courier_tracking_code || order.courier_consignment_id) && (
                                <button type="button" onClick={() => handleSyncCourier(order.id)}
                                  className="px-2.5 py-1 text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                                  Sync
                                </button>
                              )}
                              {canEdit && (
                                <>
                                  <button type="button" onClick={() => handleDeliver(order.id)}
                                    className="px-2.5 py-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                                    Delivered
                                  </button>
                                  <button type="button" onClick={() => handleReturnCancel(order)}
                                    className="px-2.5 py-1 text-xs bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg font-semibold transition-colors cursor-pointer">
                                    Return
                                  </button>
                                </>
                              )}
                            </>
                          )}
                          {order.status === 'delivered' && (
                            <>
                              {canExecute && order.payment_status === 'pending' && (
                                <button type="button" onClick={() => handleVerify(order.id)}
                                  className="px-2.5 py-1 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold transition-colors cursor-pointer">
                                  {['cod', 'cash'].includes(order.payment_method) ? 'Settle COD' : 'Mark Paid'}
                                </button>
                              )}
                              {canEdit && (
                                <button type="button" onClick={() => handleReturnCancel(order)}
                                  className="px-2.5 py-1 text-xs bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg font-semibold transition-colors cursor-pointer">
                                  Return
                                </button>
                              )}
                            </>
                          )}
                          {order.payment_status === 'pending' && !['delivered', 'cancelled'].includes(order.status) && canExecute && (
                            <>
                              <button
                                onClick={() => handleVerify(order.id)}
                                title={order.status === 'pending' && !order.awaiting_sourcing ? 'Verify payment and mark Confirmed' : order.awaiting_sourcing ? 'Verify payment (stays pending awaiting sourcing)' : 'Verify payment'}
                                className="px-2.5 py-1 text-xs bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-semibold transition-colors cursor-pointer"
                              >
                                Verify
                              </button>
                              <button onClick={() => handleReject(order.id)}
                                className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-semibold transition-colors cursor-pointer">
                                Reject
                              </button>
                            </>
                          )}
                          <a href={orderDetailHref(order.id, url)}
                            className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg font-semibold transition-colors">
                            View
                          </a>
                          {canAdd && order.status === 'cancelled' && (
                            <a href={`/admin/orders/create?from_order=${order.id}`}
                              className="px-2.5 py-1 text-xs bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-lg font-semibold transition-colors">
                              Reorder
                            </a>
                          )}
                          {canViewInvoice && order.status !== 'cancelled' && (
                            <a href={`/admin/orders/${order.id}/invoice`} target="_blank" rel="noreferrer"
                              className="px-2.5 py-1 text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-semibold transition-colors flex items-center gap-1"
                              title="Print Invoice / Packing Slip">
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                              </svg>
                              Invoice
                            </a>
                          )}
                          {canBulkInvoice && order.status === 'delivered' && (
                            <a href={`/admin/orders/${order.id}/invoice/pdf`} target="_blank" rel="noreferrer"
                              className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg font-semibold transition-colors"
                              title="Open Invoice PDF">
                              PDF
                            </a>
                          )}
                          {canExecute && !order.awaiting_sourcing && order.shipping_zone !== 'pickup' && order.status !== 'delivered' && order.status !== 'cancelled' && !order.courier_tracking_code && (
                            <button type="button" onClick={() => setShipOrder(order)}
                              className="px-2.5 py-1 text-xs bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200 rounded-lg font-semibold transition-colors flex items-center gap-1 cursor-pointer">
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8l1 12a2 2 0 002 2h8a2 2 0 002-2l1-12"/>
                              </svg>
                              Ship
                            </button>
                          )}
                          {canEdit && (
                            <button onClick={() => setNoteModal({ open: true, order, note: order.internal_note || '' })}
                              className={`px-2.5 py-1 text-xs rounded-lg font-semibold transition-colors flex items-center gap-1 cursor-pointer ${order.internal_note ? 'bg-amber-100 hover:bg-amber-200 text-amber-800' : 'bg-gray-100 hover:bg-gray-200 text-gray-600 border border-gray-200'}`}>
                              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/>
                              </svg>
                              Note
                            </button>
                          )}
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
              <nav aria-label="Order pagination" className="flex flex-wrap gap-1.5">
                {(orders.links || []).map((link, index) => (
                  <button
                    key={index}
                    type="button"
                    disabled={!link.url || loading}
                    aria-current={link.active ? 'page' : undefined}
                    onClick={() => {
                      setSelected([]);
                      setBulkAction('');
                      router.get(link.url, {}, { preserveState: true, preserveScroll: true, onStart: () => setLoading(true), onFinish: () => setLoading(false) });
                    }}
                    dangerouslySetInnerHTML={{ __html: link.label }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold disabled:opacity-40 ${link.active ? 'bg-orange-500 text-white' : 'bg-gray-50 text-gray-700 hover:bg-gray-100'}`}
                  />
                ))}
              </nav>
            </footer>
          </div>

        </div>

        {/* ── 🔍 LIVE BD COURIER RATIO & FRAUD SCORE MODAL ── */}
        {courierModal.open && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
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
                <button type="button" onClick={() => setCourierModal(prev => ({ ...prev, open: false }))} className="text-gray-400 hover:text-gray-600 text-sm p-1">✕</button>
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

                    {couriers.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-gray-700 uppercase tracking-wide">Breakdown by Courier Services</p>
                        <div className="border border-gray-100 rounded-xl overflow-x-auto">
                          <table className="w-full min-w-[380px] text-xs">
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

                    {(reports.length > 0 || reasons.length > 0) && (
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-1.5">
                        <p className="font-bold flex items-center gap-1.5 text-amber-800">Risk Notes &amp; Fraud Reports</p>
                        {reasons.map((rsn, idx) => (
                          <p key={idx} className="text-xs text-amber-800 bg-white/60 p-1.5 rounded border border-amber-100">• {rsn}</p>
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
                      <span className="text-xs text-gray-500 font-medium">{histTotal} order(s) placed with you</span>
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
          <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-200" role="dialog" aria-modal="true">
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
                    onChange={e => setNoteModal(prev => ({ ...prev, note: e.target.value }))}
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
                      onClick={() => setNoteModal(prev => ({ ...prev, note: '' }))}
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
                      {savingNote ? 'Saving...' : 'Save Note'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ── Quick Receive Sourcing Stock Modal ── */}
        {receiveModal.open && receiveModal.order && (
          <div className="fixed inset-0 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true" aria-labelledby="receive-stock-modal-title">
            <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-gray-100 p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
                <div>
                  <h3 id="receive-stock-modal-title" className="font-bold text-gray-900 text-sm sm:text-base">
                    Receive Sourcing Stock &mdash; <span className="font-mono text-orange-600">{receiveModal.order.order_number}</span>
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {receiveModal.order.customer_name} ({receiveModal.order.customer_phone}) · Record only goods physically received.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(receiveModal.submittingItemId)}
                  onClick={() => setReceiveModal(prev => ({ ...prev, open: false, order: null, error: null }))}
                  className="w-8 h-8 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer disabled:opacity-40"
                  aria-label="Close receive stock modal"
                >
                  ✕
                </button>
              </div>

              {receiveModal.error && (
                <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {receiveModal.error}
                </p>
              )}

              <div className="space-y-3">
                {(receiveModal.order.sourcing_items || []).map(item => (
                  <form
                    key={`${item.id}-${item.sourcing_outstanding}`}
                    onSubmit={event => handleReceiveItemSubmit(event, item)}
                    className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 break-words">
                          {item.product_name || item.name}
                          {item.variant ? <span className="text-gray-500 font-normal"> ({item.variant})</span> : null}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px]">
                          {item.sku && <span className="font-mono bg-white border border-amber-200 px-1.5 py-0.5 rounded text-gray-700">SKU: {item.sku}</span>}
                          {item.supplier_name && <span className="bg-indigo-50 border border-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-medium">{item.supplier_name}</span>}
                          <span className="text-amber-900 font-semibold">
                            Allocated: {Number(item.reserved_stock_quantity || 0)}/{item.quantity} · Outstanding: {item.sourcing_outstanding}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                      <label className="text-xs text-gray-700">
                        Qty received
                        <input
                          type="number"
                          min="1"
                          max={item.sourcing_outstanding}
                          step="1"
                          required
                          aria-label={`Quantity received for ${item.product_name || item.name}`}
                          value={receiveModal.quantities[item.id] ?? item.sourcing_outstanding}
                          onChange={e => setReceiveModal(prev => ({
                            ...prev,
                            quantities: { ...prev.quantities, [item.id]: e.target.value },
                          }))}
                          disabled={receiveModal.submittingItemId === item.id}
                          className="mt-1 block w-full sm:w-24 rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-xs"
                        />
                      </label>
                      <label className="flex-1 text-xs text-gray-700">
                        Receipt reference (optional)
                        <input
                          type="text"
                          maxLength={120}
                          placeholder="e.g. PO-104 / challan #"
                          aria-label={`Receipt reference for ${item.product_name || item.name}`}
                          value={receiveModal.references[item.id] ?? ''}
                          onChange={e => setReceiveModal(prev => ({
                            ...prev,
                            references: { ...prev.references, [item.id]: e.target.value },
                          }))}
                          disabled={receiveModal.submittingItemId === item.id}
                          className="mt-1 block w-full rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-xs"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={Boolean(receiveModal.submittingItemId)}
                        className="rounded-lg bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {receiveModal.submittingItemId === item.id ? 'Allocating…' : 'Allocate to Order'}
                      </button>
                    </div>
                  </form>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                <a href={orderDetailHref(receiveModal.order.id, url)} className="text-xs font-semibold text-orange-600 hover:underline">
                  Open full order details →
                </a>
                <button
                  type="button"
                  disabled={Boolean(receiveModal.submittingItemId)}
                  onClick={() => setReceiveModal(prev => ({ ...prev, open: false, order: null, error: null }))}
                  className="px-4 py-2 border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

      {shipOrder && canExecute && !shipOrder.awaiting_sourcing && (
        <CourierShipModal
          order={shipOrder}
          onClose={() => setShipOrder(null)}
          onShipped={() => {
            setShipOrder(null);
            router.reload({ only: ['orders', 'counts', 'confirmedSummary', 'processingSummary', 'courierStats'] });
          }}
        />
      )}

      </AdminLayout>
    </>
  );
}
