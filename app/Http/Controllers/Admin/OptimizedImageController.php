<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Services\OptimizedImageCleanupService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Inertia\Inertia;

class OptimizedImageController extends Controller
{
    public function index(Request $request, OptimizedImageCleanupService $cleanup)
    {
        $perPage = (int) $request->input('per_page', 50);
        $perPage = in_array($perPage, [25, 50, 100, 250, 500], true) ? $perPage : 50;
        $page = max(1, (int) $request->input('page', 1));
        $q = trim((string) $request->input('q', ''));
        $minKb = max(0, (int) $request->input('min_kb', 0));
        $minAgeDays = max(0, (int) $request->input('min_age_days', 0));

        $scan = $cleanup->scan();
        $summary = $cleanup->cacheSummary();
        $filteredFiles = collect($scan['files'])
            ->when($q !== '', fn ($items) => $items->filter(fn (array $file) => str_contains(strtolower((string) $file['filename']), strtolower($q))))
            ->when($minKb > 0, fn ($items) => $items->filter(fn (array $file) => (int) ($file['bytes'] ?? 0) >= $minKb * 1024))
            ->when($minAgeDays > 0, fn ($items) => $items->filter(fn (array $file) => (int) ($file['age_days'] ?? 0) >= $minAgeDays))
            ->values();

        $total = $filteredFiles->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min($page, $lastPage);
        $offset = ($page - 1) * $perPage;
        $user = $request->user();

        return Inertia::render('Admin/OptimizedImages/Index', [
            ...$scan,
            'files' => array_values($filteredFiles->slice($offset, $perPage)->all()),
            'cache_summary' => $summary,
            'filters' => [
                'q' => $q,
                'min_kb' => $minKb ?: '',
                'min_age_days' => $minAgeDays ?: '',
            ],
            'capabilities' => [
                'can_delete' => (bool) $user?->hasPermission('optimized_images.delete'),
                'can_execute' => (bool) $user?->hasPermission('optimized_images.execute'),
                'can_view_trash' => (bool) $user?->hasPermission('recovery_trash.view'),
            ],
            'trash_retention_days' => (int) config('optimized-images.trash_retention_days', 30),
            'pagination' => [
                'current_page' => $page,
                'per_page' => $perPage,
                'total' => $total,
                'last_page' => $lastPage,
                'from' => $total > 0 ? $offset + 1 : 0,
                'to' => min($offset + $perPage, $total),
            ],
        ]);
    }

    public function prewarm()
    {
        $exit = Artisan::call('storefront:prewarm-images', [
            '--kind' => 'all',
            '--limit' => 150,
        ]);

        if ($exit !== 0) {
            return back()->with('error', 'Image prewarm aborted (check free disk space threshold in System Health).');
        }

        return back()->with('status', trim(Artisan::output()) ?: 'Prewarmed storefront image variants.');
    }

    public function delete(Request $request, OptimizedImageCleanupService $cleanup)
    {
        $data = $request->validate([
            'filenames' => ['required', 'array', 'min:1', 'max:1000'],
            'filenames.*' => ['required', 'string', 'regex:/^[a-f0-9]{64}\.webp$/i'],
        ]);
        $result = $cleanup->delete($data['filenames']);

        return back()->with('status', count($result['quarantined']).' orphaned optimized image(s) moved to recovery trash for '.config('optimized-images.trash_retention_days', 30).' days.'.(count($result['skipped']) ? ' Some files were skipped because they are no longer orphaned.' : ''));
    }

    public function trash(Request $request, OptimizedImageCleanupService $cleanup)
    {
        $user = $request->user();

        return Inertia::render('Admin/OptimizedImages/Trash', [
            'batches' => $cleanup->trash(),
            'trash_retention_days' => (int) config('optimized-images.trash_retention_days', 30),
            'capabilities' => [
                'can_restore' => (bool) $user?->hasPermission('recovery_trash.execute'),
                'can_purge' => (bool) $user?->hasPermission('recovery_trash.delete'),
            ],
        ]);
    }

    public function previewTrash(string $batch, string $filename, OptimizedImageCleanupService $cleanup)
    {
        $path = $cleanup->trashFile($batch, $filename);
        abort_unless($path, 404);

        return response()->file($path, [
            'Content-Type' => 'image/webp',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    public function restoreTrash(Request $request, OptimizedImageCleanupService $cleanup)
    {
        $data = $request->validate([
            'batch' => ['required', 'string', 'regex:/^[0-9]{8}_[0-9]{6}-[a-z0-9]{8}$/'],
            'filename' => ['required', 'string', 'regex:/^[a-f0-9]{64}\.webp$/i'],
        ]);

        $restored = $cleanup->restore($data['batch'], $data['filename']);

        return back()->with('status', $restored
            ? 'Optimized image restored successfully.'
            : 'The image could not be restored because it is missing, already exists, or is now protected.');
    }

    public function purgeTrash(OptimizedImageCleanupService $cleanup)
    {
        $result = $cleanup->purgeTrash();

        return back()->with('status', 'Permanently removed '.$result['purged'].' expired recovery batch(es) and freed '.$result['formatted'].'.');
    }

    public function purgeAllTrash(OptimizedImageCleanupService $cleanup)
    {
        $result = $cleanup->purgeTrash(null, true);

        return back()->with('status', 'Permanently cleared '.$result['purged'].' recovery trash batch(es) and freed '.$result['formatted'].'.');
    }
}
