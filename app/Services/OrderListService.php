<?php

namespace App\Services;

use App\Models\Order;
use App\Support\BdPhoneValidator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class OrderListService
{
    public const COURIER_FILTERS = ['dispatched', 'unassigned', 'steadfast', 'pathao', 'redx'];

    public const SOURCING_FILTERS = ['ready', 'awaiting'];

    public const ALLOCATION_FILTERS = ['partial', 'unallocated'];

    public const SLA_FILTERS = ['over_24h', 'over_72h'];

    public const DISPATCH_FILTERS = ['ready_to_ship', 'pickup_ready', 'payment_hold', 'assigned'];

    public const TRANSIT_FILTERS = ['tracked', 'manual', 'cod_due', 'hold'];

    public const SETTLEMENT_FILTERS = ['settled', 'unsettled', 'unsettled_cod', 'courier', 'pickup'];

    public const CLOSURE_FILTERS = ['refund_review', 'courier_return', 'payment_rejected', 'manual'];

    public const VERIFICATION_FILTERS = ['has_trx', 'missing_trx', 'duplicate_trx', 'in_fulfilment'];

    public const PACK_SIZE_FILTERS = ['single', 'multi'];

    public function filters(Request $request): array
    {
        $data = $request->validate([
            'status' => ['nullable', 'string'],
            'q' => ['nullable', 'string', 'max:200'],
            'method' => ['nullable', 'string'],
            'payment_status' => ['nullable', 'string'],
            'shipping_zone' => ['nullable', 'string'],
            'courier' => ['nullable', 'string'],
            'sourcing' => ['nullable', 'string'],
            'supplier_id' => ['nullable', 'string'],
            'allocation' => ['nullable', 'string'],
            'sla' => ['nullable', 'string'],
            'dispatch' => ['nullable', 'string'],
            'transit' => ['nullable', 'string'],
            'settlement' => ['nullable', 'string'],
            'closure' => ['nullable', 'string'],
            'verification' => ['nullable', 'string'],
            'pack_size' => ['nullable', 'string'],
            'date_filter' => ['nullable', 'string'],
            'from_date' => ['nullable', 'date_format:Y-m-d'],
            'to_date' => ['nullable', 'date_format:Y-m-d', Rule::when($request->filled('from_date'), ['after_or_equal:from_date'])],
            'sort' => ['nullable', 'string'],
            'per_page' => ['nullable', 'integer'],
        ]);
        $status = $data['status'] ?? 'all';
        $method = $data['method'] ?? '';
        $paymentStatus = $data['payment_status'] ?? '';
        $shippingZone = $data['shipping_zone'] ?? '';
        $courier = $data['courier'] ?? '';
        $sourcing = $data['sourcing'] ?? '';
        $rawSupplier = trim((string) ($data['supplier_id'] ?? ''));
        $supplierId = $rawSupplier === 'unassigned'
            ? 'unassigned'
            : (ctype_digit($rawSupplier) && (int) $rawSupplier > 0 ? (string) (int) $rawSupplier : '');
        $allocation = $data['allocation'] ?? '';
        $sla = $data['sla'] ?? '';
        $dispatch = $data['dispatch'] ?? '';
        $transit = $data['transit'] ?? '';
        $settlement = $data['settlement'] ?? '';
        $closure = $data['closure'] ?? '';
        $verification = $data['verification'] ?? '';
        $packSize = $data['pack_size'] ?? '';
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
            'courier' => in_array($courier, self::COURIER_FILTERS, true) ? $courier : '',
            'sourcing' => in_array($sourcing, self::SOURCING_FILTERS, true) ? $sourcing : '',
            'supplier_id' => $supplierId,
            'allocation' => in_array($allocation, self::ALLOCATION_FILTERS, true) ? $allocation : '',
            'sla' => in_array($sla, self::SLA_FILTERS, true) ? $sla : '',
            'dispatch' => in_array($dispatch, self::DISPATCH_FILTERS, true) ? $dispatch : '',
            'transit' => in_array($transit, self::TRANSIT_FILTERS, true) ? $transit : '',
            'settlement' => in_array($settlement, self::SETTLEMENT_FILTERS, true) ? $settlement : '',
            'closure' => in_array($closure, self::CLOSURE_FILTERS, true) ? $closure : '',
            'verification' => in_array($verification, self::VERIFICATION_FILTERS, true) ? $verification : '',
            'pack_size' => in_array($packSize, self::PACK_SIZE_FILTERS, true) ? $packSize : '',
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
        if (($filters['courier'] ?? '') !== '') {
            $courier = $filters['courier'];
            if ($courier === 'unassigned') {
                $query->where(fn (Builder $q) => $q->whereNull('courier_provider')->orWhere('courier_provider', ''));
            } elseif ($courier === 'dispatched') {
                $query->whereNotNull('courier_provider')->where('courier_provider', '!=', '');
            } else {
                $query->where('courier_provider', $courier);
            }
        }
        if (($filters['sourcing'] ?? '') !== '') {
            if ($filters['sourcing'] === 'awaiting') {
                $query->awaitingSourcing();
            } elseif ($filters['sourcing'] === 'ready') {
                $query->where('status', '!=', 'cancelled')->whereDoesntHave('items', fn (Builder $items) => $items
                    ->where('sourcing_required', true)->whereColumn('reserved_stock_quantity', '<', 'quantity'));
            }
        }
        if (($filters['supplier_id'] ?? '') !== '') {
            $supplierId = $filters['supplier_id'];
            if ($supplierId === 'unassigned') {
                $query->whereHas('items', fn (Builder $items) => $items->where(fn (Builder $inner) => $inner
                    ->whereNull('product_id')
                    ->orWhereHas('product', fn (Builder $product) => $product->whereNull('supplier_id'))));
            } else {
                $query->whereHas('items.product', fn (Builder $product) => $product->where('supplier_id', (int) $supplierId));
            }
        }
        if (($filters['allocation'] ?? '') !== '') {
            if ($filters['allocation'] === 'partial') {
                $query->awaitingSourcing()->whereHas('items', fn (Builder $items) => $items->where('reserved_stock_quantity', '>', 0));
            } elseif ($filters['allocation'] === 'unallocated') {
                $query->awaitingSourcing()->whereDoesntHave('items', fn (Builder $items) => $items->where('reserved_stock_quantity', '>', 0));
            }
        }
        if (($filters['sla'] ?? '') === 'over_24h') {
            $query->where('created_at', '<=', now()->subHours(24));
        } elseif (($filters['sla'] ?? '') === 'over_72h') {
            $query->where('created_at', '<=', now()->subHours(72));
        }
        if (($filters['transit'] ?? '') !== '') {
            if ($filters['transit'] === 'tracked') {
                $query->whereNotNull('courier_tracking_code')->where('courier_tracking_code', '!=', '');
            } elseif ($filters['transit'] === 'manual') {
                $query->where(fn (Builder $q) => $q->whereNull('courier_tracking_code')->orWhere('courier_tracking_code', ''));
            } elseif ($filters['transit'] === 'cod_due') {
                $query->where('status', '!=', 'cancelled')
                    ->where(fn (Builder $q) => $q->whereIn('payment_method', ['cod', 'cash'])->orWhere('payment_status', 'pending'));
            } elseif ($filters['transit'] === 'hold') {
                $query->where(fn (Builder $q) => $q
                    ->whereRaw("LOWER(COALESCE(courier_status, '')) LIKE ?", ['%hold%'])
                    ->orWhereRaw("LOWER(COALESCE(courier_status, '')) LIKE ?", ['%fail%'])
                    ->orWhereRaw("LOWER(COALESCE(courier_status, '')) LIKE ?", ['%partial%'])
                    ->orWhereRaw("LOWER(COALESCE(courier_status, '')) LIKE ?", ['%return%'])
                    ->orWhereRaw("LOWER(COALESCE(courier_status, '')) LIKE ?", ['%cancel%'])
                    ->orWhere('created_at', '<=', now()->subHours(72)));
            }
        }
        if (($filters['dispatch'] ?? '') !== '') {
            if ($filters['dispatch'] === 'ready_to_ship') {
                $query->where('status', '!=', 'cancelled')
                    ->where(fn (Builder $q) => $q->whereNull('shipping_zone')->orWhere('shipping_zone', '!=', 'pickup'))
                    ->where(fn (Builder $q) => $q->whereNull('courier_tracking_code')->orWhere('courier_tracking_code', ''))
                    ->where(fn (Builder $q) => $q->whereNull('courier_provider')->orWhere('courier_provider', ''))
                    ->where(fn (Builder $q) => $q->where('payment_status', 'verified')->orWhereIn('payment_method', ['cod', 'cash']));
            } elseif ($filters['dispatch'] === 'pickup_ready') {
                $query->where('status', '!=', 'cancelled')
                    ->where('shipping_zone', 'pickup')
                    ->where(fn (Builder $q) => $q->where('payment_status', 'verified')->orWhereIn('payment_method', ['cod', 'cash']));
            } elseif ($filters['dispatch'] === 'payment_hold') {
                $query->where('status', '!=', 'cancelled')
                    ->where('payment_status', 'pending')
                    ->whereNotIn('payment_method', ['cod', 'cash']);
            } elseif ($filters['dispatch'] === 'assigned') {
                $query->where(fn (Builder $q) => $q
                    ->where(fn (Builder $sub) => $sub->whereNotNull('courier_tracking_code')->where('courier_tracking_code', '!=', ''))
                    ->orWhere(fn (Builder $sub) => $sub->whereNotNull('courier_provider')->where('courier_provider', '!=', '')));
            }
        }
        if (($filters['settlement'] ?? '') !== '') {
            if ($filters['settlement'] === 'settled') {
                $query->where('payment_status', 'verified');
            } elseif ($filters['settlement'] === 'unsettled') {
                $query->where('payment_status', 'pending');
            } elseif ($filters['settlement'] === 'unsettled_cod') {
                $query->where('payment_status', 'pending')->whereIn('payment_method', ['cod', 'cash']);
            } elseif ($filters['settlement'] === 'courier') {
                $query->where(fn (Builder $q) => $q
                    ->where(fn (Builder $sub) => $sub->whereNotNull('courier_tracking_code')->where('courier_tracking_code', '!=', ''))
                    ->orWhere(fn (Builder $sub) => $sub->whereNotNull('courier_provider')->where('courier_provider', '!=', '')));
            } elseif ($filters['settlement'] === 'pickup') {
                $query->where('shipping_zone', 'pickup');
            }
        }
        if (($filters['closure'] ?? '') !== '') {
            if ($filters['closure'] === 'refund_review') {
                $query->where('payment_status', 'verified');
            } elseif ($filters['closure'] === 'courier_return') {
                $query->where(fn (Builder $q) => $q
                    ->where(fn (Builder $sub) => $sub->whereNotNull('courier_tracking_code')->where('courier_tracking_code', '!=', ''))
                    ->orWhere(fn (Builder $sub) => $sub->whereNotNull('courier_provider')->where('courier_provider', '!=', '')));
            } elseif ($filters['closure'] === 'payment_rejected') {
                $query->where('payment_status', 'rejected');
            } elseif ($filters['closure'] === 'manual') {
                $query->where('payment_status', 'pending')
                    ->where(fn (Builder $q) => $q->whereNull('courier_tracking_code')->orWhere('courier_tracking_code', ''))
                    ->where(fn (Builder $q) => $q->whereNull('courier_provider')->orWhere('courier_provider', ''));
            }
        }
        if (($filters['verification'] ?? '') !== '') {
            if ($filters['verification'] === 'has_trx') {
                $query->whereNotNull('payment_txn_id')->whereRaw("TRIM(payment_txn_id) != ''");
            } elseif ($filters['verification'] === 'missing_trx') {
                $query->where(fn (Builder $q) => $q->whereNull('payment_txn_id')->orWhereRaw("TRIM(payment_txn_id) = ''"));
            } elseif ($filters['verification'] === 'duplicate_trx') {
                $dups = $this->duplicateNormalizedTxnIds();
                if ($dups === []) {
                    $query->whereRaw('1 = 0');
                } else {
                    $query->whereNotNull('payment_txn_id')
                        ->whereIn(DB::raw('LOWER(TRIM(payment_txn_id))'), $dups);
                }
            } elseif ($filters['verification'] === 'in_fulfilment') {
                $query->whereIn('status', ['confirmed', 'processing', 'shipped']);
            }
        }
        if (($filters['pack_size'] ?? '') !== '') {
            if ($filters['pack_size'] === 'single') {
                $query->has('items', '=', 1);
            } elseif ($filters['pack_size'] === 'multi') {
                $query->has('items', '>', 1);
            }
        }
        if ($filters['q'] !== '') {
            $fullNormalizedPhone = BdPhoneValidator::isValid($filters['q'])
                ? BdPhoneValidator::normalize($filters['q'])
                : '';
            $tokens = preg_split('/\s+/', $filters['q'], -1, PREG_SPLIT_NO_EMPTY) ?: [];

            $query->where(function (Builder $searchScope) use ($tokens, $fullNormalizedPhone) {
                if ($fullNormalizedPhone !== '') {
                    $searchScope->where('customer_phone', $fullNormalizedPhone);
                }

                $tokenMatcher = function (Builder $tokenScope) use ($tokens): void {
                    foreach ($tokens as $term) {
                        $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
                        $pattern = '%'.$escaped.'%';
                        $normalizedPhone = BdPhoneValidator::isValid($term)
                            ? BdPhoneValidator::normalize($term)
                            : CustomerCrmService::normalizePhone($term);

                        $tokenScope->where(function (Builder $inner) use ($pattern, $normalizedPhone) {
                            $inner->whereRaw("order_number LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("customer_name LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("customer_phone LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("customer_email LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("city LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("postal_code LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("shipping_address LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("delivery_note LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("internal_note LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("coupon_code LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("payment_txn_id LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("payment_sender_number LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("courier_tracking_code LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("courier_consignment_id LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("courier_status LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereHas('items', function (Builder $items) use ($pattern) {
                                    $items->whereRaw("product_name LIKE ? ESCAPE '!'", [$pattern])
                                        ->orWhereRaw("variant LIKE ? ESCAPE '!'", [$pattern])
                                        ->orWhereHas('product', fn (Builder $product) => $product
                                            ->whereRaw("sku LIKE ? ESCAPE '!'", [$pattern])
                                            ->orWhereHas('supplier', fn (Builder $supplier) => $supplier
                                                ->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                                                ->orWhereRaw("supplier_code LIKE ? ESCAPE '!'", [$pattern])));
                                });
                            if ($normalizedPhone !== '') {
                                $inner->orWhere('customer_phone', $normalizedPhone)
                                    ->orWhere('payment_sender_number', $normalizedPhone);
                            }
                        });
                    }
                };

                if ($fullNormalizedPhone !== '') {
                    $searchScope->orWhere($tokenMatcher);
                } else {
                    $tokenMatcher($searchScope);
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

    public function normalizeTxnId(?string $value): string
    {
        return mb_strtolower(trim((string) $value));
    }

    /**
     * Return counts keyed by lowercase trimmed TrxID for candidates appearing on orders.
     *
     * @param  array<int, string>  $normalizedTxns
     * @return array<string, int>
     */
    public function transactionOccurrenceCounts(array $normalizedTxns): array
    {
        $unique = array_values(array_unique(array_filter($normalizedTxns, fn ($v) => $v !== '')));
        if ($unique === []) {
            return [];
        }

        return DB::table('orders')
            ->selectRaw('LOWER(TRIM(payment_txn_id)) as norm_txn, COUNT(*) as agg')
            ->whereNotNull('payment_txn_id')
            ->whereIn(DB::raw('LOWER(TRIM(payment_txn_id))'), $unique)
            ->groupByRaw('LOWER(TRIM(payment_txn_id))')
            ->pluck('agg', 'norm_txn')
            ->map(fn ($count) => (int) $count)
            ->all();
    }

    /** @return array<int, string> */
    public function duplicateNormalizedTxnIds(?array $scopedNormalizedTxns = null): array
    {
        $query = DB::table('orders')
            ->selectRaw('LOWER(TRIM(payment_txn_id)) as norm_txn')
            ->whereNotNull('payment_txn_id')
            ->whereRaw("TRIM(payment_txn_id) != ''");

        if ($scopedNormalizedTxns !== null) {
            $unique = array_values(array_unique(array_filter($scopedNormalizedTxns, fn ($v) => $v !== '')));
            if ($unique === []) {
                return [];
            }
            $query->whereIn(DB::raw('LOWER(TRIM(payment_txn_id))'), $unique);
        }

        return $query
            ->groupByRaw('LOWER(TRIM(payment_txn_id))')
            ->havingRaw('COUNT(*) > 1')
            ->pluck('norm_txn')
            ->map(fn ($v) => (string) $v)
            ->all();
    }
}
