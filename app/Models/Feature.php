<?php

namespace App\Models;

use App\Services\StorefrontPageCache;
use Illuminate\Database\Eloquent\Model;

class Feature extends Model
{
    protected $guarded = [];

    protected $casts = [
        'is_active' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::saved(fn () => app(StorefrontPageCache::class)->invalidate());
        static::deleted(fn () => app(StorefrontPageCache::class)->invalidate());
    }
}
