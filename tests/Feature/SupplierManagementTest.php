<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\DropshipSupplier;
use App\Models\InventoryAdjustment;
use App\Models\Product;
use App\Models\SupplierAudit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class SupplierManagementTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        config(['dropshipping.enabled' => false]);
    }

    private function staff(array $permissions = ['suppliers.manage']): User
    {
        $user = User::factory()->create(['role' => 'staff', 'permissions' => $permissions]);
        $this->actingAs($user);

        return $user;
    }

    private function supplier(array $attributes = []): DropshipSupplier
    {
        return DropshipSupplier::create([
            'key' => fake()->unique()->slug(), 'name' => 'ABC Electronics', 'supplier_type' => 'local',
            'driver_key' => 'manual', 'is_active' => true, ...$attributes,
        ]);
    }

    private function product(DropshipSupplier $supplier, string $source = 'manual'): Product
    {
        $category = Category::firstOrCreate(['slug' => 'supplier-test'], ['name' => 'Supplier test']);

        return Product::create(['name' => fake()->unique()->name(), 'category_id' => $category->id,
            'regular_price' => 100, 'stock_quantity' => 24, 'source_type' => $source, 'supplier_id' => $supplier->id]);
    }

    public function test_supplier_crud_is_independent_of_dropshipping_and_records_full_business_data_and_audits(): void
    {
        $actor = $this->staff();
        $this->get('/admin/suppliers')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Suppliers/Index')->where('canManage', true));
        $this->get('/admin/suppliers/create')->assertOk()->assertInertia(fn (Assert $page) => $page->component('Admin/Suppliers/Form'));
        $data = ['name' => 'Local supplier', 'supplier_type' => 'wholesale', 'contact_person' => 'Amin',
            'mobile' => '01700000000', 'whatsapp' => '01800000000', 'email' => 'amin@example.com',
            'website' => 'https://example.com', 'business_address' => '10 Market Road', 'city' => 'Dhaka',
            'district' => 'Dhaka', 'division' => 'Dhaka', 'country' => 'Bangladesh', 'business_name' => 'Amin Trading',
            'trade_license' => 'TL-100', 'tax_vat_bin' => 'BIN-123', 'payment_terms' => '30 days', 'notes' => 'Contact before delivery',
            'api_key' => 'must-not-save', 'secret_key' => 'must-not-save', 'base_url' => 'https://must-not-save.example'];
        $this->post('/admin/suppliers', $data)->assertRedirect();
        $supplier = DropshipSupplier::where('name', 'Local supplier')->sole();
        $this->assertSame('SUP-'.str_pad((string) $supplier->id, 5, '0', STR_PAD_LEFT), $supplier->supplier_code);
        $this->assertSame($actor->id, $supplier->created_by);
        $this->assertNull($supplier->base_url);
        $this->assertNull($supplier->api_key);
        $this->get('/admin/suppliers/'.$supplier->id)->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Suppliers/Show')->where('supplier.whatsapp', '01800000000')
            ->where('supplier.business_address', '10 Market Road')->where('supplier.trade_license', 'TL-100')
            ->where('supplier.tax_vat_bin', 'BIN-123')->where('supplier.payment_terms', '30 days')
            ->where('supplier.created_by', $actor->name)->missing('supplier.api_key')->missing('supplier.base_url'));
        $this->get('/admin/suppliers/'.$supplier->id.'/edit')->assertInertia(fn (Assert $page) => $page
            ->where('supplier.notes', 'Contact before delivery')->missing('supplier.sync_rules')->missing('supplier.secret_key'));
        $this->patch('/admin/suppliers/'.$supplier->id, [...$data, 'name' => 'Updated supplier'])->assertRedirect();
        $this->patch('/admin/suppliers/'.$supplier->id.'/toggle')->assertRedirect();
        $this->assertFalse($supplier->fresh()->is_active);
        $this->assertDatabaseHas('supplier_audits', ['supplier_id' => $supplier->id, 'event' => 'created', 'actor_id' => $actor->id]);
        $this->assertDatabaseHas('supplier_audits', ['supplier_id' => $supplier->id, 'event' => 'updated']);
        $this->assertDatabaseHas('supplier_audits', ['supplier_id' => $supplier->id, 'event' => 'deactivated']);
        $this->assertStringNotContainsString('must-not-save', SupplierAudit::where('supplier_id', $supplier->id)->get()->toJson());
    }

    public function test_json_creation_returns_supplier_without_navigation_or_api_configuration(): void
    {
        $this->staff();
        $response = $this->postJson('/admin/suppliers', ['name' => 'Quick local', 'supplier_type' => 'local']);
        $response->assertCreated()->assertJsonPath('supplier.name', 'Quick local')->assertJsonPath('supplier.is_active', true);
        $this->assertArrayNotHasKey('api_key', $response->json('supplier'));
        $this->assertArrayNotHasKey('base_url', $response->json('supplier'));
        $this->assertSame('manual', DropshipSupplier::findOrFail($response->json('supplier.id'))->driver_key);
    }

    public function test_supplier_codes_are_validated_and_existing_api_settings_are_preserved_on_edit(): void
    {
        $this->staff();
        $existing = $this->supplier(['supplier_code' => 'CUSTOM-1']);
        $this->postJson('/admin/suppliers', ['name' => 'Duplicate code', 'supplier_type' => 'local', 'supplier_code' => 'custom-1'])
            ->assertUnprocessable()->assertJsonValidationErrors('supplier_code');
        $apiSupplier = $this->supplier(['supplier_type' => 'dropshipping', 'driver_key' => 'mohasagor',
            'base_url' => 'https://supplier.example', 'api_key' => 'existing-key', 'secret_key' => 'existing-secret', 'pricing_rules' => ['margin' => 10]]);
        $this->patch('/admin/suppliers/'.$apiSupplier->id, ['name' => 'Business name updated', 'supplier_type' => 'dropshipping',
            'driver_key' => 'other', 'base_url' => 'https://attacker.example', 'api_key' => 'bad', 'pricing_rules' => ['margin' => 99]])->assertRedirect();
        $apiSupplier->refresh();
        $this->assertSame('mohasagor', $apiSupplier->driver_key);
        $this->assertSame('existing-key', $apiSupplier->api_key);
        $this->assertSame(['margin' => 10], $apiSupplier->pricing_rules);
        $this->get('/admin/suppliers/'.$apiSupplier->id.'/edit')->assertInertia(fn (Assert $page) => $page
            ->where('supplier.integration', 'mohasagor Dropshipping')->missing('supplier.driver_key')->missing('supplier.pricing_rules'));
        $this->assertNotNull($existing->id);
    }

    public function test_view_permission_cannot_modify_suppliers_and_product_or_dropshipping_permission_is_not_enough(): void
    {
        $supplier = $this->supplier();
        $this->staff(['suppliers.view']);
        $this->get('/admin/suppliers')->assertOk();
        $this->get('/admin/suppliers/report')->assertForbidden();
        $this->staff(['suppliers.view', 'supplier_reports.view']);
        $this->get('/admin/suppliers/report')->assertOk();
        $this->post('/admin/suppliers', ['name' => 'Denied', 'supplier_type' => 'local'])->assertForbidden();
        $this->patch('/admin/suppliers/'.$supplier->id.'/toggle')->assertForbidden();
        $this->get('/admin/suppliers/'.$supplier->id.'/edit')->assertForbidden();
        $this->staff(['products.view', 'products.create', 'dropshipping.manage']);
        $this->get('/admin/suppliers')->assertForbidden();
        $this->get('/admin/suppliers/report?format=csv')->assertForbidden();
    }

    public function test_referenced_supplier_has_no_delete_endpoint_and_deactivation_preserves_products_and_inventory(): void
    {
        $this->staff();
        $supplier = $this->supplier();
        $product = $this->product($supplier);
        InventoryAdjustment::create(['supplier_id' => $supplier->id, 'product_id' => $product->id,
            'product_name' => $product->name, 'operation' => 'add', 'stock_before' => 4, 'stock_after' => 24,
            'change' => 20, 'reason' => 'Stock received']);
        $this->delete('/admin/suppliers/'.$supplier->id)->assertStatus(405);
        $this->patch('/admin/suppliers/'.$supplier->id.'/toggle')->assertRedirect();
        $this->assertSame($supplier->id, $product->fresh()->supplier_id);
        $this->assertSame(24, $product->fresh()->stock_quantity);
        $this->assertDatabaseHas('inventory_adjustments', ['supplier_id' => $supplier->id, 'change' => 20]);
        $this->assertDatabaseHas('dropship_suppliers', ['id' => $supplier->id, 'deleted_at' => null]);
    }

    public function test_details_show_real_counts_complete_paginated_history_and_independent_page_parameters(): void
    {
        $this->staff(['suppliers.view']);
        $supplier = $this->supplier();
        $product = $this->product($supplier);
        $this->product($supplier, 'dropshipping');
        $this->product($supplier, 'other');
        for ($i = 0; $i < 25; $i++) InventoryAdjustment::create(['supplier_id' => $supplier->id, 'product_id' => $product->id,
            'product_name' => $product->name, 'operation' => 'add', 'stock_before' => 0, 'stock_after' => 1, 'change' => 1, 'reason' => 'Receipt '.$i]);
        $this->get('/admin/suppliers/'.$supplier->id.'?history_page=2')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('metrics.products', 3)->where('metrics.manual', 1)->where('metrics.dropshipping', 1)
            ->where('metrics.other', 1)->where('metrics.inventory_references', 25)
            ->where('history.current_page', 2)->has('history.data', 5)->where('products.current_page', 1));
    }

    public function test_supplier_search_type_status_pagination_and_supplier_report_csv_use_actual_records(): void
    {
        $this->staff(['suppliers.view', 'supplier_reports.view', 'supplier_reports.execute']);
        $supplier = $this->supplier(['supplier_code' => 'ABC-1', 'mobile' => '01712345678']);
        $this->product($supplier);
        $this->product($supplier, 'dropshipping');
        $this->supplier(['name' => 'Inactive wholesaler', 'supplier_type' => 'wholesale', 'is_active' => false]);
        $this->get('/admin/suppliers?q=017123&type=local&status=active')->assertInertia(fn (Assert $page) => $page
            ->where('suppliers.total', 1)->where('suppliers.data.0.products_count', 2));
        $this->get('/admin/suppliers/report?supplier_id='.$supplier->id)->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Suppliers/Report')->where('suppliers.total', 1)
            ->where('suppliers.data.0.manual_products_count', 1)->where('suppliers.data.0.dropshipping_products_count', 1));
        $csv = $this->get('/admin/suppliers/report?format=csv&supplier_id='.$supplier->id)->assertOk()->streamedContent();
        $this->assertStringContainsString('ABC-1', $csv);
        $this->assertStringNotContainsString('Inactive wholesaler', $csv);
        for ($i = 0; $i < 25; $i++) $this->supplier(['name' => 'Extra '.$i]);
        $this->get('/admin/suppliers?page=2')->assertInertia(fn (Assert $page) => $page->where('suppliers.current_page', 2)->has('suppliers.data', 2));
    }

    public function test_upgraded_search_filters_sort_bulk_save_and_new_and_granular_ui_capabilities(): void
    {
        $connected = $this->supplier([
            'name' => 'Global Express', 'business_name' => 'Global Logistics Ltd', 'city' => 'Chattogram',
            'whatsapp' => '01911223344', 'trade_license' => 'TL-889', 'supplier_type' => 'dropshipping',
            'driver_key' => 'mohasagor', 'is_active' => true,
        ]);
        $emptyLocal = $this->supplier(['name' => 'Chattogram Supply', 'city' => 'Chattogram', 'driver_key' => 'manual', 'is_active' => false]);
        $linkedProduct = $this->product($connected, 'dropshipping');
        $otherProduct = Product::create(['name' => 'Manual Cotton Item', 'category_id' => $linkedProduct->category_id, 'regular_price' => 250, 'stock_quantity' => 5, 'source_type' => 'manual', 'supplier_id' => $connected->id]);
        InventoryAdjustment::create(['supplier_id' => $connected->id, 'product_id' => $otherProduct->id, 'product_name' => $otherProduct->name, 'operation' => 'add', 'stock_before' => 0, 'stock_after' => 5, 'change' => 5, 'reason' => 'PO-991 Batch', 'reference' => 'PO-991']);

        // Multi-word search + integration/products/city/sort/per_page filters
        $this->staff(['suppliers.view']);
        $this->get('/admin/suppliers?q=Global+Chattogram+01911223344&integration=connected&products=with_products&city=Chattogram&sort=products_desc&per_page=15')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('suppliers.total', 1)
                ->where('suppliers.data.0.id', $connected->id)
                ->where('summary.total', 2)
                ->where('summary.connected', 1)
                ->where('summary.inactive', 1)
                ->where('canAdd', false)
                ->where('canManage', false)
                ->where('canViewReports', false));

        // Details section search filters + RBAC props
        $this->get("/admin/suppliers/{$connected->id}?pq=Cotton&psource=manual&hq=PO-991")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('products.total', 1)
                ->where('products.data.0.id', $otherProduct->id)
                ->where('history.total', 1)
                ->where('canViewReports', false));

        // View-only cannot invoke bulk endpoint
        $this->post('/admin/suppliers/bulk', ['bulk_action' => 'activate', 'ids' => [$emptyLocal->id]])->assertForbidden();

        // Editor can bulk activate/deactivate (and delete action stays invalid), Creator gets save_and_new
        $this->staff(['suppliers.add', 'suppliers.edit']);
        $this->post('/admin/suppliers', ['name' => 'Next Vendor', 'supplier_type' => 'wholesale', 'save_action' => 'save_and_new'])
            ->assertRedirect('/admin/suppliers/create?type=wholesale');
        $this->post('/admin/suppliers/bulk', ['bulk_action' => 'delete', 'ids' => [$emptyLocal->id]])->assertSessionHasErrors('bulk_action');
        $this->post('/admin/suppliers/bulk', ['bulk_action' => 'activate', 'ids' => [$emptyLocal->id]])->assertRedirect();
        $this->assertTrue($emptyLocal->fresh()->is_active);
        $this->assertDatabaseHas('supplier_audits', ['supplier_id' => $emptyLocal->id, 'event' => 'activated']);

        // Report gates Export CSV and supplier link props separately
        $this->staff(['supplier_reports.view']);
        $this->get('/admin/suppliers/report')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('canExport', false)->where('canViewSuppliers', false));
    }

    public function test_supplier_create_workflow_lookup_prefill_initial_status_and_create_only_redirect(): void
    {
        $existing = $this->supplier(['name' => 'Bengal Textiles', 'supplier_code' => 'BTX-10', 'mobile' => '01755667788', 'api_key' => 'secret']);

        // View-only cannot open /create or /lookup
        $this->staff(['suppliers.view']);
        $this->get('/admin/suppliers/create')->assertForbidden();
        $this->getJson('/admin/suppliers/lookup?q=Bengal')->assertForbidden();

        // Create-only (without suppliers.view or suppliers.edit): ?type prefill works, redirect avoids 403 show, is_active stays true, lookup works without secrets
        $this->staff(['suppliers.add']);
        $this->get('/admin/suppliers/create?type=dropshipping')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('defaultType', 'dropshipping')
                ->where('canViewSuppliers', false)
                ->where('canSetStatus', false));

        $lookup = $this->getJson('/admin/suppliers/lookup?q=0175566')->assertOk()->json('matches');
        $this->assertCount(1, $lookup);
        $this->assertSame($existing->id, $lookup[0]['id']);
        $this->assertArrayNotHasKey('api_key', $lookup[0]);
        $this->getJson('/admin/suppliers/lookup?q=a')->assertOk()->assertJsonCount(0, 'matches');

        $this->post('/admin/suppliers', ['name' => 'Clerk Created', 'supplier_type' => 'dropshipping', 'is_active' => false])
            ->assertRedirect('/admin/suppliers/create');
        $clerkVendor = DropshipSupplier::where('name', 'Clerk Created')->sole();
        $this->assertTrue($clerkVendor->is_active);

        // Staff with suppliers.add + suppliers.edit can stage as inactive on create
        $this->staff(['suppliers.add', 'suppliers.edit']);
        $this->post('/admin/suppliers', ['name' => 'Pending Vendor', 'supplier_type' => 'local', 'is_active' => false])
            ->assertRedirect('/admin/suppliers/create');
        $this->assertFalse(DropshipSupplier::where('name', 'Pending Vendor')->sole()->is_active);
    }

    public function test_supplier_report_date_window_summary_sort_stock_units_csv_and_drilldown_permissions(): void
    {
        $alpha = $this->supplier(['name' => 'Alpha Vendor', 'city' => 'Dhaka']);
        $beta = $this->supplier(['name' => 'Beta Vendor', 'city' => 'Dhaka']);

        $alphaProd = $this->product($alpha, 'manual'); // stock_quantity = 24
        $betaProd = $this->product($beta, 'dropshipping'); // stock_quantity = 24

        // Two recent movements on Beta, one old movement on Alpha (excluded by date window)
        InventoryAdjustment::create(['supplier_id' => $alpha->id, 'product_id' => $alphaProd->id, 'product_name' => $alphaProd->name, 'operation' => 'add', 'stock_before' => 0, 'stock_after' => 24, 'change' => 24, 'reason' => 'Old receipt', 'created_at' => now()->subDays(15)]);
        $recent1 = InventoryAdjustment::create(['supplier_id' => $beta->id, 'product_id' => $betaProd->id, 'product_name' => $betaProd->name, 'operation' => 'add', 'stock_before' => 0, 'stock_after' => 14, 'change' => 14, 'reason' => 'Recent 1']);
        $recent2 = InventoryAdjustment::create(['supplier_id' => $beta->id, 'product_id' => $betaProd->id, 'product_name' => $betaProd->name, 'operation' => 'add', 'stock_before' => 14, 'stock_after' => 24, 'change' => 10, 'reason' => 'Recent 2']);
        $this->assertNotNull($recent1->id + $recent2->id);

        $from = now()->subDays(2)->format('Y-m-d');
        $to = now()->format('Y-m-d');

        $this->staff(['supplier_reports.view', 'supplier_reports.execute', 'products.view', 'stock_history.view']);
        $this->get("/admin/suppliers/report?city=Dhaka&date_from={$from}&date_to={$to}&inventory_activity=with_refs&sort=inventory_refs_desc")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('reportSummary.suppliers', 1)
                ->where('reportSummary.products', 1)
                ->where('reportSummary.dropshipping', 1)
                ->where('reportSummary.stock_units', 24)
                ->where('reportSummary.inventory_references', 2)
                ->where('suppliers.data.0.id', $beta->id)
                ->where('suppliers.data.0.stock_units', 24)
                ->where('suppliers.data.0.inventory_references_count', 2)
                ->where('canExport', true)
                ->where('canViewSuppliers', false)
                ->where('canViewProducts', true)
                ->where('canViewStockHistory', true));

        $csv = $this->get("/admin/suppliers/report?format=csv&date_from={$from}&date_to={$to}&inventory_activity=with_refs")
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('"Stock units"', $csv);
        $this->assertStringContainsString('Beta Vendor', $csv);
        $this->assertStringNotContainsString('Alpha Vendor', $csv);

        // Index safely ignores report-only sort aliases without SQL errors
        $this->staff(['suppliers.view']);
        $this->get('/admin/suppliers?sort=inventory_refs_desc')->assertOk();
    }

    public function test_escaped_wildcard_multi_token_search_across_index_lookup_show_and_product_link_capability(): void
    {
        $special = $this->supplier([
            'name' => 'Bengal Silk 100%',
            'supplier_code' => 'SUP_100',
            'city' => 'Sylhet',
            'business_address' => 'Zindabazar Lane',
            'payment_terms' => 'Net 15 Days',
        ]);
        $distractor = $this->supplier([
            'name' => 'Bengal Silk Standard',
            'supplier_code' => 'SUPX100',
            'city' => 'Khulna',
            'payment_terms' => 'Cash / COD',
        ]);
        $category = Category::firstOrCreate(['slug' => 'silk-wear'], ['name' => 'Silk Wear']);
        $specialProduct = Product::create([
            'name' => '100% Pure Panjabi',
            'category_id' => $category->id,
            'sku' => 'SLK_50',
            'regular_price' => 1200,
            'stock_quantity' => 8,
            'source_type' => 'manual',
            'supplier_id' => $special->id,
        ]);
        Product::create([
            'name' => '1000 Thread Panjabi',
            'category_id' => $category->id,
            'sku' => 'SLKX50',
            'regular_price' => 900,
            'stock_quantity' => 5,
            'source_type' => 'manual',
            'supplier_id' => $special->id,
        ]);
        InventoryAdjustment::create([
            'supplier_id' => $special->id,
            'product_id' => $specialProduct->id,
            'product_name' => $specialProduct->name,
            'sku' => $specialProduct->sku,
            'operation' => 'add',
            'movement_type' => 'stock_in',
            'stock_before' => 0,
            'stock_after' => 8,
            'change' => 8,
            'reason' => '100% Verified Batch',
            'reference' => 'GRN_50',
        ]);

        // suppliers.view + products.view sees canViewProducts=true and searches escaped wildcards, terms, & address
        $this->staff(['suppliers.view', 'products.view']);
        $this->get('/admin/suppliers?q='.urlencode('SUP_100 Net Zindabazar'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canViewProducts', true)
                ->where('suppliers.total', 1)
                ->where('suppliers.data.0.id', $special->id));

        // Escaped literal % / _ prevents distractor match
        $this->get('/admin/suppliers?q='.urlencode('100%'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('suppliers.total', 1)
                ->where('suppliers.data.0.id', $special->id));

        // Associated product multi-token search with category name & escaped %, plus movement_type search in hq
        $this->get("/admin/suppliers/{$special->id}?pq=".urlencode('100% Silk').'&hq='.urlencode('stock_in 100%'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('products.total', 1)
                ->where('products.data.0.id', $specialProduct->id)
                ->where('history.total', 1));

        // suppliers.view without products.view sets canViewProducts=false
        $this->staff(['suppliers.view']);
        $this->get('/admin/suppliers')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canViewProducts', false));

        // Multi-token lookup with city
        $this->staff(['suppliers.add']);
        $lookup = $this->getJson('/admin/suppliers/lookup?q='.urlencode('Bengal Sylhet SUP_100'))
            ->assertOk()
            ->json('matches');
        $this->assertCount(1, $lookup);
        $this->assertSame($special->id, $lookup[0]['id']);
        $this->assertNotSame($distractor->id, $lookup[0]['id']);
    }

    public function test_create_name_prefill_lookup_phone_normalization_bin_match_and_website_url_normalization(): void
    {
        $existing = $this->supplier([
            'name' => 'Padma Looms',
            'mobile' => '+880 1712-345678',
            'whatsapp' => '+8801899-001122',
            'trade_license' => 'TL-7788',
            'tax_vat_bin' => 'BIN-778899',
        ]);

        $this->staff(['suppliers.add', 'suppliers.view', 'suppliers.edit']);

        $this->get('/admin/suppliers/create?type=manufacturer&name=Padma+Textiles')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('defaultType', 'manufacturer')
                ->where('defaultName', 'Padma Textiles'));

        // Formatted BD phone & BIN matches cleanly
        $phoneMatch = $this->getJson('/admin/suppliers/lookup?q=01712345678')->assertOk()->json('matches');
        $this->assertCount(1, $phoneMatch);
        $this->assertSame($existing->id, $phoneMatch[0]['id']);
        $this->assertSame('TL-7788', $phoneMatch[0]['trade_license']);
        $this->assertSame('BIN-778899', $phoneMatch[0]['tax_vat_bin']);

        $binMatch = $this->getJson('/admin/suppliers/lookup?q=BIN-778899')->assertOk()->json('matches');
        $this->assertCount(1, $binMatch);
        $this->assertSame($existing->id, $binMatch[0]['id']);

        // Bare domain normalizes to https:// while unsupported scheme fails
        $this->post('/admin/suppliers', [
            'name' => 'Padma Textiles',
            'supplier_type' => 'manufacturer',
            'website' => 'padmatextiles.com',
        ])->assertRedirect();
        $created = DropshipSupplier::where('name', 'Padma Textiles')->sole();
        $this->assertSame('https://padmatextiles.com', $created->website);

        $this->postJson('/admin/suppliers', [
            'name' => 'Invalid Site Vendor',
            'supplier_type' => 'local',
            'website' => 'ftp://bad.example',
        ])->assertUnprocessable()->assertJsonValidationErrors('website');
    }

    public function test_report_tracks_stockouts_sourced_units_movement_volume_swapped_dates_and_inventory_history_drilldown(): void
    {
        $restockVendor = $this->supplier(['name' => 'Restock Needed Vendor']);
        $healthyVendor = $this->supplier(['name' => 'Healthy Vendor']);
        $category = Category::firstOrCreate(['slug' => 'report-metrics'], ['name' => 'Report metrics']);

        $zeroProduct = Product::create([
            'name' => 'Out of Stock Tee',
            'category_id' => $category->id,
            'regular_price' => 300,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 0,
            'source_type' => 'manual',
            'supplier_id' => $restockVendor->id,
        ]);
        $healthyProduct = Product::create([
            'name' => 'Stocked Hoodie',
            'category_id' => $category->id,
            'regular_price' => 800,
            'stock_quantity' => 10,
            'sourced_stock_quantity' => 6,
            'source_type' => 'dropshipping',
            'supplier_id' => $healthyVendor->id,
        ]);

        InventoryAdjustment::create([
            'supplier_id' => $restockVendor->id, 'product_id' => $zeroProduct->id, 'product_name' => $zeroProduct->name,
            'operation' => 'add', 'movement_type' => 'stock_in', 'stock_before' => 0, 'stock_after' => 15, 'change' => 15, 'reason' => 'PO Receipt',
        ]);
        InventoryAdjustment::create([
            'supplier_id' => $restockVendor->id, 'product_id' => $zeroProduct->id, 'product_name' => $zeroProduct->name,
            'operation' => 'subtract', 'movement_type' => 'stock_out', 'stock_before' => 15, 'stock_after' => 11, 'change' => -4, 'reason' => 'Order Reserved',
        ]);
        InventoryAdjustment::create([
            'supplier_id' => $healthyVendor->id, 'product_id' => $healthyProduct->id, 'product_name' => $healthyProduct->name,
            'operation' => 'add', 'movement_type' => 'stock_in', 'stock_before' => 0, 'stock_after' => 10, 'change' => 10, 'reason' => 'Healthy Batch',
        ]);

        $from = now()->subDay()->format('Y-m-d');
        $to = now()->addDay()->format('Y-m-d');

        // Reversed date_from > date_to swaps cleanly + exposes stockout, sourced units, & units in/out + sorting
        $this->staff(['supplier_reports.view', 'supplier_reports.execute', 'stock_history.view']);
        $this->get("/admin/suppliers/report?date_from={$to}&date_to={$from}&sort=out_of_stock_desc")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('filters.date_from', $from)
                ->where('filters.date_to', $to)
                ->where('reportSummary.out_of_stock', 1)
                ->where('reportSummary.sourced_stock_units', 6)
                ->where('reportSummary.units_in', 25)
                ->where('reportSummary.units_out', 4)
                ->where('suppliers.data.0.id', $restockVendor->id)
                ->where('suppliers.data.0.out_of_stock_count', 1)
                ->where('suppliers.data.0.units_in', 15)
                ->where('suppliers.data.0.units_out', 4)
                ->where('suppliers.data.1.sourced_stock_units', 6));

        $this->get('/admin/suppliers/report?sort=units_in_desc')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('suppliers.data.0.id', $restockVendor->id));

        $csv = $this->get('/admin/suppliers/report?format=csv')->assertOk()->streamedContent();
        $this->assertStringContainsString('"Out-of-stock SKUs"', $csv);
        $this->assertStringContainsString('"Units received"', $csv);

        // Both canonical (supplier, date_from, date_to) and legacy (supplier_id, from, to) drill-down params scope /admin/inventory/history
        $this->get("/admin/inventory/history?supplier={$restockVendor->id}&date_from={$from}&date_to={$to}")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('supplier', $restockVendor->id)
                ->where('date_from', $from)
                ->where('date_to', $to)
                ->has('movements.data', 2));

        $this->get("/admin/inventory/history?supplier_id={$restockVendor->id}&from={$from}&to={$to}")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('supplier', $restockVendor->id)
                ->has('movements.data', 2));
    }
}
