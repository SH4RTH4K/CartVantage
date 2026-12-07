<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AbandonedCheckout;
use App\Models\BlockedPhone;
use App\Models\CustomerNote;
use App\Models\Order;
use App\Models\User;
use App\Services\CustomerCrmService;
use App\Support\BdPhoneValidator;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class CustomerController extends Controller
{
    public function index(Request $request, CustomerCrmService $crm)
    {
        $user = $request->user();
        $canViewAbandonedCarts = $user?->hasPermission('abandoned_carts.view') ?? false;
        $filters = $crm->filters($request);
        $query = $crm->filtered($filters, $canViewAbandonedCarts);
        $totals = (clone $query)->selectRaw("COUNT(*) AS all_customers, SUM(CASE WHEN account_id IS NOT NULL THEN 1 ELSE 0 END) AS registered, SUM(CASE WHEN account_id IS NULL THEN 1 ELSE 0 END) AS guest, SUM(CASE WHEN delivered_count >= 2 THEN 1 ELSE 0 END) AS repeat_buyers, SUM(CASE WHEN orders_count = 0 THEN 1 ELSE 0 END) AS no_orders, SUM(CASE WHEN account_id IS NOT NULL AND is_active = 0 THEN 1 ELSE 0 END) AS inactive")->first();
        $summary = ['all' => (int) $totals->all_customers, 'repeat' => (int) $totals->repeat_buyers];
        foreach (['registered', 'guest', 'no_orders', 'inactive'] as $field) $summary[$field] = (int) $totals->$field;
        $crm->segment($query, $filters['segment']);
        $spent = (clone $query)->sum('total_spent');
        $registeredSummary = null;
        if ($filters['segment'] === 'registered') {
            $sevenDaysAgo = now('Asia/Dhaka')->subDays(7)->startOfDay()->utc()->toDateTimeString();
            $regTotals = (clone $query)
                ->selectRaw('COUNT(*) AS total')
                ->selectRaw('SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active')
                ->selectRaw('SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END) AS inactive')
                ->selectRaw('SUM(CASE WHEN email_verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verified')
                ->selectRaw('SUM(CASE WHEN email_verified_at IS NULL THEN 1 ELSE 0 END) AS unverified')
                ->selectRaw('SUM(CASE WHEN is_active = 0 AND email_verified_at IS NOT NULL THEN 1 ELSE 0 END) AS pending_approval')
                ->selectRaw('SUM(CASE WHEN registered_at >= ? THEN 1 ELSE 0 END) AS joined_7d', [$sevenDaysAgo])
                ->first();
            $registeredSummary = [
                'total' => (int) ($regTotals->total ?? 0),
                'active' => (int) ($regTotals->active ?? 0),
                'inactive' => (int) ($regTotals->inactive ?? 0),
                'verified' => (int) ($regTotals->verified ?? 0),
                'unverified' => (int) ($regTotals->unverified ?? 0),
                'pending_approval' => (int) ($regTotals->pending_approval ?? 0),
                'joined_7d' => (int) ($regTotals->joined_7d ?? 0),
            ];
        }
        $blockedPhones = $crm->blockedNormalizedPhones();
        $guestSummary = null;
        if ($filters['segment'] === 'guest') {
            $guestTotals = (clone $query)
                ->selectRaw('COUNT(*) AS total')
                ->selectRaw('SUM(CASE WHEN delivered_count >= 2 THEN 1 ELSE 0 END) AS repeat_buyers')
                ->selectRaw('SUM(CASE WHEN orders_count = 1 THEN 1 ELSE 0 END) AS first_time')
                ->selectRaw('SUM(CASE WHEN open_count > 0 THEN 1 ELSE 0 END) AS with_open_orders')
                ->selectRaw('SUM(CASE WHEN cancelled_count >= 2 THEN 1 ELSE 0 END) AS high_cancel')
                ->selectRaw("SUM(CASE WHEN phone_key = '' THEN 1 ELSE 0 END) AS missing_phone")
                ->first();
            $blockedGuestsCount = $blockedPhones !== []
                ? (int) (clone $query)->whereIn('phone_key', $blockedPhones)->count()
                : 0;
            $guestSummary = [
                'total' => (int) ($guestTotals->total ?? 0),
                'repeat' => (int) ($guestTotals->repeat_buyers ?? 0),
                'first_time' => (int) ($guestTotals->first_time ?? 0),
                'with_open_orders' => (int) ($guestTotals->with_open_orders ?? 0),
                'high_cancel' => (int) ($guestTotals->high_cancel ?? 0),
                'missing_phone' => (int) ($guestTotals->missing_phone ?? 0),
                'blocked' => $blockedGuestsCount,
            ];
        }
        $repeatSummary = null;
        if ($filters['segment'] === 'repeat') {
            $dormantBefore = now()->subDays(90)->toDateTimeString();
            $repeatTotals = (clone $query)
                ->selectRaw('COUNT(*) AS total')
                ->selectRaw('SUM(CASE WHEN delivered_count >= 5 THEN 1 ELSE 0 END) AS vip')
                ->selectRaw('SUM(CASE WHEN account_id IS NOT NULL THEN 1 ELSE 0 END) AS registered')
                ->selectRaw('SUM(CASE WHEN account_id IS NULL THEN 1 ELSE 0 END) AS guest')
                ->selectRaw('SUM(CASE WHEN last_order_at < ? THEN 1 ELSE 0 END) AS dormant_90d', [$dormantBefore])
                ->selectRaw('SUM(CASE WHEN open_count > 0 THEN 1 ELSE 0 END) AS with_open_orders')
                ->selectRaw('SUM(CASE WHEN cancelled_count >= 2 THEN 1 ELSE 0 END) AS high_cancel')
                ->first();
            $repeatSummary = [
                'total' => (int) ($repeatTotals->total ?? 0),
                'vip' => (int) ($repeatTotals->vip ?? 0),
                'registered' => (int) ($repeatTotals->registered ?? 0),
                'guest' => (int) ($repeatTotals->guest ?? 0),
                'dormant_90d' => (int) ($repeatTotals->dormant_90d ?? 0),
                'with_open_orders' => (int) ($repeatTotals->with_open_orders ?? 0),
                'high_cancel' => (int) ($repeatTotals->high_cancel ?? 0),
            ];
        }
        $noOrdersSummary = null;
        if ($filters['segment'] === 'no_orders') {
            $staleBefore = now('Asia/Dhaka')->subDays(30)->startOfDay()->utc()->toDateTimeString();
            $noOrderTotals = (clone $query)
                ->selectRaw('COUNT(*) AS total')
                ->selectRaw('SUM(CASE WHEN is_active = 1 AND email_verified_at IS NOT NULL THEN 1 ELSE 0 END) AS active_verified')
                ->selectRaw('SUM(CASE WHEN is_active = 0 AND email_verified_at IS NOT NULL THEN 1 ELSE 0 END) AS pending_approval')
                ->selectRaw('SUM(CASE WHEN email_verified_at IS NULL THEN 1 ELSE 0 END) AS unverified')
                ->selectRaw("SUM(CASE WHEN phone_key = '' THEN 1 ELSE 0 END) AS missing_phone")
                ->selectRaw('SUM(CASE WHEN registered_at < ? THEN 1 ELSE 0 END) AS stale_30d', [$staleBefore])
                ->first();
            $abandonedCountForSummary = null;
            if ($canViewAbandonedCarts) {
                $abandonedPhones = $crm->activeAbandonedNormalizedPhones();
                $abandonedCountForSummary = $abandonedPhones !== []
                    ? (int) (clone $query)->whereIn('phone_key', $abandonedPhones)->count()
                    : 0;
            }
            $noOrdersSummary = [
                'total' => (int) ($noOrderTotals->total ?? 0),
                'active_verified' => (int) ($noOrderTotals->active_verified ?? 0),
                'pending_approval' => (int) ($noOrderTotals->pending_approval ?? 0),
                'unverified' => (int) ($noOrderTotals->unverified ?? 0),
                'missing_phone' => (int) ($noOrderTotals->missing_phone ?? 0),
                'stale_30d' => (int) ($noOrderTotals->stale_30d ?? 0),
                'with_abandoned' => $abandonedCountForSummary,
            ];
        }
        $inactiveSummary = null;
        if ($filters['segment'] === 'inactive') {
            $staleBefore = now('Asia/Dhaka')->subDays(30)->startOfDay()->utc()->toDateTimeString();
            $inactiveTotals = (clone $query)
                ->selectRaw('COUNT(*) AS total')
                ->selectRaw('SUM(CASE WHEN email_verified_at IS NOT NULL AND orders_count = 0 THEN 1 ELSE 0 END) AS pending_approval')
                ->selectRaw('SUM(CASE WHEN email_verified_at IS NULL THEN 1 ELSE 0 END) AS unverified')
                ->selectRaw('SUM(CASE WHEN orders_count > 0 THEN 1 ELSE 0 END) AS deactivated_buyers')
                ->selectRaw('SUM(CASE WHEN registered_at < ? THEN 1 ELSE 0 END) AS stale_30d', [$staleBefore])
                ->first();
            $blockedInactiveCount = $blockedPhones !== []
                ? (int) (clone $query)->whereIn('phone_key', $blockedPhones)->count()
                : 0;
            $inactiveSummary = [
                'total' => (int) ($inactiveTotals->total ?? 0),
                'pending_approval' => (int) ($inactiveTotals->pending_approval ?? 0),
                'unverified' => (int) ($inactiveTotals->unverified ?? 0),
                'deactivated_buyers' => (int) ($inactiveTotals->deactivated_buyers ?? 0),
                'blocked' => $blockedInactiveCount,
                'stale_30d' => (int) ($inactiveTotals->stale_30d ?? 0),
            ];
        }
        $crm->sort($query, $filters['sort']);

        $paginated = $query->paginate($filters['per_page'])->withQueryString();
        $blockedSet = array_flip($blockedPhones);
        $pagePhones = $paginated->getCollection()->pluck('phone_key')->filter()->values()->all();
        $courierMap = ($user && $user->hasPermission('orders.execute'))
            ? $crm->savedCourierChecks($pagePhones)
            : [];
        $abandonedMap = $canViewAbandonedCarts
            ? $crm->openAbandonedCartMap($pagePhones)
            : [];

        $customers = $paginated->through(function ($customer) use ($crm, $blockedSet, $courierMap, $abandonedMap) {
            $row = $crm->row($customer);
            $phoneKey = (string) ($row['phone_key'] ?? '');
            $row['is_blocked'] = $phoneKey !== '' && isset($blockedSet[$phoneKey]);
            $row['bdcourier'] = $phoneKey !== '' ? ($courierMap[$phoneKey] ?? null) : null;
            $row['abandoned_count'] = $phoneKey !== '' ? ($abandonedMap[$phoneKey]['count'] ?? 0) : 0;
            $row['abandoned_value'] = $phoneKey !== '' ? ($abandonedMap[$phoneKey]['total'] ?? 0.0) : 0.0;

            return $row;
        });

        return Inertia::render('Admin/Customers/Index', [
            'customers' => $customers,
            'filters' => $filters, 'term' => $filters['q'], 'summary' => $summary, 'deliveredValue' => $spent,
            'registeredSummary' => $registeredSummary,
            'guestSummary' => $guestSummary,
            'repeatSummary' => $repeatSummary,
            'noOrdersSummary' => $noOrdersSummary,
            'inactiveSummary' => $inactiveSummary,
            'approvalRequired' => customer_approval_required(),
            'canAdd' => $user?->hasPermission('customers.add') ?? false,
            'canEdit' => $user?->hasPermission('customers.edit') ?? false,
            'canDelete' => $user?->hasPermission('customers.delete') ?? false,
            'canExecute' => $user?->hasPermission('customers.execute') ?? false,
            'canAddOrder' => $user?->hasPermission('orders.add') ?? false,
            'canBlockPhone' => $user?->hasPermission('blocked_phones.add') ?? false,
            'canUnblockPhone' => $user?->hasPermission('blocked_phones.delete') ?? false,
            'canViewAbandonedCarts' => $canViewAbandonedCarts,
        ]);
    }

    public function profile(Request $request, string $key, CustomerCrmService $crm)
    {
        $customer = $crm->profile($key);
        if ($key !== $customer['key']) return redirect($customer['profile_url']);
        $status = $request->input('order_status', 'all');
        if (! in_array($status, ['all', ...Order::STATUSES], true)) $status = 'all';
        $orders = $crm->profileOrders($customer);
        $latest = (clone $orders)->orderByDesc('created_at')->orderByDesc('id')->first();
        foreach (['address' => 'shipping_address', 'city' => 'city', 'postal_code' => 'postal_code'] as $field => $orderField) {
            if (empty($customer[$field])) $customer[$field] = $latest?->$orderField;
        }

        $phoneKey = (string) ($customer['phone_key'] ?? '');
        $customer['is_blocked'] = $phoneKey !== '' && in_array($phoneKey, $crm->blockedNormalizedPhones(), true);
        $user = $request->user();
        $customer['bdcourier'] = ($phoneKey !== '' && $user?->hasPermission('orders.execute'))
            ? ($crm->savedCourierChecks([$phoneKey])[$phoneKey] ?? null)
            : null;
        $canViewAbandonedCarts = $user?->hasPermission('abandoned_carts.view') ?? false;
        $abandonedCount = ($canViewAbandonedCarts && $phoneKey !== '' && Schema::hasTable('abandoned_checkouts'))
            ? AbandonedCheckout::where('is_recovered', false)->where('customer_phone', $phoneKey)->count()
            : 0;

        if ($status !== 'all') $orders->where('status', $status);
        $orders->orderByDesc('created_at')->orderByDesc('id');
        $notes = CustomerNote::whereIn('customer_key', $crm->noteKeys($customer))->latest('id')->paginate(10, ['*'], 'notes_page')->withQueryString()
            ->through(fn ($note) => ['id' => $note->id, 'body' => $note->body, 'author' => $note->author_name,
                'created_at' => $note->created_at->setTimezone('Asia/Dhaka')->format('d M Y, h:i A')]);
        return Inertia::render('Admin/Customers/Show', [
            'customer' => $customer,
            'orders' => $orders->paginate(15)->withQueryString()->through(fn ($order) => [
                'id' => $order->id, 'order_number' => $order->order_number, 'total' => $order->total, 'status' => $order->status,
                'payment_method' => $order->payment_method, 'payment_status' => $order->payment_status,
                'created_at_formatted' => $order->created_at ? Carbon::parse($order->created_at, 'UTC')->setTimezone('Asia/Dhaka')->format('d M Y, h:i A') : null,
            ]),
            'notes' => $notes, 'orderStatus' => $status,
            'abandonedCount' => $abandonedCount,
            'returnTo' => $this->returnTo($request), 'approvalRequired' => customer_approval_required(),
            'canViewOrders' => $user?->hasPermission('orders.view') ?? false,
            'canAddNote' => $user?->hasPermission('customers.add') ?? false,
            'canEdit' => $user?->hasPermission('customers.edit') ?? false,
            'canDelete' => $user?->hasPermission('customers.delete') ?? false,
            'canAddOrder' => $user?->hasPermission('orders.add') ?? false,
            'canBlockPhone' => $user?->hasPermission('blocked_phones.add') ?? false,
            'canUnblockPhone' => $user?->hasPermission('blocked_phones.delete') ?? false,
            'canViewAbandonedCarts' => $canViewAbandonedCarts,
        ]);
    }

    public function show(string $phone, CustomerCrmService $crm)
    {
        $phone = CustomerCrmService::normalizePhone($phone);
        abort_if($phone === '', 404);
        return redirect($crm->profile('phone-'.$phone)['profile_url']);
    }

    public function note(Request $request, string $key, CustomerCrmService $crm)
    {
        $customer = $crm->profile($key);
        $data = $request->validate(['body' => ['required', 'string', 'max:2000']]);
        CustomerNote::create(['customer_key' => $customer['key'], 'user_id' => $request->user()->id,
            'author_name' => $request->user()->name, 'body' => $data['body']]);
        $status = $request->input('order_status', 'all');
        if (! in_array($status, ['all', ...Order::STATUSES], true)) $status = 'all';
        return redirect($customer['profile_url'].'?'.http_build_query(['return_to' => $this->returnTo($request), 'order_status' => $status]))
            ->with('status', 'Private customer note added.');
    }

    public function blockPhone(Request $request, string $key, CustomerCrmService $crm)
    {
        $customer = $crm->profile($key);
        $rawPhone = (string) ($customer['phone_key'] ?: ($customer['customer_phone'] ?? ''));
        $phone = BdPhoneValidator::normalize($rawPhone);
        if ($phone === '' || ! BdPhoneValidator::isValid($phone)) {
            return back()->with('error', 'This profile does not have a valid Bangladeshi phone number to block.');
        }

        $data = $request->validate(['reason' => ['nullable', 'string', 'max:255']]);
        $reason = trim((string) ($data['reason'] ?? '')) ?: 'Blocked from Customer CRM';
        $alreadyBlocked = BlockedPhone::query()
            ->get()
            ->contains(fn (BlockedPhone $blocked) => BdPhoneValidator::normalize((string) $blocked->phone) === $phone);

        if (! $alreadyBlocked) {
            BlockedPhone::create(['phone' => $phone, 'reason' => $reason]);
        }

        return back()->with('status', "Blocked phone {$phone}.");
    }

    public function unblockPhone(string $key, CustomerCrmService $crm)
    {
        $customer = $crm->profile($key);
        $rawPhone = (string) ($customer['phone_key'] ?: ($customer['customer_phone'] ?? ''));
        $phone = BdPhoneValidator::normalize($rawPhone);
        if ($phone === '' || ! BdPhoneValidator::isValid($phone)) {
            return back()->with('error', 'This profile does not have a valid Bangladeshi phone number.');
        }

        BlockedPhone::query()
            ->get()
            ->filter(fn (BlockedPhone $blocked) => BdPhoneValidator::normalize((string) $blocked->phone) === $phone)
            ->each
            ->delete();

        return back()->with('status', "Unblocked phone {$phone}.");
    }

    public function export(Request $request, CustomerCrmService $crm)
    {
        $filters = $crm->filters($request);
        $query = $crm->segment($crm->filtered($filters, $request->user()?->hasPermission('abandoned_carts.view') ?? false), $filters['segment']);
        $crm->sort($query, $filters['sort']);
        $blockedSet = array_flip($crm->blockedNormalizedPhones());

        return response()->streamDownload(function () use ($query, $blockedSet) {
            $output = fopen('php://output', 'w');
            fwrite($output, "\xEF\xBB\xBF");
            fputcsv($output, [
                'Customer', 'Username', 'Phone', 'Email', 'Email verified', 'Address', 'City', 'Postal code',
                'Type', 'Account status', 'Blocked', 'Joined (Dhaka)', 'First order (Dhaka)', 'Orders', 'Delivered orders',
                'Open orders', 'Cancelled orders', 'Delivered value', 'Avg order value', 'Delivery rate', 'Open order value', 'Last order',
            ], ',', '"', '');
            foreach ($query->lazy(200) as $customer) {
                $phoneKey = (string) ($customer->phone_key ?? '');
                $delivered = (int) $customer->delivered_count;
                $closed = $delivered + (int) $customer->cancelled_count;
                $aov = $delivered > 0 ? number_format(((float) $customer->total_spent) / $delivered, 2, '.', '') : '0.00';
                $deliveryRate = $closed > 0 ? ((int) round(($delivered / $closed) * 100)).'%' : '';
                $values = [
                    $customer->customer_name,
                    $customer->username ?? '',
                    $customer->customer_phone,
                    $customer->customer_email,
                    $customer->account_id ? ($customer->email_verified_at ? 'Verified' : 'Unverified') : '',
                    $customer->address ?? '',
                    $customer->city,
                    $customer->postal_code ?? '',
                    $customer->account_id ? 'Registered' : 'Guest',
                    $customer->account_id ? ($customer->is_active ? 'Active' : 'Inactive') : '',
                    $phoneKey !== '' && isset($blockedSet[$phoneKey]) ? 'Yes' : 'No',
                    $customer->registered_at ? Carbon::parse($customer->registered_at, 'UTC')->setTimezone('Asia/Dhaka')->format('Y-m-d H:i') : '',
                    $customer->first_order_at ? Carbon::parse($customer->first_order_at, 'UTC')->setTimezone('Asia/Dhaka')->format('Y-m-d H:i') : '',
                    $customer->orders_count,
                    $delivered,
                    $customer->open_count,
                    $customer->cancelled_count,
                    $customer->total_spent,
                    $aov,
                    $deliveryRate,
                    $customer->open_value,
                    $customer->last_order_at ? Carbon::parse($customer->last_order_at, 'UTC')->setTimezone('Asia/Dhaka')->format('Y-m-d H:i') : '',
                ];
                fputcsv($output, array_map(fn ($value) => is_string($value) && preg_match('/^\s*[=+@\-\t\r]/', $value) ? "'".$value : $value, $values), ',', '"', '');
            }
            fclose($output);
        }, 'customers-'.now('Asia/Dhaka')->format('Y-m-d').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:200'],
            'ids.*' => ['integer'],
            'bulk_action' => ['required', 'string', Rule::in(['activate', 'deactivate', 'delete'])],
        ]);

        $user = $request->user();
        if ($data['bulk_action'] === 'delete') {
            abort_unless($user && $user->hasPermission('customers.delete'), 403);
        } else {
            abort_unless($user && $user->hasPermission('customers.edit'), 403);
        }

        $accounts = User::whereIn('id', $data['ids'])
            ->get()
            ->filter(fn (User $account) => $account->isCustomer())
            ->values();

        if ($accounts->isEmpty()) {
            return back()->with('error', 'No valid registered customer accounts were selected.');
        }

        $count = $accounts->count();

        if ($data['bulk_action'] === 'delete') {
            $keys = $accounts->map(fn (User $account) => 'account-'.$account->id)->all();
            $ids = $accounts->pluck('id')->all();
            DB::transaction(function () use ($keys, $ids): void {
                CustomerNote::whereIn('customer_key', $keys)->delete();
                User::whereIn('id', $ids)->delete();
            });

            return back()->with('status', "Deleted {$count} customer account(s). Existing orders were retained.");
        }

        $active = $data['bulk_action'] === 'activate';
        User::whereIn('id', $accounts->pluck('id')->all())->update(['is_active' => $active]);

        return back()->with('status', ($active ? 'Activated ' : 'Deactivated ')."{$count} customer account(s).");
    }

    public function edit(Request $request, string $customer)
    {
        $customer = $this->findCustomer($customer);

        return Inertia::render('Admin/Customers/Form', [
            'customer' => [
                ...$customer->only(['id', 'name', 'username', 'email', 'phone', 'address', 'city', 'postal_code', 'is_active']),
                'email_verified' => (bool) $customer->email_verified_at,
                'email_verified_at_formatted' => $customer->email_verified_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
                'registered_at_formatted' => $customer->created_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
            ],
            'returnTo' => $this->returnTo($request),
            'approvalRequired' => customer_approval_required(),
            'canDelete' => $request->user()?->hasPermission('customers.delete') ?? false,
        ]);
    }

    public function update(Request $request, string $customer)
    {
        $customer = $this->findCustomer($customer);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'], 'email' => ['required', 'email', 'max:180', Rule::unique('users', 'email')->ignore($customer->id)],
            'phone' => ['nullable', 'string', 'max:40'], 'address' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:80'], 'postal_code' => ['nullable', 'string', 'max:20'], 'is_active' => ['required', 'boolean'],
        ]);
        $customer->update($data);
        return redirect($this->returnTo($request))->with('status', 'Customer account updated.');
    }

    public function toggle(Request $request, string $customer)
    {
        $customer = $this->findCustomer($customer);
        $data = $request->validate(['is_active' => ['sometimes', 'required', 'boolean']]);
        $customer->update(['is_active' => $data['is_active'] ?? ! $customer->isActive()]);
        return back()->with('status', $customer->isActive() ? 'Customer account activated.' : 'Customer account deactivated.');
    }

    public function destroy(string $customer)
    {
        $customer = $this->findCustomer($customer);
        DB::transaction(function () use ($customer) {
            CustomerNote::where('customer_key', 'account-'.$customer->id)->delete();
            $customer->delete();
        });
        return redirect()->route('admin.customers.index')->with('status', 'Customer account deleted. Existing orders were retained.');
    }

    private function findCustomer(string $identifier): User
    {
        $customer = ctype_digit($identifier) ? User::findOrFail($identifier) : User::where('email', $identifier)->firstOrFail();
        abort_unless($customer->isCustomer(), 404);
        return $customer;
    }

    private function returnTo(Request $request): string
    {
        $url = $request->input('return_to');
        return is_string($url) && ! preg_match('/[\x00-\x1f\x7f]/', $url)
            && preg_match('/^\/admin\/customers(?:\/profiles\/(?:account|phone|order)-[0-9]+)?(?:\?[^#]*)?$/', $url) ? $url : '/admin/customers';
    }
}
