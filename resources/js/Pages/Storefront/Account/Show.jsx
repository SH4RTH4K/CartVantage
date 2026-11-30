import { useState } from 'react';
import SourcingNotice from '@/Components/Storefront/SourcingNotice';
import StorefrontLayout from '@/Layouts/StorefrontLayout';
import { Head, Link, useForm, usePage } from '@inertiajs/react';
import { imageUrl } from '@/lib/utils';

export default function AccountShow({ order }) {
  const { flash, errors: pageErrors } = usePage().props;
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { data, setData, post, processing, errors, reset } = useForm({ reason: '' });

  if (!order) return null;

  const submitCancel = (e) => {
    e.preventDefault();
    post(`/account/orders/${order.order_number}/cancel`, {
      preserveScroll: true,
      onSuccess: () => {
        setConfirmCancel(false);
        reset();
      },
    });
  };

  return (
    <StorefrontLayout>
      <Head title={`Order #${order.order_number}`} />
      <div className="max-w-4xl mx-auto px-4 py-8 md:py-12">
        <Link href="/account?tab=orders" className="inline-flex items-center gap-2 text-sm font-semibold text-gray-500 hover:text-gray-900 mb-6">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18"/></svg>
          Back to Orders
        </Link>

        {flash?.status && (
          <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-green-700">
            {flash.status}
          </div>
        )}
        {(errors.order || pageErrors?.order) && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {errors.order || pageErrors.order}
          </div>
        )}
        
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="bg-gray-50 p-6 border-b border-gray-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Order #{order.order_number}</h1>
              <p className="text-sm text-gray-500 mt-1">Placed on {new Date(order.created_at).toLocaleString()}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {order.can_cancel && (
                <button
                  type="button"
                  onClick={() => setConfirmCancel((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700 hover:bg-red-100 transition-colors"
                >
                  Cancel Order
                </button>
              )}
              <a
                href={`/order/${order.order_number}/invoice`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-gray-700 hover:bg-gray-50 transition-colors shadow-sm"
              >
                <svg className="w-4 h-4 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
                </svg>
                প্রিন্ট / ডাউনলোড ইনভয়েস
              </a>
              <span className={`px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider
                ${order.status === 'delivered' ? 'bg-green-100 text-green-700' : 
                  order.status === 'cancelled' ? 'bg-red-100 text-red-700' : 
                  'bg-yellow-100 text-yellow-700'}
              `}>
                {order.awaiting_sourcing ? 'Awaiting sourcing' : order.status}
              </span>
            </div>
          </div>

          {confirmCancel && order.can_cancel && (
            <form onSubmit={submitCancel} className="p-6 bg-red-50/70 border-b border-red-100 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-red-900">Cancel Order #{order.order_number}?</h2>
                <p className="text-xs text-red-700 mt-0.5">
                  This action cancels your pending order before dispatch and restores reserved stock.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  maxLength={250}
                  value={data.reason}
                  onChange={(e) => setData('reason', e.target.value)}
                  placeholder="Optional reason for cancellation"
                  className="flex-1 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-sm text-gray-900 focus:border-red-400 focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={processing}
                    onClick={() => setConfirmCancel(false)}
                    className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                  >
                    Keep Order
                  </button>
                  <button
                    type="submit"
                    disabled={processing}
                    className="px-4 py-2 rounded-xl bg-red-600 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    {processing ? 'Cancelling...' : 'Confirm Cancellation'}
                  </button>
                </div>
              </div>
              {errors.reason && <p className="text-xs font-semibold text-red-600">{errors.reason}</p>}
            </form>
          )}

          {order.awaiting_sourcing && <div className="p-6"><SourcingNotice awaiting /></div>}

          <div className="p-6 md:p-8 grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wide">Shipping Information</h3>
              <div className="text-sm text-gray-600 space-y-1">
                <p className="font-bold text-gray-800">{order.customer_name}</p>
                <p>{order.customer_phone}</p>
                {order.customer_email && <p>{order.customer_email}</p>}
                <p>{order.shipping_address}</p>
                {order.city && <p>{order.city} {order.shipping_zone ? `(${order.shipping_zone.replace('_', ' ')})` : ''}</p>}
                {order.delivery_note && (
                  <div className="mt-3 p-3 bg-amber-50 rounded-xl border border-amber-100 text-amber-950">
                    <p className="font-bold text-xs text-amber-800 mb-1 flex items-center gap-1">
                      <span>📝</span> Delivery Note (ডেলিভারি নোট):
                    </p>
                    <p className="text-xs font-medium whitespace-pre-wrap">{order.delivery_note}</p>
                  </div>
                )}
              </div>
            </div>
            <div>
               <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wide">Payment Summary</h3>
               <div className="text-sm text-gray-600 space-y-2">
                 <div className="flex justify-between">
                   <span>Payment Method</span>
                   <span className="font-semibold text-gray-900 uppercase text-xs bg-gray-100 px-2 py-0.5 rounded">
                     {order.payment_method_label || order.payment_method}
                   </span>
                 </div>
                 {order.payment_txn_id && (
                   <div className="flex justify-between">
                     <span>TrxID</span>
                     <span className="font-mono font-bold text-gray-900 text-xs">{order.payment_txn_id}</span>
                   </div>
                 )}
                 <div className="flex justify-between">
                   <span>Subtotal</span>
                   <span>৳{Number(order.subtotal || 0).toLocaleString()}</span>
                 </div>
                 <div className="flex justify-between">
                   <span>Shipping Charge</span>
                   <span>
                     {Number(order.shipping_charge || 0) === 0 ? (
                       <span className="text-green-600 font-semibold">Free</span>
                     ) : (
                       `৳${Number(order.shipping_charge).toLocaleString()}`
                     )}
                   </span>
                 </div>
                 {Number(order.discount_amount || 0) > 0 && (
                   <div className="flex justify-between text-green-600 font-medium">
                     <span>Discount {order.coupon_code ? `(${order.coupon_code})` : ''}</span>
                     <span>-৳{Number(order.discount_amount).toLocaleString()}</span>
                   </div>
                 )}
                 {Number(order.tax || 0) > 0 && (
                   <div className="flex justify-between text-gray-600">
                     <span>Tax</span>
                     <span>৳{Number(order.tax).toLocaleString()}</span>
                   </div>
                 )}
                 <hr className="border-gray-100 my-2" />
                 <div className="flex justify-between text-base font-bold text-gray-900">
                   <span>Total Amount</span>
                   <span className="text-[#f15a24]">৳{Number(order.total).toLocaleString()}</span>
                 </div>
               </div>
            </div>
          </div>

          <div className="border-t border-gray-100 p-6 md:p-8">
            <h3 className="text-base font-bold text-gray-900 mb-6">Items in this order</h3>
            <div className="space-y-4">
              {order.items?.map(item => {
                const thumb = item.image_url || (item.image ? imageUrl(item.image, item.product_name) : (item.product?.images?.[0]?.path ? imageUrl(item.product.images[0].path, item.product_name) : null));
                return (
                  <div key={item.id} className="flex items-center gap-4 p-4 rounded-xl border border-gray-100">
                    <div className="w-16 h-16 rounded-xl bg-gray-50 flex items-center justify-center shrink-0 border border-gray-100 overflow-hidden">
                       {thumb ? (
                          <img src={thumb} className="w-full h-full object-cover" alt={item.product_name} />
                       ) : (
                          <span className="text-2xl">📦</span>
                       )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <Link href={`/product/${item.product?.url_key || item.product?.slug || ''}`} className="text-sm font-bold text-gray-800 hover:text-[#f15a24] truncate block">
                        {item.product_name}
                      </Link>
                      {item.variant && <p className="text-xs text-gray-500 mt-0.5">{item.variant}</p>}
                      <p className="text-xs text-gray-500 mt-1">Qty: {item.quantity} × ৳{Number(item.unit_price).toLocaleString()}</p>
                      {Number(item.unit_discount) > 0 && <p className="text-xs text-green-600 mt-1">Discount per unit: ৳{Number(item.unit_discount).toLocaleString()}</p>}
                    </div>
                    <div className="font-bold text-sm text-gray-900 text-right">
                      ৳{Number(Number(item.unit_discount) > 0 ? Math.max(0, Number(item.unit_price) - Number(item.unit_discount)) * item.quantity : (item.line_total || item.quantity * item.unit_price)).toLocaleString()}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </StorefrontLayout>
  );
}
