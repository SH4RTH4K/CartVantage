<?php

namespace App\Services;

use App\Models\Banner;
use App\Models\Category;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use RuntimeException;

class OptimizedImageCleanupService
{
    private const TRASH_DIRECTORY = 'optimized-image-trash';

    public function __construct(private readonly StorefrontImageService $images) {}

    /** @return array{directory:string, files:array<int,array<string,mixed>>, orphaned_count:int, orphaned_bytes:int, orphaned_formatted:string, protected_count:int} */
    public function scan(): array
    {
        $directory = public_path('uploads/optimized');
        $protected = $this->protectedVariants();
        $files = [];
        $bytes = 0;

        if (is_dir($directory)) {
            try {
                $iterator = new \FilesystemIterator($directory, \FilesystemIterator::SKIP_DOTS);
                foreach ($iterator as $file) {
                    if (! $file->isFile() || strtolower($file->getExtension()) !== 'webp') {
                        continue;
                    }
                    if (isset($protected[$file->getFilename()])) {
                        continue;
                    }

                    $size = max(0, (int) $file->getSize());
                    $modified = $file->getMTime();
                    $files[] = [
                        'filename' => $file->getFilename(),
                        'status' => 'orphaned',
                        'path' => 'public/uploads/optimized/'.$file->getFilename(),
                        'bytes' => $size,
                        'formatted' => $this->formatBytes($size),
                        'modified_at' => date('Y-m-d H:i:s', $modified),
                        'age_days' => max(0, (int) floor((time() - $modified) / 86400)),
                    ];
                    $bytes += $size;
                }
            } catch (\Throwable $exception) {
                throw new RuntimeException('Could not scan optimized images: '.$exception->getMessage(), 0, $exception);
            }
        }

        usort($files, fn (array $left, array $right): int => $right['bytes'] <=> $left['bytes']);

        return [
            'directory' => 'public/uploads/optimized',
            'files' => $files,
            'orphaned_count' => count($files),
            'orphaned_bytes' => $bytes,
            'orphaned_formatted' => $this->formatBytes($bytes),
            'protected_count' => count($protected),
        ];
    }

    /**
     * Remove orphaned optimized `.webp` files either to 30-day recovery trash (default)
     * or permanently from disk when `$skipTrash` is true. Current referenced variants
     * are always skipped and left intact.
     *
     * @param  list<string>  $filenames
     * @return array{quarantined:list<string>,deleted:list<string>,skipped:list<string>,bytes:int,formatted:string}
     */
    public function quarantine(array $filenames): array
    {
        return $this->delete($filenames, false);
    }

    /**
     * @param  list<string>  $filenames
     * @return array{quarantined:list<string>,deleted:list<string>,skipped:list<string>,bytes:int,formatted:string}
     */
    public function delete(array $filenames, bool $skipTrash = false): array
    {
        $scan = $this->scan();
        $orphans = collect($scan['files'])->keyBy('filename');
        $quarantined = [];
        $deleted = [];
        $skipped = [];
        $freedBytes = 0;
        $batchDirectory = $skipTrash
            ? null
            : storage_path('app/private/'.self::TRASH_DIRECTORY.'/'.now()->format('Ymd_His').'-'.Str::lower(Str::random(8)));

        foreach (array_values(array_unique($filenames)) as $filename) {
            if (! is_string($filename) || ! preg_match('/^[a-f0-9]{64}\.webp$/i', $filename) || ! $orphans->has($filename)) {
                $skipped[] = $filename;
                continue;
            }

            $path = public_path('uploads/optimized/'.$filename);
            if (! is_file($path)) {
                $skipped[] = $filename;
                continue;
            }

            $fileBytes = max(0, (int) (@filesize($path) ?: 0));

            if ($skipTrash) {
                if (@unlink($path)) {
                    $deleted[] = $filename;
                    $freedBytes += $fileBytes;
                } else {
                    $skipped[] = $filename;
                }
                continue;
            }

            File::ensureDirectoryExists($batchDirectory, 0700);
            $destination = $batchDirectory.'/'.$filename;
            if (@rename($path, $destination)) {
                $quarantined[] = $filename;
                $freedBytes += $fileBytes;
            } else {
                $skipped[] = $filename;
            }
        }

        if ($batchDirectory !== null && $quarantined === [] && is_dir($batchDirectory)) {
            File::deleteDirectory($batchDirectory);
        }

        return [
            'quarantined' => $quarantined,
            'deleted' => $deleted,
            'skipped' => $skipped,
            'bytes' => $freedBytes,
            'formatted' => $this->formatBytes($freedBytes),
        ];
    }

    /**
     * Count total WebP files and bytes currently cached under `public/uploads/optimized`.
     *
     * @return array{total_files:int, total_bytes:int, total_formatted:string}
     */
    public function cacheSummary(): array
    {
        $directory = public_path('uploads/optimized');
        $files = 0;
        $bytes = 0;

        if (is_dir($directory)) {
            foreach (new \FilesystemIterator($directory, \FilesystemIterator::SKIP_DOTS) as $file) {
                if (! $file->isFile() || strtolower($file->getExtension()) !== 'webp') {
                    continue;
                }
                $files++;
                $bytes += max(0, (int) $file->getSize());
            }
        }

        return [
            'total_files' => $files,
            'total_bytes' => $bytes,
            'total_formatted' => $this->formatBytes($bytes),
        ];
    }

    /** @return array{purged:int, remaining:int, bytes:int, formatted:string} */
    public function purgeTrash(?int $retentionDays = null, bool $purgeAll = false, int $maxBatches = 0): array
    {
        $retentionDays = max(1, $retentionDays ?? (int) config('optimized-images.trash_retention_days', 30));
        $root = storage_path('app/private/'.self::TRASH_DIRECTORY);
        $cutoff = now()->subDays($retentionDays)->timestamp;
        $purged = 0;
        $remaining = 0;
        $bytes = 0;

        if (! is_dir($root)) {
            return ['purged' => 0, 'remaining' => 0, 'bytes' => 0, 'formatted' => $this->formatBytes(0)];
        }

        if (function_exists('ignore_user_abort')) {
            @ignore_user_abort(true);
        }

        $directories = File::directories($root);

        foreach ($directories as $directory) {
            $modified = @filemtime($directory);
            if (! $purgeAll && ($modified === false || $modified > $cutoff)) {
                continue;
            }

            if ($maxBatches > 0 && $purged >= $maxBatches) {
                $remaining++;
                continue;
            }

            $bytes += $this->fastDeleteDirectoryWithBytes($directory);
            $purged++;
        }

        if (! $purgeAll) {
            $remaining = count(File::directories($root));
        }

        return [
            'purged' => $purged,
            'remaining' => $remaining,
            'bytes' => $bytes,
            'formatted' => $this->formatBytes($bytes),
        ];
    }

    /** @return array<int,array<string,mixed>> */
    public function trash(?int $retentionDays = null): array
    {
        $retentionDays = max(1, $retentionDays ?? (int) config('optimized-images.trash_retention_days', 30));
        $root = storage_path('app/private/'.self::TRASH_DIRECTORY);
        $batches = [];

        if (! is_dir($root)) {
            return [];
        }

        $directories = File::directories($root);
        $previewCap = count($directories) > 3 ? 25 : 100;

        foreach ($directories as $directory) {
            $batch = basename($directory);
            $createdTimestamp = @filemtime($directory);
            if ($createdTimestamp === false) {
                continue;
            }

            $fileCount = 0;
            $totalBytes = 0;
            $sampleFiles = [];

            foreach (new \FilesystemIterator($directory, \FilesystemIterator::SKIP_DOTS) as $entry) {
                if (! $entry->isFile()) {
                    continue;
                }

                $filename = $entry->getFilename();
                if (! str_ends_with(strtolower($filename), '.webp') || ! preg_match('/^[a-f0-9]{64}\.webp$/i', $filename)) {
                    continue;
                }

                $size = max(0, (int) $entry->getSize());
                $fileCount++;
                $totalBytes += $size;

                if (count($sampleFiles) < $previewCap) {
                    $sampleFiles[] = [
                        'filename' => $filename,
                        'formatted' => $this->formatBytes($size),
                        'bytes' => $size,
                        'preview_url' => route('admin.optimized-images.trash.preview', [$batch, $filename]),
                    ];
                }
            }

            if ($fileCount === 0) {
                continue;
            }

            usort($sampleFiles, fn (array $left, array $right): int => $right['bytes'] <=> $left['bytes']);
            $expiresTimestamp = $createdTimestamp + ($retentionDays * 86400);
            $batches[] = [
                'id' => $batch,
                'created_at' => date(DATE_ATOM, $createdTimestamp),
                'expires_at' => date(DATE_ATOM, $expiresTimestamp),
                'age_days' => max(0, (int) floor((time() - $createdTimestamp) / 86400)),
                'expired' => time() >= $expiresTimestamp,
                'files' => $sampleFiles,
                'truncated_files' => max(0, $fileCount - count($sampleFiles)),
                'file_count' => $fileCount,
                'bytes' => $totalBytes,
                'formatted' => $this->formatBytes($totalBytes),
            ];
        }

        usort($batches, fn (array $left, array $right): int => strcmp($right['created_at'], $left['created_at']));

        return $batches;
    }

    public function restore(string $batch, string $filename): bool
    {
        $source = $this->trashPath($batch, $filename);
        if (! $source || ! is_file($source)) {
            return false;
        }

        $protected = $this->protectedVariants();
        if (isset($protected[$filename])) {
            return false;
        }

        $destination = public_path('uploads/optimized/'.$filename);
        if (is_file($destination)) {
            return false;
        }

        File::ensureDirectoryExists(dirname($destination), 0775);

        return @rename($source, $destination);
    }

    public function trashFile(string $batch, string $filename): ?string
    {
        $path = $this->trashPath($batch, $filename);

        return $path && is_file($path) ? $path : null;
    }

    /** @return array<string, true> */
    public function protectedVariants(): array
    {
        $sources = new Collection();
        $sources = $sources
            ->merge(ProductImage::query()->pluck('path'))
            ->merge(ProductVariant::query()->whereNotNull('image_path')->pluck('image_path'))
            ->merge(Category::query()->pluck('image'))
            ->merge(Banner::query()->pluck('image'))
            ->push(setting('logo', ''))
            ->push(setting('favicon', ''))
            ->push(setting('seo_share_image', ''))
            ->filter(fn ($source) => is_string($source) && trim($source) !== '')
            ->unique();

        $protected = [];
        foreach ($sources as $source) {
            foreach (StorefrontImageService::WIDTHS as $width) {
                $path = $this->images->currentOptimizedPath((string) $source, $width);
                if ($path) {
                    $protected[basename($path)] = true;
                }
            }
        }

        return $protected;
    }

    private function formatBytes(int $bytes): string
    {
        $amount = (float) $bytes;
        $units = ['B', 'KB', 'MB', 'GB', 'TB'];
        $index = 0;
        while ($amount >= 1024 && $index < count($units) - 1) {
            $amount /= 1024;
            $index++;
        }

        return number_format($amount, $index === 0 ? 0 : 1).' '.$units[$index];
    }

    /** Single-pass delete that sums file sizes while unlinking to avoid double stat overhead on large batches. */
    private function fastDeleteDirectoryWithBytes(string $directory): int
    {
        if (! is_dir($directory)) {
            return 0;
        }

        $bytes = 0;
        $iterator = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($directory, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );

        foreach ($iterator as $item) {
            if ($item->isDir()) {
                @rmdir($item->getPathname());
                continue;
            }

            $bytes += max(0, (int) $item->getSize());
            @unlink($item->getPathname());
        }

        @rmdir($directory);

        return $bytes;
    }

    private function trashPath(string $batch, string $filename): ?string
    {
        if (! preg_match('/^[0-9]{8}_[0-9]{6}-[a-z0-9]{8}$/', $batch) || ! preg_match('/^[a-f0-9]{64}\.webp$/i', $filename)) {
            return null;
        }

        return storage_path('app/private/'.self::TRASH_DIRECTORY.'/'.$batch.'/'.$filename);
    }
}
