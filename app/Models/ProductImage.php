<?php

namespace App\Models;

use App\Jobs\WarmProductImageVariants;
use App\Services\ProductImageHealthService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProductImage extends Model
{
    protected $guarded = [];

    protected $casts = [
        'is_primary' => 'boolean',
        'health_checked_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (ProductImage $image): void {
            if (! $image->health_status) {
                $path = trim((string) $image->path);
                if ($path === '') {
                    $image->health_status = ProductImageHealthService::STATUS_EMPTY;
                } elseif (str_starts_with($path, 'http://') || str_starts_with($path, 'https://')) {
                    $image->health_status = ProductImageHealthService::STATUS_PENDING;
                } else {
                    $image->health_status = ProductImageHealthService::STATUS_PENDING;
                }
            }
        });

        static::created(function (ProductImage $image): void {
            if (app()->runningUnitTests()) {
                return;
            }

            try {
                WarmProductImageVariants::dispatch($image->getKey())->afterCommit();
            } catch (\Throwable) {
                // Non-critical variant prewarming must never abort product image creation.
            }
        });
    }

    public function scopeBroken(Builder $query): Builder
    {
        return $query->where(function (Builder $q) {
            $q->whereIn('health_status', ProductImageHealthService::BROKEN_STATUSES)
                ->orWhereNull('path')
                ->orWhereRaw("TRIM(path) = ''");
        });
    }

    public function scopeExternal(Builder $query): Builder
    {
        return $query->where(function (Builder $q) {
            $q->where('path', 'like', 'http://%')
                ->orWhere('path', 'like', 'https://%');
        });
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function url(): string
    {
        return image_url($this->path, $this->alt ?? 'product');
    }
}
