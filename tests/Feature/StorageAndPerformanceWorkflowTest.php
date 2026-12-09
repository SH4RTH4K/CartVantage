<?php

namespace Tests\Feature;

use App\Http\Middleware\EnsureAdmin;
use App\Models\Banner;
use App\Models\Category;
use App\Models\DropshipSupplier;
use App\Models\DropshipSupplierProduct;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\Setting;
use App\Models\User;
use App\Services\DatabaseBackupService;
use App\Services\Dropshipping\CategoryMapper;
use App\Services\Dropshipping\ProductImportService;
use App\Services\Dropshipping\Security\SupplierImageUrlValidator;
use App\Services\Dropshipping\SupplierImageMirrorService;
use App\Services\MediaLifecycleService;
use App\Services\StorefrontImageService;
use App\Support\PublicUploader;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use PharData;
use RuntimeException;
use Tests\TestCase;

class StorageAndPerformanceWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private array $tempPublicFiles = [];

    private array $tempPublicDirs = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    protected function tearDown(): void
    {
        foreach ($this->tempPublicFiles as $file) {
            if (is_file($file)) {
                @unlink($file);
            }
        }
        foreach ($this->tempPublicDirs as $dir) {
            if (is_dir($dir)) {
                File::deleteDirectory($dir);
            }
        }

        parent::tearDown();
    }

    private function createPng(string $relativePath, int $width = 1200, int $height = 900): string
    {
        $full = public_path($relativePath);
        if (! is_dir(dirname($full))) {
            mkdir(dirname($full), 0775, true);
        }
        $img = imagecreatetruecolor($width, $height);
        $bg = imagecolorallocate($img, 240, 95, 36);
        imagefilledrectangle($img, 0, 0, $width - 1, $height - 1, $bg);
        imagepng($img, $full);
        imagedestroy($img);
        $this->tempPublicFiles[] = $full;

        return $relativePath;
    }

    private function pngBytes(int $width = 1400, int $height = 1000): string
    {
        $img = imagecreatetruecolor($width, $height);
        $fg = imagecolorallocate($img, 18, 92, 168);
        imagefilledrectangle($img, 0, 0, $width - 1, $height - 1, $fg);
        $dot = imagecolorallocate($img, random_int(0, 255), random_int(0, 255), random_int(0, 255));
        imagesetpixel($img, 1, 1, $dot);
        ob_start();
        imagepng($img);
        $bytes = (string) ob_get_clean();
        imagedestroy($img);

        return $bytes;
    }

    public function test_media_route_is_stateless_and_direct_optimized_urls_have_kind_scoped_widths(): void
    {
        $service = app(StorefrontImageService::class);
        $this->assertSame(0, StorefrontImageService::REMOTE_VERSION);
        $this->assertSame([320, 640, 960], $service->widthsForKind('product'));
        $this->assertSame([640, 960, 1280], $service->widthsForKind('banner'));
        $this->assertSame([320, 640], $service->widthsForKind('category'));
        $this->assertSame([160, 320], $service->widthsForKind('logo'));

        $source = $this->createPng('uploads/products/stateless-'.bin2hex(random_bytes(4)).'.png');
        $category = Category::create(['name' => 'Gadgets', 'slug' => 'gadgets', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Stateless Photo',
            'regular_price' => 500,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);
        $image = $product->images()->create(['path' => $source, 'is_primary' => true]);

        // Before warming, resolvedUrl falls back to /media/product/{id}/{width}.
        $fallback = $service->resolvedUrl('product', (int) $image->id, $source, 320);
        $this->assertSame('/media/product/'.$image->id.'/320', $fallback);

        // Requesting /media must not set session cookies and must enforce nosniff + immutable cache on versioned URLs.
        $response = $this->get('/media/product/'.$image->id.'/320?v='.filemtime(public_path($source)));
        $response->assertRedirect();
        $this->assertSame([], $response->headers->getCookies());
        $response->assertHeader('X-Content-Type-Options', 'nosniff');
        $cacheControl = strtolower((string) $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('public', $cacheControl);
        $this->assertStringContainsString('max-age=31536000', $cacheControl);
        $this->assertStringContainsString('immutable', $cacheControl);

        $location = (string) $response->headers->get('Location');
        $optimizedPath = public_path(ltrim((string) parse_url($location, PHP_URL_PATH), '/'));
        $this->tempPublicFiles[] = $optimizedPath;

        // After warming, resolvedUrl & urlsFor return direct static /uploads/optimized/*.webp paths.
        $direct = $service->resolvedUrl('product', (int) $image->id, $source, 320);
        $this->assertSame(parse_url($location, PHP_URL_PATH), $direct);
        $urls = $service->urlsFor('product', (int) $image->id, $source);
        $this->assertSame([320, 640, 960], array_keys($urls));
        $this->assertSame($direct, $urls[320]);
    }

    public function test_reference_counted_lifecycle_protects_shared_images_and_purges_unreferenced_uploads(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $images = app(StorefrontImageService::class);
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);

        $shared = $this->createPng('uploads/products/shared-'.bin2hex(random_bytes(4)).'.png', 800, 800);
        $exclusive = $this->createPng('uploads/products/exclusive-'.bin2hex(random_bytes(4)).'.png', 800, 800);
        $bannerImg = $this->createPng('uploads/banners/hero-'.bin2hex(random_bytes(4)).'.png', 1280, 640);
        $replacementBannerImg = $this->createPng('uploads/banners/hero-next-'.bin2hex(random_bytes(4)).'.png', 1280, 640);

        $sharedOpt = public_path(ltrim($images->optimized($shared, 320), '/'));
        $exclusiveOpt = public_path(ltrim($images->optimized($exclusive, 320), '/'));
        $bannerOpt = public_path(ltrim($images->optimized($bannerImg, 640), '/'));
        $this->tempPublicFiles[] = $sharedOpt;
        $this->tempPublicFiles[] = $exclusiveOpt;
        $this->tempPublicFiles[] = $bannerOpt;

        $p1 = Product::create(['category_id' => $category->id, 'name' => 'Exclusive Shirt', 'regular_price' => 450, 'stock_quantity' => 5, 'is_published' => true]);
        $p1->images()->create(['path' => $exclusive, 'is_primary' => true]);

        $p2 = Product::create(['category_id' => $category->id, 'name' => 'Shared One', 'regular_price' => 550, 'stock_quantity' => 5, 'is_published' => true]);
        $p2->images()->create(['path' => $shared, 'is_primary' => true]);

        $p3 = Product::create(['category_id' => $category->id, 'name' => 'Shared Two', 'regular_price' => 650, 'stock_quantity' => 5, 'is_published' => true]);
        $p3->images()->create(['path' => $shared, 'is_primary' => true]);

        $this->actingAs($admin)->delete('/admin/products/'.$p1->id)->assertRedirect();
        $this->assertFileDoesNotExist(public_path($exclusive));
        $this->assertFileDoesNotExist($exclusiveOpt);

        // Deleting first consumer of $shared keeps the file and its variant intact because $p3 still references it.
        $this->actingAs($admin)->delete('/admin/products/'.$p2->id)->assertRedirect();
        $this->assertFileExists(public_path($shared));
        $this->assertFileExists($sharedOpt);
        $this->assertSame(1, app(MediaLifecycleService::class)->countReferences($shared));

        // Bulk deleting the final consumer frees $shared and its optimized variant.
        $this->actingAs($admin)->post('/admin/products/bulk', [
            'bulk_action' => 'delete',
            'ids' => [$p3->id],
        ])->assertRedirect();
        $this->assertFileDoesNotExist(public_path($shared));
        $this->assertFileDoesNotExist($sharedOpt);

        // Banner delete removes unreferenced upload + optimized variant.
        $banner = Banner::create([
            'title' => 'Summer Banner',
            'placement' => 'hero',
            'style' => 'brand',
            'image' => $bannerImg,
            'position' => 1,
            'is_active' => true,
        ]);
        $this->actingAs($admin)->delete('/admin/banners/'.$banner->id)->assertRedirect();
        $this->assertFileDoesNotExist(public_path($bannerImg));
        $this->assertFileDoesNotExist($bannerOpt);
        $this->assertFileExists(public_path($replacementBannerImg));
    }

    public function test_public_uploader_normalizes_oversized_product_images_but_keeps_site_logos_lossless(): void
    {
        $oversizedProduct = UploadedFile::fake()->image('oversized-product.png', 2200, 1400);
        $storedProductPath = PublicUploader::store($oversizedProduct, 'products');
        $this->tempPublicFiles[] = public_path($storedProductPath);

        $this->assertStringStartsWith('uploads/products/', $storedProductPath);
        $this->assertStringEndsWith('.webp', $storedProductPath);
        $dims = getimagesize(public_path($storedProductPath));
        $this->assertNotFalse($dims);
        $this->assertLessThanOrEqual(1920, $dims[0]);
        $this->assertSame(IMAGETYPE_WEBP, $dims[2]);

        $siteLogo = UploadedFile::fake()->image('brand-logo.png', 2100, 400);
        $storedLogoPath = PublicUploader::store($siteLogo, 'branding');
        $this->tempPublicFiles[] = public_path($storedLogoPath);

        $this->assertStringStartsWith('uploads/branding/', $storedLogoPath);
        $this->assertStringEndsWith('.png', $storedLogoPath);
    }

    public function test_media_backup_excludes_optimized_variants_and_system_health_reports_headroom(): void
    {
        $keepRel = $this->createPng('uploads/products/keep-in-backup-'.bin2hex(random_bytes(4)).'.png', 320, 320);
        $optRel = 'uploads/optimized/skip-in-backup-'.bin2hex(random_bytes(4)).'.webp';
        $optFull = public_path($optRel);
        if (! is_dir(dirname($optFull))) {
            mkdir(dirname($optFull), 0775, true);
        }
        file_put_contents($optFull, 'dummy-webp-bytes');
        $this->tempPublicFiles[] = $optFull;

        $service = app(DatabaseBackupService::class);
        $backupId = $service->createMedia('test-suite');
        $backup = \Illuminate\Support\Facades\DB::table('system_backups')->find($backupId);
        $this->assertNotNull($backup);
        $archivePath = Storage::disk('local')->path('backups/'.$backup->filename);

        try {
            $phar = new PharData($archivePath);
            $entries = [];
            foreach (new \RecursiveIteratorIterator($phar) as $file) {
                $entries[] = str_replace('\\', '/', $file->getPathName());
            }
            $joined = implode("\n", $entries);
            $this->assertStringContainsString($keepRel, $joined);
            $this->assertStringNotContainsString('uploads/optimized/', $joined);
        } finally {
            Storage::disk('local')->delete('backups/'.$backup->filename);
        }

        // Low free disk guard blocks new backup writes and surfaces low_space_warning in System Health.
        Cache::forget('system-health.project-storage');
        config(['system-health.minimum_free_bytes' => PHP_INT_MAX]);
        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->get('/admin/system-health')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('health.disk.low_space_warning', true)
                ->has('health.disk.breakdown')
                ->where('health.disk.breakdown.0.label', 'Uploads (Source Media)'));

        $this->expectException(RuntimeException::class);
        $service->createMedia('low-disk-test');
    }

    public function test_supplier_image_mirroring_and_kind_scoped_prewarm_deduplicate_masters(): void
    {
        config(['dropshipping.mirror_images' => true]);
        $png = $this->pngBytes(1600, 1200);
        $remoteUrl = 'https://cdn.example.com/supplier-watch-'.bin2hex(random_bytes(4)).'.png';

        Http::fake([
            $remoteUrl => Http::response($png, 200, ['Content-Type' => 'image/png']),
        ]);
        $this->app->instance(SupplierImageUrlValidator::class, new SupplierImageUrlValidator(fn ($host) => ['93.184.216.34']));

        $supplier = DropshipSupplier::create([
            'key' => 'sup-'.uniqid(),
            'name' => 'Mirror Supplier',
            'driver_key' => 'fake',
            'is_active' => true,
            'base_url' => 'https://cdn.example.com',
            'pricing_rules' => [
                'minimum_markup' => ['type' => 'percent', 'value' => 10],
                'selling_markup' => ['type' => 'percent', 'value' => 20],
            ],
        ]);
        $category = Category::create(['name' => 'Watches', 'slug' => 'watches', 'is_active' => true]);
        app(CategoryMapper::class)->mapManually($supplier, 'watches', $category);

        $firstSource = DropshipSupplierProduct::create([
            'supplier_id' => $supplier->id,
            'supplier_product_id' => 'ext-1-'.uniqid(),
            'supplier_category_key' => 'watches',
            'name' => 'Chrono Watch One',
            'product_code' => 'CW-1',
            'currency' => 'BDT',
            'cost_price' => 500,
            'max_price' => 900,
            'stock_qty' => 10,
            'is_available' => true,
            'raw_payload' => ['image' => $remoteUrl],
            'fetched_at' => now(),
        ]);

        $importService = app(ProductImportService::class);
        $product1 = $importService->import($firstSource)->product;
        $product1->update(['is_published' => true]);
        $image1 = $product1->images()->firstOrFail();

        $this->assertSame($remoteUrl, $image1->path);
        $mirrored = app(SupplierImageMirrorService::class)->mirror($image1);
        $this->assertTrue($mirrored);
        $image1->refresh();
        $this->tempPublicFiles[] = public_path($image1->path);

        $this->assertStringStartsWith('uploads/suppliers/', $image1->path);
        $this->assertStringEndsWith('.webp', $image1->path);
        $this->assertSame($remoteUrl, $image1->source_url);
        $this->assertNotNull($image1->source_hash);
        $dims = getimagesize(public_path($image1->path));
        $this->assertLessThanOrEqual(1280, $dims[0]);

        // Second product importing same remote URL reuses the compact local master directly without extra HTTP fetches.
        $secondSource = DropshipSupplierProduct::create([
            'supplier_id' => $supplier->id,
            'supplier_product_id' => 'ext-2-'.uniqid(),
            'supplier_category_key' => 'watches',
            'name' => 'Chrono Watch Clone',
            'product_code' => 'CW-2',
            'currency' => 'BDT',
            'cost_price' => 500,
            'max_price' => 900,
            'stock_qty' => 5,
            'is_available' => true,
            'raw_payload' => ['image' => $remoteUrl],
            'fetched_at' => now(),
        ]);
        $product2 = $importService->import($secondSource)->product;
        $image2 = $product2->images()->firstOrFail();
        $this->assertSame($image1->path, $image2->path);
        Http::assertSentCount(1);

        // Kind-scoped prewarm creates only product widths [320, 640, 960] and skips 1280.
        $this->artisan('storefront:prewarm-images', ['--kind' => 'product', '--limit' => 10, '--no-mirror' => true])
            ->assertSuccessful();

        $images = app(StorefrontImageService::class);
        foreach ([320, 640, 960] as $width) {
            $opt = $images->currentOptimizedPath($image1->path, $width);
            $this->assertNotNull($opt);
            $fullOpt = public_path(ltrim($opt, '/'));
            $this->assertFileExists($fullOpt);
            $this->tempPublicFiles[] = $fullOpt;
        }
        $opt1280 = $images->currentOptimizedPath($image1->path, 1280);
        $this->assertFileDoesNotExist(public_path(ltrim((string) $opt1280, '/')));
    }

    public function test_optimized_images_prewarm_filters_purge_all_and_dropship_storage_respect_rbac(): void
    {
        $viewOnly = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['dashboard.view', 'optimized_images.view'],
        ]);
        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($viewOnly)
            ->get('/admin/system/optimized-images')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('capabilities.can_execute', false)
                ->where('capabilities.can_delete', false)
                ->where('capabilities.can_view_trash', false));

        $this->actingAs($viewOnly)->post('/admin/system/optimized-images/prewarm')->assertForbidden();
        $this->actingAs($viewOnly)->post('/admin/system/recovery-trash/purge-all')->assertForbidden();

        // Admin filters, prewarm, move-to-trash, and purge-all flow.
        $prefix = 'f7e8d9c0';
        $orphanName = $prefix.str_repeat('a', 56).'.webp';
        $optDir = public_path('uploads/optimized');
        if (! is_dir($optDir)) {
            mkdir($optDir, 0775, true);
        }
        $orphanPath = $optDir.DIRECTORY_SEPARATOR.$orphanName;
        file_put_contents($orphanPath, str_repeat('x', 3072));
        touch($orphanPath, now()->subDays(5)->timestamp);
        $this->tempPublicFiles[] = $orphanPath;

        $this->actingAs($admin)
            ->get('/admin/system/optimized-images?q='.$prefix.'&min_kb=2&min_age_days=2')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('filters.q', $prefix)
                ->where('filters.min_kb', 2)
                ->where('filters.min_age_days', 2)
                ->where('files.0.filename', $orphanName));

        $this->actingAs($admin)->post('/admin/system/optimized-images/delete', ['filenames' => [$orphanName]])->assertRedirect();
        $this->assertNotEmpty(glob(storage_path('app/private/optimized-image-trash/*/'.$orphanName)) ?: []);

        $this->actingAs($admin)->post('/admin/system/recovery-trash/purge-all')->assertRedirect();
        $this->assertSame([], glob(storage_path('app/private/optimized-image-trash/*/'.$orphanName)) ?: []);

        // Dropshipping storage & media pages work cleanly with disk telemetry.
        config(['dropshipping.enabled' => true]);
        $this->actingAs($admin)
            ->get('/admin/dropshipping/storage')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('disk.supplier_masters_formatted')
                ->has('disk.optimized_cache_formatted')
                ->has('disk.mirror_enabled'));

        $this->actingAs($admin)
            ->get('/admin/dropshipping/media')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('audit.mirrored_image_references')
                ->has('audit.supplier_masters_files'));
    }

    public function test_storefront_search_ranking_escaping_suggestions_cache_timing_and_self_hosted_fonts(): void
    {
        config(['storefront.page_cache.enabled' => true]);
        Setting::put('seo_keyword_consistency_enabled', '0');

        $category = Category::create(['name' => 'Cotton Apparel', 'slug' => 'cotton-apparel', 'is_active' => true]);
        $exact = Product::create([
            'category_id' => $category->id,
            'name' => 'Cotton Shirt',
            'sku' => 'SKU-COT-1',
            'purchase_price' => 777,
            'regular_price' => 1200,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);
        $descOnly = Product::create([
            'category_id' => $category->id,
            'name' => 'Everyday Classic Tee',
            'short_description' => 'Soft breathable shirt for summer days',
            'sku' => 'SKU-TEE-2',
            'purchase_price' => 333,
            'regular_price' => 650,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);
        $literalPct = Product::create([
            'category_id' => $category->id,
            'name' => '100% Pure Linen Kurta',
            'sku' => 'SKU-PCT-3',
            'purchase_price' => 888,
            'regular_price' => 1800,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        // GuestPageCache Server-Timing and self-hosted fonts check (no external Google Fonts CSS).
        $aboutResponse = $this->get('/about')->assertOk();
        $this->assertStringContainsString('page-cache;', (string) $aboutResponse->headers->get('Server-Timing'));
        $html = $aboutResponse->getContent();
        $this->assertStringNotContainsString('fonts.googleapis.com', $html);
        $this->assertStringContainsString('/fonts/InterTight.woff2', $html);

        // Both ?q= and ?search= work and relevance ranks exact title match before description-only match.
        $this->get('/shop?search=cotton%20shirt')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('q', 'cotton shirt')
                ->where('products.data.0.id', $exact->id));

        // Escaped '%' wildcard does NOT accidentally match non-% items.
        $this->get('/shop?q=100%25')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 1)
                ->where('products.data.0.id', $literalPct->id));

        // /search/suggestions returns categories & safe product fields (never leaking purchase_price).
        $suggest = $this->getJson('/search/suggestions?q=cotton')
            ->assertOk()
            ->assertJsonPath('categories.0.id', $category->id)
            ->assertJsonPath('products.0.id', $exact->id);
        $this->assertArrayNotHasKey('purchase_price', $suggest->json('products.0'));

        // Desc-only match still works when queried with "shirt".
        $this->get('/shop?q=shirt&sort=relevance')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('products.data.0.id', $exact->id)
                ->where('products.data.1.id', $descOnly->id));
    }

    public function test_speed_upgrades_early_js_flag_favicon_webp_synonym_search_and_tracking_load_mode(): void
    {
        Setting::put('seo_keyword_consistency_enabled', '0');
        Setting::put('storefront_template', 'template-2');
        Setting::put('tracking_gtm_id', 'GTM-TEST99');
        Setting::put('tracking_ga4_id', 'G-TEST99');
        Setting::put('tracking_load_mode', 'idle');

        $faviconRel = $this->createPng('uploads/branding/test-favicon-'.bin2hex(random_bytes(4)).'.png', 512, 512);
        Setting::put('favicon', $faviconRel);

        // Unwarmed raster favicon routes through stateless /media/favicon/0/160, warms WebP, then resolves directly
        $initialFav = favicon_url();
        $this->assertStringContainsString('/media/favicon/0/160', $initialFav);
        $this->get('/media/favicon/0/160')->assertRedirect();
        $warmedFav = favicon_url();
        $this->assertStringContainsString('/uploads/optimized/', $warmedFav);
        $this->assertStringEndsWith('.webp', $warmedFav);

        // Home HTML includes synchronous `js` head class before fallback CSS, Template-2 font preloads, no duplicate preload style, and deferred tracker loader
        $homeResponse = $this->get('/')->assertOk();
        $homeHtml = $homeResponse->getContent();
        $this->assertStringContainsString("document.documentElement.classList.add('js')", $homeHtml);
        $this->assertLessThan(strpos($homeHtml, '.seo-crawler-fallback'), strpos($homeHtml, "classList.add('js')"));
        $this->assertStringContainsString('/fonts/Mulish.woff2', $homeHtml);
        $this->assertStringContainsString('/fonts/Outfit.woff2', $homeHtml);
        $this->assertStringNotContainsString('rel="preload" as="style"', $homeHtml);
        $this->assertStringContainsString('requestIdleCallback', $homeHtml);
        $this->assertDoesNotMatchRegularExpression('/<script\b[^>]*\bsrc=["\']https:\/\/www\.googletagmanager\.com\/gtag\/js/i', $homeHtml);

        // Admin with settings.edit can update tracking_load_mode cleanly
        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->post('/admin/settings/tracking', [
                'tracking_gtm_id' => 'GTM-TEST99',
                'tracking_ga4_id' => 'G-TEST99',
                'tracking_ga4_mode' => 'direct',
                'tracking_load_mode' => 'interaction',
            ])
            ->assertRedirect();
        $this->assertSame('interaction', Setting::get('tracking_load_mode'));
        auth()->logout();

        // Synonym search ("panjabi black" finds Punjabi category + Black variant) and literal "0" term + public cache header on suggestions
        $punjabiCat = Category::create(['name' => 'Punjabi', 'slug' => 'punjabi', 'is_active' => true]);
        $punjabiItem = Product::create([
            'category_id' => $punjabiCat->id,
            'name' => 'Festive Cotton Kurtis',
            'sku' => 'PJ-111',
            'regular_price' => 1400,
            'stock_quantity' => 8,
            'is_published' => true,
        ]);
        \App\Models\ProductVariant::create([
            'product_id' => $punjabiItem->id,
            'type' => 'Color',
            'value' => 'Black',
            'stock' => 4,
        ]);
        $neutralCat = Category::create(['name' => 'Sensors', 'slug' => 'sensors', 'is_active' => true]);
        $zeroItem = Product::create([
            'category_id' => $neutralCat->id,
            'name' => 'Type 0 Sensor Edition',
            'sku' => 'SENS-0',
            'regular_price' => 500,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        $this->get('/shop?q=panjabi%20black')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 1)
                ->where('products.data.0.id', $punjabiItem->id));

        $this->get('/shop?q=0')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('q', '0')
                ->has('products.data', 1)
                ->where('products.data.0.id', $zeroItem->id));

        $suggest = $this->getJson('/search/suggestions?q=panjabi')
            ->assertOk()
            ->assertJsonPath('categories.0.id', $punjabiCat->id)
            ->assertJsonPath('products.0.id', $punjabiItem->id);
        $this->assertStringContainsString('max-age=60', (string) $suggest->headers->get('Cache-Control'));

        // Primary-only listing helper slices multiple images down to the single primary photo
        $img1 = ProductImage::create(['product_id' => $punjabiItem->id, 'path' => 'uploads/products/a.jpg', 'is_primary' => false, 'position' => 2]);
        $img2 = ProductImage::create(['product_id' => $punjabiItem->id, 'path' => 'uploads/products/b.jpg', 'is_primary' => true, 'position' => 1]);
        $loaded = Product::with('images')->whereKey($punjabiItem->id)->get();
        app(StorefrontImageService::class)->attachProductImageUrls($loaded, [320, 640], true);
        $this->assertCount(1, $loaded->first()->images);
        $this->assertSame($img2->id, $loaded->first()->images->first()->id);
        $this->assertNotSame($img1->id, $loaded->first()->images->first()->id);
    }
}
