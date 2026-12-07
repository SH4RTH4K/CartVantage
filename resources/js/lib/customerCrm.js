export const customerSegments = [
  { key: 'all', label: 'All Customers', note: 'Registered accounts and guest buyers' },
  { key: 'registered', label: 'Registered', note: 'Customers with a sign-in account' },
  { key: 'guest', label: 'Guest Buyers', note: 'Orders without a customer account' },
  { key: 'repeat', label: 'Repeat Buyers', note: 'At least 2 delivered orders' },
  { key: 'no_orders', label: 'No Orders Yet', note: 'Registered, with no placed orders' },
  { key: 'inactive', label: 'Inactive Accounts', note: 'Account activation is required' },
];

export const customerRiskOptions = [
  { key: '', label: 'All risk levels' },
  { key: 'open_orders', label: 'Open orders' },
  { key: 'high_cancel', label: 'High cancel (2+ cancelled)' },
  { key: 'blocked', label: 'Blocked phone' },
];

export const customerAccountStatusOptions = [
  { key: '', label: 'All account states' },
  { key: 'active', label: 'Active accounts' },
  { key: 'pending_approval', label: 'Pending approval (verified)' },
  { key: 'unverified', label: 'Unverified email' },
  { key: 'inactive', label: 'All inactive' },
  { key: 'verified', label: 'Email verified' },
];

export const customerJoinedOptions = [
  { key: '', label: 'Any signup date' },
  { key: 'today', label: 'Joined today' },
  { key: '7d', label: 'Joined last 7 days' },
  { key: '30d', label: 'Joined last 30 days' },
  { key: 'older_30d', label: 'Joined 30+ days ago' },
  { key: 'older_90d', label: 'Joined 90+ days ago' },
];

export const customerPhoneStatusOptions = [
  { key: '', label: 'All phone states' },
  { key: 'callable', label: 'Callable phone' },
  { key: 'missing_phone', label: 'Missing phone' },
];

export const customerInactiveReasonOptions = [
  { key: '', label: 'All inactive types' },
  { key: 'pending_approval', label: 'Pending approval (0 orders)' },
  { key: 'unverified', label: 'Unverified email' },
  { key: 'deactivated_buyers', label: 'Deactivated buyers (with orders)' },
];

export const customerGuestStageOptions = [
  { key: '', label: 'All guest types' },
  { key: 'repeat', label: 'Repeat buyers (2+ delivered)' },
  { key: 'first_time', label: 'One-time guests (1 order)' },
  { key: 'multi_order', label: 'Multi-order guests (2+ orders)' },
  { key: 'missing_phone', label: 'Missing / invalid phone' },
];

export const customerBuyerTypeOptions = [
  { key: '', label: 'All buyer types' },
  { key: 'registered', label: 'Registered accounts' },
  { key: 'guest', label: 'Guest buyers' },
];

export const customerRepeatTierOptions = [
  { key: '', label: 'All loyalty tiers' },
  { key: 'vip_5plus', label: 'VIP (5+ delivered)' },
  { key: 'loyal_3plus', label: 'Loyal (3+ delivered)' },
];

export const customerMinSpentOptions = [
  { key: '', label: 'Any spend' },
  { key: '1000', label: '৳1,000+ delivered' },
  { key: '5000', label: '৳5,000+ delivered' },
  { key: '10000', label: '৳10,000+ delivered' },
  { key: '25000', label: '৳25,000+ delivered' },
];

export function customerReorderHref(orderId) {
  return orderId ? `/admin/orders/create?from_order=${encodeURIComponent(orderId)}` : '/admin/orders/create';
}

export function hasHighCancelRisk(customer) {
  return Number(customer?.cancelled_count || 0) >= 2;
}

export function customerNewOrderHref(customerOrPhone) {
  if (customerOrPhone && typeof customerOrPhone === 'object') {
    if (customerOrPhone.account_id) {
      return `/admin/orders/create?customer_id=${encodeURIComponent(customerOrPhone.account_id)}`;
    }
    if (customerOrPhone.customer_phone) {
      return `/admin/orders/create?customer_phone=${encodeURIComponent(customerOrPhone.customer_phone)}`;
    }
    return '/admin/orders/create';
  }
  return customerOrPhone
    ? `/admin/orders/create?customer_phone=${encodeURIComponent(customerOrPhone)}`
    : '/admin/orders/create';
}

export function safeCustomerReturn(url) {
  return typeof url === 'string' && /^\/admin\/customers(?:\/profiles\/(?:account|phone|order)-[0-9]+)?(?:\?[^#\u0000-\u001f\u007f]*)?$/.test(url) ? url : '/admin/customers';
}

export function activeCustomerSegment(url) {
  const parsed = new URL(url, 'http://localhost');
  if (!/^\/admin\/customers(?:\/|$)/.test(parsed.pathname)) return null;
  if (parsed.pathname !== '/admin/customers') {
    const returnTo = safeCustomerReturn(parsed.searchParams.get('return_to'));
    const list = new URL(returnTo, 'http://localhost');
    return customerSegments.find(segment => segment.key === list.searchParams.get('segment'))?.key || 'all';
  }
  return customerSegments.find(segment => segment.key === parsed.searchParams.get('segment'))?.key || 'all';
}

export function customerProfileHref(customer, listUrl) {
  return `${customer.profile_url}?return_to=${encodeURIComponent(safeCustomerReturn(listUrl))}`;
}
