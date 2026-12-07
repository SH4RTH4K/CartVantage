<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Coupon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

class CouponController extends Controller
{
    private const SORTS = ['newest', 'most_used', 'expiring_soon', 'code_asc', 'value_desc'];

    public function index(Request $request)
    {
        $search = trim((string) $request->input('q', ''));
        $state = (string) $request->input('state', 'all');
        $type = (string) $request->input('type', 'all');
        $sort = in_array($request->input('sort', ''), self::SORTS, true)
            ? (string) $request->input('sort')
            : 'newest';
        $perPage = in_array((int) $request->input('per_page', 15), [15, 30, 60], true)
            ? (int) $request->input('per_page', 15)
            : 15;

        $state = in_array($state, ['all', 'live', 'scheduled', 'expired', 'exhausted', 'inactive'], true) ? $state : 'all';
        $type = ($type === 'all' || in_array($type, Coupon::TYPES, true)) ? $type : 'all';

        $tokens = $search !== '' ? (preg_split('/\s+/u', $search, 20, PREG_SPLIT_NO_EMPTY) ?: []) : [];
        $now = now();

        $query = Coupon::query()
            ->when($type !== 'all', fn ($q) => $q->where('type', $type))
            ->when($state === 'inactive', fn ($q) => $q->where('is_active', false))
            ->when($state === 'scheduled', fn ($q) => $q->where('is_active', true)->whereNotNull('starts_at')->where('starts_at', '>', $now))
            ->when($state === 'expired', fn ($q) => $q->where('is_active', true)->whereNotNull('expires_at')->where('expires_at', '<', $now))
            ->when($state === 'exhausted', fn ($q) => $q->where('is_active', true)->whereNotNull('max_uses')->whereColumn('used_count', '>=', 'max_uses'))
            ->when($state === 'live', function ($q) use ($now) {
                $q->where('is_active', true)
                    ->where(fn ($s) => $s->whereNull('starts_at')->orWhere('starts_at', '<=', $now))
                    ->where(fn ($s) => $s->whereNull('expires_at')->orWhere('expires_at', '>=', $now))
                    ->where(fn ($s) => $s->whereNull('max_uses')->orWhereColumn('used_count', '<', 'max_uses'));
            })
            ->when($tokens !== [], function ($q) use ($tokens) {
                foreach ($tokens as $token) {
                    $like = '%' . $this->escapeLike($token) . '%';
                    $q->where(function ($inner) use ($token, $like) {
                        if (preg_match('/^#?(\d+)$/', $token, $m)) {
                            $inner->where('id', (int) $m[1])
                                ->orWhereRaw("LOWER(COALESCE(code, '')) LIKE ? ESCAPE '!'", [$like]);
                        } else {
                            $inner->whereRaw("LOWER(COALESCE(code, '')) LIKE ? ESCAPE '!'", [$like]);
                        }
                        $inner->orWhereRaw("LOWER(COALESCE(description, '')) LIKE ? ESCAPE '!'", [$like]);
                    });
                }
            });

        match ($sort) {
            'most_used'     => $query->orderByDesc('used_count')->orderByDesc('id'),
            'expiring_soon' => $query->orderByRaw('CASE WHEN expires_at IS NULL THEN 1 ELSE 0 END ASC')->orderBy('expires_at')->orderByDesc('id'),
            'code_asc'      => $query->orderByRaw("LOWER(COALESCE(code, '')) ASC")->orderBy('id'),
            'value_desc'    => $query->orderByDesc('value')->orderByDesc('id'),
            default         => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $coupons = $query->paginate($perPage)->withQueryString()->through(function (Coupon $coupon) {
            return array_merge($coupon->toArray(), [
                'effective_status' => $coupon->effectiveStatus(),
            ]);
        });

        $liveCount = Coupon::where('is_active', true)
            ->where(fn ($s) => $s->whereNull('starts_at')->orWhere('starts_at', '<=', $now))
            ->where(fn ($s) => $s->whereNull('expires_at')->orWhere('expires_at', '>=', $now))
            ->where(fn ($s) => $s->whereNull('max_uses')->orWhereColumn('used_count', '<', 'max_uses'))
            ->count();

        $scheduledCount = Coupon::where('is_active', true)
            ->whereNotNull('starts_at')
            ->where('starts_at', '>', $now)
            ->count();

        $expiredOrExhaustedCount = Coupon::where('is_active', true)
            ->where(function ($q) use ($now) {
                $q->where(fn ($sub) => $sub->whereNotNull('expires_at')->where('expires_at', '<', $now))
                    ->orWhere(fn ($sub) => $sub->whereNotNull('max_uses')->whereColumn('used_count', '>=', 'max_uses'));
            })
            ->count();

        $summary = [
            'total'                => Coupon::count(),
            'live'                 => $liveCount,
            'scheduled'            => $scheduledCount,
            'expired_or_exhausted' => $expiredOrExhaustedCount,
            'inactive'             => Coupon::where('is_active', false)->count(),
            'total_redemptions'    => (int) Coupon::sum('used_count'),
        ];

        $user = $request->user();

        return Inertia::render('Admin/Coupons/Index', [
            'coupons'       => $coupons,
            'summary'       => $summary,
            'q'             => $search,
            'filters'       => [
                'q'        => $search,
                'state'    => $state,
                'type'     => $type,
                'sort'     => $sort,
                'per_page' => $perPage,
            ],
            'canAdd'        => $user->hasPermission('coupons.add'),
            'canEdit'       => $user->hasPermission('coupons.edit'),
            'canDelete'     => $user->hasPermission('coupons.delete'),
            'canViewOrders' => $user->hasPermission('orders.view'),
        ]);
    }

    public function create(Request $request)
    {
        $user = $request->user();

        return Inertia::render('Admin/Coupons/Form', [
            'coupon' => [
                'type'             => 'percentage',
                'is_active'        => true,
                'starts_at_input'  => '',
                'expires_at_input' => '',
            ],
            'canDelete'      => $user->hasPermission('coupons.delete'),
            'canViewCoupons' => $user->hasPermission('coupons.view'),
        ]);
    }

    public function store(Request $request)
    {
        $data = $this->validateData($request);
        $data = $this->sanitizeCouponData($data);
        $data['is_active'] = $request->boolean('is_active');
        Coupon::create($data);

        return redirect()->route('admin.coupons.index')->with('status', 'Coupon created.');
    }

    public function edit(Request $request, Coupon $coupon)
    {
        $user = $request->user();
        $tz = config('app.timezone', 'Asia/Dhaka');

        return Inertia::render('Admin/Coupons/Form', [
            'coupon' => array_merge($coupon->toArray(), [
                'starts_at_input'  => $coupon->starts_at?->copy()->timezone($tz)->format('Y-m-d\TH:i') ?? '',
                'expires_at_input' => $coupon->expires_at?->copy()->timezone($tz)->format('Y-m-d\TH:i') ?? '',
            ]),
            'canDelete'      => $user->hasPermission('coupons.delete'),
            'canViewCoupons' => $user->hasPermission('coupons.view'),
        ]);
    }

    public function update(Request $request, Coupon $coupon)
    {
        $data = $this->validateData($request, $coupon);
        $data = $this->sanitizeCouponData($data);
        $data['is_active'] = $request->boolean('is_active');
        $coupon->update($data);

        return redirect()->route('admin.coupons.index')->with('status', 'Coupon updated.');
    }

    public function toggle(Coupon $coupon)
    {
        $coupon->update(['is_active' => ! $coupon->is_active]);

        return back()->with('status', $coupon->is_active ? "Coupon “{$coupon->code}” activated." : "Coupon “{$coupon->code}” deactivated.");
    }

    public function destroy(Coupon $coupon)
    {
        $coupon->delete();

        return redirect()->route('admin.coupons.index')->with('status', 'Coupon deleted.');
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids'         => ['required', 'array', 'min:1', 'max:200'],
            'ids.*'       => ['integer', 'distinct', 'exists:coupons,id'],
            'bulk_action' => ['required', 'in:activate,deactivate,delete'],
        ]);

        $ids = $data['ids'];
        $count = count($ids);

        if ($data['bulk_action'] === 'activate') {
            DB::transaction(fn () => Coupon::whereIn('id', $ids)->update(['is_active' => true]));

            return back()->with('status', "{$count} coupon(s) set to Active.");
        }

        if ($data['bulk_action'] === 'deactivate') {
            DB::transaction(fn () => Coupon::whereIn('id', $ids)->update(['is_active' => false]));

            return back()->with('status', "{$count} coupon(s) set to Inactive.");
        }

        DB::transaction(fn () => Coupon::whereIn('id', $ids)->delete());

        return back()->with('status', "{$count} coupon(s) deleted.");
    }

    private function validateData(Request $request, ?Coupon $coupon = null): array
    {
        // Canonicalize code before uniqueness check so lowercase 'save20' collides cleanly with 'SAVE20'.
        if ($request->has('code')) {
            $request->merge([
                'code' => strtoupper(trim((string) $request->input('code'))),
            ]);
        }

        $data = $request->validate([
            'code'             => ['required', 'string', 'max:40', 'regex:/^[A-Z0-9_-]+$/', Rule::unique('coupons', 'code')->ignore($coupon)],
            'description'      => ['nullable', 'string', 'max:255'],
            'type'             => ['required', Rule::in(Coupon::TYPES)],
            'value'            => ['required', 'numeric', 'min:0.01'],
            'min_order_amount' => ['nullable', 'numeric', 'min:0'],
            'max_discount'     => ['nullable', 'numeric', 'min:0'],
            'max_uses'         => ['nullable', 'integer', 'min:1'],
            'starts_at'        => ['nullable', 'date'],
            'expires_at'       => ['nullable', 'date', 'after_or_equal:starts_at'],
        ], [
            'code.regex' => 'Coupon code may only contain letters, numbers, hyphens, and underscores (no spaces).',
        ]);

        if ($data['type'] === 'percentage' && (float) $data['value'] > 100) {
            throw ValidationException::withMessages([
                'value' => 'Percentage cannot exceed 100.',
            ]);
        }

        return $data;
    }

    private function sanitizeCouponData(array $data): array
    {
        $data['code'] = strtoupper(trim((string) ($data['code'] ?? '')));
        $data['value'] = (float) ($data['value'] ?? 0);
        $data['min_order_amount'] = (isset($data['min_order_amount']) && trim((string) $data['min_order_amount']) !== '')
            ? (float) $data['min_order_amount']
            : null;
        $data['max_discount'] = ($data['type'] === 'percentage' && isset($data['max_discount']) && trim((string) $data['max_discount']) !== '')
            ? (float) $data['max_discount']
            : null;
        $data['max_uses'] = (isset($data['max_uses']) && trim((string) $data['max_uses']) !== '')
            ? (int) $data['max_uses']
            : null;
        $data['starts_at'] = (isset($data['starts_at']) && trim((string) $data['starts_at']) !== '')
            ? $data['starts_at']
            : null;
        $data['expires_at'] = (isset($data['expires_at']) && trim((string) $data['expires_at']) !== '')
            ? $data['expires_at']
            : null;
        $data['description'] = (isset($data['description']) && trim((string) $data['description']) !== '')
            ? trim((string) $data['description'])
            : null;

        return $data;
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value));
    }
}
