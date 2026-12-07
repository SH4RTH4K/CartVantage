import { orderQuantityLimit } from './productAvailability.js';

export const DEFAULT_PAYMENT_METHODS = {
  cod: 'Cash on Delivery',
  cash: 'Cash (Counter)',
  card: 'Card (POS / Bank Card)',
  bank: 'Bank Transfer',
  bkash: 'bKash',
  nagad: 'Nagad',
  rocket: 'Rocket',
  other: 'Other',
};

export const PAYMENT_FIELD_CONFIG = {
  cod: {
    shortLabel: 'COD',
    defaultPaymentStatus: 'pending',
    showReference: false,
    showCashCalculator: false,
  },
  cash: {
    shortLabel: 'Cash',
    defaultPaymentStatus: 'verified',
    showReference: false,
    showCashCalculator: true,
  },
  card: {
    shortLabel: 'Card',
    defaultPaymentStatus: 'verified',
    showReference: true,
    showCashCalculator: false,
    txnLabel: 'Approval / Auth Code',
    txnPlaceholder: 'e.g. AUTH-4821 / Slip #',
    senderLabel: 'Card Last 4 / Terminal (Optional)',
    senderPlaceholder: 'e.g. Visa *4242 / City POS',
  },
  bank: {
    shortLabel: 'Bank',
    defaultPaymentStatus: 'pending',
    showReference: true,
    showCashCalculator: false,
    txnLabel: 'Bank Ref / Transfer ID',
    txnPlaceholder: 'e.g. FT261130001',
    senderLabel: 'Bank Name / Account (Optional)',
    senderPlaceholder: 'e.g. BRAC Bank *7890',
  },
  bkash: {
    shortLabel: 'bKash',
    defaultPaymentStatus: 'pending',
    showReference: true,
    showCashCalculator: false,
    txnLabel: 'Transaction ID (TrxID)',
    txnPlaceholder: 'e.g. BJH8K2L9M1',
    senderLabel: 'Sender Number (Optional)',
    senderPlaceholder: '01XXXXXXXXX',
  },
  nagad: {
    shortLabel: 'Nagad',
    defaultPaymentStatus: 'pending',
    showReference: true,
    showCashCalculator: false,
    txnLabel: 'Transaction ID (TrxID)',
    txnPlaceholder: 'e.g. NGD9P4Q2R8',
    senderLabel: 'Sender Number (Optional)',
    senderPlaceholder: '01XXXXXXXXX',
  },
  rocket: {
    shortLabel: 'Rocket',
    defaultPaymentStatus: 'pending',
    showReference: true,
    showCashCalculator: false,
    txnLabel: 'Transaction ID (TrxID)',
    txnPlaceholder: 'e.g. RKT5M1N7W3',
    senderLabel: 'Sender Number (Optional)',
    senderPlaceholder: '01XXXXXXXXX',
  },
  other: {
    shortLabel: 'Other',
    defaultPaymentStatus: 'pending',
    showReference: true,
    showCashCalculator: false,
    txnLabel: 'Payment Reference / Receipt #',
    txnPlaceholder: 'e.g. Voucher / Cheque #',
    senderLabel: 'Method / Channel Name',
    senderPlaceholder: 'e.g. Cheque / Corporate Credit',
  },
};

export function lineStockLimit(product, variantLabel) {
  if (product?.allow_backorder) {
    return 9999;
  }
  if (variantLabel && Array.isArray(product?.variants) && product?.tracks_variant_stock) {
    const match = product.variants.find(v => v.label === variantLabel);
    if (match) {
      return Math.min(orderQuantityLimit(product), Math.max(0, Number(match.stock || 0)));
    }
  }
  return orderQuantityLimit(product);
}

export function addProductToCart(cartItems, product) {
  const variants = Array.isArray(product.variants) ? product.variants : [];
  const defaultVariant = variants.length > 0
    ? (variants.find(v => lineStockLimit(product, v.label) > 0) || variants[0])
    : null;
  const variantLabel = defaultVariant ? defaultVariant.label : null;
  const maxQty = lineStockLimit(product, variantLabel);

  if (maxQty < 1) {
    return {
      items: cartItems,
      error: `"${product.name}"${variantLabel ? ` (${variantLabel})` : ''} is out of stock.`,
    };
  }

  const lineKey = `${product.id}::${variantLabel || ''}`;
  const priceBase = Math.max(0, parseFloat(product.price) || 0);
  const initialPrice = Math.max(0, priceBase + (defaultVariant ? parseFloat(defaultVariant.price_delta || 0) : 0));
  const existing = cartItems.find(i => i.lineKey === lineKey);

  if (existing) {
    if (existing.qty + 1 > maxQty) {
      return {
        items: cartItems,
        error: `Cannot add more than available stock (${maxQty}).`,
      };
    }
    return {
      items: cartItems.map(i => i.lineKey === lineKey ? { ...i, qty: i.qty + 1 } : i),
      error: '',
    };
  }

  return {
    items: [
      ...cartItems,
      {
        ...product,
        lineKey,
        variant: variantLabel,
        qty: 1,
        price_base: priceBase,
        price: initialPrice,
      },
    ],
    error: '',
  };
}

export function changeCartItemVariant(cartItems, lineKey, nextVariantLabel) {
  const current = cartItems.find(i => i.lineKey === lineKey);
  if (!current) {
    return { items: cartItems, error: '' };
  }

  const normalizedVariant = nextVariantLabel || null;
  const nextKey = `${current.id}::${normalizedVariant || ''}`;
  if (nextKey === lineKey) {
    return { items: cartItems, error: '' };
  }

  const maxQty = lineStockLimit(current, normalizedVariant);
  const targetExisting = cartItems.find(i => i.lineKey === nextKey);
  const combinedQty = current.qty + (targetExisting ? targetExisting.qty : 0);

  if (maxQty < 1 || combinedQty > maxQty) {
    return {
      items: cartItems,
      error: maxQty < 1
        ? `"${current.name}" (${normalizedVariant}) is out of stock.`
        : `Cannot exceed available stock (${maxQty}) for ${normalizedVariant}.`,
    };
  }

  const basePrice = parseFloat(current.price_base ?? current.price) || 0;
  const matched = (current.variants || []).find(v => v.label === normalizedVariant);
  const nextPrice = Math.max(0, basePrice + (matched ? parseFloat(matched.price_delta || 0) : 0));

  if (targetExisting) {
    return {
      items: cartItems
        .filter(i => i.lineKey !== lineKey)
        .map(i => i.lineKey === nextKey ? { ...i, qty: combinedQty } : i),
      error: '',
    };
  }

  return {
    items: cartItems.map(i => i.lineKey === lineKey
      ? {
        ...i,
        lineKey: nextKey,
        variant: normalizedVariant,
        price_base: basePrice,
        price: nextPrice,
      }
      : i),
    error: '',
  };
}

export function updateCartItemQty(cartItems, lineKey, newQty) {
  const numericQty = Number(newQty);
  if (!Number.isFinite(numericQty) || numericQty < 1) {
    return { items: cartItems, error: '' };
  }

  const current = cartItems.find(i => i.lineKey === lineKey);
  if (!current) {
    return { items: cartItems, error: '' };
  }

  const limit = lineStockLimit(current, current.variant);
  if (numericQty > limit) {
    return {
      items: cartItems,
      error: `Cannot exceed available stock (${limit}).`,
    };
  }

  return {
    items: cartItems.map(i => i.lineKey === lineKey ? { ...i, qty: numericQty } : i),
    error: '',
  };
}

export function calculateCashChange(total, cashReceived) {
  const numericTotal = Math.max(0, Number(total) || 0);
  const raw = String(cashReceived ?? '').trim();
  if (raw === '') {
    return { hasInput: false, received: 0, changeDue: 0, shortfall: 0 };
  }
  const received = Math.max(0, parseFloat(raw) || 0);
  const diff = Math.round((received - numericTotal) * 100) / 100;
  return {
    hasInput: true,
    received,
    changeDue: diff >= 0 ? diff : 0,
    shortfall: diff < 0 ? Math.abs(diff) : 0,
  };
}
