<?php

namespace App\Services;

use App\Models\AbandonedCheckout;
use App\Models\BdCourierCheck;
use App\Models\BlockedPhone;
use App\Models\User;
use App\Support\BdPhoneValidator;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class CustomerCrmService
{
    public const SEGMENTS = ['all', 'registered', 'guest', 'repeat', 'no_orders', 'inactive'];

    public const RISK_FILTERS = ['open_orders', 'high_cancel', 'blocked'];

    public const ACCOUNT_STATUS_FILTERS = ['active', 'inactive', 'verified', 'unverified', 'pending_approval'];

    public const JOINED_FILTERS = ['today', '7d', '30d', 'older_30d', 'older_90d'];

    public const GUEST_STAGE_FILTERS = ['repeat', 'first_time', 'multi_order', 'missing_phone'];

    public const BUYER_TYPE_FILTERS = ['registered', 'guest'];

    public const REPEAT_TIER_FILTERS = ['vip_5plus', 'loyal_3plus'];

    public const MIN_SPENT_FILTERS = [1000, 5000, 10000, 25000];

    public const PHONE_STATUS_FILTERS = ['callable', 'missing_phone'];

    public const ABANDONED_FILTERS = ['open'];

    public const INACTIVE_REASON_FILTERS = ['pending_approval', 'unverified', 'deactivated_buyers'];

    public function filters(Request $request): array
    {
        $data = $request->validate([
            'q' => ['nullable', 'string', 'max:200'], 'segment' => ['nullable', 'string'],
            'activity' => ['nullable', 'string'], 'risk' => ['nullable', 'string'],
            'account_status' => ['nullable', 'string'], 'joined' => ['nullable', 'string'],
            'guest_stage' => ['nullable', 'string'], 'buyer_type' => ['nullable', 'string'],
            'repeat_tier' => ['nullable', 'string'], 'min_spent' => ['nullable', 'integer'],
            'phone_status' => ['nullable', 'string'], 'abandoned' => ['nullable', 'string'],
            'inactive_reason' => ['nullable', 'string'],
            'sort' => ['nullable', 'string'], 'per_page' => ['nullable', 'integer'],
        ]);
        $minSpent = (int) ($data['min_spent'] ?? 0);

        return [
            'q' => trim($data['q'] ?? ''),
            'segment' => in_array($data['segment'] ?? '', self::SEGMENTS, true) ? $data['segment'] : 'all',
            'activity' => in_array($data['activity'] ?? '', ['recent', 'dormant'], true) ? $data['activity'] : '',
            'risk' => in_array($data['risk'] ?? '', self::RISK_FILTERS, true) ? $data['risk'] : '',
            'account_status' => in_array($data['account_status'] ?? '', self::ACCOUNT_STATUS_FILTERS, true) ? $data['account_status'] : '',
            'joined' => in_array($data['joined'] ?? '', self::JOINED_FILTERS, true) ? $data['joined'] : '',
            'guest_stage' => in_array($data['guest_stage'] ?? '', self::GUEST_STAGE_FILTERS, true) ? $data['guest_stage'] : '',
            'buyer_type' => in_array($data['buyer_type'] ?? '', self::BUYER_TYPE_FILTERS, true) ? $data['buyer_type'] : '',
            'repeat_tier' => in_array($data['repeat_tier'] ?? '', self::REPEAT_TIER_FILTERS, true) ? $data['repeat_tier'] : '',
            'min_spent' => in_array($minSpent, self::MIN_SPENT_FILTERS, true) ? $minSpent : '',
            'phone_status' => in_array($data['phone_status'] ?? '', self::PHONE_STATUS_FILTERS, true) ? $data['phone_status'] : '',
            'abandoned' => in_array($data['abandoned'] ?? '', self::ABANDONED_FILTERS, true) ? $data['abandoned'] : '',
            'inactive_reason' => in_array($data['inactive_reason'] ?? '', self::INACTIVE_REASON_FILTERS, true) ? $data['inactive_reason'] : '',
            'sort' => in_array($data['sort'] ?? '', ['recent', 'spent', 'delivered', 'aov', 'orders', 'name', 'registered', 'registered_oldest'], true) ? $data['sort'] : 'recent',
            'per_page' => in_array((int) ($data['per_page'] ?? 20), [20, 50, 100], true) ? (int) ($data['per_page'] ?? 20) : 20,
        ];
    }

    public static function normalizePhone(string $phone): string
    {
        $phone = str_replace([' ', '+', '-', '(', ')', '.', "\t", "\r", "\n"], '', $phone);
        if (! preg_match('/^[0-9]{7,15}$/', $phone)) return '';
        if (strlen($phone) === 15 && str_starts_with($phone, '0088')) return substr($phone, 4);
        return strlen($phone) === 13 && str_starts_with($phone, '88') ? substr($phone, 2) : $phone;
    }

    private function phoneSql(string $column): string
    {
        $clean = "COALESCE({$column}, '')";
        foreach ([' ', '+', '-', '(', ')', '.'] as $character) $clean = "REPLACE({$clean}, '{$character}', '')";
        foreach ([9, 10, 13] as $character) $clean = "REPLACE({$clean}, CHAR({$character}), '')";
        $valid = DB::getDriverName() === 'sqlite' ? "{$clean} NOT GLOB '*[^0-9]*'" : "{$clean} REGEXP '^[0-9]+$'";
        return "CASE WHEN LENGTH({$clean}) BETWEEN 7 AND 15 AND {$valid} THEN CASE WHEN LENGTH({$clean}) = 15 AND SUBSTR({$clean}, 1, 4) = '0088' THEN SUBSTR({$clean}, 5) WHEN LENGTH({$clean}) = 13 AND SUBSTR({$clean}, 1, 2) = '88' THEN SUBSTR({$clean}, 3) ELSE {$clean} END ELSE '' END";
    }

    private function accounts(): Builder
    {
        return DB::table('users')
            ->whereNotIn(DB::raw("LOWER(TRIM(COALESCE(role, 'customer')))"), User::STAFF_ROLES)
            ->whereNotExists(function ($query) {
                $query->selectRaw('1')
                    ->from('roles')
                    ->whereColumn('roles.key', 'users.role');
            })
            ->select('id as account_id', 'name', 'username', 'phone', 'email', 'address', 'city', 'postal_code', 'is_active', 'email_verified_at', 'created_at as registered_at')
            ->selectRaw($this->phoneSql('phone').' AS phone_key');
    }

    private function uniquePhones(): Builder
    {
        return DB::query()->fromSub($this->accounts(), 'accounts')->where('phone_key', '!=', '')
            ->selectRaw('phone_key, MIN(account_id) AS account_id')->groupBy('phone_key')->havingRaw('COUNT(*) = 1');
    }

    /** Staff-created orders belong to the buyer, never to the staff account. */
    public function identifiedOrders(): Builder
    {
        $orders = DB::table('orders as o')->select('o.*')->selectRaw($this->phoneSql('o.customer_phone').' AS phone_key');
        $linked = DB::query()->fromSub($orders, 'o')
            ->leftJoinSub($this->accounts(), 'owner', 'o.user_id', '=', 'owner.account_id')
            ->leftJoinSub($this->uniquePhones(), 'matched', 'o.phone_key', '=', 'matched.phone_key')
            ->select('o.*')->selectRaw('COALESCE(owner.account_id, matched.account_id) AS crm_account_id');
        return DB::query()->fromSub($linked, 'linked')->select('linked.*')
            ->selectRaw("CASE WHEN crm_account_id IS NULL THEN phone_key ELSE NULL END AS guest_phone")
            ->selectRaw("CASE WHEN crm_account_id IS NULL AND phone_key = '' THEN id ELSE NULL END AS guest_order_id");
    }

    private function history(): Builder
    {
        return DB::query()->fromSub($this->identifiedOrders(), 'history')
            ->select('crm_account_id', 'guest_phone', 'guest_order_id')
            ->selectRaw("COUNT(*) AS orders_count, SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_count, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_count, SUM(CASE WHEN status NOT IN ('cancelled', 'delivered') THEN 1 ELSE 0 END) AS open_count")
            ->selectRaw("SUM(CASE WHEN status = 'delivered' THEN total ELSE 0 END) AS total_spent, SUM(CASE WHEN status NOT IN ('cancelled', 'delivered') THEN total ELSE 0 END) AS open_value")
            ->selectRaw("MIN(created_at) AS first_order_at, MAX(created_at) AS last_order_at, MAX(id) AS last_order_id, MAX(CASE WHEN status = 'delivered' THEN id ELSE NULL END) AS last_delivered_order_id, MAX(CASE WHEN NULLIF(TRIM(customer_email), '') IS NOT NULL THEN id ELSE NULL END) AS email_order_id")
            ->groupBy('crm_account_id', 'guest_phone', 'guest_order_id');
    }

    public function customers(): Builder
    {
        $accounts = DB::query()->fromSub($this->accounts(), 'a')
            ->leftJoinSub($this->history(), 'h', 'a.account_id', '=', 'h.crm_account_id')
            ->select('a.account_id', 'a.name as customer_name', 'a.username', 'a.phone as customer_phone', 'a.email as customer_email', 'a.address', 'a.city', 'a.postal_code', 'a.is_active', 'a.email_verified_at', 'a.registered_at', 'a.phone_key')
            ->selectRaw('NULL AS guest_phone, NULL AS guest_order_id');
        $guests = DB::query()->fromSub($this->history(), 'h')->whereNull('h.crm_account_id')
            ->join('orders as latest', 'h.last_order_id', '=', 'latest.id')
            ->leftJoin('orders as contact', 'h.email_order_id', '=', 'contact.id')
            ->selectRaw('NULL AS account_id')->addSelect('latest.customer_name')->selectRaw('NULL AS username')->addSelect('latest.customer_phone', 'contact.customer_email', 'latest.shipping_address as address', 'latest.city', 'latest.postal_code')
            ->selectRaw('NULL AS is_active, NULL AS email_verified_at, NULL AS registered_at, h.guest_phone AS phone_key')
            ->addSelect('h.guest_phone', 'h.guest_order_id');
        foreach ([$accounts, $guests] as $query) {
            foreach (['orders_count', 'delivered_count', 'cancelled_count', 'open_count', 'total_spent', 'open_value'] as $field) $query->selectRaw("COALESCE(h.{$field}, 0) AS {$field}");
            $query->addSelect('h.first_order_at', 'h.last_order_at', 'h.last_order_id', 'h.last_delivered_order_id');
            $query->selectRaw('CASE WHEN COALESCE(h.delivered_count, 0) > 0 THEN (COALESCE(h.total_spent, 0) * 1.0 / h.delivered_count) ELSE 0 END AS avg_order_value');
        }
        return DB::query()->fromSub($accounts->unionAll($guests), 'customers');
    }

    public function filtered(array $filters, bool $canViewAbandonedCarts = false): Builder
    {
        $query = $this->customers();
        if ($filters['q'] !== '') {
            $tokens = preg_split('/\s+/', $filters['q'], -1, PREG_SPLIT_NO_EMPTY) ?: [];
            foreach ($tokens as $term) {
                $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
                $pattern = '%'.$escaped.'%';
                $phone = self::normalizePhone($term);
                $digits = preg_replace('/\D+/', '', $term) ?: '';

                $orderUserIds = [];
                $orderPhones = [];
                $orderIds = [];
                if (strlen($term) >= 3) {
                    $orderMatches = DB::table('orders')
                        ->where(function ($sub) use ($pattern): void {
                            $sub->whereRaw("orders.order_number LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("orders.coupon_code LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereExists(function ($itemSub) use ($pattern): void {
                                    $itemSub->selectRaw('1')
                                        ->from('order_items')
                                        ->leftJoin('products', 'products.id', '=', 'order_items.product_id')
                                        ->whereColumn('order_items.order_id', 'orders.id')
                                        ->where(function ($productQuery) use ($pattern): void {
                                            $productQuery->whereRaw("order_items.product_name LIKE ? ESCAPE '!'", [$pattern])
                                                ->orWhereRaw("products.sku LIKE ? ESCAPE '!'", [$pattern]);
                                        });
                                });
                        })
                        ->limit(50)
                        ->get(['orders.id', 'orders.user_id', 'orders.customer_phone']);
                    foreach ($orderMatches as $match) {
                        $orderIds[] = (int) $match->id;
                        if ($match->user_id) {
                            $orderUserIds[] = (int) $match->user_id;
                        }
                        $normalizedOrderPhone = self::normalizePhone((string) ($match->customer_phone ?? ''));
                        if ($normalizedOrderPhone !== '') {
                            $orderPhones[] = $normalizedOrderPhone;
                        }
                    }

                    if (Schema::hasTable('customer_notes')) {
                        $noteKeys = DB::table('customer_notes')
                            ->whereRaw("body LIKE ? ESCAPE '!'", [$pattern])
                            ->limit(50)
                            ->pluck('customer_key');
                        foreach ($noteKeys as $noteKey) {
                            $noteKey = (string) $noteKey;
                            if (preg_match('/^account-(\d+)$/', $noteKey, $m)) {
                                $orderUserIds[] = (int) $m[1];
                            } elseif (preg_match('/^phone-([0-9]{7,15})$/', $noteKey, $m)) {
                                $normNotePhone = self::normalizePhone($m[1]);
                                if ($normNotePhone !== '') {
                                    $orderPhones[] = $normNotePhone;
                                }
                            } elseif (preg_match('/^order-(\d+)$/', $noteKey, $m)) {
                                $orderIds[] = (int) $m[1];
                            }
                        }
                    }

                    $orderUserIds = array_values(array_unique($orderUserIds));
                    $orderPhones = array_values(array_unique($orderPhones));
                    $orderIds = array_values(array_unique($orderIds));
                }

                $query->where(function ($sub) use ($term, $pattern, $phone, $digits, $orderUserIds, $orderPhones, $orderIds): void {
                    $sub->whereRaw("customer_name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("username LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_phone LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_email LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("city LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("address LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("postal_code LIKE ? ESCAPE '!'", [$pattern]);
                    if (preg_match('/^(?:account-|#)(\d+)$/i', $term, $accountMatch)) {
                        $sub->orWhere('account_id', (int) $accountMatch[1]);
                    } elseif (preg_match('/^phone-([0-9]{7,15})$/i', $term, $phoneKeyMatch)) {
                        $normalizedKeyPhone = self::normalizePhone($phoneKeyMatch[1]);
                        if ($normalizedKeyPhone !== '') {
                            $sub->orWhere('phone_key', $normalizedKeyPhone);
                        }
                    } elseif (preg_match('/^order-(\d+)$/i', $term, $guestOrderMatch)) {
                        $sub->orWhere('guest_order_id', (int) $guestOrderMatch[1]);
                    }
                    if ($phone !== '') {
                        $sub->orWhere('phone_key', $phone);
                    } elseif (strlen($digits) >= 4) {
                        $sub->orWhere('phone_key', 'like', '%'.$digits.'%');
                    }
                    if ($orderUserIds !== []) {
                        $sub->orWhereIn('account_id', $orderUserIds);
                    }
                    if ($orderPhones !== []) {
                        $sub->orWhereIn('phone_key', $orderPhones);
                    }
                    if ($orderIds !== []) {
                        $sub->orWhereIn('guest_order_id', $orderIds);
                    }
                });
            }
        }
        if ($filters['activity'] === 'recent') $query->where('last_order_at', '>=', now()->subDays(30));
        if ($filters['activity'] === 'dormant') $query->where('last_order_at', '<', now()->subDays(90));
        match ($filters['guest_stage'] ?? '') {
            'repeat' => $query->where('delivered_count', '>=', 2),
            'first_time' => $query->where('orders_count', '=', 1),
            'multi_order' => $query->where('orders_count', '>=', 2),
            'missing_phone' => $query->whereNull('account_id')->where('phone_key', '=', ''),
            default => null,
        };
        match ($filters['buyer_type'] ?? '') {
            'registered' => $query->whereNotNull('account_id'),
            'guest' => $query->whereNull('account_id'),
            default => null,
        };
        match ($filters['repeat_tier'] ?? '') {
            'vip_5plus' => $query->where('delivered_count', '>=', 5),
            'loyal_3plus' => $query->where('delivered_count', '>=', 3),
            default => null,
        };
        if ((int) ($filters['min_spent'] ?? 0) > 0) {
            $query->where('total_spent', '>=', (int) $filters['min_spent']);
        }
        match ($filters['account_status'] ?? '') {
            'active' => $query->whereNotNull('account_id')->where('is_active', true),
            'inactive' => $query->whereNotNull('account_id')->where('is_active', false),
            'verified' => $query->whereNotNull('account_id')->whereNotNull('email_verified_at'),
            'unverified' => $query->whereNotNull('account_id')->whereNull('email_verified_at'),
            'pending_approval' => $query->whereNotNull('account_id')->where('is_active', false)->whereNotNull('email_verified_at'),
            default => null,
        };
        match ($filters['joined'] ?? '') {
            'today' => $query->whereNotNull('account_id')->where('registered_at', '>=', now('Asia/Dhaka')->startOfDay()->utc()->toDateTimeString()),
            '7d' => $query->whereNotNull('account_id')->where('registered_at', '>=', now('Asia/Dhaka')->subDays(7)->startOfDay()->utc()->toDateTimeString()),
            '30d' => $query->whereNotNull('account_id')->where('registered_at', '>=', now('Asia/Dhaka')->subDays(30)->startOfDay()->utc()->toDateTimeString()),
            'older_30d' => $query->whereNotNull('account_id')->where('registered_at', '<', now('Asia/Dhaka')->subDays(30)->startOfDay()->utc()->toDateTimeString()),
            'older_90d' => $query->whereNotNull('account_id')->where('registered_at', '<', now('Asia/Dhaka')->subDays(90)->startOfDay()->utc()->toDateTimeString()),
            default => null,
        };
        match ($filters['phone_status'] ?? '') {
            'callable' => $query->where('phone_key', '!=', ''),
            'missing_phone' => $query->where('phone_key', '=', ''),
            default => null,
        };
        match ($filters['inactive_reason'] ?? '') {
            'pending_approval' => $query->whereNotNull('account_id')->where('is_active', false)->whereNotNull('email_verified_at')->where('orders_count', 0),
            'unverified' => $query->whereNotNull('account_id')->where('is_active', false)->whereNull('email_verified_at'),
            'deactivated_buyers' => $query->whereNotNull('account_id')->where('is_active', false)->where('orders_count', '>', 0),
            default => null,
        };
        if ($canViewAbandonedCarts && ($filters['abandoned'] ?? '') === 'open') {
            $abandonedPhones = $this->activeAbandonedNormalizedPhones();
            if ($abandonedPhones === []) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('phone_key', $abandonedPhones);
            }
        }
        if (($filters['risk'] ?? '') === 'open_orders') {
            $query->where('open_count', '>', 0);
        } elseif (($filters['risk'] ?? '') === 'high_cancel') {
            $query->where('cancelled_count', '>=', 2);
        } elseif (($filters['risk'] ?? '') === 'blocked') {
            $blockedPhones = $this->blockedNormalizedPhones();
            if ($blockedPhones === []) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('phone_key', $blockedPhones);
            }
        }
        return $query;
    }

    /** @return array<int, string> */
    public function blockedNormalizedPhones(): array
    {
        if (! Schema::hasTable('blocked_phones')) {
            return [];
        }

        return BlockedPhone::query()
            ->pluck('phone')
            ->map(fn ($phone) => self::normalizePhone((string) $phone))
            ->filter()
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Load saved BD Courier checks keyed by normalized phone (never triggers live API calls).
     *
     * @param  array<int, string>  $normalizedPhones
     * @return array<string, array<string, mixed>>
     */
    public function savedCourierChecks(array $normalizedPhones): array
    {
        $phones = array_values(array_unique(array_filter(array_map(
            fn ($phone) => BdPhoneValidator::isValid((string) $phone) ? BdPhoneValidator::normalize((string) $phone) : '',
            $normalizedPhones
        ))));

        if ($phones === [] || ! Schema::hasTable('bd_courier_checks')) {
            return [];
        }

        return BdCourierCheck::query()
            ->whereIn('phone', $phones)
            ->get(['phone', 'success_ratio', 'risk_level', 'total_parcels', 'cancelled_parcels'])
            ->keyBy('phone')
            ->map(fn (BdCourierCheck $check) => [
                'success_ratio' => (float) $check->success_ratio,
                'risk_level' => BdCourierService::canonicalRiskLevel($check->risk_level) ?? $check->risk_level,
                'total_parcels' => (int) $check->total_parcels,
                'cancelled_parcels' => (int) $check->cancelled_parcels,
            ])
            ->all();
    }

    public function segment(Builder $query, string $segment): Builder
    {
        match ($segment) {
            'registered' => $query->whereNotNull('account_id'), 'guest' => $query->whereNull('account_id'),
            'repeat' => $query->where('delivered_count', '>=', 2), 'no_orders' => $query->where('orders_count', 0),
            'inactive' => $query->whereNotNull('account_id')->where('is_active', false), default => null,
        };
        return $query;
    }

    /** @return array<int, string> */
    public function activeAbandonedNormalizedPhones(): array
    {
        if (! Schema::hasTable('abandoned_checkouts')) {
            return [];
        }

        return AbandonedCheckout::query()
            ->where('is_recovered', false)
            ->whereNotNull('customer_phone')
            ->whereRaw("TRIM(customer_phone) != ''")
            ->pluck('customer_phone')
            ->map(fn ($phone) => self::normalizePhone((string) $phone))
            ->filter()
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Load open abandoned checkout count & cart value keyed by normalized phone.
     *
     * @param  array<int, string>  $normalizedPhones
     * @return array<string, array{count: int, total: float}>
     */
    public function openAbandonedCartMap(array $normalizedPhones): array
    {
        $phones = array_values(array_unique(array_filter(array_map(
            fn ($phone) => self::normalizePhone((string) $phone),
            $normalizedPhones
        ))));

        if ($phones === [] || ! Schema::hasTable('abandoned_checkouts')) {
            return [];
        }

        $phoneSet = array_flip($phones);
        $map = [];
        $rows = AbandonedCheckout::query()
            ->where('is_recovered', false)
            ->whereNotNull('customer_phone')
            ->get(['customer_phone', 'cart_total']);

        foreach ($rows as $row) {
            $norm = self::normalizePhone((string) $row->customer_phone);
            if ($norm === '' || ! isset($phoneSet[$norm])) {
                continue;
            }
            if (! isset($map[$norm])) {
                $map[$norm] = ['count' => 0, 'total' => 0.0];
            }
            $map[$norm]['count']++;
            $map[$norm]['total'] += (float) ($row->cart_total ?? 0);
        }

        return $map;
    }

    public function sort(Builder $query, string $sort): Builder
    {
        match ($sort) {
            'spent' => $query->orderByDesc('total_spent'),
            'delivered' => $query->orderByDesc('delivered_count')->orderByDesc('total_spent'),
            'aov' => $query->orderByDesc('avg_order_value')->orderByDesc('delivered_count'),
            'orders' => $query->orderByDesc('orders_count'),
            'name' => $query->orderBy('customer_name'),
            'registered' => $query->orderByDesc('registered_at'),
            'registered_oldest' => $query->orderBy('registered_at'),
            default => $query->orderByDesc('last_order_at')->orderByDesc('registered_at'),
        };
        return $query->orderBy('account_id')->orderBy('guest_phone')->orderBy('guest_order_id');
    }

    public function row(object $customer): array
    {
        $row = (array) $customer;
        $row['key'] = $row['account_id'] ? 'account-'.$row['account_id'] : ($row['guest_phone'] !== '' ? 'phone-'.$row['guest_phone'] : 'order-'.$row['guest_order_id']);
        $row['profile_url'] = '/admin/customers/profiles/'.$row['key'];
        $row['is_active'] = $row['account_id'] ? (bool) $row['is_active'] : null;
        $row['email_verified'] = $row['account_id'] ? ! empty($row['email_verified_at']) : null;
        foreach (['orders_count', 'delivered_count', 'cancelled_count', 'open_count'] as $field) $row[$field] = (int) $row[$field];
        $row['avg_order_value'] = $row['delivered_count'] > 0
            ? round(((float) ($row['total_spent'] ?? 0)) / $row['delivered_count'], 2)
            : 0.0;
        $closedCount = $row['delivered_count'] + $row['cancelled_count'];
        $row['delivery_rate'] = $closedCount > 0 ? (int) round(($row['delivered_count'] / $closedCount) * 100) : null;
        $row['is_vip'] = $row['delivered_count'] >= 5;
        $row['latest_reorder_id'] = ! empty($row['last_delivered_order_id'])
            ? (int) $row['last_delivered_order_id']
            : (! empty($row['last_order_id']) ? (int) $row['last_order_id'] : null);
        foreach (['first_order_at', 'last_order_at', 'registered_at', 'email_verified_at'] as $field) $row[$field.'_formatted'] = $row[$field] ? Carbon::parse($row[$field], 'UTC')->setTimezone('Asia/Dhaka')->format('d M Y') : null;
        return $row;
    }

    public function profile(string $key): array
    {
        $query = $this->customers();
        if (preg_match('/^account-([0-9]+)$/', $key, $match)) $query->where('account_id', (int) $match[1]);
        elseif (preg_match('/^phone-([0-9]{7,15})$/', $key, $match)) {
            $phone = self::normalizePhone($match[1]);
            $account = $this->uniquePhones()->where('phone_key', $phone)->first();
            $account ? $query->where('account_id', $account->account_id) : $query->whereNull('account_id')->where('guest_phone', $phone);
        } elseif (preg_match('/^order-([0-9]+)$/', $key, $match)) $query->where('guest_order_id', (int) $match[1]);
        else abort(404);
        $customer = $query->first();
        abort_unless($customer, 404);
        return $this->row($customer);
    }

    public function profileOrders(array $customer): Builder
    {
        $query = DB::query()->fromSub($this->identifiedOrders(), 'history');
        if ($customer['account_id']) return $query->where('crm_account_id', $customer['account_id']);
        return $customer['guest_phone'] !== '' ? $query->whereNull('crm_account_id')->where('guest_phone', $customer['guest_phone']) : $query->where('guest_order_id', $customer['guest_order_id']);
    }

    public function noteKeys(array $customer): array
    {
        $keys = [$customer['key']];
        if ($customer['account_id'] && $customer['phone_key'] !== '' && $this->uniquePhones()->where('phone_key', $customer['phone_key'])->exists()) $keys[] = 'phone-'.$customer['phone_key'];
        return $keys;
    }
}
