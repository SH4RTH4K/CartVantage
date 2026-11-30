<?php

namespace App\Services;

use App\Models\Order;

class ShippingService
{
    public static function freeShippingMinSubtotal(): float
    {
        return max(0.0, (float) setting('free_shipping_min_amount', 0));
    }

    public static function pickupEnabled(): bool
    {
        return setting('shipping_pickup_enabled', '1') !== '0';
    }

    public static function qualifiesFreeShipping(float $subtotal, bool $allItemsFreeShipping = false): bool
    {
        if ($allItemsFreeShipping) {
            return true;
        }

        $min = self::freeShippingMinSubtotal();

        return $min > 0 && $subtotal >= $min;
    }

    public static function charge(
        string $zone,
        float $subtotal = 0.0,
        bool $allItemsFreeShipping = false,
        ?float $insideRate = null,
        ?float $outsideRate = null,
    ): float {
        if ($zone === 'pickup') {
            return 0.0;
        }

        if (self::qualifiesFreeShipping($subtotal, $allItemsFreeShipping)) {
            return 0.0;
        }

        if ($zone === 'inside_dhaka') {
            return max(0.0, $insideRate ?? (float) setting('shipping_inside_dhaka', 60));
        }

        return max(0.0, $outsideRate ?? (float) setting('shipping_outside_dhaka', 120));
    }

    public static function defaultCityForZone(string $zone): string
    {
        return match ($zone) {
            'pickup' => 'Store Pickup',
            'inside_dhaka' => 'Dhaka',
            default => 'Outside Dhaka',
        };
    }

    public static function defaultAddressForPickup(?string $address): string
    {
        $trimmed = trim((string) $address);
        if ($trimmed !== '') {
            return $trimmed;
        }

        $storeAddress = trim((string) setting('contact_address', ''));

        return $storeAddress !== '' ? 'Store Pickup — ' . $storeAddress : 'Store Pickup';
    }

    /** @return list<string> */
    public static function allowedZones(): array
    {
        return self::pickupEnabled()
            ? Order::SHIPPING_ZONES
            : ['inside_dhaka', 'outside_dhaka'];
    }
}
