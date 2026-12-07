<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\User;
use App\Services\OptimizedImageCleanupService;
use App\Services\StorefrontImageService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class OptimizedImageCleanupTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_admin_can_scan_and_delete_an_orphaned_optimized_image(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));
        $filename = str_repeat('a', 64).'.webp';
        $directory = public_path('uploads/optimized');
        if (! is_dir($directory)) mkdir($directory, 0775, true);
        $path = $directory.DIRECTORY_SEPARATOR.$filename;
        file_put_contents($path, 'orphan');
        touch($path, now()->subDays(10)->timestamp);

        try {
            $scan = app(OptimizedImageCleanupService::class)->scan();
            $this->assertTrue(collect($scan['files'])->contains(fn ($file) => ($file['filename'] ?? null) === $filename));

            $this->get('/admin/system/optimized-images')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('directory', 'public/uploads/optimized')
                    ->where('pagination.per_page', 50)
                    ->where('pagination.total', $scan['orphaned_count']));

            $this->post('/admin/system/optimized-images/delete', ['filenames' => [$filename]])
                ->assertSessionHasNoErrors();
            $this->assertFileDoesNotExist($path);
            $this->assertNotEmpty(glob(storage_path('app/private/optimized-image-trash/*/'.$filename)) ?: []);
        } finally {
            if (is_file($path)) unlink($path);
            foreach (glob(storage_path('app/private/optimized-image-trash/*/'.$filename)) ?: [] as $trashPath) {
                if (is_file($trashPath)) unlink($trashPath);
                $directory = dirname($trashPath);
                if (is_dir($directory)) File::deleteDirectory($directory);
            }
        }
    }

    public function test_recovery_trash_is_purged_only_after_retention_period(): void
    {
        $trashRoot = storage_path('app/private/optimized-image-trash');
        if (is_dir($trashRoot)) {
            File::deleteDirectory($trashRoot);
        }
        $oldDirectory = $trashRoot.'/old-batch';
        $recentDirectory = $trashRoot.'/recent-batch';
        File::ensureDirectoryExists($oldDirectory, 0700);
        File::ensureDirectoryExists($recentDirectory, 0700);
        file_put_contents($oldDirectory.'/old.webp', 'old');
        file_put_contents($recentDirectory.'/recent.webp', 'recent');
        touch($oldDirectory, now()->subDays(31)->timestamp);
        touch($recentDirectory, now()->subDays(2)->timestamp);

        try {
            $result = app(OptimizedImageCleanupService::class)->purgeTrash(30);

            $this->assertSame(1, $result['purged']);
            $this->assertDirectoryDoesNotExist($oldDirectory);
            $this->assertFileExists($recentDirectory.'/recent.webp');
        } finally {
            if (is_dir($trashRoot)) File::deleteDirectory($trashRoot);
        }
    }

    public function test_admin_can_view_preview_and_restore_a_quarantined_image(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));
        $filename = str_repeat('b', 64).'.webp';
        $directory = public_path('uploads/optimized');
        if (! is_dir($directory)) mkdir($directory, 0775, true);
        $path = $directory.DIRECTORY_SEPARATOR.$filename;
        file_put_contents($path, 'orphan');

        $batch = null;
        try {
            $this->post('/admin/system/optimized-images/delete', ['filenames' => [$filename]])
                ->assertSessionHasNoErrors();
            $trashPath = (glob(storage_path('app/private/optimized-image-trash/*/'.$filename)) ?: [])[0] ?? null;
            $this->assertNotNull($trashPath);
            $batch = basename(dirname($trashPath));

            $this->get('/admin/system/recovery-trash')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('batches.0.files.0.filename', $filename));
            $this->get('/admin/system/recovery-trash/'.$batch.'/'.$filename.'/preview')
                ->assertOk()
                ->assertHeader('content-type', 'image/webp');
            $this->post('/admin/system/recovery-trash/restore', ['batch' => $batch, 'filename' => $filename])
                ->assertSessionHas('status', 'Optimized image restored successfully.');
            $this->assertFileExists($path);
            $this->assertFileDoesNotExist($trashPath);
        } finally {
            if (is_file($path)) unlink($path);
            if ($batch) {
                $batchDir = storage_path('app/private/optimized-image-trash/'.$batch);
                if (is_dir($batchDir)) File::deleteDirectory($batchDir);
            }
            foreach (glob(storage_path('app/private/optimized-image-trash/*/'.$filename)) ?: [] as $trashPath) {
                if (is_file($trashPath)) unlink($trashPath);
                $batchDirectory = dirname($trashPath);
                if (is_dir($batchDirectory)) File::deleteDirectory($batchDirectory);
            }
        }
    }

    public function test_manual_delete_cannot_remove_a_current_referenced_variant(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));
        $source = 'uploads/categories/protected-'.bin2hex(random_bytes(6)).'.png';
        $sourcePath = public_path($source);
        if (! is_dir(dirname($sourcePath))) mkdir(dirname($sourcePath), 0775, true);
        $bitmap = imagecreatetruecolor(160, 160);
        imagepng($bitmap, $sourcePath);
        imagedestroy($bitmap);
        Category::create([
            'name' => 'Protected test category',
            'slug' => 'protected-test-category-'.bin2hex(random_bytes(4)),
            'image' => $source,
            'is_active' => true,
        ]);
        $variant = public_path(ltrim(app(StorefrontImageService::class)->optimized($source, 160), '/'));
        $filename = basename($variant);

        try {
            $this->post('/admin/system/optimized-images/delete', ['filenames' => [$filename]])
                ->assertSessionHasNoErrors()
                ->assertSessionHas('status', fn (string $status) => str_contains($status, 'skipped'));
            $this->assertFileExists($variant);

            $this->post('/admin/system/optimized-images/delete', ['filenames' => [$filename], 'skip_trash' => true])
                ->assertSessionHasNoErrors()
                ->assertSessionHas('status', fn (string $status) => str_contains($status, 'skipped'));
            $this->assertFileExists($variant);
        } finally {
            if (is_file($sourcePath)) unlink($sourcePath);
            if (is_file($variant)) unlink($variant);
        }
    }

    public function test_skip_trash_permanently_deletes_orphan_without_quarantine_and_enforces_rbac(): void
    {
        $filename = str_repeat('c', 64).'.webp';
        $directory = public_path('uploads/optimized');
        if (! is_dir($directory)) {
            mkdir($directory, 0775, true);
        }
        $path = $directory.DIRECTORY_SEPARATOR.$filename;
        file_put_contents($path, str_repeat('z', 4096));

        $limited = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['dashboard.view', 'optimized_images.view', 'optimized_images.delete'],
        ]);
        $admin = User::factory()->create(['role' => 'admin']);

        try {
            $this->actingAs($limited)
                ->get('/admin/system/optimized-images')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('capabilities.can_delete', true)
                    ->where('capabilities.can_skip_trash', false));

            // Users with optimized_images.delete but without recovery_trash.delete cannot bypass Recovery Trash.
            $this->actingAs($limited)
                ->post('/admin/system/optimized-images/delete', ['filenames' => [$filename], 'skip_trash' => true])
                ->assertForbidden();
            $this->assertFileExists($path);

            $this->actingAs($admin)
                ->get('/admin/system/optimized-images')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('capabilities.can_skip_trash', true));

            $this->actingAs($admin)
                ->post('/admin/system/optimized-images/delete', ['filenames' => [$filename], 'skip_trash' => true])
                ->assertSessionHasNoErrors()
                ->assertSessionHas('status', fn (string $status) => str_contains($status, 'permanently deleted (skipped recovery trash'));

            $this->assertFileDoesNotExist($path);
            $this->assertSame([], glob(storage_path('app/private/optimized-image-trash/*/'.$filename)) ?: []);
        } finally {
            if (is_file($path)) unlink($path);
            foreach (glob(storage_path('app/private/optimized-image-trash/*/'.$filename)) ?: [] as $trashPath) {
                if (is_file($trashPath)) unlink($trashPath);
                $batchDirectory = dirname($trashPath);
                if (is_dir($batchDirectory)) File::deleteDirectory($batchDirectory);
            }
        }
    }

    public function test_json_purge_all_supports_chunked_batch_limit_and_trash_caps_large_preview_lists(): void
    {
        $trashRoot = storage_path('app/private/optimized-image-trash');
        if (is_dir($trashRoot)) {
            File::deleteDirectory($trashRoot);
        }

        try {
            $batchIds = [];
            for ($b = 1; $b <= 4; $b++) {
                $batchId = sprintf('2026120%d_010000-%08x', $b, $b);
                $dir = $trashRoot.'/'.$batchId;
                File::ensureDirectoryExists($dir, 0700);
                // Put 30 files in batch 1 so preview cap (25 when >3 batches exist) triggers.
                $fileCount = $b === 1 ? 30 : 2;
                for ($f = 1; $f <= $fileCount; $f++) {
                    $name = sprintf('%064x.webp', ($b * 100) + $f);
                    file_put_contents($dir.'/'.$name, str_repeat('w', 512));
                }
                $batchIds[] = $batchId;
            }

            $service = app(OptimizedImageCleanupService::class);
            $listed = collect($service->trash())->keyBy('id');
            $this->assertSame(30, $listed[$batchIds[0]]['file_count']);
            $this->assertCount(25, $listed[$batchIds[0]]['files']);
            $this->assertSame(5, $listed[$batchIds[0]]['truncated_files']);

            $admin = User::factory()->create(['role' => 'admin']);
            $firstChunk = $this->actingAs($admin)
                ->postJson('/admin/system/recovery-trash/purge-all', ['batch_limit' => 2])
                ->assertOk()
                ->json();
            $this->assertSame(2, $firstChunk['purged']);
            $this->assertSame(2, $firstChunk['remaining']);

            $secondChunk = $this->actingAs($admin)
                ->postJson('/admin/system/recovery-trash/purge-all', ['batch_limit' => 5])
                ->assertOk()
                ->json();
            $this->assertSame(2, $secondChunk['purged']);
            $this->assertSame(0, $secondChunk['remaining']);
            $this->assertSame([], File::directories($trashRoot));
        } finally {
            if (is_dir($trashRoot)) {
                File::deleteDirectory($trashRoot);
            }
        }
    }
}
