import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import {
  CrmFlashBanner,
  CrmPagination,
  CustomerAccountBadge,
  CustomerAccountDialog,
  CustomerBlockPhoneAction,
  CustomerNotes,
  CustomerRiskBadges,
  crmMoney,
} from '@/Components/Admin/CustomerCrm';
import { customerNewOrderHref, customerReorderHref } from '@/lib/customerCrm';

function OrderRowActions({ orderId, viewHref, canViewOrders, canAddOrder }) {
  if (!canViewOrders && !canAddOrder) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {canViewOrders && (
        <a href={viewHref} className="text-xs font-semibold text-orange-600">View order</a>
      )}
      {canAddOrder && (
        <a href={customerReorderHref(orderId)} className="text-xs font-semibold text-slate-700 hover:text-orange-600">Reorder</a>
      )}
    </div>
  );
}

const ORDER_STATUS_OPTIONS = [
  ['pending_verification', 'Pending verification'],
  ['pending', 'Pending'],
  ['awaiting_sourcing', 'Awaiting sourcing'],
  ['confirmed', 'Confirmed'],
  ['processing', 'Processing'],
  ['shipped', 'Shipped'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
];

const ORDER_STATUS_TONES = {
  cancelled: 'bg-red-50 text-red-700',
  delivered: 'bg-green-50 text-green-700',
  pending_verification: 'bg-amber-50 text-amber-800',
  awaiting_sourcing: 'bg-purple-50 text-purple-700',
};

function orderStatusLabel(status) {
  return ORDER_STATUS_OPTIONS.find(([value]) => value === status)?.[1]
    || (status ? `${status[0].toUpperCase()}${status.slice(1).replaceAll('_', ' ')}` : '');
}

export default function CustomerShow({
  orders,
  customer,
  notes = { data: [] },
  orderStatus = 'all',
  abandonedCount = 0,
  returnTo = '/admin/customers',
  approvalRequired = false,
  canViewOrders = false,
  canAddNote: canAddNoteProp,
  canEdit: canEditProp,
  canAddOrder: canAddOrderProp,
  canBlockPhone: canBlockPhoneProp,
  canUnblockPhone: canUnblockPhoneProp,
  canViewAbandonedCarts: canViewAbandonedCartsProp,
}) {
  const page = usePage();
  const { auth = {}, flash = {} } = page.props || {};
  const pageUrl = page.url || customer.profile_url;
  const user = auth?.user;
  const isAdmin = Boolean(user?.is_super_admin || user?.role === 'admin');
  const hasPerm = perm => Boolean(isAdmin || (user?.permissions || []).includes(perm));
  const canAddNote = canAddNoteProp ?? (user ? hasPerm('customers.add') : true);
  const canEdit = canEditProp ?? (user ? hasPerm('customers.edit') : true);
  const canAddOrder = canAddOrderProp ?? (user ? hasPerm('orders.add') : true);
  const canBlockPhone = canBlockPhoneProp ?? (user ? hasPerm('blocked_phones.add') : true);
  const canUnblockPhone = canUnblockPhoneProp ?? (user ? hasPerm('blocked_phones.delete') : true);
  const canViewAbandonedCarts = canViewAbandonedCartsProp ?? (user ? hasPerm('abandoned_carts.view') : false);

  const [accountDialog, setAccountDialog] = useState(false);
  const stats = [
    ['Orders placed', customer.orders_count],
    ['Delivered', customer.delivered_count],
    ['Open orders', customer.open_count],
    ['Cancelled', customer.cancelled_count],
  ];

  const orderHref = orderId => `/admin/orders/${orderId}?return_to=${encodeURIComponent(pageUrl)}`;

  return (
    <>
      <Head title={`Customer: ${customer.customer_name}`} />
      <AdminLayout title="Customer profile">
        <div className="max-w-7xl space-y-5">
          <a href={returnTo} className="text-sm text-gray-500 hover:text-orange-600 inline-block">← Customer CRM</a>
          <CrmFlashBanner flash={flash} />
          <header className="rounded-2xl border border-gray-100 bg-white p-5 sm:p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex gap-4">
                <div className="h-14 w-14 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center text-2xl font-bold shrink-0">
                  {(customer.customer_name || '?')[0].toUpperCase()}
                </div>
                <div>
                  <h1 className="text-xl font-bold text-slate-900">{customer.customer_name}</h1>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <CustomerAccountBadge customer={customer} approvalRequired={approvalRequired} />
                    <CustomerRiskBadges customer={customer} />
                  </div>
                  <p className="text-xs text-gray-400 mt-2">
                    {customer.first_order_at_formatted
                      ? `Customer since ${customer.first_order_at_formatted}`
                      : customer.registered_at_formatted
                        ? `Registered ${customer.registered_at_formatted}`
                        : 'Guest customer'}
                    {customer.registered_at_formatted && customer.first_order_at_formatted ? ` · Registered ${customer.registered_at_formatted}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {canAddOrder && customer.latest_reorder_id && (
                  <a
                    href={customerReorderHref(customer.latest_reorder_id)}
                    className="rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 px-4 py-2.5 text-xs font-semibold text-orange-700"
                  >
                    + Repeat Last Order
                  </a>
                )}
                {canAddOrder && (customer.account_id || customer.customer_phone) && (
                  <a
                    href={customerNewOrderHref(customer)}
                    className="rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-white"
                  >
                    + New Order
                  </a>
                )}
                <CustomerBlockPhoneAction
                  customer={customer}
                  canBlockPhone={canBlockPhone}
                  canUnblockPhone={canUnblockPhone}
                  className={customer.is_blocked
                    ? 'rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-4 py-2.5 text-xs font-semibold text-emerald-700'
                    : 'rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 px-4 py-2.5 text-xs font-semibold text-red-700'}
                />
                {canEdit && customer.account_id && (
                  <>
                    <a
                      href={`/admin/customers/${customer.account_id}/edit?return_to=${encodeURIComponent(customer.profile_url + '?return_to=' + encodeURIComponent(returnTo))}`}
                      className="rounded-xl border border-gray-200 px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                    >
                      Edit account
                    </a>
                    <button
                      type="button"
                      onClick={() => setAccountDialog(true)}
                      className="rounded-xl bg-orange-500 hover:bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white"
                    >
                      {customer.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
              {stats.map(([label, count]) => (
                <div key={label} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-gray-500">{label}</p>
                  <p className="mt-1 text-xl font-bold text-slate-800">{count}</p>
                </div>
              ))}
            </div>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <aside className="space-y-5">
              <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                <h2 className="font-semibold text-gray-900">Contact & delivery</h2>
                <dl className="space-y-4 text-sm mt-4">
                  {[
                    ...(customer.username ? [['Username', `@${customer.username}`]] : []),
                    ['Phone', customer.customer_phone],
                    ['Email', customer.customer_email],
                    ...(customer.account_id ? [['Email verification', customer.email_verified ? (customer.email_verified_at_formatted ? `Verified (${customer.email_verified_at_formatted})` : 'Verified') : 'Unverified email']] : []),
                    ['Address', customer.address],
                    ['City', customer.city],
                    ['Postal code', customer.postal_code],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-[11px] text-gray-400 mb-1">{label}</dt>
                      <dd className="text-gray-700 break-words">
                        {value ? (
                          label === 'Phone' ? (
                            <a href={`tel:${value}`} className="hover:text-orange-600">{value}</a>
                          ) : label === 'Email' ? (
                            <a href={`mailto:${value}`} className="hover:text-orange-600">{value}</a>
                          ) : value
                        ) : 'Not provided'}
                      </dd>
                    </div>
                  ))}
                </dl>
                {!customer.account_id && customer.phone_key === '' && (
                  <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Order-scoped guest profile: phone number is missing or invalid, so orders cannot be grouped by phone.
                  </p>
                )}
              </section>
              <section className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                <h2 className="font-semibold text-gray-900">Purchase summary</h2>
                <p className="text-xs text-gray-400 mt-4">Delivered order value</p>
                <p className="text-2xl font-bold text-slate-900 mt-1">{crmMoney(customer.total_spent)}</p>
                {Number(customer.delivered_count || 0) > 0 && customer.avg_order_value != null && (
                  <p className="text-xs font-semibold text-slate-700 mt-2">Avg order value: {crmMoney(customer.avg_order_value)}</p>
                )}
                {customer.delivery_rate != null && (
                  <p className="text-xs text-gray-500 mt-1">Delivery completion rate: {customer.delivery_rate}%</p>
                )}
                <p className="text-xs text-gray-400 mt-3">Open order value: {crmMoney(customer.open_value)}</p>
                <p className="text-[11px] text-gray-400 mt-3">Delivered value excludes open and cancelled orders.</p>
                {customer.last_order_at_formatted && (
                  <p className="text-xs text-gray-500 mt-3">Last order: {customer.last_order_at_formatted}</p>
                )}
                {canViewAbandonedCarts && abandonedCount > 0 && (customer.phone_key || customer.customer_phone) && (
                  <p className="text-xs mt-3">
                    <a
                      href={`/admin/abandoned-checkouts?q=${encodeURIComponent(customer.phone_key || customer.customer_phone)}`}
                      className="font-semibold text-amber-700 hover:underline"
                    >
                      {abandonedCount} open abandoned checkout{abandonedCount === 1 ? '' : 's'} →
                    </a>
                  </p>
                )}
              </section>
            </aside>

            <div className="lg:col-span-2 space-y-5">
              <section className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-gray-100">
                  <h2 className="font-semibold text-gray-900">Order history</h2>
                  <select
                    aria-label="Customer order status"
                    value={orderStatus}
                    onChange={event => router.get(customer.profile_url, { order_status: event.target.value, return_to: returnTo }, { preserveState: true, preserveScroll: true })}
                    className="rounded-xl border border-gray-200 px-3 py-2 text-xs"
                  >
                    <option value="all">All order statuses</option>
                    {ORDER_STATUS_OPTIONS.map(([status, label]) => (
                      <option key={status} value={status}>{label}</option>
                    ))}
                  </select>
                </div>

                {!orders.data?.length ? (
                  <div className="py-10 px-4 text-center space-y-3">
                    <p className="text-sm text-gray-400">
                      {customer.orders_count ? 'No orders match this status.' : 'This customer has not placed an order yet.'}
                    </p>
                    {!customer.orders_count && canAddOrder && (customer.account_id || customer.customer_phone) && (
                      <div>
                        <a
                          href={customerNewOrderHref(customer)}
                          className="inline-flex rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white"
                        >
                          Create first order
                        </a>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="sm:hidden divide-y divide-gray-100">
                      {orders.data.map(order => (
                        <article key={order.id} className="p-4 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="font-semibold text-sm text-gray-800">{order.order_number}</p>
                              <p className="text-[10px] text-gray-400 mt-0.5 uppercase">{order.payment_method} · {order.payment_status}</p>
                            </div>
                            <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${ORDER_STATUS_TONES[order.status] || 'bg-blue-50 text-blue-700'}`}>
                              {orderStatusLabel(order.status)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-gray-500">
                            <span>{order.created_at_formatted}</span>
                            <span className="font-semibold text-gray-800">{crmMoney(order.total)}</span>
                          </div>
                          <OrderRowActions
                            orderId={order.id}
                            viewHref={orderHref(order.id)}
                            canViewOrders={canViewOrders}
                            canAddOrder={canAddOrder}
                          />
                        </article>
                      ))}
                    </div>

                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-sm min-w-[520px]">
                        <thead className="bg-gray-50 text-[10px] uppercase text-gray-400">
                          <tr>
                            {['Order', 'Placed (Dhaka)', 'Value', 'Status', ''].map(label => (
                              <th key={label} className="px-4 py-3 text-left font-semibold">{label}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {orders.data.map(order => (
                            <tr key={order.id}>
                              <td className="px-4 py-4">
                                <p className="font-semibold text-gray-800">{order.order_number}</p>
                                <p className="text-[10px] text-gray-400 mt-1 uppercase">{order.payment_method} · {order.payment_status}</p>
                              </td>
                              <td className="px-4 py-4 text-xs text-gray-500">{order.created_at_formatted}</td>
                              <td className="px-4 py-4 font-semibold text-gray-800">{crmMoney(order.total)}</td>
                              <td className="px-4 py-4">
                                <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${ORDER_STATUS_TONES[order.status] || 'bg-blue-50 text-blue-700'}`}>
                                  {orderStatusLabel(order.status)}
                                </span>
                              </td>
                              <td className="px-4 py-4">
                                <OrderRowActions
                                  orderId={order.id}
                                  viewHref={orderHref(order.id)}
                                  canViewOrders={canViewOrders}
                                  canAddOrder={canAddOrder}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                <CrmPagination pagination={orders} label="Customer orders pagination" />
              </section>

              <CustomerNotes
                customer={customer}
                notes={notes}
                returnTo={returnTo}
                orderStatus={orderStatus}
                canAddNote={canAddNote}
              />
            </div>
          </div>
          {accountDialog && <CustomerAccountDialog customer={customer} onClose={() => setAccountDialog(false)} />}
        </div>
      </AdminLayout>
    </>
  );
}
