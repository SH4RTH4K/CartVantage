<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

class ContactFormField extends Model
{
    public const TYPES = [
        'text'     => 'Text',
        'email'    => 'Email',
        'tel'      => 'Phone',
        'textarea' => 'Long text',
        'select'   => 'Dropdown',
        'checkbox' => 'Checkbox',
        'file'     => 'File upload',
    ];

    public const SYSTEM_KEYS = ['name', 'email', 'phone', 'subject', 'message'];

    /** Image extensions supported by PublicUploader for storefront contact attachments. */
    public const ALLOWED_FILE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];

    public const DEFAULT_FILE_ACCEPT = '.jpg,.jpeg,.png,.webp';

    protected $guarded = [];

    protected $casts = [
        'options'     => 'array',
        'is_required' => 'boolean',
        'is_system'   => 'boolean',
        'is_active'   => 'boolean',
    ];

    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }

    public function scopeOrdered(Builder $query): Builder
    {
        return $query->orderBy('position')->orderBy('id');
    }

    public function typeLabel(): string
    {
        return self::TYPES[$this->type] ?? $this->type;
    }

    public function optionList(): array
    {
        $opts = $this->options;
        if (! is_array($opts)) {
            return [];
        }

        return array_values(array_filter(array_map(fn ($o) => trim((string) $o), $opts)));
    }

    /** @return list<string> */
    public function allowedExtensions(): array
    {
        $raw = trim((string) $this->accept);
        if ($raw === '') {
            return self::ALLOWED_FILE_EXTENSIONS;
        }

        $extensions = [];
        foreach (explode(',', $raw) as $token) {
            $token = strtolower(trim($token));
            if ($token === '') {
                continue;
            }
            if ($token === 'image/*') {
                return self::ALLOWED_FILE_EXTENSIONS;
            }
            $mapped = match ($token) {
                'image/jpeg' => ['jpg', 'jpeg'],
                'image/png' => ['png'],
                'image/gif' => ['gif'],
                'image/webp' => ['webp'],
                default => [ltrim($token, '.')],
            };
            foreach ($mapped as $ext) {
                if (in_array($ext, self::ALLOWED_FILE_EXTENSIONS, true)) {
                    $extensions[] = $ext;
                }
            }
        }

        $unique = array_values(array_unique($extensions));

        return $unique !== [] ? $unique : self::ALLOWED_FILE_EXTENSIONS;
    }

    public static function hasValidAcceptSpec(?string $accept): bool
    {
        $raw = trim((string) $accept);
        if ($raw === '') {
            return true;
        }

        $supportedTokens = [
            'jpg', '.jpg', 'jpeg', '.jpeg', 'png', '.png', 'gif', '.gif', 'webp', '.webp',
            'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/*',
        ];

        foreach (explode(',', $raw) as $token) {
            $token = strtolower(trim($token));
            if ($token !== '' && ! in_array($token, $supportedTokens, true)) {
                return false;
            }
        }

        return true;
    }

    public static function uniqueKey(string $label, ?int $ignoreId = null): string
    {
        $base = Str::slug($label, '_') ?: 'field';
        $base = Str::limit($base, 50, '');
        $key = $base;
        $i = 2;
        while (static::where('key', $key)->when($ignoreId, fn ($q) => $q->where('id', '!=', $ignoreId))->exists()) {
            $key = $base . '_' . $i++;
        }

        return $key;
    }
}
