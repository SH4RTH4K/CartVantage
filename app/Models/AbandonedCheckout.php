<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class AbandonedCheckout extends Model
{
    protected $guarded = [];

    protected $casts = [
        'cart_items' => 'json',
        'cart_total' => 'decimal:2',
        'is_recovered' => 'boolean',
        'last_active_at' => 'datetime',
    ];

    /** Mark open abandoned leads for this session or normalized phone as recovered when an order is placed. */
    public static function markRecoveredForOrder(?string $sessionId, ?string $normalizedPhone = null): int
    {
        $sessionId = trim((string) $sessionId);
        $phone = trim((string) $normalizedPhone);
        if ($sessionId === '' && $phone === '') {
            return 0;
        }

        return static::query()
            ->where('is_recovered', false)
            ->where(function ($query) use ($sessionId, $phone): void {
                if ($sessionId !== '') {
                    $query->where('session_id', $sessionId);
                    if ($phone !== '') {
                        $query->orWhere('customer_phone', $phone);
                    }
                } else {
                    $query->where('customer_phone', $phone);
                }
            })
            ->update(['is_recovered' => true]);
    }
}
