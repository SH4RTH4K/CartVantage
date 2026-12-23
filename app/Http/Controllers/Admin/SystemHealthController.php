<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Jobs\CreateStoreBackup;
use App\Models\Setting;
use App\Services\DatabaseBackupService;
use App\Services\DatabaseCacheService;
use App\Services\FileCacheService;
use App\Services\StorageDiagnosticsService;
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
    public function index(
        Request $request,
        DatabaseCacheService $databaseCache,
        FileCacheService $fileCache,
        DatabaseBackupService $backups,
        StorageDiagnosticsService $diagnostics,
    ) {
        $databaseStorage = $diagnostics->databaseTables(12);
        $user = $request->user();
        $diskQuotaBytes = $diagnostics->resolveQuotaBytes('disk_quota_bytes', 'system_disk_quota_mb');
        $dbQuotaBytes = $diagnostics->resolveQuotaBytes('db_quota_bytes', 'system_db_quota_mb');

        return Inertia::render('Admin/SystemHealth', [
            'health' => $this->health($diagnostics, (int) ($databaseStorage['total_bytes'] ?? 0)),
            'migrations' => $this->migrationStatus(),
            'backups' => $this->backups(),
            'unregisteredBackups' => $backups->unregisteredFiles(),
            'databaseCache' => $databaseCache->stats(),
            'fileCache' => $fileCache->stats(),
            'databaseStorage' => $databaseStorage,
            'logStats' => $diagnostics->logStats(),
            'strayArtifacts' => $diagnostics->strayArtifacts(),
            'quotaSettings' => [
                'disk_quota_mb' => $diskQuotaBytes !== null ? (int) round($diskQuotaBytes / 1048576) : '',
                'db_quota_mb' => $dbQuotaBytes !== null ? (int) round($dbQuotaBytes / 1048576) : '',
            ],
            'backupRetentionDays' => max(1, (int) config('system-health.retention_days', 14)),
            'backupScheduleEnabled' => $backups->scheduledBackupEnabled(),
            'capabilities' => [
                'can_execute' => (bool) $user?->hasPermission('system_health.execute'),
                'can_add_backup' => (bool) $user?->hasPermission('backups.add'),
                'can_view_backups' => (bool) $user?->hasPermission('backups.view'),
                'can_delete_backup' => (bool) $user?->hasPermission('backups.delete'),
                'can_restore_backup' => (bool) $user?->hasPermission('backups.execute'),
                'can_view_optimized' => (bool) $user?->hasPermission('optimized_images.view'),
                'can_view_trash' => (bool) $user?->hasPermission('recovery_trash.view'),
                'can_view_git' => (bool) $user?->hasPermission('git_repository.view'),
                'can_view_dropshipping_storage' => (bool) (config('dropshipping.enabled') && $user?->hasPermission('storage_usage.view')),
            ],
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
            Cache::forget('system-health.project-storage');
        }

        return back()->with('status', 'Backup deleted.');
    }

    public function deleteUnregisteredBackup(Request $request, DatabaseBackupService $backups)
    {
        $data = $request->validate([
            'filename' => ['required', 'string', 'max:255', 'regex:/^[A-Za-z0-9._-]+\.(tar|tar\.gz|sql\.gz|zip)$/i'],
        ]);

        try {
            $freed = $backups->deleteUnregisteredFile($data['filename']);

            return back()->with('status', $freed > 0
                ? 'Removed unregistered archive '.$data['filename'].' (freed '.$this->formatBytes((float) $freed).').'
                : 'Unregistered archive was already removed.');
        } catch (\Throwable $exception) {
            return back()->with('error', $exception->getMessage());
        }
    }

    public function purgeUnregisteredBackups(DatabaseBackupService $backups)
    {
        $result = $backups->purgeUnregisteredFiles();

        return back()->with('status', 'Removed '.$result['deleted'].' unregistered/interrupted backup file(s) and freed '.$this->formatBytes((float) $result['freed_bytes']).'.');
    }

    public function clearCache()
    {
        try {
            Artisan::call('optimize:clear', ['--no-ansi' => true]);
            Artisan::call('view:cache', ['--no-ansi' => true]);
            app(StorefrontPageCache::class)->invalidate();
            $filePruned = app(FileCacheService::class)->pruneExpired();
            Cache::forget('system-health.project-storage');

            $suffix = ($filePruned['deleted'] ?? 0) > 0
                ? ' Removed '.number_format($filePruned['deleted']).' expired file-cache entry(s) ('.$filePruned['freed_formatted'].').'
                : '';

            return back()->with('status', 'Application and storefront caches cleared and compiled views rebuilt.'.$suffix);
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Cache refresh failed: '.$exception->getMessage());
        }
    }

    public function toggleBackupSchedule(Request $request, DatabaseBackupService $backups)
    {
        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
        ]);

        $enabled = (bool) $data['enabled'];
        Setting::put('system_auto_backup_enabled', $enabled ? '1' : '0');

        return back()->with('status', $enabled
            ? 'Automatic daily 02:00 backups enabled.'
            : 'Automatic daily 02:00 backups paused to conserve disk quota.');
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

    public function pruneFileCache(FileCacheService $fileCache)
    {
        try {
            $result = $fileCache->pruneExpired();

            return back()->with('status', number_format($result['deleted']).' expired file-cache entry(s) removed (freed '.$result['freed_formatted'].').');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'File cache prune failed: '.$exception->getMessage());
        }
    }

    public function clearFileCache(FileCacheService $fileCache)
    {
        try {
            $result = $fileCache->clear();

            return back()->with('status', number_format($result['deleted']).' file-cache entry(s) cleared (freed '.$result['freed_formatted'].').');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'File cache clear failed: '.$exception->getMessage());
        }
    }

    public function truncateLogs(StorageDiagnosticsService $diagnostics)
    {
        try {
            $result = $diagnostics->truncateLogs();
            Cache::forget('system-health.project-storage');

            return back()->with('status', 'Truncated '.$result['files'].' log file(s) and freed '.$result['freed_formatted'].'.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Log cleanup failed: '.$exception->getMessage());
        }
    }

    public function cleanResponsiveArtifacts(StorageDiagnosticsService $diagnostics)
    {
        try {
            $result = $diagnostics->cleanResponsiveCheck();
            Cache::forget('system-health.project-storage');

            return back()->with('status', $result['removed']
                ? 'Removed .responsive-check ('.$result['files'].' files, freed '.$result['freed_formatted'].').'
                : 'No .responsive-check debug folder found.');
        } catch (\Throwable $exception) {
            report($exception);

            return back()->with('error', 'Debug folder cleanup failed: '.$exception->getMessage());
        }
    }

    public function saveQuotaSettings(Request $request)
    {
        $data = $request->validate([
            'disk_quota_mb' => ['nullable', 'integer', 'min:0', 'max:10485760'],
            'db_quota_mb' => ['nullable', 'integer', 'min:0', 'max:1048576'],
        ]);

        Setting::putMany([
            'system_disk_quota_mb' => ($data['disk_quota_mb'] ?? null) !== null ? (string) $data['disk_quota_mb'] : '',
            'system_db_quota_mb' => ($data['db_quota_mb'] ?? null) !== null ? (string) $data['db_quota_mb'] : '',
        ]);
        Cache::forget('system-health.project-storage');

        return back()->with('status', 'Storage quota thresholds saved.');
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

    private function health(StorageDiagnosticsService $diagnostics, int $databaseBytes = 0): array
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
        $disk = $diagnostics->cachedDiskHealth($databaseBytes);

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
            'disk' => $disk,
            'environment' => [
                'ok' => config('app.env') === 'production' && ! config('app.debug'),
                'message' => $environment,
            ],
        ];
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
