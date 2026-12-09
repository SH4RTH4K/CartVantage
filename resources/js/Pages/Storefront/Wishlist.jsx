import StorefrontLayout from '@/Layouts/StorefrontLayout';
import { Head, Link, usePage } from '@inertiajs/react';
import { useState, useEffect } from 'react';
import ProductCard from '@/Components/Storefront/ProductCard';
import { subscribeWishlist, clearWishlistItems, resolveLiveWishlistItems, writeStoredWishlist, readStoredWishlist } from '@/lib/wishlist';

export default function Wishlist({ serverWishlist = null }) {
  const { auth } = usePage().props;
  const [wishlist, setWishlist] = useState(() => readStoredWishlist());
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeWishlist((items) => {
      setWishlist(Array.isArray(items) ? items : []);
    });

    const localItems = readStoredWishlist();
    const mergedMap = new Map();
    if (Array.isArray(serverWishlist)) {
      serverWishlist.forEach((item) => item?.id && mergedMap.set(Number(item.id), item));
    }
    localItems.forEach((item) => {
      if (item?.id && !mergedMap.has(Number(item.id))) mergedMap.set(Number(item.id), item);
    });
    const combined = Array.from(mergedMap.values());
    if (combined.length > 0) {
      if (Array.isArray(serverWishlist) && serverWishlist.length > 0) {
        writeStoredWishlist(combined);
      }
      resolveLiveWishlistItems(combined).then((fresh) => {
        if (Array.isArray(fresh)) setWishlist(fresh);
      });
    }

    return unsubscribe;
  }, []);

  const clearWishlist = () => {
    clearWishlistItems(Boolean(auth?.user));
    setWishlist([]);
    setConfirmClear(false);
  };

  return (
    <StorefrontLayout>
      <Head title="My Wishlist" />
      <div className="max-w-7xl mx-auto px-4 py-8 md:py-12">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-8">
          <h1 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">My Wishlist</h1>
          {wishlist.length > 0 && (
            confirmClear ? (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-gray-500">Clear all items?</span>
                <button
                  type="button"
                  onClick={clearWishlist}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-200"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button 
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-sm font-semibold text-red-500 hover:text-red-700 hover:underline"
              >
                Clear Wishlist
              </button>
            )
          )}
        </div>
        
        {wishlist.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 md:gap-5">
            {wishlist.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="text-center py-16 bg-white rounded-2xl shadow-sm border border-gray-100">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-orange-50 text-[#f2541c]">
              <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
              </svg>
            </div>
            <h2 className="text-xl font-bold text-gray-900 mb-2">Your wishlist is empty</h2>
            <p className="text-gray-500 mb-6 max-w-md mx-auto">Looks like you haven't added any products to your wishlist yet. Explore our store to find your favorites!</p>
            <Link href="/shop" className="inline-block bg-[#f2541c] text-white font-bold py-3 px-8 rounded-xl shadow hover:bg-[#d94412] transition-colors">
              Continue Shopping
            </Link>
          </div>
        )}
      </div>
    </StorefrontLayout>
  );
}
