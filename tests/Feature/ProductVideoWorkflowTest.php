<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use App\Services\MediaLifecycleService;
use App\Support\ProductVideo;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ProductVideoWorkflowTest extends TestCase
{
    use RefreshDatabase;

    private array $createdPublicFiles = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    protected function tearDown(): void
    {
        foreach ($this->createdPublicFiles as $path) {
            $full = public_path(ltrim((string) $path, '/'));
            if (is_file($full)) {
                @unlink($full);
            }
        }

        parent::tearDown();
    }

    public function test_product_video_helper_normalizes_youtube_formats_and_rejects_unsafe_urls(): void
    {
        $this->assertSame('dQw4w9WgXcQ', ProductVideo::extractYoutubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s'));
        $this->assertSame('dQw4w9WgXcQ', ProductVideo::extractYoutubeId('https://youtu.be/dQw4w9WgXcQ?si=test'));
        $this->assertSame('dQw4w9WgXcQ', ProductVideo::extractYoutubeId('https://youtube.com/shorts/dQw4w9WgXcQ'));
        $this->assertSame('dQw4w9WgXcQ', ProductVideo::extractYoutubeId('https://www.youtube.com/live/dQw4w9WgXcQ?feature=share'));
        $this->assertSame('dQw4w9WgXcQ', ProductVideo::extractYoutubeId('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'));
        $this->assertSame('https://www.youtube.com/watch?v=dQw4w9WgXcQ', ProductVideo::normalizeYoutubeUrl('https://youtu.be/dQw4w9WgXcQ'));
        $this->assertSame('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', ProductVideo::embedUrl('https://youtu.be/dQw4w9WgXcQ'));

        $this->assertNull(ProductVideo::extractYoutubeId('javascript:alert(1)'));
        $this->assertNull(ProductVideo::extractYoutubeId('https://vimeo.com/123456789'));
        $this->assertNull(ProductVideo::extractYoutubeId('https://user@youtube.com/watch?v=dQw4w9WgXcQ'));
        $this->assertNull(ProductVideo::extractYoutubeId('https://www.youtube.com/watch?v=shortid'));

        $this->assertSame(
            'https://www.facebook.com/watch/?v=10153231379946729',
            ProductVideo::normalizeFacebookUrl('https://fb.com/watch?v=10153231379946729&mibextid=test'),
        );
        $this->assertSame(
            'https://www.facebook.com/taqilife/videos/10153231379946729/',
            ProductVideo::normalizeFacebookUrl('m.facebook.com/taqilife/videos/speaker-demo/10153231379946729/?rdid=abc'),
        );
        $this->assertSame(
            'https://www.facebook.com/reel/1535656380759655',
            ProductVideo::normalizeFacebookUrl('https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F1535656380759655&show_text=false'),
        );
        $this->assertSame(
            'https://www.facebook.com/share/r/15abcXYZ99/',
            ProductVideo::normalizeFacebookUrl('https://web.facebook.com/share/r/15abcXYZ99/'),
        );
        $this->assertTrue(ProductVideo::isFacebookReel('https://www.facebook.com/reel/1535656380759655'));
        $this->assertTrue(ProductVideo::isFacebookReel('https://www.facebook.com/share/r/15abcXYZ99/'));
        $this->assertFalse(ProductVideo::isFacebookReel('https://www.facebook.com/watch/?v=10153231379946729'));
        $this->assertSame(
            'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F1535656380759655&show_text=false&autoplay=true',
            ProductVideo::facebookEmbedUrl('https://www.facebook.com/reel/1535656380759655', true),
        );

        $this->assertNull(ProductVideo::normalizeFacebookUrl('https://fb.watch/abc123/'));
        $this->assertNull(ProductVideo::normalizeFacebookUrl('https://evil@facebook.com/watch/?v=10153231379946729'));
        $this->assertNull(ProductVideo::normalizeFacebookUrl('https://facebook.com.evil.com/reel/1535656380759655'));
        $this->assertNull(ProductVideo::normalizeFacebookUrl('https://www.facebook.com/plugins/post.php?href=https://www.facebook.com/taqilife'));
        $this->assertNull(ProductVideo::normalizeFacebookUrl('javascript:alert(1)'));
    }

    public function test_admin_can_save_youtube_link_upload_mp4_replace_and_cleanup_video_on_delete(): void
    {
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Export Cotton Tee',
            'slug' => 'export-cotton-tee',
            'sku' => 'VID-101',
            'regular_price' => 450,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);

        $editor = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['products.view', 'products.edit'],
        ]);

        // Reject invalid YouTube URL and disguised fake binary
        $this->actingAs($editor)
            ->from("/admin/products/{$product->id}/edit")
            ->put("/admin/products/{$product->id}", [
                'category_id' => $category->id,
                'name' => 'Export Cotton Tee',
                'regular_price' => 450,
                'youtube_video_url' => 'https://evil.example/watch?v=dQw4w9WgXcQ',
            ])
            ->assertSessionHasErrors('youtube_video_url');

        $badMp4 = UploadedFile::fake()->createWithContent('shell.mp4', '<?php echo "hi"; ?>');
        $this->actingAs($editor)
            ->postJson("/admin/products/{$product->id}/video", ['video' => $badMp4])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('video');

        // Save valid Shorts YouTube URL via product update
        $this->actingAs($editor)
            ->put("/admin/products/{$product->id}", [
                'category_id' => $category->id,
                'name' => 'Export Cotton Tee',
                'regular_price' => 450,
                'youtube_video_url' => 'https://www.youtube.com/shorts/abcDEF12345?feature=share',
            ])
            ->assertRedirect();

        $product->refresh();
        $this->assertSame('https://www.youtube.com/watch?v=abcDEF12345', $product->youtube_video_url);

        // Standalone MP4 upload (valid ftyp header)
        $mp4One = UploadedFile::fake()->createWithContent('demo-one.mp4', "\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41");
        $resOne = $this->actingAs($editor)
            ->postJson("/admin/products/{$product->id}/video", ['video' => $mp4One])
            ->assertOk();

        $firstPath = (string) $resOne->json('video_path');
        $this->createdPublicFiles[] = $firstPath;
        $this->assertStringStartsWith('uploads/products/videos/', $firstPath);
        $this->assertFileExists(public_path($firstPath));

        // Replacing with a valid WebM video releases the old MP4 file cleanly
        $webmTwo = UploadedFile::fake()->createWithContent('demo-two.webm', "\x1A\x45\xDF\xA3\x93\x42\x86\x81\x01\x42\xF7\x81\x01\x42\xF2\x81\x04");
        $resTwo = $this->actingAs($editor)
            ->postJson("/admin/products/{$product->id}/video", ['video' => $webmTwo])
            ->assertOk();

        $secondPath = (string) $resTwo->json('video_path');
        $this->createdPublicFiles[] = $secondPath;
        $this->assertStringEndsWith('.webm', $secondPath);
        $this->assertFileDoesNotExist(public_path($firstPath));
        $this->assertFileExists(public_path($secondPath));

        // Edit-only staff cannot delete uploaded product video (requires products.delete)
        $this->actingAs($editor)
            ->deleteJson("/admin/products/{$product->id}/video")
            ->assertForbidden();
        $this->assertFileExists(public_path($secondPath));

        // Deleting product with products.delete permission unlinks the stored video too
        $deleter = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['products.view', 'products.delete'],
        ]);
        $this->actingAs($deleter)
            ->delete("/admin/products/{$product->id}")
            ->assertRedirect();

        $this->assertDatabaseMissing('products', ['id' => $product->id]);
        $this->assertFileDoesNotExist(public_path($secondPath));
    }

    public function test_shared_video_path_stays_on_disk_while_another_product_still_references_it(): void
    {
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);
        $sharedFile = UploadedFile::fake()->createWithContent('shared.mp4', "\x00\x00\x00\x18ftypisom\x00\x00\x02\x00");
        $admin = User::factory()->create(['role' => 'admin']);

        $first = Product::create([
            'category_id' => $category->id,
            'name' => 'Shirt A',
            'slug' => 'shirt-a',
            'sku' => 'SHR-1',
            'regular_price' => 500,
            'stock_quantity' => 5,
        ]);
        $res = $this->actingAs($admin)->postJson("/admin/products/{$first->id}/video", ['video' => $sharedFile])->assertOk();
        $sharedPath = (string) $res->json('video_path');
        $this->createdPublicFiles[] = $sharedPath;

        $second = Product::create([
            'category_id' => $category->id,
            'name' => 'Shirt B',
            'slug' => 'shirt-b',
            'sku' => 'SHR-2',
            'regular_price' => 500,
            'stock_quantity' => 5,
            'video_path' => $sharedPath,
        ]);

        // Removing from Shirt A keeps file intact because Shirt B still uses it
        $this->actingAs($admin)->deleteJson("/admin/products/{$first->id}/video")->assertOk();
        $this->assertFileExists(public_path($sharedPath));

        // Removing from Shirt B releases the physical file
        $this->actingAs($admin)->deleteJson("/admin/products/{$second->id}/video")->assertOk();
        $this->assertFileDoesNotExist(public_path($sharedPath));
        $this->assertSame(0, app(MediaLifecycleService::class)->countReferences($sharedPath));
    }

    public function test_storefront_pdp_renders_sanitized_video_props_and_video_object_schema(): void
    {
        $category = Category::create(['name' => 'Summer Wear', 'slug' => 'summer-wear', 'is_active' => true]);
        $admin = User::factory()->create(['role' => 'admin']);
        $mp4 = UploadedFile::fake()->createWithContent('clip.mp4', "\x00\x00\x00\x18ftypisom\x00\x00\x02\x00");

        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Export Brand Summer T-Shirt White',
            'slug' => 'export-brand-summer-t-shirt-white',
            'sku' => '7104',
            'regular_price' => 450,
            'sale_price' => 414,
            'stock_quantity' => 16,
            'is_published' => true,
            'youtube_video_url' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            'facebook_video_url' => 'https://www.facebook.com/reel/1535656380759655',
        ]);

        $res = $this->actingAs($admin)->postJson("/admin/products/{$product->id}/video", ['video' => $mp4])->assertOk();
        $videoPath = (string) $res->json('video_path');
        $this->createdPublicFiles[] = $videoPath;

        $this->post('/logout');

        $expectedFbEmbed = 'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F1535656380759655&show_text=false&autoplay=true';
        $expectedFbSeoEmbed = 'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F1535656380759655&show_text=false&autoplay=false';

        $this->get('/product/'.$product->url_key)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/Product')
                ->where('product.youtube_video_id', 'dQw4w9WgXcQ')
                ->where('product.youtube_embed_url', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
                ->where('product.facebook_embed_url', $expectedFbEmbed)
                ->where('product.facebook_is_reel', true)
                ->where('product.video_path', $videoPath)
                ->where('product.video_url', asset($videoPath))
                ->where('structuredData.@graph.0.subjectOf.0.@type', 'VideoObject')
                ->where('structuredData.@graph.0.subjectOf.0.embedUrl', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
                ->where('structuredData.@graph.0.subjectOf.1.@type', 'VideoObject')
                ->where('structuredData.@graph.0.subjectOf.1.embedUrl', $expectedFbSeoEmbed)
                ->where('structuredData.@graph.0.subjectOf.2.@type', 'VideoObject')
                ->where('structuredData.@graph.0.subjectOf.2.contentUrl', asset($videoPath))
            );
    }

    public function test_admin_validates_normalizes_and_badges_facebook_video_urls(): void
    {
        $category = Category::create(['name' => 'Audio', 'slug' => 'audio', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'JBL Flip Speaker',
            'slug' => 'jbl-flip-speaker',
            'sku' => '001404',
            'regular_price' => 2400,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        $editor = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['products.view', 'products.edit'],
        ]);

        $this->actingAs($editor)
            ->from("/admin/products/{$product->id}/edit")
            ->put("/admin/products/{$product->id}", [
                'category_id' => $category->id,
                'name' => 'JBL Flip Speaker',
                'regular_price' => 2400,
                'facebook_video_url' => 'https://fb.watch/shortlink123/',
            ])
            ->assertSessionHasErrors('facebook_video_url');

        $this->actingAs($editor)
            ->put("/admin/products/{$product->id}", [
                'category_id' => $category->id,
                'name' => 'JBL Flip Speaker',
                'regular_price' => 2400,
                'facebook_video_url' => 'https://m.facebook.com/facebook/videos/10153231379946729/?mibextid=xyz',
            ])
            ->assertRedirect();

        $product->refresh();
        $this->assertSame('https://www.facebook.com/facebook/videos/10153231379946729/', $product->facebook_video_url);

        $this->actingAs($editor)
            ->get('/admin/products')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Products/Index')
                ->where('products.data.0.id', $product->id)
                ->where('products.data.0.has_video', true)
            );
    }
}
