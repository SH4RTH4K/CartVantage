<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AbandonedCheckout;
use App\Models\Category;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\ProductReview;
use App\Models\User;
use App\Services\CustomerCrmService;
use App\Support\BdPhoneValidator;
use Carbon\CarbonPeriod;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class AnalyticsController extends Controller
{
    private const BUSINESS_TIMEZONE = 'Asia/Dhaka';

    public function index(Request $request): Response
    {
        $payload = $this->buildAnalyticsData($request);
        $user = $request->user();

        return Inertia::render('Admin/Analytics', [
            ...$payload,
            'canPrint' => (bool) $user?->hasPermission('analytics.execute'),
            'canExport' => (bool) $user?->hasPermission('analytics.execute'),
            'categories' => Category::orderBy('name')->get(['id', 'name']),
            'paymentMethodOptions' => Order::PAYMENT_METHOD_LABELS,
            'capabilities' => [
                'orders' => (bool) $user?->hasPermission('orders.view'),
                'orders_verify' => (bool) $user?->hasPermission('orders.execute'),
                'products' => (bool) $user?->hasPermission('products.view'),
                'products_edit' => (bool) $user?->hasPermission('products.edit'),
                'customers' => (bool) $user?->hasPermission('customers.view'),
                'inventory' => (bool) $user?->hasPermission('inventory.view'),
                'reviews' => (bool) $user?->hasPermission('reviews.view'),
                'abandoned_carts' => (bool) $user?->hasPermission('abandoned_carts.view'),
            ],
        ]);
    }

    public function export(Request $request): StreamedResponse
    {
        $data = $this->buildAnalyticsData($request);
        $filters = $data['filters'];
        $metrics = $data['metrics'];

        return response()->streamDownload(function () use ($data, $filters, $metrics) {
            $output = fopen('php://output', 'w');
            fwrite($output, "\xEF\xBB\xBF");
            $write = fn (array $row) => fputcsv(
                $output,
                array_map(fn ($v) => is_string($v) && preg_match('/^[=+@\-\t\r]/', $v) ? "'".$v : $v, $row),
                ',',
                '"',
                ''
            );

            $write(['Report', 'Period', 'Start Date (Dhaka)', 'End Date (Dhaka)', 'Shipping Zone', 'Payment Method', 'Category ID', 'Search Query']);
            $write([
                'Analytics Summary',
                $data['rangeLabel'],
                $data['startDate'],
                $data['endDate'],
                $filters['shipping_zone'] ?: 'all',
                $filters['payment_method'] ?: 'all',
                $filters['category'] !== '' ? (string) $filters['category'] : 'all',
                $filters['q'],
            ]);
            $write([]);

            $write(['KPI', 'Value']);
            $write(['Active Sales Revenue (excl. cancelled)', number_format((float) $metrics['gross_revenue'], 2, '.', '')]);
            $write(['Delivered Revenue', number_format((float) $metrics['delivered_revenue'], 2, '.', '')]);
            $write(['Cancelled Revenue', number_format((float) $metrics['cancelled_revenue'], 2, '.', '')]);
            $write(['Total Discounts', number_format((float) $metrics['total_discount'], 2, '.', '')]);
            $write(['Total Shipping Charges', number_format((float) $metrics['total_shipping'], 2, '.', '')]);
            $write(['Total Orders', (string) $metrics['total_orders']]);
            $write(['Delivered Orders', (string) $metrics['delivered_orders']]);
            $write(['Shipped Orders', (string) $metrics['shipped_orders']]);
            $write(['Processing Orders', (string) $metrics['processing_orders']]);
            $write(['Confirmed Orders', (string) $metrics['confirmed_orders']]);
            $write(['Pending Orders', (string) $metrics['pending_orders']]);
            $write(['Cancelled Orders', (string) $metrics['cancelled_orders']]);
            $write(['Average Order Value', number_format((float) $metrics['aov'], 2, '.', '')]);
            $write(['Delivery Success Rate (%)', (string) $metrics['delivery_success_rate']]);
            $write(['Cancellation Rate (%)', (string) $metrics['cancellation_rate']]);
            $write([]);

            $write(['Payment Method', 'Orders', 'Share (%)', 'Revenue']);
            foreach ($data['paymentMethods'] as $pm) {
                $write([$pm['label'], (string) $pm['count'], (string) $pm['share_percent'], number_format((float) $pm['revenue'], 2, '.', '')]);
            }
            $write([]);

            $write(['Courier Provider', 'Total Shipped', 'Delivered', 'Returned', 'Success Rate (%)']);
            foreach ($data['courierStats'] as $cs) {
                $write([$cs['provider'], (string) $cs['total_shipped'], (string) $cs['delivered'], (string) $cs['returned'], (string) $cs['success_rate']]);
            }
            $write([]);

            $write(['Top Product', 'SKU', 'Category', 'Units Sold', 'Revenue', 'Available Stock']);
            foreach ($data['topProducts'] as $prod) {
                $write([$prod['name'], $prod['sku'], $prod['category'], (string) $prod['units_sold'], number_format((float) $prod['total_revenue'], 2, '.', ''), (string) $prod['stock']]);
            }

            fclose($output);
        }, 'analytics-'.$data['startDate'].'-to-'.$data['endDate'].'.csv', [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /** @return array<string, mixed> */
    private function buildAnalyticsData(Request $request): array
    {
        $range = (string) $request->query('range', '30d');
        $customStart = $request->query('start_date');
        $customEnd = $request->query('end_date');

        if ($range === 'custom' && ($customStart || $customEnd)) {
            $request->validate([
                'start_date' => ['required', 'date'],
                'end_date' => ['required', 'date', 'after_or_equal:start_date'],
            ]);
        }

        $shippingZone = (string) $request->query('shipping_zone', '');
        if (! in_array($shippingZone, Order::SHIPPING_ZONES, true)) {
            $shippingZone = '';
        }

        $paymentMethod = (string) $request->query('payment_method', '');
        if (! in_array($paymentMethod, Order::PAYMENT_METHODS, true)) {
            $paymentMethod = '';
        }

        $categoryRaw = $request->query('category', '');
        $categoryId = is_numeric($categoryRaw) && (int) $categoryRaw > 0 ? (int) $categoryRaw : '';
        $categoryIds = [];
        if ($categoryId !== '') {
            $categoryModel = Category::find($categoryId);
            if ($categoryModel) {
                $categoryIds = $categoryModel->selfAndDescendantIds();
            } else {
                $categoryId = '';
            }
        }

        $search = mb_substr(trim((string) $request->query('q', '')), 0, 120);

        // ── 1. Calculate Date Bounds in Asia/Dhaka ──
        $dhakaNow = Carbon::now(self::BUSINESS_TIMEZONE);
        $dhakaToday = $dhakaNow->copy()->startOfDay();

        switch ($range) {
            case 'today':
                $startDhaka = $dhakaToday->copy();
                $endDhaka = $dhakaToday->copy()->endOfDay();
                $prevStartDhaka = $dhakaToday->copy()->subDay()->startOfDay();
                $prevEndDhaka = $dhakaToday->copy()->subDay()->endOfDay();
                $rangeLabel = 'Today';
                break;

            case '7d':
                $startDhaka = $dhakaToday->copy()->subDays(6)->startOfDay();
                $endDhaka = $dhakaToday->copy()->endOfDay();
                $prevStartDhaka = $startDhaka->copy()->subDays(7);
                $prevEndDhaka = $startDhaka->copy()->subSecond();
                $rangeLabel = 'Last 7 Days';
                break;

            case 'this_month':
                $startDhaka = $dhakaNow->copy()->startOfMonth();
                $endDhaka = $dhakaToday->copy()->endOfDay();
                $prevStartDhaka = $dhakaNow->copy()->subMonthNoOverflow()->startOfMonth();
                $prevEndDhaka = $dhakaNow->copy()->subMonthNoOverflow()->endOfMonth();
                $rangeLabel = 'This Month ('.$dhakaNow->format('F Y').')';
                break;

            case 'last_month':
                $startDhaka = $dhakaNow->copy()->subMonthNoOverflow()->startOfMonth();
                $endDhaka = $dhakaNow->copy()->subMonthNoOverflow()->endOfMonth();
                $prevStartDhaka = $dhakaNow->copy()->subMonthsNoOverflow(2)->startOfMonth();
                $prevEndDhaka = $dhakaNow->copy()->subMonthsNoOverflow(2)->endOfMonth();
                $rangeLabel = 'Last Month ('.$startDhaka->format('F Y').')';
                break;

            case 'ytd':
                $startDhaka = $dhakaNow->copy()->startOfYear();
                $endDhaka = $dhakaToday->copy()->endOfDay();
                $prevStartDhaka = $dhakaNow->copy()->subYear()->startOfYear();
                $prevEndDhaka = $dhakaNow->copy()->subYear()->endOfYear();
                $rangeLabel = 'Year to Date ('.$dhakaNow->format('Y').')';
                break;

            case 'all':
                $earliestOrder = Order::min('created_at');
                $startDhaka = $earliestOrder
                    ? Carbon::parse($earliestOrder, 'UTC')->setTimezone(self::BUSINESS_TIMEZONE)->startOfDay()
                    : $dhakaToday->copy()->startOfMonth();
                $endDhaka = $dhakaToday->copy()->endOfDay();
                $prevStartDhaka = null;
                $prevEndDhaka = null;
                $rangeLabel = 'All Time';
                break;

            case 'custom':
                $startDhaka = $customStart
                    ? Carbon::parse((string) $customStart, self::BUSINESS_TIMEZONE)->startOfDay()
                    : $dhakaToday->copy()->subDays(29)->startOfDay();
                $endDhaka = $customEnd
                    ? Carbon::parse((string) $customEnd, self::BUSINESS_TIMEZONE)->endOfDay()
                    : $dhakaToday->copy()->endOfDay();
                $diffDaysCustom = $startDhaka->diffInDays($endDhaka) + 1;
                $prevStartDhaka = $startDhaka->copy()->subDays($diffDaysCustom);
                $prevEndDhaka = $startDhaka->copy()->subSecond();
                $rangeLabel = $startDhaka->format('d M Y').' - '.$endDhaka->format('d M Y');
                break;

            case '30d':
            default:
                $range = '30d';
                $startDhaka = $dhakaToday->copy()->subDays(29)->startOfDay();
                $endDhaka = $dhakaToday->copy()->endOfDay();
                $prevStartDhaka = $startDhaka->copy()->subDays(30);
                $prevEndDhaka = $startDhaka->copy()->subSecond();
                $rangeLabel = 'Last 30 Days';
                break;
        }

        $startUtc = $startDhaka->copy()->utc();
        $endUtc = $endDhaka->copy()->utc();
        $prevStartUtc = $prevStartDhaka?->copy()->utc();
        $prevEndUtc = $prevEndDhaka?->copy()->utc();

        $applyOrderFilters = function (Builder $query) use ($shippingZone, $paymentMethod, $categoryIds, $search): Builder {
            if ($shippingZone !== '') {
                $query->where('shipping_zone', $shippingZone);
            }
            if ($paymentMethod !== '') {
                $query->where('payment_method', $paymentMethod);
            }
            if ($categoryIds !== []) {
                $query->whereHas('items.product', fn (Builder $p) => $p->whereIn('category_id', $categoryIds));
            }
            if ($search !== '') {
                $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $search);
                $pattern = '%'.$escaped.'%';
                $normalizedPhone = BdPhoneValidator::isValid($search)
                    ? BdPhoneValidator::normalize($search)
                    : CustomerCrmService::normalizePhone($search);

                $query->where(function (Builder $q) use ($pattern, $normalizedPhone) {
                    $q->whereRaw("order_number LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_phone LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("city LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereHas('items', function (Builder $items) use ($pattern) {
                            $items->whereRaw("product_name LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereHas('product', fn (Builder $p) => $p->whereRaw("sku LIKE ? ESCAPE '!'", [$pattern]));
                        });
                    if ($normalizedPhone !== '') {
                        $q->orWhere('customer_phone', $normalizedPhone);
                    }
                });
            }

            return $query;
        };

        // ── 2. Current Period Metrics ──
        $currentOrdersQuery = $applyOrderFilters(Order::whereBetween('created_at', [$startUtc, $endUtc]));
        $totalOrders = (clone $currentOrdersQuery)->count();
        $activeOrdersQuery = (clone $currentOrdersQuery)->where('status', '!=', 'cancelled');
        $activeOrdersCount = (clone $activeOrdersQuery)->count();
        $grossRevenue = (float) (clone $activeOrdersQuery)->sum('total');
        $placedRevenue = (float) (clone $currentOrdersQuery)->sum('total');
        $cancelledRevenue = (float) (clone $currentOrdersQuery)->where('status', 'cancelled')->sum('total');
        $deliveredRevenue = (float) (clone $currentOrdersQuery)->where('status', 'delivered')->sum('total');
        $totalDiscount = (float) (clone $activeOrdersQuery)->sum('discount_amount');
        $totalShipping = (float) (clone $activeOrdersQuery)->sum('shipping_charge');

        $deliveredCount = (clone $currentOrdersQuery)->where('status', 'delivered')->count();
        $shippedCount = (clone $currentOrdersQuery)->where('status', 'shipped')->count();
        $processingCount = (clone $currentOrdersQuery)->where('status', 'processing')->count();
        $confirmedCount = (clone $currentOrdersQuery)->where('status', 'confirmed')->count();
        $pendingCount = (clone $currentOrdersQuery)->where('status', 'pending')->count();
        $cancelledCount = (clone $currentOrdersQuery)->where('status', 'cancelled')->count();

        $aov = $activeOrdersCount > 0 ? round($grossRevenue / $activeOrdersCount, 2) : 0;
        $resolvedCount = $deliveredCount + $cancelledCount;
        $deliverySuccessRate = $resolvedCount > 0 ? round(($deliveredCount / $resolvedCount) * 100, 1) : 0;
        $cancellationRate = $totalOrders > 0 ? round(($cancelledCount / $totalOrders) * 100, 1) : 0;

        // ── 3. Previous Period Metrics for Growth % ──
        $growth = [
            'revenue' => 0,
            'orders' => 0,
            'delivered' => 0,
            'aov' => 0,
        ];

        if ($prevStartUtc && $prevEndUtc) {
            $prevOrdersQuery = $applyOrderFilters(Order::whereBetween('created_at', [$prevStartUtc, $prevEndUtc]));
            $prevTotalOrders = (clone $prevOrdersQuery)->count();
            $prevActiveQuery = (clone $prevOrdersQuery)->where('status', '!=', 'cancelled');
            $prevActiveCount = (clone $prevActiveQuery)->count();
            $prevRevenue = (float) (clone $prevActiveQuery)->sum('total');
            $prevDelivered = (clone $prevOrdersQuery)->where('status', 'delivered')->count();
            $prevAov = $prevActiveCount > 0 ? $prevRevenue / $prevActiveCount : 0;

            $calcGrowth = fn ($curr, $prev) => $prev > 0 ? round((($curr - $prev) / $prev) * 100, 1) : ($curr > 0 ? null : 0);

            $growth = [
                'revenue' => $calcGrowth($grossRevenue, $prevRevenue),
                'orders' => $calcGrowth($totalOrders, $prevTotalOrders),
                'delivered' => $calcGrowth($deliveredCount, $prevDelivered),
                'aov' => $calcGrowth($aov, $prevAov),
            ];
        }

        // ── 4. This Month vs Last Month Dedicated Card (Asia/Dhaka) ──
        $thisMonthStartDhaka = $dhakaNow->copy()->startOfMonth();
        $thisMonthEndDhaka = $dhakaToday->copy()->endOfDay();
        $lastMonthStartDhaka = $thisMonthStartDhaka->copy()->subMonthNoOverflow();
        $lastMonthEndDhaka = $lastMonthStartDhaka->copy()
            ->addDays(min($dhakaNow->day, $lastMonthStartDhaka->daysInMonth) - 1)
            ->endOfDay();

        $thisMonthOrders = $applyOrderFilters(Order::whereBetween('created_at', [$thisMonthStartDhaka->copy()->utc(), $thisMonthEndDhaka->copy()->utc()]));
        $lastMonthOrders = $applyOrderFilters(Order::whereBetween('created_at', [$lastMonthStartDhaka->copy()->utc(), $lastMonthEndDhaka->copy()->utc()]));

        $thisMonthActive = (clone $thisMonthOrders)->where('status', '!=', 'cancelled');
        $lastMonthActive = (clone $lastMonthOrders)->where('status', '!=', 'cancelled');
        $thisMonthRev = (float) (clone $thisMonthActive)->sum('total');
        $lastMonthRev = (float) (clone $lastMonthActive)->sum('total');
        $thisMonthActiveCount = (clone $thisMonthActive)->count();
        $lastMonthActiveCount = (clone $lastMonthActive)->count();
        $thisMonthCount = (clone $thisMonthOrders)->count();
        $lastMonthCount = (clone $lastMonthOrders)->count();
        $thisMonthDelivered = (clone $thisMonthOrders)->where('status', 'delivered')->count();
        $lastMonthDelivered = (clone $lastMonthOrders)->where('status', 'delivered')->count();
        $thisMonthCancelled = (clone $thisMonthOrders)->where('status', 'cancelled')->count();
        $lastMonthCancelled = (clone $lastMonthOrders)->where('status', 'cancelled')->count();

        $monthComparison = [
            'this_month_name' => $thisMonthStartDhaka->format('F'),
            'last_month_name' => $lastMonthStartDhaka->format('F'),
            'this_month_revenue' => $thisMonthRev,
            'last_month_revenue' => $lastMonthRev,
            'revenue_diff_percent' => $lastMonthRev > 0 ? round((($thisMonthRev - $lastMonthRev) / $lastMonthRev) * 100, 1) : ($thisMonthRev > 0 ? null : 0),
            'this_month_orders' => $thisMonthCount,
            'last_month_orders' => $lastMonthCount,
            'orders_diff_percent' => $lastMonthCount > 0 ? round((($thisMonthCount - $lastMonthCount) / $lastMonthCount) * 100, 1) : ($thisMonthCount > 0 ? null : 0),
            'this_month_delivered' => $thisMonthDelivered,
            'last_month_delivered' => $lastMonthDelivered,
            'this_month_cancelled' => $thisMonthCancelled,
            'last_month_cancelled' => $lastMonthCancelled,
            'this_month_aov' => $thisMonthActiveCount > 0 ? round($thisMonthRev / $thisMonthActiveCount, 2) : 0,
            'last_month_aov' => $lastMonthActiveCount > 0 ? round($lastMonthRev / $lastMonthActiveCount, 2) : 0,
        ];

        // ── 5. Time Series Chart Data (Grouped in Asia/Dhaka) ──
        $chartData = [];
        $diffDays = (int) $startDhaka->copy()->startOfDay()->diffInDays($endDhaka->copy()->startOfDay());
        $seriesOrders = (clone $currentOrdersQuery)->get(['created_at', 'total', 'status']);

        if ($range === 'today') {
            $buckets = [];
            foreach ($seriesOrders as $orderRow) {
                $h = (int) $orderRow->created_at?->setTimezone(self::BUSINESS_TIMEZONE)->format('G');
                if (! isset($buckets[$h])) {
                    $buckets[$h] = ['revenue' => 0.0, 'orders' => 0, 'delivered' => 0, 'cancelled' => 0];
                }
                $buckets[$h]['orders']++;
                if ($orderRow->status !== 'cancelled') {
                    $buckets[$h]['revenue'] += (float) $orderRow->total;
                } else {
                    $buckets[$h]['cancelled']++;
                }
                if ($orderRow->status === 'delivered') {
                    $buckets[$h]['delivered']++;
                }
            }

            $maxHour = (int) $dhakaNow->format('G');
            for ($h = 0; $h <= $maxHour; $h++) {
                $hStart = $dhakaToday->copy()->addHours($h);
                $m = $buckets[$h] ?? null;
                $chartData[] = [
                    'label' => $hStart->format('ga'),
                    'full_date' => $hStart->format('d M, g:i A'),
                    'revenue' => (float) ($m['revenue'] ?? 0),
                    'orders' => (int) ($m['orders'] ?? 0),
                    'delivered' => (int) ($m['delivered'] ?? 0),
                    'cancelled' => (int) ($m['cancelled'] ?? 0),
                ];
            }
        } elseif ($diffDays <= 31) {
            $buckets = [];
            foreach ($seriesOrders as $orderRow) {
                $key = $orderRow->created_at?->setTimezone(self::BUSINESS_TIMEZONE)->toDateString();
                if (! $key) {
                    continue;
                }
                if (! isset($buckets[$key])) {
                    $buckets[$key] = ['revenue' => 0.0, 'orders' => 0, 'delivered' => 0, 'cancelled' => 0];
                }
                $buckets[$key]['orders']++;
                if ($orderRow->status !== 'cancelled') {
                    $buckets[$key]['revenue'] += (float) $orderRow->total;
                } else {
                    $buckets[$key]['cancelled']++;
                }
                if ($orderRow->status === 'delivered') {
                    $buckets[$key]['delivered']++;
                }
            }

            $period = CarbonPeriod::create($startDhaka->copy()->startOfDay(), '1 day', $endDhaka->copy()->startOfDay());
            foreach ($period as $date) {
                $m = $buckets[$date->toDateString()] ?? null;
                $chartData[] = [
                    'label' => $date->format('d M'),
                    'full_date' => $date->format('D, d M Y'),
                    'revenue' => (float) ($m['revenue'] ?? 0),
                    'orders' => (int) ($m['orders'] ?? 0),
                    'delivered' => (int) ($m['delivered'] ?? 0),
                    'cancelled' => (int) ($m['cancelled'] ?? 0),
                ];
            }
        } else {
            $buckets = [];
            foreach ($seriesOrders as $orderRow) {
                $key = $orderRow->created_at?->setTimezone(self::BUSINESS_TIMEZONE)->format('Y-m');
                if (! $key) {
                    continue;
                }
                if (! isset($buckets[$key])) {
                    $buckets[$key] = ['revenue' => 0.0, 'orders' => 0, 'delivered' => 0, 'cancelled' => 0];
                }
                $buckets[$key]['orders']++;
                if ($orderRow->status !== 'cancelled') {
                    $buckets[$key]['revenue'] += (float) $orderRow->total;
                } else {
                    $buckets[$key]['cancelled']++;
                }
                if ($orderRow->status === 'delivered') {
                    $buckets[$key]['delivered']++;
                }
            }
            ksort($buckets);

            foreach ($buckets as $monthKey => $m) {
                $label = Carbon::createFromFormat('Y-m', (string) $monthKey, self::BUSINESS_TIMEZONE)->format('M Y');
                $chartData[] = [
                    'label' => $label,
                    'full_date' => $label,
                    'revenue' => (float) $m['revenue'],
                    'orders' => (int) $m['orders'],
                    'delivered' => (int) $m['delivered'],
                    'cancelled' => (int) $m['cancelled'],
                ];
            }
        }

        // ── 6. Top Selling Products Leaderboard ──
        $topProductsQuery = OrderItem::with(['product.images', 'product.category'])
            ->whereHas('order', function (Builder $q) use ($startUtc, $endUtc, $shippingZone, $paymentMethod) {
                $q->whereBetween('created_at', [$startUtc, $endUtc])
                    ->where('status', '!=', 'cancelled');
                if ($shippingZone !== '') {
                    $q->where('shipping_zone', $shippingZone);
                }
                if ($paymentMethod !== '') {
                    $q->where('payment_method', $paymentMethod);
                }
            });

        if ($categoryIds !== []) {
            $topProductsQuery->whereHas('product', fn (Builder $p) => $p->whereIn('category_id', $categoryIds));
        }

        if ($search !== '') {
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $search);
            $pattern = '%'.$escaped.'%';
            $topProductsQuery->where(function (Builder $q) use ($pattern) {
                $q->whereRaw("product_name LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereHas('product', fn (Builder $p) => $p->whereRaw("sku LIKE ? ESCAPE '!'", [$pattern]));
            });
        }

        $topProducts = $topProductsQuery
            ->select('product_id', 'product_name', DB::raw('SUM(quantity) as units_sold'), DB::raw('SUM(line_total) as total_revenue'))
            ->groupBy('product_id', 'product_name')
            ->orderByDesc('total_revenue')
            ->take(8)
            ->get()
            ->map(function ($item) {
                $product = $item->product;

                return [
                    'id' => $item->product_id,
                    'name' => $item->product_name ?: ($product?->name ?? 'Deleted Product'),
                    'sku' => $product?->sku ?? 'N/A',
                    'category' => $product?->category?->name ?? 'General',
                    'image' => $product?->images->first()?->url() ?? $product?->thumbnail_url ?? null,
                    'units_sold' => (int) $item->units_sold,
                    'total_revenue' => (float) $item->total_revenue,
                    'stock' => $product?->availableStockQuantity() ?? 0,
                ];
            });

        // ── 7. Category Revenue Share ──
        $categoryBreakdownQuery = OrderItem::query()
            ->join('products', 'order_items.product_id', '=', 'products.id')
            ->join('orders', 'order_items.order_id', '=', 'orders.id')
            ->join('categories', 'products.category_id', '=', 'categories.id')
            ->whereBetween('orders.created_at', [$startUtc, $endUtc])
            ->where('orders.status', '!=', 'cancelled');

        if ($shippingZone !== '') {
            $categoryBreakdownQuery->where('orders.shipping_zone', $shippingZone);
        }
        if ($paymentMethod !== '') {
            $categoryBreakdownQuery->where('orders.payment_method', $paymentMethod);
        }
        if ($categoryIds !== []) {
            $categoryBreakdownQuery->whereIn('products.category_id', $categoryIds);
        }

        $categoryBreakdown = $categoryBreakdownQuery
            ->select('categories.id', 'categories.name')
            ->selectRaw('SUM(order_items.line_total) as revenue, SUM(order_items.quantity) as quantity')
            ->groupBy('categories.id', 'categories.name')
            ->havingRaw('SUM(order_items.line_total) > 0')
            ->orderByDesc('revenue')
            ->get()
            ->map(fn ($category) => [
                'id' => $category->id,
                'name' => $category->name,
                'revenue' => (float) $category->revenue,
                'quantity' => (int) $category->quantity,
            ]);

        $catTotalRevenue = $categoryBreakdown->sum('revenue');
        $categoryBreakdown = $categoryBreakdown->map(function ($c) use ($catTotalRevenue) {
            $c['share_percent'] = $catTotalRevenue > 0 ? round(($c['revenue'] / $catTotalRevenue) * 100, 1) : 0;

            return $c;
        });

        // ── 8. Payment Method Distribution ──
        $paymentMethods = (clone $currentOrdersQuery)
            ->select('payment_method', DB::raw('COUNT(*) as count'), DB::raw('SUM(total) as revenue'))
            ->groupBy('payment_method')
            ->get()
            ->map(function ($pm) use ($totalOrders) {
                $method = $pm->payment_method ?: 'cod';

                return [
                    'method' => $method,
                    'label' => Order::PAYMENT_METHOD_LABELS[$method] ?? strtoupper($method),
                    'count' => (int) $pm->count,
                    'revenue' => (float) $pm->revenue,
                    'share_percent' => $totalOrders > 0 ? round(($pm->count / $totalOrders) * 100, 1) : 0,
                ];
            });

        // ── 9. Courier Delivery Performance ──
        $courierStats = (clone $currentOrdersQuery)
            ->whereNotNull('courier_provider')
            ->where('courier_provider', '!=', '')
            ->select(
                'courier_provider',
                DB::raw('COUNT(*) as total_shipped'),
                DB::raw("SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered"),
                DB::raw("SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as returned")
            )
            ->groupBy('courier_provider')
            ->get()
            ->map(function ($c) {
                $shipped = (int) $c->total_shipped;
                $del = (int) $c->delivered;

                return [
                    'provider' => ucfirst($c->courier_provider),
                    'total_shipped' => $shipped,
                    'delivered' => $del,
                    'returned' => (int) $c->returned,
                    'success_rate' => $shipped > 0 ? round(($del / $shipped) * 100, 1) : 0,
                ];
            });

        // ── 10. Reviews & Customer Sentiment ──
        $totalReviews = ProductReview::count();
        $approvedReviews = ProductReview::approved()->count();
        $pendingReviews = ProductReview::pending()->count();
        $avgRating = (float) (ProductReview::approved()->avg('rating') ?? 0);

        $starCounts = [
            5 => ProductReview::approved()->where('rating', 5)->count(),
            4 => ProductReview::approved()->where('rating', 4)->count(),
            3 => ProductReview::approved()->where('rating', 3)->count(),
            2 => ProductReview::approved()->where('rating', 2)->count(),
            1 => ProductReview::approved()->where('rating', 1)->count(),
        ];

        // ── 11. Customer & CRM Insights ──
        $newCustomersCount = User::where('role', 'customer')
            ->whereBetween('created_at', [$startUtc, $endUtc])
            ->count();
        $totalCustomersCount = User::where('role', 'customer')->count();

        $abandonedCount = AbandonedCheckout::whereBetween('created_at', [$startUtc, $endUtc])->count();
        $recoveredAbandoned = AbandonedCheckout::whereBetween('created_at', [$startUtc, $endUtc])->where('is_recovered', true)->count();
        $recoveredRevenue = (float) AbandonedCheckout::whereBetween('created_at', [$startUtc, $endUtc])->where('is_recovered', true)->sum('cart_total');

        // ── 12. Payment Clearance, Customer Loyalty & Inventory Readiness ──
        $paymentHealth = [
            'verified' => ['count' => 0, 'revenue' => 0],
            'pending' => ['count' => 0, 'revenue' => 0],
            'rejected' => ['count' => 0, 'revenue' => 0],
        ];

        (clone $currentOrdersQuery)
            ->select('payment_status', DB::raw('COUNT(*) as count'), DB::raw('SUM(total) as revenue'))
            ->groupBy('payment_status')
            ->get()
            ->each(function ($payment) use (&$paymentHealth) {
                if (isset($paymentHealth[$payment->payment_status])) {
                    $paymentHealth[$payment->payment_status] = [
                        'count' => (int) $payment->count,
                        'revenue' => (float) $payment->revenue,
                    ];
                }
            });

        $buyerGroups = (clone $currentOrdersQuery)
            ->whereNotNull('customer_phone')
            ->where('customer_phone', '!=', '')
            ->select('customer_phone', DB::raw('COUNT(*) as orders_count'))
            ->groupBy('customer_phone')
            ->get();
        $uniqueBuyers = $buyerGroups->count();
        $repeatBuyers = $buyerGroups->filter(fn ($buyer) => $buyer->orders_count > 1);
        $repeatOrderCount = (int) $repeatBuyers->sum('orders_count');

        $topCities = (clone $currentOrdersQuery)
            ->whereNotNull('city')
            ->where('city', '!=', '')
            ->select('city', DB::raw('COUNT(*) as orders'), DB::raw('SUM(total) as revenue'))
            ->groupBy('city')
            ->orderByDesc('revenue')
            ->take(5)
            ->get()
            ->map(fn ($city) => [
                'name' => $city->city,
                'orders' => (int) $city->orders,
                'revenue' => (float) $city->revenue,
            ]);

        $inventorySummary = [
            'total_products' => Product::count(),
            'published_products' => Product::where('is_published', true)->count(),
            'draft_products' => Product::where('is_published', false)->count(),
            'out_of_stock' => Product::whereRaw('(stock_quantity + sourced_stock_quantity) <= 0')->count(),
            'low_stock' => Product::whereRaw('(stock_quantity + sourced_stock_quantity) BETWEEN 1 AND 5')->count(),
            'units_on_hand' => (int) Product::where('source_type', '!=', 'dropshipping')->whereDoesntHave('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true))->sum('stock_quantity') + (int) Product::sum('sourced_stock_quantity'),
            'supplier_availability' => (int) Product::where(fn ($query) => $query->where('source_type', 'dropshipping')->orWhereHas('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true)))->sum('stock_quantity'),
        ];

        return [
            'range' => $range,
            'rangeLabel' => $rangeLabel,
            'startDate' => $startDhaka->format('Y-m-d'),
            'endDate' => $endDhaka->format('Y-m-d'),
            'filters' => [
                'shipping_zone' => $shippingZone,
                'payment_method' => $paymentMethod,
                'category' => $categoryId,
                'q' => $search,
            ],
            'metrics' => [
                'gross_revenue' => $grossRevenue,
                'placed_revenue' => $placedRevenue,
                'cancelled_revenue' => $cancelledRevenue,
                'delivered_revenue' => $deliveredRevenue,
                'total_discount' => $totalDiscount,
                'total_shipping' => $totalShipping,
                'total_orders' => $totalOrders,
                'delivered_orders' => $deliveredCount,
                'shipped_orders' => $shippedCount,
                'processing_orders' => $processingCount,
                'confirmed_orders' => $confirmedCount,
                'pending_orders' => $pendingCount,
                'cancelled_orders' => $cancelledCount,
                'aov' => $aov,
                'delivery_success_rate' => $deliverySuccessRate,
                'cancellation_rate' => $cancellationRate,
            ],
            'growth' => $growth,
            'monthComparison' => $monthComparison,
            'chartData' => $chartData,
            'topProducts' => $topProducts,
            'categoryBreakdown' => $categoryBreakdown,
            'paymentMethods' => $paymentMethods,
            'courierStats' => $courierStats,
            'reviewsSummary' => [
                'total' => $totalReviews,
                'approved' => $approvedReviews,
                'pending' => $pendingReviews,
                'average_rating' => round($avgRating, 1),
                'stars' => $starCounts,
            ],
            'customerSummary' => [
                'new_customers' => $newCustomersCount,
                'total_customers' => $totalCustomersCount,
                'abandoned_carts' => $abandonedCount,
                'recovered_carts' => $recoveredAbandoned,
                'recovery_rate' => $abandonedCount > 0 ? round(($recoveredAbandoned / $abandonedCount) * 100, 1) : 0,
                'recovered_revenue' => $recoveredRevenue,
            ],
            'paymentHealth' => $paymentHealth,
            'customerInsights' => [
                'unique_buyers' => $uniqueBuyers,
                'repeat_buyers' => $repeatBuyers->count(),
                'repeat_buyer_rate' => $uniqueBuyers > 0 ? round(($repeatBuyers->count() / $uniqueBuyers) * 100, 1) : 0,
                'repeat_order_rate' => $totalOrders > 0 ? round(($repeatOrderCount / $totalOrders) * 100, 1) : 0,
                'top_cities' => $topCities,
            ],
            'inventorySummary' => $inventorySummary,
        ];
    }
}
