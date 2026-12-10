<?php

namespace App\Services;

use App\Models\Product;
use App\Models\ProductImage;
use App\Services\Dropshipping\Security\SupplierImageUrlValidator;
use App\Services\Dropshipping\SupplierImageMirrorService;

/**
 * Evaluates, persists, and repairs product image disk/remote health so admins can shortlist
 * empty, missing-on-disk, unsupported, or dead-URL catalog items accurately.
 */
class ProductImageHealthService
{
    public const STATUS_PENDING = 'pending';

    public const STATUS_OK = 'ok';

    public const STATUS_MISSING_FILE = 'missing_file';

    public const STATUS_REMOTE_ERROR = 'remote_error';

    public const STATUS_UNSUPPORTED = 'unsupported';

    public const STATUS_EMPTY = 'empty';

    /** @var list<string> */
    public const BROKEN_STATUSES = [
        self::STATUS_EMPTY,
        self::STATUS_MISSING_FILE,
        self::STATUS_REMOTE_ERROR,
        self::STATUS_UNSUPPORTED,
    ];

    public function __construct(
        private readonly StorefrontImageService $images,
        private readonly SupplierImageUrlValidator $validator,
    ) {}

    /**
     * @return array{kind: 'empty'|'external'|'local', exists: bool, status: string, error: ?string}
     */
    public function classifyPath(?string $path): array
    {
        $trimmed = trim((string) $path);
        if ($trimmed === '') {
            return [
                'kind' => 'empty',
                'exists' => false,
                'status' => self::STATUS_EMPTY,
                'error' => 'Image path is empty.',
            ];
        }

        $isHttp = str_starts_with($trimmed, 'http://') || str_starts_with($trimmed, 'https://');
        $ownHost = parse_url((string) config('app.url'), PHP_URL_HOST);
        $parsedHost = parse_url($trimmed, PHP_URL_HOST);

        if ($isHttp && (! $ownHost || ! $parsedHost || strcasecmp($parsedHost, $ownHost) !== 0)) {
            $hasOptimized = $this->hasAnyOptimizedVariant($trimmed);
            try {
                $this->validator->validate($trimmed, [$parsedHost ?: '']);
            } catch (\Throwable $e) {
                return [
                    'kind' => 'external',
                    'exists' => $hasOptimized,
                    'status' => $hasOptimized ? self::STATUS_OK : self::STATUS_REMOTE_ERROR,
                    'error' => $hasOptimized ? null : $e->getMessage(),
                ];
            }

            return [
                'kind' => 'external',
                'exists' => $hasOptimized,
                'status' => $hasOptimized ? self::STATUS_OK : self::STATUS_PENDING,
                'error' => null,
            ];
        }

        // Local file check across public/uploads, public/storage, or storage/app/public fallback.
        $resolvedUrlPath = parse_url(image_url($trimmed), PHP_URL_PATH) ?: $trimmed;
        $relative = ltrim(rawurldecode($resolvedUrlPath), '/');
        $absolute = $relative !== '' ? public_path($relative) : '';

        if ($absolute !== '' && is_file($absolute)) {
            return [
                'kind' => 'local',
                'exists' => true,
                'status' => self::STATUS_OK,
                'error' => null,
            ];
        }

        if (str_starts_with($relative, 'storage/')) {
            $storageCandidate = storage_path('app/public/'.substr($relative, strlen('storage/')));
            if (is_file($storageCandidate)) {
                return [
                    'kind' => 'local',
                    'exists' => true,
                    'status' => self::STATUS_OK,
                    'error' => null,
                ];
            }
        }

        return [
            'kind' => 'local',
            'exists' => false,
            'status' => self::STATUS_MISSING_FILE,
            'error' => 'Local image file missing from disk: '.($relative ?: $trimmed),
        ];
    }

    public function isExternalUrl(?string $path): bool
    {
        $trimmed = trim((string) $path);

        return str_starts_with($trimmed, 'http://') || str_starts_with($trimmed, 'https://');
    }

    public function hasAnyOptimizedVariant(string $source): bool
    {
        foreach ([640, 320, 960] as $width) {
            $rel = $this->images->currentOptimizedPath($source, $width);
            if ($rel !== null && is_file(public_path($rel))) {
                return true;
            }
        }

        return false;
    }

    public function markStatus(ProductImage $image, string $status, ?string $error = null): void
    {
        if (! $image->exists) {
            return;
        }

        try {
            $image->forceFill([
                'health_status' => $status,
                'health_checked_at' => now(),
                'health_error' => $this->sanitizeError($error),
            ])->saveQuietly();
        } catch (\Throwable) {
            // Isolate DB constraint/transient lock issues to this single row so batch audits never abort 500.
        }
    }

    public function recordFailure(ProductImage $image, \Throwable $exception): string
    {
        $msg = trim($exception->getMessage());
        $lower = mb_strtolower($msg);
        $status = match (true) {
            str_contains($lower, 'missing') => self::STATUS_MISSING_FILE,
            str_contains($lower, 'unsupported') || str_contains($lower, 'decode') || str_contains($lower, 'gif') || str_contains($lower, 'size limit') || str_contains($lower, 'memory budget') => self::STATUS_UNSUPPORTED,
            default => self::STATUS_REMOTE_ERROR,
        };

        $this->markStatus($image, $status, $msg !== '' ? $msg : 'Image optimization failed.');

        return $status;
    }

    public function evaluateAndRepair(
        ProductImage $image,
        bool $verifyRemote = false,
        bool $attemptMirror = false,
        ?SupplierImageMirrorService $mirror = null,
        int $connectTimeout = 5,
        int $timeout = 20,
        bool $prewarmAllWidths = true,
    ): string {
        try {
            $classified = $this->classifyPath($image->path);
            if ($classified['kind'] !== 'external') {
                $this->markStatus($image, $classified['status'], $classified['error']);

                return $classified['status'];
            }

            if ($attemptMirror && $mirror !== null) {
                try {
                    if ($mirror->mirror($image, $connectTimeout, $timeout)) {
                        $image->refresh();
                        $widths = $prewarmAllWidths ? $this->images->widthsForKind('product') : [640];
                        foreach ($widths as $width) {
                            $this->images->optimized((string) $image->path, $width, $connectTimeout, $timeout);
                        }
                        $this->markStatus($image, self::STATUS_OK, null);

                        return self::STATUS_OK;
                    }
                } catch (\Throwable $e) {
                    return $this->recordFailure($image, $e);
                }
            }

            if ($verifyRemote) {
                try {
                    $this->images->optimized((string) $image->path, 640, $connectTimeout, $timeout);
                    $this->markStatus($image, self::STATUS_OK, null);

                    return self::STATUS_OK;
                } catch (\Throwable $e) {
                    return $this->recordFailure($image, $e);
                }
            }

            $nextStatus = $classified['exists']
                ? self::STATUS_OK
                : (in_array((string) $image->health_status, self::BROKEN_STATUSES, true)
                    ? (string) $image->health_status
                    : $classified['status']);
            $nextError = $nextStatus === self::STATUS_OK ? null : ($classified['error'] ?: $image->health_error);
            $this->markStatus($image, $nextStatus, $nextError);

            return $nextStatus;
        } catch (\Throwable $e) {
            return $this->recordFailure($image, $e);
        }
    }

    private function sanitizeError(?string $error): ?string
    {
        if ($error === null) {
            return null;
        }

        $clean = function_exists('mb_convert_encoding')
            ? (string) mb_convert_encoding($error, 'UTF-8', 'UTF-8')
            : $error;
        $clean = trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $clean));
        if ($clean === '') {
            return null;
        }

        return mb_substr($clean, 0, 255, 'UTF-8');
    }

    /**
     * Summarize a product's overall image health for Admin UI badges and CSV export.
     *
     * @return array{status: 'ok'|'missing'|'broken'|'external'|'pending', broken_count: int, external_count: int, primary_path: string, error: ?string}
     */
    public function summarizeProduct(Product $product): array
    {
        $images = $product->relationLoaded('images') ? $product->images : $product->images()->get();
        if ($images->isEmpty()) {
            return [
                'status' => 'missing',
                'broken_count' => 1,
                'external_count' => 0,
                'primary_path' => '',
                'error' => 'Product has no image records.',
            ];
        }

        $primary = $images->firstWhere('is_primary', true) ?? $images->first();
        $broken = 0;
        $external = 0;
        $firstError = null;

        foreach ($images as $img) {
            $path = trim((string) $img->path);
            if ($path === '' || in_array((string) $img->health_status, self::BROKEN_STATUSES, true)) {
                $broken++;
                $firstError ??= $img->health_error ?: ($path === '' ? 'Empty image path.' : null);
            } else {
                $check = $this->classifyPath($path);
                if (in_array($check['status'], self::BROKEN_STATUSES, true)) {
                    $broken++;
                    $firstError ??= $check['error'];
                }
            }

            if ($this->isExternalUrl($path)) {
                $external++;
            }
        }

        $status = match (true) {
            $broken > 0 => 'broken',
            $external > 0 && ! $this->hasAnyOptimizedVariant((string) ($primary?->path ?? '')) => 'external',
            default => 'ok',
        };

        return [
            'status' => $status,
            'broken_count' => $broken,
            'external_count' => $external,
            'primary_path' => (string) ($primary?->path ?? ''),
            'error' => $firstError,
        ];
    }
}
