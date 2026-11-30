<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AbandonedCheckout;
use App\Models\ContactMessage;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductReview;
use App\Models\User;
use App\Services\CustomerCrmService;
use App\Support\BdPhoneValidator;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Inertia\Inertia;
use Inertia\Response;

class DashboardController extends Controller
{
    private const BUSINESS_TIMEZONE = 'Asia/Dhaka';

    public function index(Request $request): Response
    {
        $user = $request->user();
        $canAnalytics = (bool) $user?->hasPermission('analytics.view');
        $canOrders = (bool) $user?->hasPermission('orders.view');
        $canOrdersAdd = (bool) $user?->hasPermission('orders.add');
        $canOrdersVerify = (bool) $user?->hasPermission('orders.execute');
        $canProducts = (bool) $user?->hasPermission('products.view');
        $canProductsAdd = (bool) $user?->hasPermission('products.add');
        $canInventory = (bool) $user?->hasPermission('inventory.view');
        $canCustomers = (bool) $user?->hasPermission('customers.view');
        $canAbandoned = (bool) $user?->hasPermission('abandoned_carts.view');
        $canReviews = (bool) $user?->hasPermission('reviews.view');
        $canMessages = (bool) $user?->hasPermission('messages.view');

        $range = in_array($request->query('range'), ['7d', '14d', '30d'], true) ? $request->query('range') : '14d';
        $seriesDays = match ($range) {
            '7d' => 7,
            '30d' => 30,
            default => 14,
        };

        $dhakaToday = Carbon::now(self::BUSINESS_TIMEZONE)->startOfDay();
        $dhakaTodayEndUtc = $dhakaToday->copy()->endOfDay()->utc();

        $series = collect();
        $seriesMax = 1;
        $insights = null;
        $revenue = null;
        $todayRevenue = null;

        if ($canAnalytics) {
            $revenue = (float) Order::where('payment_status', 'verified')->sum('total');
            $historyDays = max($seriesDays, 14);
            $historyStartDhaka = $dhakaToday->copy()->subDays($historyDays - 1)->startOfDay();
            $historyOrders = Order::whereBetween('created_at', [$historyStartDhaka->copy()->utc(), $dhakaTodayEndUtc])
                ->get(['created_at', 'total', 'payment_status']);

            $dailyMetrics = [];
            foreach ($historyOrders as $row) {
                $dateKey = $row->created_at?->setTimezone(self::BUSINESS_TIMEZONE)->toDateString();
                if (! $dateKey) {
                    continue;
                }
                if (! isset($dailyMetrics[$dateKey])) {
                    $dailyMetrics[$dateKey] = ['orders' => 0, 'verified_orders' => 0, 'verified_revenue' => 0.0];
                }
                $dailyMetrics[$dateKey]['orders']++;
                if ($row->payment_status === 'verified') {
                    $dailyMetrics[$dateKey]['verified_orders']++;
                    $dailyMetrics[$dateKey]['verified_revenue'] += (float) $row->total;
                }
            }

            $series = collect(range($seriesDays - 1, 0))->map(function ($daysAgo) use ($dhakaToday, $dailyMetrics) {
                $day = $dhakaToday->copy()->subDays($daysAgo);
                $metrics = $dailyMetrics[$day->toDateString()] ?? null;

                return [
                    'label' => $day->format('d M'),
                    'value' => (float) ($metrics['verified_revenue'] ?? 0),
                    'orders' => (int) ($metrics['orders'] ?? 0),
                    'verifiedOrders' => (int) ($metrics['verified_orders'] ?? 0),
                ];
            });

            $seriesMax = max(1, (float) $series->max('value'));

            $buildWindow = function (int $startOffset, int $endOffset) use ($dhakaToday, $dailyMetrics): array {
                $rev = 0.0;
                $orders = 0;
                $verified = 0;
                for ($offset = $startOffset; $offset >= $endOffset; $offset--) {
                    $dayKey = $dhakaToday->copy()->subDays($offset)->toDateString();
                    $m = $dailyMetrics[$dayKey] ?? null;
                    if ($m) {
                        $rev += $m['verified_revenue'];
                        $orders += $m['orders'];
                        $verified += $m['verified_orders'];
                    }
                }

                return ['revenue' => $rev, 'orders' => $orders, 'verified' => $verified];
            };

            $currentWeek = $buildWindow(6, 0);
            $previousWeek = $buildWindow(13, 7);
            $todayMetrics = $dailyMetrics[$dhakaToday->toDateString()] ?? null;
            $todayRevenue = (float) ($todayMetrics['verified_revenue'] ?? 0);

            $insights = [
                'revenue_7d' => $currentWeek['revenue'],
                'revenue_change' => $previousWeek['revenue'] > 0
                    ? round((($currentWeek['revenue'] - $previousWeek['revenue']) / $previousWeek['revenue']) * 100, 1)
                    : null,
                'orders_7d' => $currentWeek['orders'],
                'orders_change' => $previousWeek['orders'] > 0
                    ? round((($currentWeek['orders'] - $previousWeek['orders']) / $previousWeek['orders']) * 100, 1)
                    : null,
                'average_order_value' => $currentWeek['verified'] > 0
                    ? round($currentWeek['revenue'] / $currentWeek['verified'], 2)
                    : 0,
                'payment_verification_rate' => $currentWeek['orders'] > 0
                    ? round(($currentWeek['verified'] / $currentWeek['orders']) * 100, 1)
                    : 0,
            ];
        }

        $ordersCount = null;
        $pendingCount = null;
        $orderSegments = null;
        $pendingOrders = [];
        $recentOrders = [];
        $todayOrders = null;

        if ($canOrders) {
            $ordersCount = Order::count();
            $orderSegments = Order::segmentCounts();
            $pendingCount = (int) ($orderSegments['pending_verification'] ?? 0);
            $todayOrders = Order::whereBetween('created_at', [$dhakaToday->copy()->utc(), $dhakaTodayEndUtc])->count();

            $pendingOrders = Order::awaitingPaymentVerification()
                ->latest()
                ->take(6)
                ->get()
                ->map(fn (Order $o) => [
                    'id' => $o->id,
                    'order_number' => $o->order_number,
                    'customer_name' => $o->customer_name,
                    'total' => $o->total,
                    'payment_method' => $o->payment_method,
                    'payment_method_label' => $o->paymentMethodLabel(),
                    'payment_txn_id' => $o->payment_txn_id,
                    'payment_sender_number' => $o->payment_sender_number,
                ]);

            $recentOrders = Order::latest()
                ->take(8)
                ->get()
                ->map(fn (Order $o) => [
                    'id' => $o->id,
                    'order_number' => $o->order_number,
                    'customer_name' => $o->customer_name,
                    'total' => $o->total,
                    'status' => $o->status,
                    'payment_status' => $o->payment_status,
                    'payment_method' => $o->payment_method,
                    'payment_method_label' => $o->paymentMethodLabel(),
                    'created_at_formatted' => $o->created_at?->setTimezone(self::BUSINESS_TIMEZONE)->format('d M'),
                    'created_at' => $o->created_at,
                ]);
        }

        $canCatalog = $canProducts || $canInventory;
        $productsCount = $canCatalog ? Product::count() : null;
        $lowStockCount = $canCatalog
            ? Product::whereRaw('(stock_quantity + sourced_stock_quantity) BETWEEN 1 AND 5')->count()
            : null;
        $outOfStockCount = $canCatalog
            ? Product::whereRaw('(stock_quantity + sourced_stock_quantity) <= 0')->count()
            : null;

        return Inertia::render('Admin/Dashboard', [
            'range' => $range,
            'capabilities' => [
                'analytics' => $canAnalytics,
                'orders' => $canOrders,
                'orders_add' => $canOrdersAdd,
                'orders_verify' => $canOrdersVerify,
                'products' => $canProducts,
                'products_add' => $canProductsAdd,
                'inventory' => $canInventory,
                'customers' => $canCustomers,
                'abandoned_carts' => $canAbandoned,
                'reviews' => $canReviews,
                'messages' => $canMessages,
            ],
            'ordersCount' => $ordersCount,
            'pendingCount' => $pendingCount,
            'revenue' => $revenue,
            'productsCount' => $productsCount,
            'pendingOrders' => $pendingOrders,
            'recentOrders' => $recentOrders,
            'series' => $series,
            'seriesMax' => $seriesMax,
            'insights' => $insights,
            'today' => [
                'orders' => $todayOrders,
                'revenue' => $todayRevenue,
            ],
            'stats' => [
                'order_segments' => $orderSegments,
                'confirmed' => $canOrders ? (int) ($orderSegments['confirmed'] ?? 0) : null,
                'pending' => $canOrders ? (int) ($orderSegments['pending'] ?? 0) : null,
                'shipped' => $canOrders ? (int) ($orderSegments['shipped'] ?? 0) : null,
                'cancelled' => $canOrders ? (int) ($orderSegments['cancelled'] ?? 0) : null,
                'abandoned_carts' => $canAbandoned
                    ? AbandonedCheckout::where('is_recovered', false)->count()
                    : null,
                'low_stock' => $lowStockCount,
                'out_of_stock' => $outOfStockCount,
                'pending_reviews' => $canReviews ? ProductReview::pending()->count() : null,
                'new_messages' => $canMessages ? ContactMessage::new()->count() : null,
                'users' => $canCustomers ? User::count() : null,
            ],
        ]);
    }

    public function quickSearch(Request $request, CustomerCrmService $crm): JsonResponse
    {
        $user = $request->user();
        $term = mb_substr(trim((string) $request->query('q', '')), 0, 120);

        if (mb_strlen($term) < 2) {
            return response()->json([
                'orders' => [],
                'products' => [],
                'customers' => [],
            ])->header('Cache-Control', 'private, no-store');
        }

        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
        $pattern = '%'.$escaped.'%';
        $normalizedPhone = BdPhoneValidator::isValid($term)
            ? BdPhoneValidator::normalize($term)
            : CustomerCrmService::normalizePhone($term);

        $orders = [];
        if ($user?->hasPermission('orders.view')) {
            $orders = Order::query()
                ->where(function ($q) use ($pattern, $normalizedPhone) {
                    $q->whereRaw("order_number LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_phone LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("payment_txn_id LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("payment_sender_number LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("courier_tracking_code LIKE ? ESCAPE '!'", [$pattern]);
                    if ($normalizedPhone !== '') {
                        $q->orWhere('customer_phone', $normalizedPhone);
                    }
                })
                ->latest('id')
                ->limit(5)
                ->get()
                ->map(fn (Order $o) => [
                    'id' => $o->id,
                    'order_number' => $o->order_number,
                    'customer_name' => $o->customer_name,
                    'customer_phone' => $o->customer_phone,
                    'total' => (float) $o->total,
                    'status' => $o->status,
                    'payment_method_label' => $o->paymentMethodLabel(),
                    'href' => "/admin/orders/{$o->id}",
                ])
                ->values()
                ->all();
        }

        $products = [];
        if ($user?->hasPermission('products.view')) {
            $canEditProduct = (bool) $user->hasPermission('products.edit');
            $products = Product::query()
                ->where(function ($q) use ($pattern) {
                    $q->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("sku LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("brand LIKE ? ESCAPE '!'", [$pattern]);
                })
                ->orderByRaw('CASE WHEN LOWER(sku) = ? THEN 0 ELSE 1 END', [mb_strtolower($term)])
                ->orderByDesc('id')
                ->limit(5)
                ->get()
                ->map(fn (Product $p) => [
                    'id' => $p->id,
                    'name' => $p->name,
                    'sku' => $p->sku,
                    'price' => (float) ($p->sale_price ?? $p->regular_price ?? 0),
                    'stock_quantity' => (int) $p->availableStockQuantity(),
                    'is_published' => (bool) $p->is_published,
                    'href' => $canEditProduct
                        ? "/admin/products/{$p->id}/edit"
                        : '/admin/products?q='.urlencode($p->sku ?: $p->name),
                ])
                ->values()
                ->all();
        }

        $customers = [];
        if ($user?->hasPermission('customers.view')) {
            $customers = $crm->filtered(['q' => $term, 'activity' => ''])
                ->orderByDesc('last_order_at')
                ->limit(5)
                ->get()
                ->map(function ($row) use ($crm) {
                    $mapped = $crm->row($row);

                    return [
                        'key' => $mapped['key'],
                        'customer_name' => $mapped['customer_name'],
                        'customer_phone' => $mapped['customer_phone'],
                        'orders_count' => $mapped['orders_count'],
                        'href' => $mapped['profile_url'],
                    ];
                })
                ->values()
                ->all();
        }

        return response()->json([
            'orders' => $orders,
            'products' => $products,
            'customers' => $customers,
        ])->header('Cache-Control', 'private, no-store');
    }
}
