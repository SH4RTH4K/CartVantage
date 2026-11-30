<?php

namespace App\Services;

use App\Models\Order;
use App\Support\BdPhoneValidator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

class OrderListService
{
    public function filters(Request $request): array
    {
        $data = $request->validate([
            'status' => ['nullable', 'string'], 'q' => ['nullable', 'string', 'max:200'],
            'method' => ['nullable', 'string'], 'payment_status' => ['nullable', 'string'],
            'shipping_zone' => ['nullable', 'string'], 'date_filter' => ['nullable', 'string'],
            'from_date' => ['nullable', 'date_format:Y-m-d'],
            'to_date' => ['nullable', 'date_format:Y-m-d', Rule::when($request->filled('from_date'), ['after_or_equal:from_date'])],
            'sort' => ['nullable', 'string'], 'per_page' => ['nullable', 'integer'],
        ]);
        $status = $data['status'] ?? 'all';
        $method = $data['method'] ?? '';
        $paymentStatus = $data['payment_status'] ?? '';
        $shippingZone = $data['shipping_zone'] ?? '';
        $dateFilter = match ($data['date_filter'] ?? 'all') {
            '7_days' => '7days', '30_days' => '30days', 'year' => '1year', default => $data['date_filter'] ?? 'all',
        };
        if (! in_array($dateFilter, ['all', 'today', 'yesterday', '7days', '30days', 'this_month', 'last_month', 'this_year', '1year', 'custom'], true)) {
            $dateFilter = 'all';
        }
        // Preserve bookmarked legacy custom ranges without a date_filter parameter.
        if (! $request->filled('date_filter') && ($request->filled('from_date') || $request->filled('to_date'))) {
            $dateFilter = 'custom';
        }

        return [
            'status' => in_array($status, ['all', ...Order::STATUSES, 'pending_verification', 'awaiting_sourcing'], true) ? $status : 'all',
            'q' => trim($data['q'] ?? ''),
            'method' => in_array($method, Order::PAYMENT_METHODS, true) ? $method : '',
            'payment_status' => in_array($paymentStatus, Order::PAYMENT_STATUSES, true) ? $paymentStatus : '',
            'shipping_zone' => in_array($shippingZone, Order::SHIPPING_ZONES, true) ? $shippingZone : '',
            'date_filter' => $dateFilter,
            'from_date' => $dateFilter === 'custom' ? ($data['from_date'] ?? '') : '',
            'to_date' => $dateFilter === 'custom' ? ($data['to_date'] ?? '') : '',
            'sort' => in_array($data['sort'] ?? '', ['newest', 'oldest', 'total_desc', 'total_asc'], true) ? $data['sort'] : 'newest',
            'per_page' => in_array((int) ($data['per_page'] ?? 15), [15, 25, 50, 100], true) ? (int) ($data['per_page'] ?? 15) : 15,
        ];
    }

    /** Base query deliberately excludes the selected segment for consistent counts. */
    public function query(array $filters): Builder
    {
        $query = Order::query();
        if ($filters['method'] !== '') {
            $query->where('payment_method', $filters['method']);
        }
        if (($filters['payment_status'] ?? '') !== '') {
            $query->where('payment_status', $filters['payment_status']);
        }
        if (($filters['shipping_zone'] ?? '') !== '') {
            $query->where('shipping_zone', $filters['shipping_zone']);
        }
        if ($filters['q'] !== '') {
            $term = $filters['q'];
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
            $pattern = '%'.$escaped.'%';
            $normalizedPhone = BdPhoneValidator::isValid($term)
                ? BdPhoneValidator::normalize($term)
                : CustomerCrmService::normalizePhone($term);

            $query->where(function (Builder $query) use ($pattern, $normalizedPhone) {
                $query->whereRaw("order_number LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("customer_name LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("customer_phone LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("customer_email LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("payment_txn_id LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("payment_sender_number LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("courier_tracking_code LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("courier_consignment_id LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereHas('items', fn (Builder $items) => $items->whereRaw("product_name LIKE ? ESCAPE '!'", [$pattern]));
                if ($normalizedPhone !== '') {
                    $query->orWhere('customer_phone', $normalizedPhone);
                }
            });
        }
        $today = now('Asia/Dhaka')->startOfDay();
        [$from, $until] = match ($filters['date_filter']) {
            'today' => [$today->copy(), $today->copy()->addDay()],
            'yesterday' => [$today->copy()->subDay(), $today->copy()],
            '7days' => [$today->copy()->subDays(6), $today->copy()->addDay()],
            '30days' => [$today->copy()->subDays(29), $today->copy()->addDay()],
            'this_month' => [$today->copy()->startOfMonth(), $today->copy()->addDay()],
            'last_month' => [$today->copy()->startOfMonth()->subMonth(), $today->copy()->startOfMonth()],
            'this_year' => [$today->copy()->startOfYear(), $today->copy()->addDay()],
            '1year' => [$today->copy()->subYear(), $today->copy()->addDay()],
            'custom' => [
                $filters['from_date'] !== '' ? Carbon::parse($filters['from_date'], 'Asia/Dhaka')->startOfDay() : null,
                $filters['to_date'] !== '' ? Carbon::parse($filters['to_date'], 'Asia/Dhaka')->startOfDay()->addDay() : null,
            ],
            default => [null, null],
        };
        if ($from) {
            $query->where('created_at', '>=', $from->utc());
        }
        if ($until) {
            $query->where('created_at', '<', $until->utc());
        }

        return $query;
    }

    public function segment(Builder $query, string $status): Builder
    {
        if ($status === 'awaiting_sourcing') {
            return $query->awaitingSourcing();
        }
        if ($status === 'pending_verification') {
            return $query->awaitingPaymentVerification();
        }
        if (in_array($status, Order::STATUSES, true)) {
            $query->where('status', $status);
        }

        return $query;
    }

    public function sort(Builder $query, string $sort): Builder
    {
        match ($sort) {
            'oldest' => $query->oldest('created_at')->orderBy('id'),
            'total_desc' => $query->orderByDesc('total')->latest('id'),
            'total_asc' => $query->orderBy('total')->latest('id'),
            default => $query->latest('created_at')->latest('id'),
        };

        return $query;
    }
}
