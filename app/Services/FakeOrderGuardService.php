<?php

namespace App\Services;

use App\Models\BlockedDevice;
use App\Models\BlockedIp;
use App\Models\BlockedPhone;
use App\Models\BdCourierCheck;
use App\Models\Order;
use App\Support\BdPhoneValidator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;

/**
 * FakeOrderGuardService — centralises the 8-step fraud-prevention logic.
 *
 * Previously this logic was duplicated across CheckoutController,
 * QuickOrderController, and LandingPageController. Any change here now
 * propagates to all three entry-points automatically.
 */
class FakeOrderGuardService
{
    /**
     * Run all enabled fraud-guard checks and return the first blocking error,
     * or null when the order is allowed through.
     *
     * @param  Request  $request
     * @param  string   $phone    Already-validated customer phone number
     * @return array{field: string, message: string}|null
     */
    public function check(Request $request, string $phone): ?array
    {
        $fogEnabled = (string) setting('fog_enabled', '1') === '1';
        if (! $fogEnabled) {
            return null;
        }

        $clientIp   = $request->ip();
        $deviceHash = hash('sha256', $request->userAgent() ?? '');

        // 1. IP Block
        if ((string) setting('fog_ip_block_enabled', '1') === '1') {
            if (BlockedIp::where('ip_address', $clientIp)->exists()) {
                return [
                    'field'   => 'cart',
                    'message' => __('storefront.ip_blocked'),
                ];
            }
        }

        // 2. Device Fingerprint Block
        if ((string) setting('fog_device_block_enabled', '1') === '1') {
            if (BlockedDevice::where('device_hash', $deviceHash)->exists()) {
                return [
                    'field'   => 'cart',
                    'message' => __('storefront.device_blocked'),
                ];
            }
        }

        // 3. Phone Number Block
        if ((string) setting('fog_phone_block_enabled', '1') === '1') {
            $phoneNorm = BdPhoneValidator::normalize($phone);
            if ($phone && (
                BlockedPhone::where('phone', $phone)->exists() ||
                BlockedPhone::where('phone', $phoneNorm)->exists()
            )) {
                return [
                    'field'   => 'customer_phone',
                    'message' => __('storefront.phone_blocked'),
                ];
            }
        }

        // 4. Fake / Invalid BD Number Block
        if ((string) setting('fog_fake_number_block_enabled', '1') === '1') {
            if ($phone) {
                if (! BdPhoneValidator::isValid($phone)) {
                    return [
                        'field'   => 'customer_phone',
                        'message' => __('storefront.invalid_bd_phone'),
                    ];
                }
                if (BdPhoneValidator::isFake($phone)) {
                    return [
                        'field'   => 'customer_phone',
                        'message' => __('storefront.fake_bd_phone'),
                    ];
                }
            }
        }

        // 5. Max Total Orders Per Phone
        $maxOrdersPerPhone = (int) setting('fog_max_orders_per_phone', 0);
        if ($maxOrdersPerPhone > 0 && $phone) {
            $phoneNorm    = BdPhoneValidator::normalize($phone);
            $totalByPhone = Order::where(function ($q) use ($phone, $phoneNorm) {
                $q->where('customer_phone', $phone)->orWhere('customer_phone', $phoneNorm);
            })->count();
            if ($totalByPhone >= $maxOrdersPerPhone) {
                return [
                    'field'   => 'customer_phone',
                    'message' => __('storefront.max_orders_per_phone', ['max' => $maxOrdersPerPhone]),
                ];
            }
        }

        // 6. IP Cooldown Timer
        $ipCooldown = (int) setting('fog_ip_cooldown_minutes', setting('fraud_order_time_limit_minutes', 0));
        if ($ipCooldown > 0) {
            $recentByIp = Order::where('ip_address', $clientIp)
                ->where('created_at', '>=', now()->subMinutes($ipCooldown))
                ->exists();
            if ($recentByIp) {
                return [
                    'field'   => 'cart',
                    'message' => __('storefront.ip_cooldown', ['minutes' => $ipCooldown]),
                ];
            }
        }

        // 7. Phone Cooldown Timer
        $phoneCooldown = (int) setting('fog_phone_cooldown_minutes', 0);
        if ($phoneCooldown > 0 && $phone) {
            $recentByPhone = Order::where('customer_phone', $phone)
                ->where('created_at', '>=', now()->subMinutes($phoneCooldown))
                ->exists();
            if ($recentByPhone) {
                return [
                    'field'   => 'customer_phone',
                    'message' => __('storefront.phone_cooldown', ['minutes' => $phoneCooldown]),
                ];
            }
        }

        // 8. BD Courier Fraud Check (auto check at checkout)
        //
        // A valid customer remains eligible to place an order even when the
        // courier history is risky. The result is persisted in
        // bd_courier_checks for the admin to review before confirming or
        // dispatching the pending order. Hard blocks above (invalid numbers,
        // blocked phones/IPs/devices and cooldowns) still protect checkout.
        if ((string) setting('fog_bdcourier_enabled', '0') === '1' &&
            (string) setting('fog_bdcourier_auto_check_checkout', '0') === '1') {
            if ($phone) {
                $courier = new BdCourierService();
                $result = null;

                // A phone is checked at most once. Reuse the saved result on
                // later orders so checkout retries and repeat orders do not
                // consume another BD Courier lookup.
                if (Schema::hasTable('bd_courier_checks')) {
                    $savedCheck = BdCourierCheck::query()
                        ->where('phone', BdCourierCheck::normalizePhone($phone))
                        ->first();
                    $result = is_array($savedCheck?->response) ? $savedCheck->response : null;
                }

                if (! $result) {
                    $result = $courier->check($phone);
                    if ($result) {
                        BdCourierCheck::record(
                            $phone,
                            $result,
                            'checkout',
                            customerName: $request->string('customer_name')->toString()
                        );
                    }
                }
                // Fail-open when the API is unavailable, and review-only when
                // it returns a risky history. Do not reject a valid order here.
            }
        }

        return null;
    }
}
