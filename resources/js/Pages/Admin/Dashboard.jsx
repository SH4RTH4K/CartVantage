import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router, usePage } from '@inertiajs/react';
import { Bar, ComposedChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';

/* ─── Stat Card ─────────────────────────────────────────────────── */
function StatCard({ label, value, sub, icon, href, accent = '#f97316', bg = '#fff7ed', compact = false }) {
  const Wrapper = href ? 'a' : 'div';
  return (
    <Wrapper
      href={href || undefined}
      aria-label={href ? `View ${label}` : undefined}
      className={`block bg-white rounded-2xl shadow-sm border border-gray-100 transition-all min-w-0 ${
        compact ? 'p-3.5 sm:p-4' : 'p-3.5 sm:p-5'
      } ${href ? 'hover:shadow-md hover:border-orange-200 focus:outline-none focus:ring-2 focus:ring-orange-300' : ''}`}
    >
      <div className={`flex items-start justify-between ${compact ? 'mb-2.5 sm:mb-3' : 'mb-3 sm:mb-4'}`}>
        <div className="p-2 sm:p-2.5 rounded-xl shrink-0" style={{ background: bg, color: accent }}>
          {icon}
        </div>
      </div>
      <p className={`${compact ? 'text-lg sm:text-xl' : 'text-lg sm:text-2xl'} font-bold text-gray-900 mb-0.5 truncate`}>{value}</p>
      <p className="text-[11px] sm:text-xs font-medium text-gray-500 uppercase tracking-wide leading-snug break-words">{label}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-1 truncate">{sub}</p>}
    </Wrapper>
  );
}

/* ─── Fulfillment status row ────────────────────────────────────── */
function FulfillmentBar({ label, count, total, color }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3">
      <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-medium text-gray-700 capitalize">{label}</span>
          <span className="text-xs text-gray-400">{count.toLocaleString()} ({pct}%)</span>
        </div>
        <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
          <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: color }} />
        </div>
      </div>
    </div>
  );
}

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload?.length) {
    return (
      <div className="bg-white border border-gray-100 shadow-xl rounded-xl px-3.5 py-2.5 text-xs sm:text-sm">
        <p className="text-gray-400 text-xs mb-0.5">{label}</p>
        {payload.map(item => (
          <p key={item.dataKey} className="font-semibold text-gray-900">
            {item.name === 'Revenue' ? `৳${Number(item.value).toLocaleString()}` : `${item.value} orders`}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

function InsightCard({ label, value, detail, accent = '#f97316', bg = '#fff7ed' }) {
  return (
    <div className="bg-white rounded-2xl p-3.5 sm:p-5 shadow-sm border border-gray-100 min-w-0">
      <div className="w-2.5 h-2.5 rounded-full mb-3 sm:mb-4" style={{ background: accent, boxShadow: `0 0 0 5px ${bg}` }} />
      <p className="text-lg sm:text-2xl font-bold text-gray-900 mb-0.5 truncate">{value}</p>
      <p className="text-[11px] sm:text-xs font-medium text-gray-500 uppercase tracking-wide leading-snug">{label}</p>
      <p className="text-[11px] sm:text-xs text-gray-500 mt-1.5">{detail}</p>
    </div>
  );
}

function periodChange(value) {
  if (value === null || value === undefined) return 'No activity in the previous 7 days';
  const direction = value > 0 ? 'up' : value < 0 ? 'down' : 'unchanged';
  return direction === 'unchanged' ? 'Unchanged vs previous 7 days' : `${Math.abs(value)}% ${direction} vs previous 7 days`;
}

function statusPillClasses(status) {
  if (status === 'delivered') return 'bg-green-100 text-green-700';
  if (status === 'confirmed') return 'bg-blue-100 text-blue-700';
  if (status === 'processing') return 'bg-indigo-100 text-indigo-700';
  if (status === 'shipped') return 'bg-purple-100 text-purple-700';
  if (status === 'cancelled') return 'bg-red-100 text-red-700';
  return 'bg-amber-100 text-amber-700';
}

/* ─── Main Dashboard ────────────────────────────────────────────── */
export default function Dashboard({
  range = '14d',
  capabilities = null,
  ordersCount = null,
  pendingCount = null,
  revenue = null,
  productsCount = null,
  pendingOrders = [],
  recentOrders = [],
  series = [],
  insights = null,
  today = null,
  stats = {},
}) {
  const { auth } = usePage().props;
  const user = auth?.user;
  const isSuperAdmin = Boolean(user?.is_super_admin || user?.role === 'admin');
  const perms = Array.isArray(user?.permissions) ? user.permissions : [];

  const can = (flag, fallbackPerm) => {
    if (capabilities && typeof capabilities[flag] === 'boolean') return capabilities[flag];
    return isSuperAdmin || !fallbackPerm || perms.includes(fallbackPerm);
  };

  const canAnalytics = can('analytics', 'analytics.view');
  const canOrders = can('orders', 'orders.view');
  const canOrdersAdd = can('orders_add', 'orders.add');
  const canOrdersVerify = can('orders_verify', 'orders.execute');
  const canProducts = can('products', 'products.view');
  const canProductsAdd = can('products_add', 'products.add');
  const canInventory = can('inventory', 'inventory.view');
  const canCustomers = can('customers', 'customers.view');
  const canAbandoned = can('abandoned_carts', 'abandoned_carts.view');
  const canReviews = can('reviews', 'reviews.view');
  const canMessages = can('messages', 'messages.view');

  const confirmedCount  = stats?.confirmed ?? 0;
  const pendingOrdCount = stats?.pending ?? pendingCount ?? 0;
  const courierCount    = stats?.shipped ?? 0;
  const cancelledCount  = stats?.cancelled ?? 0;
  const abandonedCount  = stats?.abandoned_carts;
  const lowStockCount   = stats?.low_stock ?? 0;
  const outOfStockCount = stats?.out_of_stock ?? 0;
  const pendingReviews  = stats?.pending_reviews ?? 0;
  const newMessages     = stats?.new_messages ?? 0;
  const usersCount      = stats?.users ?? 0;
  const totalOrders     = Number(ordersCount) || 0;

  const topCards = [
    canAnalytics && revenue !== null ? {
      label: 'Total Revenue',
      value: `৳${Number(revenue).toLocaleString()}`,
      sub: today?.revenue !== null && today?.revenue !== undefined ? `Today: ৳${Number(today.revenue).toLocaleString()}` : null,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      ),
      href: '/admin/analytics', accent: '#f97316', bg: '#fff7ed',
    } : null,
    canOrders && ordersCount !== null ? {
      label: 'Fulfillment Orders',
      value: Number(ordersCount).toLocaleString(),
      sub: today?.orders !== null && today?.orders !== undefined ? `Today: ${Number(today.orders).toLocaleString()} new` : null,
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
          <rect x="8" y="2" width="8" height="4" rx="1" ry="1" />
        </svg>
      ),
      href: '/admin/orders', accent: '#3b82f6', bg: '#eff6ff',
    } : null,
    canCustomers && stats?.users !== null && stats?.users !== undefined ? {
      label: 'Registered Users',
      value: Number(usersCount).toLocaleString(),
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
      href: '/admin/customers', accent: '#8b5cf6', bg: '#f5f3ff',
    } : null,
    canInventory && stats?.low_stock !== null && stats?.low_stock !== undefined ? {
      label: 'Low Stock Alerts',
      value: Number(lowStockCount).toLocaleString(),
      sub: outOfStockCount > 0 ? `${Number(outOfStockCount).toLocaleString()} out of stock` : '1–5 units left',
      icon: (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      ),
      href: '/admin/inventory?stock_level=low', accent: '#ef4444', bg: '#fef2f2',
    } : null,
  ].filter(Boolean);

  const orderSegmentCounts = stats?.order_segments || {};
  const orderWorkflowCards = canOrders ? [
    { key: 'all', label: 'All Orders', href: '/admin/orders', accent: '#2563eb', bg: '#eff6ff' },
    { key: 'pending', label: 'Pending', href: '/admin/orders?status=pending', accent: '#d97706', bg: '#fffbeb' },
    { key: 'awaiting_sourcing', label: 'Awaiting Sourcing', href: '/admin/orders?status=awaiting_sourcing', accent: '#9333ea', bg: '#faf5ff' },
    { key: 'pending_verification', label: 'Payment Verification', href: '/admin/orders?status=pending_verification', accent: '#0891b2', bg: '#ecfeff' },
    { key: 'confirmed', label: 'Confirmed', href: '/admin/orders?status=confirmed', accent: '#059669', bg: '#ecfdf5' },
    { key: 'processing', label: 'Processing', href: '/admin/orders?status=processing', accent: '#4f46e5', bg: '#eef2ff' },
    { key: 'shipped', label: 'Shipped', href: '/admin/orders?status=shipped', accent: '#0284c7', bg: '#f0f9ff' },
    { key: 'delivered', label: 'Delivered', href: '/admin/orders?status=delivered', accent: '#16a34a', bg: '#f0fdf4' },
    { key: 'cancelled', label: 'Cancelled', href: '/admin/orders?status=cancelled', accent: '#dc2626', bg: '#fef2f2' },
    ...(canAbandoned && abandonedCount !== null && abandonedCount !== undefined ? [{
      key: 'abandoned', label: 'Abandoned Carts', href: '/admin/abandoned-checkouts',
      count: Number(abandonedCount), accent: '#ea580c', bg: '#fff7ed',
    }] : []),
  ].map(card => ({
    ...card,
    value: Number(card.count ?? orderSegmentCounts[card.key] ?? 0).toLocaleString(),
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {card.key === 'abandoned'
          ? <path d="M6 7h12l1 13H5L6 7zM9 7a3 3 0 016 0" />
          : <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 9h8M8 13h8M8 17h4" /></>}
      </svg>
    ),
  })) : [];

  const operationsWorkflowCards = [
    canProducts && productsCount !== null ? {
      key: 'products',
      label: 'Active Catalog',
      value: Number(productsCount).toLocaleString(),
      sub: 'Manage SKUs & pricing',
      href: '/admin/products',
      accent: '#2563eb',
      bg: '#eff6ff',
    } : null,
    canInventory && stats?.out_of_stock !== null && stats?.out_of_stock !== undefined ? {
      key: 'out-of-stock',
      label: 'Out of Stock',
      value: Number(outOfStockCount).toLocaleString(),
      sub: 'Restock or enable sourcing',
      href: '/admin/inventory?stock_level=out',
      accent: '#dc2626',
      bg: '#fef2f2',
    } : null,
    canReviews && stats?.pending_reviews !== null && stats?.pending_reviews !== undefined ? {
      key: 'reviews',
      label: 'Pending Reviews',
      value: Number(pendingReviews).toLocaleString(),
      sub: 'Moderation queue',
      href: '/admin/reviews',
      accent: '#7c3aed',
      bg: '#f5f3ff',
    } : null,
    canMessages && stats?.new_messages !== null && stats?.new_messages !== undefined ? {
      key: 'messages',
      label: 'New Messages',
      value: Number(newMessages).toLocaleString(),
      sub: 'Customer inquiries',
      href: '/admin/messages',
      accent: '#0284c7',
      bg: '#f0f9ff',
    } : null,
  ].filter(Boolean);

  const chartData = (series || []).map(p => ({
    name: p.label,
    Revenue: Math.round(p.value),
    Orders: Number(p.orders) || 0,
  }));

  const fulfillmentData = [
    { label: 'Pending', count: Number(orderSegmentCounts.pending ?? pendingOrdCount), color: '#f59e0b' },
    { label: 'Confirmed', count: Number(orderSegmentCounts.confirmed ?? confirmedCount), color: '#10b981' },
    { label: 'Processing', count: Number(orderSegmentCounts.processing || 0), color: '#4f46e5' },
    { label: 'Shipped', count: Number(orderSegmentCounts.shipped ?? courierCount), color: '#0284c7' },
    { label: 'Delivered', count: Number(orderSegmentCounts.delivered || 0), color: '#16a34a' },
    { label: 'Cancelled', count: Number(orderSegmentCounts.cancelled ?? cancelledCount), color: '#ef4444' },
  ];

  const changeRange = (nextRange) => {
    router.get('/admin', nextRange === '14d' ? {} : { range: nextRange }, {
      preserveState: true,
      preserveScroll: true,
    });
  };

  const hasAnyDashboardModules = canAnalytics || canOrders || canProducts || canInventory || canCustomers || canReviews || canMessages;

  return (
    <>
      <Head title="Store Dashboard" />
      <AdminLayout title="">
        <div className="space-y-5 sm:space-y-6">

          {/* Page header */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-gray-900">Store Dashboard</h1>
              <p className="text-xs sm:text-sm text-gray-400 mt-0.5">Orders, sales, inventory, and daily operations (Dhaka time)</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canOrders && (
                <a href="/admin/orders"
                  className="px-3.5 py-2 bg-orange-500 hover:bg-orange-600 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center gap-1.5">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2" />
                  </svg>
                  View Orders
                </a>
              )}
              {canOrdersAdd && (
                <a href="/admin/orders/create"
                  className="px-3.5 py-2 bg-white hover:bg-gray-50 text-gray-700 text-xs sm:text-sm font-semibold rounded-xl border border-gray-200 transition-colors">
                  Create Order / POS
                </a>
              )}
              {canProductsAdd && (
                <a href="/admin/products/create"
                  className="px-3.5 py-2 bg-white hover:bg-gray-50 text-gray-700 text-xs sm:text-sm font-semibold rounded-xl border border-gray-200 transition-colors">
                  + Add Product
                </a>
              )}
            </div>
          </div>

          {!hasAnyDashboardModules && (
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 text-center space-y-2">
              <p className="text-base font-semibold text-gray-900">Welcome, {user?.name || 'Staff Member'}</p>
              <p className="text-sm text-gray-500">Your role currently grants access to the Dashboard view only. Contact an administrator if you need module permissions.</p>
              <a href="/admin/profile/password" className="inline-block mt-2 text-xs font-semibold text-orange-600 hover:underline">
                Update account password →
              </a>
            </div>
          )}

          {/* Store overview cards */}
          {topCards.length > 0 && (
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
              {topCards.map(c => <StatCard key={c.label} {...c} />)}
            </div>
          )}

          {/* Full order workflow */}
          {canOrders && orderWorkflowCards.length > 0 && (
            <section className="space-y-3" aria-label="Order workflow stages">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-gray-900">Order Workflow</h2>
                  <p className="text-xs text-gray-400 mt-0.5">Open any stage to review and manage those orders.</p>
                </div>
                <a href="/admin/orders" className="text-xs font-semibold text-orange-600 hover:text-orange-700">Manage all orders →</a>
              </div>
              <div className="flex sm:grid sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 overflow-x-auto pb-1 sm:pb-0 snap-x">
                {orderWorkflowCards.map(card => (
                  <div key={card.key} className="min-w-[148px] sm:min-w-0 snap-start">
                    <StatCard {...card} compact />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Store Operations Workflow (Catalog, Out of Stock, Reviews, Messages) */}
          {operationsWorkflowCards.length > 0 && (
            <section className="space-y-3" aria-label="Store operations">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-gray-900">Store Operations</h2>
                  <p className="text-xs text-gray-400 mt-0.5">Catalog health, customer reviews, and inbox queues.</p>
                </div>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {operationsWorkflowCards.map(op => (
                  <StatCard
                    key={op.key}
                    {...op}
                    compact
                    icon={(
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" /><path d="M12 8v4l3 2" />
                      </svg>
                    )}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Business Insights */}
          {canAnalytics && insights && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-gray-900">Business Insights</h2>
                  <p className="text-xs text-gray-400 mt-0.5">A quick read on the last 7 days (Dhaka time)</p>
                </div>
                <a href="/admin/analytics" className="text-xs font-semibold text-orange-600 hover:text-orange-700">Detailed analytics →</a>
              </div>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
                <InsightCard label="Revenue · 7 days" value={`৳${Number(insights?.revenue_7d || 0).toLocaleString()}`} detail={periodChange(insights?.revenue_change)} accent="#f97316" bg="#fff7ed" />
                <InsightCard label="Orders · 7 days" value={Number(insights?.orders_7d || 0).toLocaleString()} detail={periodChange(insights?.orders_change)} accent="#3b82f6" bg="#eff6ff" />
                <InsightCard label="Average order value" value={`৳${Number(insights?.average_order_value || 0).toLocaleString()}`} detail="Verified orders · last 7 days" accent="#8b5cf6" bg="#f5f3ff" />
                <InsightCard label="Payment verification" value={`${Number(insights?.payment_verification_rate || 0)}%`} detail="Verified orders · last 7 days" accent="#059669" bg="#ecfdf5" />
              </div>
            </section>
          )}

          {/* Chart + Fulfillment breakdown */}
          {(canAnalytics || canOrders) && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">

              {canAnalytics && (
                <div className={`bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100 ${canOrders ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4 sm:mb-5">
                    <div>
                      <h2 className="font-semibold text-gray-900">Sales &amp; Revenue Trend</h2>
                      <p className="text-xs text-gray-400 mt-0.5">Last {range === '7d' ? '7' : range === '30d' ? '30' : '14'} days — BDT (৳)</p>
                    </div>
                    <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl" role="group" aria-label="Trend date range">
                      {['7d', '14d', '30d'].map(opt => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => changeRange(opt)}
                          aria-pressed={range === opt}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase transition-colors ${
                            range === opt
                              ? 'bg-white text-orange-600 shadow-xs'
                              : 'text-gray-500 hover:text-gray-800'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <ResponsiveContainer width="100%" height={220}>
                    <ComposedChart data={chartData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                      <YAxis
                        yAxisId="revenue"
                        width={46}
                        tick={{ fontSize: 10, fill: '#9ca3af' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={val => (val >= 1000 ? `৳${Math.round(val / 1000)}k` : `৳${val}`)}
                      />
                      <YAxis yAxisId="orders" orientation="right" width={28} allowDecimals={false} tick={{ fontSize: 10, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                      <Tooltip content={<CustomTooltip />} cursor={{ fill: '#fff7ed', radius: 6 }} />
                      <Bar yAxisId="revenue" dataKey="Revenue" radius={[6, 6, 0, 0]} maxBarSize={36}>
                        {chartData.map((_, i) => (
                          <Cell key={i} fill={i === chartData.length - 1 ? '#f97316' : '#fed7aa'} />
                        ))}
                      </Bar>
                      <Line yAxisId="orders" type="monotone" dataKey="Orders" stroke="#3b82f6" strokeWidth={2} dot={{ r: 2, fill: '#3b82f6' }} activeDot={{ r: 4 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                  <div className="flex justify-center gap-5 text-[11px] text-gray-500 mt-1">
                    <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-sm bg-orange-400" /> Revenue (BDT)</span>
                    <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-blue-500" /> Orders</span>
                  </div>
                </div>
              )}

              {canOrders && (
                <div className={`bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100 flex flex-col ${!canAnalytics ? 'lg:col-span-3' : ''}`}>
                  <div className="flex items-center justify-between mb-4 sm:mb-5">
                    <div>
                      <h2 className="font-semibold text-gray-900">Fulfillment Status</h2>
                      <p className="text-xs text-gray-400 mt-0.5">{totalOrders.toLocaleString()} total orders</p>
                    </div>
                  </div>
                  <div className="space-y-3.5 flex-1">
                    {fulfillmentData.map(f => (
                      <FulfillmentBar key={f.label} {...f} total={totalOrders} />
                    ))}
                  </div>
                  <a href="/admin/orders" className="mt-5 text-xs text-center text-orange-500 hover:text-orange-600 font-medium">
                    Manage Orders →
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Pending Payments + Recent Orders */}
          {canOrders && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6">

              {(pendingOrders || []).length > 0 && (
                <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 className="font-semibold text-gray-900 text-sm">Payment Verification</h2>
                      <p className="text-[11px] text-gray-400">Active mobile banking orders awaiting review</p>
                    </div>
                    <a href="/admin/orders?status=pending_verification" className="text-xs text-orange-500 hover:text-orange-600 font-medium shrink-0">View all</a>
                  </div>
                  <div className="space-y-2.5">
                    {(pendingOrders || []).map(order => (
                      <div key={order.id} className="flex items-center gap-3 p-3 rounded-xl bg-amber-50 border border-amber-100">
                        <div className="flex-1 min-w-0">
                          <a href={`/admin/orders/${order.id}`} className="text-sm font-semibold text-orange-600 hover:underline">{order.order_number}</a>
                          <p className="text-xs text-gray-600 truncate">{order.customer_name}</p>
                          <p className="text-[11px] text-gray-500 truncate font-mono mt-0.5">
                            {order.payment_method_label || order.payment_method}{order.payment_txn_id ? ` · ${order.payment_txn_id}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-bold text-gray-900">৳{Number(order.total).toLocaleString()}</p>
                          {canOrdersVerify && (
                            <button type="button" onClick={() => router.post(`/admin/orders/${order.id}/verify`)}
                              className="mt-1 text-[10px] bg-orange-500 hover:bg-orange-600 text-white px-2.5 py-0.5 rounded-md font-semibold transition-colors">
                              Verify
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Orders */}
              <div className={`bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden ${(pendingOrders || []).length > 0 ? 'xl:col-span-2' : 'xl:col-span-3'}`}>
                <div className="flex items-center justify-between p-4 sm:p-5 border-b border-gray-50">
                  <h2 className="font-semibold text-gray-900">Recent Orders</h2>
                  <a href="/admin/orders" className="text-xs sm:text-sm text-orange-500 hover:text-orange-600 font-medium">All orders →</a>
                </div>

                {/* Mobile card view (< 640px) */}
                <div className="sm:hidden divide-y divide-gray-100">
                  {(recentOrders || []).length === 0 ? (
                    <div className="px-4 py-8 text-center text-gray-400 text-sm">No recent orders.</div>
                  ) : (recentOrders || []).map(order => (
                    <a key={`mob-${order.id}`} href={`/admin/orders/${order.id}`} className="block px-4 py-3 hover:bg-gray-50 transition-colors">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-orange-600 text-sm">{order.order_number}</span>
                        <span className="font-bold text-gray-900 text-sm">৳{Number(order.total).toLocaleString()}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1 text-xs text-gray-500">
                        <span className="truncate">{order.customer_name}</span>
                        <span>{order.created_at_formatted}</span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-2">
                        <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full capitalize ${statusPillClasses(order.status)}`}>{order.status}</span>
                        <span className="text-[11px] text-gray-500">{order.payment_method_label || order.payment_method} ({order.payment_status})</span>
                      </div>
                    </a>
                  ))}
                </div>

                {/* Tablet & Desktop table view (>= 640px) */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-400 bg-gray-50/60">
                        {['Order', 'Customer', 'Total', 'Payment', 'Status', 'Date'].map(h => (
                          <th key={h} className="px-5 py-3 text-[11px] font-semibold uppercase tracking-wider">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {(recentOrders || []).length === 0 ? (
                        <tr><td colSpan="6" className="px-5 py-10 text-center text-gray-400 text-sm">No recent orders.</td></tr>
                      ) : (recentOrders || []).map(order => (
                        <tr key={order.id} className="hover:bg-gray-50/50 transition-colors">
                          <td className="px-5 py-3.5">
                            <a href={`/admin/orders/${order.id}`} className="font-semibold text-orange-500 hover:text-orange-600">{order.order_number}</a>
                          </td>
                          <td className="px-5 py-3.5 text-gray-700">{order.customer_name}</td>
                          <td className="px-5 py-3.5 font-semibold text-gray-900">৳{Number(order.total).toLocaleString()}</td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <span className="text-gray-500 text-xs">{order.payment_method_label || order.payment_method}</span>
                              <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full capitalize ${
                                order.payment_status === 'verified' ? 'bg-green-100 text-green-700' :
                                order.payment_status === 'pending'  ? 'bg-amber-100 text-amber-700' :
                                'bg-gray-100 text-gray-600'}`}>
                                {order.payment_status}
                              </span>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <span className={`px-2 py-0.5 text-[10px] font-medium rounded-full capitalize ${statusPillClasses(order.status)}`}>
                              {order.status}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-gray-400 text-xs">
                            {order.created_at_formatted || new Date(order.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

        </div>
      </AdminLayout>
    </>
  );
}
