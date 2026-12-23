<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Setting;
use App\Models\User;
use App\Services\FileCacheService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class StorageQuotaGovernanceTest extends TestCase
{
    use RefreshDatabase;

    private array $cleanupPaths = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Setting::forgetCache();
    }

    protected function tearDown(): void
    {
        Setting::forgetCache();
        foreach ($this->cleanupPaths as $path) {
            if (is_file($path)) {
                @unlink($path);
            } elseif (is_dir($path)) {
                File::deleteDirectory($path);
            }
        }

        parent::tearDown();
    }

    public function test_account_disk_quota_settings_trigger_low_space_warning_and_enforce_rbac(): void
    {
        $viewer = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['system_health.view', 'backups.view'],
        ]);
        $executor = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['system_health.view', 'system_health.execute', 'backups.view', 'backups.delete'],
        ]);

        // View-only staff sees disabled capabilities and receives 403 on mutations
        $this->actingAs($viewer)
            ->get('/admin/system-health')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('capabilities.can_execute', false)
                ->where('capabilities.can_add_backup', false)
                ->where('capabilities.can_delete_backup', false)
                ->where('capabilities.can_restore_backup', false)
                ->has('fileCache')
                ->has('databaseStorage')
                ->has('logStats'));

        $this->actingAs($viewer)
            ->post('/admin/system-health/quota-settings', ['disk_quota_mb' => 2048])
            ->assertForbidden();
        $this->actingAs($viewer)
            ->post('/admin/system-health/file-cache/prune-expired')
            ->assertForbidden();
        $this->actingAs($viewer)
            ->post('/admin/system-health/logs/truncate')
            ->assertForbidden();
        $this->actingAs($viewer)
            ->post('/admin/system-health/backups/unregistered/purge')
            ->assertForbidden();

        // Permitted operator configures a small 1 MB disk quota ceiling -> health alerts immediately
        $this->actingAs($executor)
            ->post('/admin/system-health/quota-settings', ['disk_quota_mb' => 1, 'db_quota_mb' => 1])
            ->assertRedirect();

        $this->assertSame('1', Setting::get('system_disk_quota_mb'));
        $this->assertSame('1', Setting::get('system_db_quota_mb'));

        $this->actingAs($executor)
            ->get('/admin/system-health')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('health.disk.ok', false)
                ->where('health.disk.quota_exceeded', true)
                ->where('health.disk.low_space_warning', true)
                ->where('health.disk.quota_limit_formatted', '1.0 MB'));
    }

    public function test_file_cache_pruning_removes_expired_entries_and_clear_empties_remaining_cache(): void
    {
        $tempCacheDir = storage_path('framework/testing/file-cache-'.uniqid('', true));
        File::makeDirectory($tempCacheDir.'/aa/bb', 0755, true);
        File::makeDirectory($tempCacheDir.'/cc/dd', 0755, true);
        $this->cleanupPaths[] = $tempCacheDir;

        config(['cache.stores.file.path' => $tempCacheDir]);

        $expiredPath = $tempCacheDir.'/aa/bb/expired_entry';
        $activePath = $tempCacheDir.'/cc/dd/active_entry';
        $foreverPath = $tempCacheDir.'/cc/dd/forever_entry';

        file_put_contents($expiredPath, str_pad((string) (now()->timestamp - 120), 10, '0', STR_PAD_LEFT).serialize('old'));
        file_put_contents($activePath, str_pad((string) (now()->timestamp + 600), 10, '0', STR_PAD_LEFT).serialize('fresh'));
        file_put_contents($foreverPath, '9999999999'.serialize(1));

        $stats = app(FileCacheService::class)->stats();
        $this->assertSame(3, $stats['total_files']);
        $this->assertSame(1, $stats['expired_files']);
        $this->assertSame(2, $stats['active_files']);

        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->post('/admin/system-health/file-cache/prune-expired')
            ->assertRedirect();

        $this->assertFileDoesNotExist($expiredPath);
        $this->assertFileExists($activePath);
        $this->assertFileExists($foreverPath);

        $this->actingAs($admin)
            ->post('/admin/system-health/file-cache/clear')
            ->assertRedirect();

        $this->assertFileDoesNotExist($activePath);
        $this->assertFileDoesNotExist($foreverPath);
    }

    public function test_unregistered_tar_backup_files_are_surfaced_and_safely_cleaned(): void
    {
        $backupsDir = storage_path('app/private/backups');
        File::ensureDirectoryExists($backupsDir);

        $unregisteredTar = $backupsDir.'/ecommerce-test-interrupted.full.tar';
        file_put_contents($unregisteredTar, str_repeat('A', 2048));
        touch($unregisteredTar, now()->subHours(5)->timestamp);
        $this->cleanupPaths[] = $unregisteredTar;

        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin)
            ->get('/admin/system-health')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('unregisteredBackups', fn ($items) => collect($items)->contains(fn ($f) => $f['filename'] === 'ecommerce-test-interrupted.full.tar' && $f['is_incomplete_tar'] === true)));

        // Path traversal / invalid extension must fail validation cleanly
        $this->actingAs($admin)
            ->post('/admin/system-health/backups/unregistered/delete', ['filename' => '../secret.env'])
            ->assertSessionHasErrors('filename');

        $this->actingAs($admin)
            ->post('/admin/system-health/backups/unregistered/delete', ['filename' => 'ecommerce-test-interrupted.full.tar'])
            ->assertRedirect();

        $this->assertFileDoesNotExist($unregisteredTar);
    }

    public function test_dropshipping_media_cleanup_scans_and_deletes_only_unreferenced_supplier_masters_with_rbac(): void
    {
        config(['dropshipping.enabled' => true]);

        $supplierDir = public_path('uploads/suppliers');
        File::ensureDirectoryExists($supplierDir);

        $referencedName = '000000000000000000000000000000000000000000000000000000000000aaaa.webp';
        $orphanName = '000000000000000000000000000000000000000000000000000000000000bbbb.webp';
        $referencedFile = $supplierDir.DIRECTORY_SEPARATOR.$referencedName;
        $orphanFile = $supplierDir.DIRECTORY_SEPARATOR.$orphanName;

        file_put_contents($referencedFile, 'WEBP-REF');
        file_put_contents($orphanFile, 'WEBP-ORPHAN');
        $this->cleanupPaths[] = $referencedFile;
        $this->cleanupPaths[] = $orphanFile;

        $category = Category::create(['name' => 'Cleanup Cat', 'slug' => 'cleanup-cat']);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Cleanup Prod',
            'slug' => 'cleanup-prod',
            'sku' => 'CLN-1',
            'regular_price' => 500,
        ]);
        $product->images()->create([
            'path' => 'uploads/suppliers/'.$referencedName,
            'is_primary' => true,
        ]);

        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['media_cleanup.view']]);
        $executor = User::factory()->create(['role' => 'staff', 'permissions' => ['media_cleanup.view', 'media_cleanup.execute']]);

        $this->actingAs($viewer)
            ->get('/admin/dropshipping/media')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('capabilities.can_execute', false)
                ->where('orphan_scan.orphaned_count', fn ($count) => $count >= 1));

        $this->actingAs($viewer)
            ->post('/admin/dropshipping/media/cleanup-orphans', ['filenames' => [$orphanName]])
            ->assertForbidden();

        // Attempting to pass a referenced file fails closed and leaves it on disk
        $this->actingAs($executor)
            ->post('/admin/dropshipping/media/cleanup-orphans', ['filenames' => [$referencedName, $orphanName]])
            ->assertRedirect();

        $this->assertFileExists($referencedFile);
        $this->assertFileDoesNotExist($orphanFile);
    }

    public function test_git_repository_passes_storage_footprint_and_capabilities_to_inertia(): void
    {
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['git_repository.view']]);
        $executor = User::factory()->create(['role' => 'staff', 'permissions' => ['git_repository.view', 'git_repository.execute']]);

        $this->actingAs($viewer)
            ->get('/admin/system/git-repository')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('capabilities.can_edit', false)
                ->where('capabilities.can_execute', false)
                ->has('gitStorage.exists'));

        $this->actingAs($viewer)
            ->post('/admin/system/git-repository/optimize')
            ->assertForbidden();
        $this->actingAs($viewer)
            ->post('/admin/system/git-repository/prune-recovery')
            ->assertForbidden();

        // Recovery branch pruning works cleanly for git_repository.execute when no recovery branches exist
        $this->actingAs($executor)
            ->post('/admin/system/git-repository/prune-recovery')
            ->assertRedirect()
            ->assertSessionHas('status', 'No deployment-recovery branches exist.');
    }

    public function test_optimized_cleanup_protects_favicon_seo_image_and_variant_images(): void
    {
        $dir = public_path('uploads/branding');
        $optDir = public_path('uploads/optimized');
        File::ensureDirectoryExists($dir);
        File::ensureDirectoryExists($optDir);

        $favSource = 'uploads/branding/test-fav-protect.png';
        $seoSource = 'uploads/branding/test-seo-protect.png';
        $varSource = 'uploads/branding/test-var-protect.png';
        file_put_contents(public_path($favSource), 'FAV');
        file_put_contents(public_path($seoSource), 'SEO');
        file_put_contents(public_path($varSource), 'VAR');
        $this->cleanupPaths[] = public_path($favSource);
        $this->cleanupPaths[] = public_path($seoSource);
        $this->cleanupPaths[] = public_path($varSource);

        Setting::putMany([
            'favicon' => $favSource,
            'seo_share_image' => $seoSource,
        ]);

        $category = Category::create(['name' => 'Fav Protect Cat', 'slug' => 'fav-protect-cat']);
        $product = Product::create(['category_id' => $category->id, 'name' => 'Fav Protect Prod', 'slug' => 'fav-protect-prod', 'sku' => 'FAV-1', 'regular_price' => 250]);
        $product->variants()->create(['type' => 'Color', 'value' => 'Black', 'price_delta' => 0, 'image_path' => $varSource]);

        $images = app(\App\Services\StorefrontImageService::class);
        $cleanup = app(\App\Services\OptimizedImageCleanupService::class);

        $favOpt = $images->currentOptimizedPath($favSource, 160);
        $seoOpt = $images->currentOptimizedPath($seoSource, 640);
        $varOpt = $images->currentOptimizedPath($varSource, 320);

        $protected = $cleanup->protectedVariants();
        $this->assertArrayHasKey(basename((string) $favOpt), $protected);
        $this->assertArrayHasKey(basename((string) $seoOpt), $protected);
        $this->assertArrayHasKey(basename((string) $varOpt), $protected);

        // Even if the optimized favicon webp exists on disk, scan() never marks it orphaned
        file_put_contents(public_path((string) $favOpt), 'WEBP-FAV');
        $this->cleanupPaths[] = public_path((string) $favOpt);
        $scan = $cleanup->scan();
        $this->assertFalse(collect($scan['files'])->contains('filename', basename((string) $favOpt)));
    }

    public function test_backup_schedule_toggle_enforces_rbac_and_prewarm_checks_account_quota(): void
    {
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['system_health.view']]);
        $executor = User::factory()->create(['role' => 'staff', 'permissions' => ['system_health.view', 'system_health.execute']]);

        $this->actingAs($viewer)
            ->post('/admin/system-health/backup-schedule', ['enabled' => false])
            ->assertForbidden();

        $backups = app(\App\Services\DatabaseBackupService::class);
        $this->assertTrue($backups->scheduledBackupEnabled());

        $this->actingAs($executor)
            ->post('/admin/system-health/backup-schedule', ['enabled' => false])
            ->assertRedirect();

        $this->assertFalse($backups->scheduledBackupEnabled());
        $this->assertSame('0', Setting::get('system_auto_backup_enabled'));

        // Account quota exceeded blocks StorefrontImageService::hasSufficientDiskSpace()
        Setting::put('system_disk_quota_mb', '1');
        \Illuminate\Support\Facades\Cache::forget('system-health.project-storage');
        $this->assertFalse(app(\App\Services\StorefrontImageService::class)->hasSufficientDiskSpace());
    }
}
