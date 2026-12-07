<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Jobs\CreateStoreBackup;
use App\Services\DatabaseBackupService;
use App\Services\DatabaseCacheService;
use App\Services\StorefrontPageCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Inertia\Inertia;

class SystemHealthController extends Controller
{
    public function index(DatabaseCacheService $databaseCache)
    {
        return Inertia::render('Admin/SystemHealth', [
            'health' => $this->health(),
            'migrations' => $this->migrationStatus(),
            'backups' => $this->backups(),
            'databaseCache' => $databaseCache->stats(),
            'backupRetentionDays' => max(1, (int) config('system-health.retention_days', 14)),
        ]);
    }

    public function createBackup(DatabaseBackupService $backups)
    {
        return $this->queueBackup($backups, 'database', 'Database backup');
    }

    public function createMediaBackup(DatabaseBackupService $backups)
    {
        return $this->queueBackup($backups, 'media', 'Media backup');
    }

    public function createFullBackup(DatabaseBackupService $backups)
    {
        return $this->queueBackup($backups, 'full', 'Full backup');
    }

    /** Browser-driven fallback for shared hosting without cron or SSH. */
    public function processNextBackup(DatabaseBackupService $backups)
    {
        $record = DB::table('system_backups')
            ->where('status', 'queued')
            ->oldest('id')
            ->first();

        if (! $record) {
            return response()->json(['status' => 'idle']);
        }

        $type = $this->queuedBackupType((int) $record->id);
        if (! $type) {
            return response()->json([
                'status' => 'blocked',
                'message' => 'The backup job is not available in the application queue yet.',
            ], 409);
        }

        try {
            $backups->runQueued((int) $record->id, $type);

            return response()->json(['status' => 'completed', 'backup_id' => (int) $record->id]);
        } catch (\Throwable $exception) {
            report($exception);
            $backups->failQueued((int) $record->id, $exception->getMessage());

            return response()->json(['status' => 'failed', 'message' => $exception->getMessage()], 500);
        }
    }

    public function restoreDatabase(Request $request, DatabaseBackupService $backups)
    {
        $file = $request->file('backup');
        $this->validateRestoreFile($request, 'backup', '/^ecommerce-\d{4}-\d{2}-\d{2}-\d{6}\.sql\.gz$/i');

        $safetyId = null;
        try {
            $safetyId = $backups->create($this->actorName('pre-restore'));
            $backups->restore($file->getRealPath());
            Cache::flush();

            return back()->with('status', 'Database restored successfully. Safety backup #'.$safetyId.' was created first.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Database restore failed. Safety backup: '.($safetyId ?? 'unavailable').'. '.$exception->getMessage());
        }
    }

    public function restoreMedia(Request $request, DatabaseBackupService $backups)
    {
        $file = $request->file('media_backup');
        $this->validateRestoreFile($request, 'media_backup', '/^ecommerce-\d{4}-\d{2}-\d{2}-\d{6}\.media\.tar\.gz$/i');

        try {
            $backups->restoreMedia($file->getRealPath());
            Cache::flush();

            return back()->with('status', 'Media restore completed successfully.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Media restore failed: '.$exception->getMessage());
        }
    }

    public function restoreFull(Request $request, DatabaseBackupService $backups)
    {
        $file = $request->file('full_backup');
        $this->validateRestoreFile($request, 'full_backup', '/^ecommerce-\d{4}-\d{2}-\d{2}-\d{6}\.full\.tar\.gz$/i');

        $safetyId = null;
        try {
            $safetyId = $backups->createFull($this->actorName('pre-full-restore'));
            $backups->restoreFull($file->getRealPath());
            Cache::flush();

            return back()->with('status', 'Full restore completed successfully. Safety backup #'.$safetyId.' was created first.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Full restore failed. Safety backup: '.($safetyId ?? 'unavailable').'. '.$exception->getMessage());
        }
    }

    public function download(int $backup)
    {
        abort_unless(Schema::hasTable('system_backups'), 404);

        $record = DB::table('system_backups')
            ->where('id', $backup)
            ->where('status', 'completed')
            ->first();

        abort_unless($record, 404);

        $disk = Storage::disk($record->disk);
        abort_unless(method_exists($disk, 'path') && $disk->exists('backups/'.$record->filename), 404);

        return response()->download($disk->path('backups/'.$record->filename), $record->filename, [
            'Content-Type' => 'application/gzip',
        ]);
    }

    public function destroy(int $backup)
    {
        abort_unless(Schema::hasTable('system_backups'), 404);

        $record = DB::table('system_backups')->where('id', $backup)->first();
        if ($record) {
            Storage::disk($record->disk)->delete('backups/'.$record->filename);
            DB::table('system_backups')->where('id', $backup)->delete();
        }

        return back()->with('status', 'Backup deleted.');
    }

    public function clearCache()
    {
        try {
            Artisan::call('optimize:clear', ['--no-ansi' => true]);
            Artisan::call('view:cache', ['--no-ansi' => true]);
            app(StorefrontPageCache::class)->invalidate();

            return back()->with('status', 'Application and storefront caches cleared and compiled views rebuilt.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Cache refresh failed: '.$exception->getMessage());
        }
    }

    public function pruneExpiredCache(DatabaseCacheService $databaseCache)
    {
        try {
            $deleted = $databaseCache->pruneExpired();

            return back()->with('status', number_format($deleted).' expired database cache row(s) removed.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Expired cache cleanup failed: '.$exception->getMessage());
        }
    }

    public function clearDatabaseCache(DatabaseCacheService $databaseCache)
    {
        try {
            $deleted = $databaseCache->clear();

            return back()->with('status', number_format($deleted).' temporary database cache row(s) removed and table space released.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Database cache cleanup failed: '.$exception->getMessage());
        }
    }

    public function runMigrations()
    {
        try {
            Artisan::call('migrate', ['--force' => true, '--no-ansi' => true]);
            $output = trim(Artisan::output());

            return back()->with('status', $output !== '' ? $output : 'Database migrations completed successfully.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Migration failed: '.$exception->getMessage());
        }
    }

    private function health(): array
    {
        try {
            DB::select('SELECT 1');
            $database = ['ok' => true, 'message' => 'Connected'];
        } catch (\Throwable $exception) {
            $database = ['ok' => false, 'message' => Str::limit($exception->getMessage(), 180)];
        }

        $directories = [
            storage_path('app'),
            storage_path('framework'),
            storage_path('logs'),
        ];
        $storageWritable = collect($directories)->every(fn (string $directory) => is_dir($directory) && is_writable($directory));
        $environment = config('app.env').(config('app.debug') ? ' · debug ON' : ' · debug off');

        return [
            'database' => $database,
            'storage' => [
                'ok' => $storageWritable,
                'message' => $storageWritable ? 'Writable' : 'One or more runtime directories are not writable',
            ],
            'php' => [
                'ok' => version_compare(PHP_VERSION, '8.3.0', '>='),
                'message' => PHP_VERSION,
            ],
            'laravel' => [
                'ok' => true,
                'message' => app()->version(),
            ],
            'disk' => $this->diskHealth(),
            'environment' => [
                'ok' => config('app.env') === 'production' && ! config('app.debug'),
                'message' => $environment,
            ],
        ];
    }

    private function diskHealth(): array
    {
        return Cache::remember('system-health.project-storage', now()->addSeconds(60), function (): array {
            $root = realpath(base_path());
            if ($root === false || ! is_dir($root)) {
                return ['ok' => false, 'message' => 'Project directory unavailable', 'breakdown' => []];
            }

            $project = $this->scanDirectory($root);
            $breakdown = [];

            $uploadsSourcePath = base_path('public/uploads');
            if (is_dir($uploadsSourcePath)) {
                $usage = $this->scanDirectory($uploadsSourcePath, ['optimized', 'suppliers']);
                $breakdown[] = [
                    'label' => 'Uploads (Source Media)',
                    'path' => 'public/uploads',
                    'bytes' => $usage[0],
                    'formatted' => $this->formatBytes((float) $usage[0]),
                    'files' => $usage[1],
                ];
            }

            foreach ([
                'public/uploads/suppliers' => 'Supplier Image Masters',
                'public/uploads/optimized' => 'Optimized Image Cache',
                'storage/app/private/optimized-image-trash' => 'Image Recovery Trash',
                'storage/app/private/backups' => 'System Backups',
                'public/build' => 'Build assets',
                'storage/app' => 'Private storage',
                'storage/logs' => 'Logs',
                'storage/framework' => 'Framework cache',
                'database' => 'Database files',
            ] as $relative => $label) {
                $path = base_path($relative);
                if (! is_dir($path) && ! is_file($path)) {
                    continue;
                }

                $excluded = $relative === 'storage/app' ? ['backups', 'optimized-image-trash'] : [];
                $usage = is_dir($path) ? $this->scanDirectory($path, $excluded) : [filesize($path) ?: 0, 1, 0];
                $breakdown[] = [
                    'label' => $label,
                    'path' => $relative,
                    'bytes' => $usage[0],
                    'formatted' => $this->formatBytes((float) $usage[0]),
                    'files' => $usage[1],
                ];
            }

            $freeRaw = @disk_free_space($root);
            $totalRaw = @disk_total_space($root);
            $freeBytes = is_numeric($freeRaw) ? (int) $freeRaw : null;
            $totalBytes = is_numeric($totalRaw) ? (int) $totalRaw : null;
            $minimumFree = max(0, (int) config('system-health.minimum_free_bytes', 0));
            $lowSpaceWarning = $freeBytes !== null && $minimumFree > 0 && $freeBytes < $minimumFree;

            return [
                'ok' => ! $lowSpaceWarning,
                'message' => 'Project files use '.$this->formatBytes((float) $project[0]).' across '.number_format($project[1]).' files'
                    .($freeBytes !== null ? ' · Free disk: '.$this->formatBytes((float) $freeBytes) : ''),
                'free_bytes' => $freeBytes,
                'free_formatted' => $freeBytes !== null ? $this->formatBytes((float) $freeBytes) : null,
                'total_bytes' => $totalBytes,
                'total_formatted' => $totalBytes !== null ? $this->formatBytes((float) $totalBytes) : null,
                'minimum_free_bytes' => $minimumFree,
                'minimum_free_formatted' => $this->formatBytes((float) $minimumFree),
                'low_space_warning' => $lowSpaceWarning,
                'breakdown' => $breakdown,
            ];
        });
    }

    /**
     * @param  list<string>  $excludeDirectories
     * @return array{0:int,1:int,2:int} [bytes, files, directories]
     */
    private function scanDirectory(string $path, array $excludeDirectories = []): array
    {
        $bytes = 0;
        $files = 0;
        $directories = 0;
        $excluded = array_flip($excludeDirectories);

        try {
            $iterator = new \FilesystemIterator($path, \FilesystemIterator::SKIP_DOTS);
            foreach ($iterator as $item) {
                if ($item->isLink()) {
                    continue;
                }
                if ($item->isDir()) {
                    if (isset($excluded[$item->getFilename()])) {
                        continue;
                    }
                    $directories++;
                    [$childBytes, $childFiles, $childDirectories] = $this->scanDirectory($item->getPathname(), $excludeDirectories);
                    $bytes += $childBytes;
                    $files += $childFiles;
                    $directories += $childDirectories;
                } elseif ($item->isFile()) {
                    $files++;
                    $bytes += max(0, (int) $item->getSize());
                }
            }
        } catch (\Throwable) {
            // Ignore files that disappear or become unreadable during the scan.
        }

        return [$bytes, $files, $directories];
    }

    private function migrationStatus(): array
    {
        try {
            $migrator = app('migrator');
            $ran = array_flip($migrator->getRepository()->getRan());
            $files = $migrator->getMigrationFiles(database_path('migrations'));
            $pending = [];

            foreach ($files as $name => $path) {
                if (! isset($ran[$name])) {
                    $pending[] = $name;
                }
            }

            return [
                'ok' => $pending === [],
                'pending' => $pending,
                'ran' => count($files) - count($pending),
                'total' => count($files),
                'message' => $pending === []
                    ? 'All database migrations are up to date.'
                    : count($pending).' pending migration(s) require attention.',
            ];
        } catch (\Throwable $exception) {
            return [
                'ok' => false,
                'pending' => [],
                'ran' => 0,
                'total' => 0,
                'message' => 'Unable to check migrations: '.Str::limit($exception->getMessage(), 180),
            ];
        }
    }

    private function backups(): array
    {
        try {
            if (! Schema::hasTable('system_backups')) {
                return [];
            }

            return DB::table('system_backups')
                ->latest()
                ->limit(30)
                ->get()
                ->map(fn ($backup) => [
                    'id' => $backup->id,
                    'filename' => $backup->filename,
                    'size_bytes' => (int) $backup->size_bytes,
                    'status' => $backup->status,
                    'created_by' => $backup->created_by,
                    'error' => $backup->error,
                    'created_at' => $backup->created_at,
                ])
                ->all();
        } catch (\Throwable) {
            return [];
        }
    }

    private function queueBackup(DatabaseBackupService $service, string $type, string $label)
    {
        try {
            $id = $service->queue($type, $this->actorName());
            CreateStoreBackup::dispatch($id, $type);

            return back()->with('status', $label.' queued for background processing. Reference #'.$id.'.');
        } catch (\Throwable $exception) {
            report($exception);

            if (isset($id)) {
                $service->failQueued($id, $exception->getMessage());
            }

            return back()->with('error', $label.' could not be queued: '.$exception->getMessage());
        }
    }

    private function queuedBackupType(int $backupId): ?string
    {
        if (! Schema::hasTable('jobs')) {
            return null;
        }

        foreach (DB::table('jobs')->where('payload', 'like', '%CreateStoreBackup%')->pluck('payload') as $payload) {
            $decoded = json_decode((string) $payload, true);
            $command = $decoded['data']['command'] ?? null;
            if (! is_string($command)) {
                continue;
            }

            try {
                $job = unserialize($command, ['allowed_classes' => [CreateStoreBackup::class]]);
            } catch (\Throwable) {
                continue;
            }

            if ($job instanceof CreateStoreBackup && $job->backupId === $backupId) {
                return $job->type;
            }
        }

        return null;
    }

    private function validateRestoreFile(Request $request, string $field, string $filenamePattern): void
    {
        $request->validate([
            $field => [
                'required',
                'file',
                'max:'.(int) ceil(config('system-health.max_restore_bytes', 524288000) / 1024),
            ],
        ]);

        $file = $request->file($field);
        abort_unless($file && preg_match($filenamePattern, $file->getClientOriginalName()), 422, 'Please upload a backup generated by this application.');
    }

    private function actorName(string $prefix = ''): string
    {
        $name = auth()->user()?->name ?: 'admin';

        return trim($prefix.' '.$name);
    }

    private function formatBytes(float $bytes): string
    {
        $units = ['B', 'KB', 'MB', 'GB', 'TB'];
        $index = 0;
        while ($bytes >= 1024 && $index < count($units) - 1) {
            $bytes /= 1024;
            $index++;
        }

        return number_format($bytes, $index === 0 ? 0 : 1).' '.$units[$index];
    }
}
