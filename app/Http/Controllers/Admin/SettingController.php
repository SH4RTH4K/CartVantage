<?php

namespace App\Http\Controllers\Admin;

use Inertia\Inertia;

use App\Http\Controllers\Controller;
use App\Models\Setting;
use App\Services\BrandConsistencyService;
use App\Support\PublicUploader;
use App\Support\TemplateConfig;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

class SettingController extends Controller
{

    private const SECTIONS = [
        'brand',
        'chat',
        'homepage',
        'payments',
        'shipping',
        'mail',
        'seo',
        'tracking',
        'legal',
        'courier',
        'fake_order_guard',
        'theme',
    ];

    private const SECRET_KEYS = [
        'mail_password',
        'steadfast_api_key',
        'steadfast_secret_key',
        'pathao_client_id',
        'pathao_client_secret',
        'pathao_username',
        'pathao_password',
        'redx_api_token',
        'fog_bdcourier_api_key',
    ];

    public function edit(Request $request)
    {
        $settings = Setting::pluck('value', 'key')->all();
        unset($settings['seo_translation_api_key']);
        $settings['tracking_meta_capi_token_saved'] = trim((string) ($settings['tracking_meta_capi_access_token'] ?? '')) !== '';
        unset($settings['tracking_meta_capi_access_token']);

        foreach (self::SECRET_KEYS as $secretKey) {
            $settings[$secretKey . '_saved'] = trim((string) ($settings[$secretKey] ?? '')) !== '';
            unset($settings[$secretKey]);
        }

        $settings += [
            'seo_https_redirect_enabled' => app()->environment('production') ? '1' : '0',
            'seo_canonical_host' => $this->defaultCanonicalHost(),
        ];
        $settings['seo_image_url'] = seo_image_url();
        $settings['has_seo_image'] = trim((string) ($settings['seo_share_image'] ?? '')) !== ''
            && branding_asset_is_usable((string) $settings['seo_share_image']);

        $rawTab = strtolower(trim((string) $request->query('tab', 'brand')));
        $initialTab = match ($rawTab) {
            'template' => 'theme',
            'brand', 'chat', 'homepage', 'theme', 'payments', 'shipping', 'mail', 'seo', 'tracking', 'legal', 'courier', 'fog' => $rawTab,
            default => 'brand',
        };

        $user = $request->user();

        return Inertia::render('Admin/Settings', [
            'settings' => $settings,
            'initialTab' => $initialTab,
            'appName' => app(BrandConsistencyService::class)->appName(),
            'brandAudit' => fn () => app(BrandConsistencyService::class)->audit(),
            'templateStatus' => [
                'template_1_assets' => is_file(public_path('templates/template-1/images/slide-01.jpg'))
                    && is_file(public_path('templates/template-1/images/banner-01.jpg')),
                'template_1_css' => is_file(public_path('theme/css/template-1-storefront.css')),
                'template_1_fonts' => is_file(public_path('templates/template-1/fonts/Poppins/Poppins-Regular.ttf')),
                'template_2_css' => is_file(public_path('theme/css/storefront-typography.css')),
            ],
            'templateCoverage' => TemplateConfig::coverageMatrix(),
            'typographyDefaults' => TemplateConfig::TYPOGRAPHY_DEFAULTS,
            'canEdit' => (bool) $user?->hasPermission('settings.edit'),
            'canEditFraudGuard' => (bool) $user?->hasPermission('fraud_guard.edit'),
            'canExecuteMail' => (bool) $user?->hasPermission('settings.execute'),
            'canViewOrdering' => (bool) $user?->hasPermission('menu_ordering.view'),
            'canViewFeatures' => (bool) $user?->hasPermission('features.view'),
            'canViewBanners' => (bool) $user?->hasPermission('banners.view'),
            'canViewFlashSale' => (bool) $user?->hasPermission('flash_sale.view'),
            'canViewSeoCompletion' => (bool) $user?->hasPermission('seo_completion.view'),
            'canViewProductCta' => (bool) $user?->hasPermission('product_cta.view'),
            'canViewErrorRedirects' => (bool) $user?->hasPermission('error_redirects.view'),
            'canConfigureVariants' => (bool) $user?->hasPermission('variant_configuration.view'),
        ]);
    }

    public function updateSection(Request $request, string $section)
    {
        if (! in_array($section, self::SECTIONS, true)) {
            abort(404);
        }

        $data = $request->validate($this->rulesForSection($section));

        if ($section === 'fake_order_guard'
            && $request->boolean('fog_bdcourier_enabled')
            && ! Schema::hasTable('bd_courier_checks')) {
            throw ValidationException::withMessages([
                'fog_bdcourier_enabled' => 'Run php artisan migrate to install the BD Courier history table before enabling this module.',
            ]);
        }

        if ($section === 'tracking' && $request->boolean('tracking_meta_capi_enabled')) {
            $pixelId = trim((string) $request->input('tracking_meta_pixel_id', Setting::get('tracking_meta_pixel_id', '')));
            $newToken = trim((string) $request->input('tracking_meta_capi_access_token', ''));
            $savedToken = trim((string) Setting::get('tracking_meta_capi_access_token', '')) !== '';
            $willClearToken = $request->boolean('tracking_meta_capi_clear_token') && $newToken === '';

            if ($pixelId === '') {
                throw ValidationException::withMessages([
                    'tracking_meta_pixel_id' => 'Enter the Meta Pixel ID before enabling Conversions API.',
                ]);
            }
            if ($newToken === '' && ($willClearToken || ! $savedToken)) {
                throw ValidationException::withMessages([
                    'tracking_meta_capi_access_token' => 'Enter a Conversions API access token before enabling server events.',
                ]);
            }
        }

        $previousSiteName = $section === 'brand' ? site_name() : null;

        $this->persistSection($section, $data, $request);

        $brandSynced = [];
        if ($section === 'brand' && $request->boolean('sync_brand_fields')) {
            $brandSync = app(BrandConsistencyService::class)->sync(
                site_name(),
                updateSiteName: false,
                previousSiteName: $previousSiteName
            );
            $brandSynced = $brandSync['updated'];
        }

        $payload = [
            'message' => $this->sectionLabel($section) . ' saved.' . ($brandSynced !== [] ? ' Synced ' . count($brandSynced) . ' dependent brand field(s).' : ''),
            'section' => $section,
        ];

        if ($section === 'brand') {
            $payload['logo_url'] = logo_url();
            $payload['favicon_url'] = favicon_url();
            $payload['has_logo'] = has_custom_logo();
            $payload['has_favicon'] = (bool) ($request->boolean('remove_favicon') ? false : setting('favicon'));
            $payload['seo_image_url'] = seo_image_url();
            $payload['has_seo_image'] = trim((string) setting('seo_share_image', '')) !== '';
            $payload['brand_audit'] = app(BrandConsistencyService::class)->audit();
        }

        if ($section === 'tracking') {
            $payload['tracking_active'] = tracking_any_enabled();
            $payload['tracking_labels'] = array_values(array_filter([
                tracking_gtm_id() ? 'GTM' : null,
                tracking_ga4_id() ? 'GA4' : null,
                tracking_meta_pixel_id() ? 'Meta Pixel' : null,
                (string) setting('tracking_meta_capi_enabled', '0') === '1' ? 'Meta Conversions API' : null,
                tracking_hotjar_id() ? 'Hotjar (deferred)' : null,
            ]));
        }

        if ($request->expectsJson()) {
            return response()->json($payload);
        }

        return back()->with('status', $payload['message']);
    }

    /** Align mismatched brand strings across Settings to either APP_NAME or active Site Name. */
    public function syncBrand(Request $request, BrandConsistencyService $brands)
    {
        $data = $request->validate([
            'mode' => ['nullable', 'in:app_name,site_name'],
        ]);

        $mode = $data['mode'] ?? 'site_name';
        $target = $mode === 'app_name' ? $brands->appName() : site_name();
        $result = $brands->sync($target, updateSiteName: $mode === 'app_name');

        $message = $result['updated'] === []
            ? "All brand settings are already aligned with \"{$result['target']}\"."
            : 'Updated ' . count($result['updated']) . " setting(s) to \"{$result['target']}\" (" . implode(', ', $result['updated']) . ').';

        if ($request->expectsJson()) {
            return response()->json([
                'message' => $message,
                'updated' => $result['updated'],
                'brand_audit' => $result['audit'],
            ]);
        }

        return back()->with('status', $message);
    }

    /** Send a test email to the admin using the current mail settings. */
    public function testMail(Request $request)
    {
        $to = $request->validate(['test_email' => ['required', 'email']])['test_email'];

        try {
            configure_mail_from_settings();
            \Illuminate\Support\Facades\Mail::raw(
                'This is a test email from ' . site_name() . '. Your mail settings are working.',
                fn ($m) => $m->to($to)->subject('Test email — ' . site_name())
            );
        } catch (\Throwable $e) {
            if ($request->expectsJson()) {
                return response()->json(['message' => 'Send failed: ' . $e->getMessage()], 422);
            }

            return back()->withErrors(['test_email' => 'Send failed: ' . $e->getMessage()]);
        }

        $where = (setting('mail_mailer', 'log') === 'smtp') ? "sent to {$to}" : 'written to storage/logs/laravel.log (log mailer)';
        $message = "Test email {$where}.";

        if ($request->expectsJson()) {
            return response()->json(['message' => $message]);
        }

        return back()->with('status', $message);
    }

    private function rulesForSection(string $section): array
    {
        return match ($section) {
            'brand' => [
                'site_name'       => ['required', 'string', 'max:120'],
                'tagline'         => ['nullable', 'string', 'max:200'],
                'header_logo_height' => ['nullable', 'integer', 'min:24', 'max:160'],
                'header_title_size'  => ['nullable', 'integer', 'min:12', 'max:40'],
                'header_tagline_size'=> ['nullable', 'integer', 'min:8', 'max:24'],
                'footer_text'     => ['nullable', 'string', 'max:400'],
                'footer_copyright_enabled' => ['nullable', 'boolean'],
                'footer_copyright_text'    => ['nullable', 'string', 'max:200'],
                'footer_copyright_url'     => ['nullable', 'url', 'max:255'],
                'footer_developer_enabled' => ['nullable', 'boolean'],
                'footer_developer_label'   => ['nullable', 'string', 'max:60'],
                'footer_developer_name'    => ['nullable', 'string', 'max:100'],
                'footer_developer_url'     => ['nullable', 'url', 'max:255'],
                'contact_phone'   => ['nullable', 'string', 'max:60'],
                'contact_email'   => ['nullable', 'email', 'max:120'],
                'contact_address' => ['nullable', 'string', 'max:255'],
                'contact_hours'   => ['nullable', 'string', 'max:120'],
                'contact_title'   => ['nullable', 'string', 'max:120'],
                'contact_intro'   => ['nullable', 'string', 'max:255'],
                'facebook_url'    => ['nullable', 'url', 'max:255'],
                'instagram_url'   => ['nullable', 'url', 'max:255'],
                'twitter_url'     => ['nullable', 'url', 'max:255'],
                'youtube_url'     => ['nullable', 'url', 'max:255'],
                'search_placeholder' => ['nullable', 'string', 'max:120'],
                // Use mimes for reliable MIME-type validation of uploaded branding assets.
                'logo_file'       => ['nullable', 'file', 'mimes:png,jpg,jpeg,svg,webp', 'max:4096'],
                'favicon_file'    => ['nullable', 'file', 'mimes:png,jpg,jpeg,svg,webp,ico', 'max:2048'],
                'seo_image_file'  => ['nullable', 'file', 'mimes:png,jpg,jpeg,webp', 'max:8192'],
                'remove_logo'     => ['nullable', 'boolean'],
                'remove_favicon'  => ['nullable', 'boolean'],
                'remove_seo_image' => ['nullable', 'boolean'],
            ],
            'chat' => [
                'chat_enabled'    => ['nullable', 'boolean'],
                'whatsapp_number' => ['nullable', 'string', 'max:40'],
                'call_number'     => ['nullable', 'string', 'max:40'],
                'messenger_page'  => ['nullable', 'url', 'max:255'],
            ],
            'homepage' => [
                'show_brands_marquee' => ['nullable', 'boolean'],
                'brands_marquee'      => ['nullable', 'string', 'max:500'],
                'header_promo_text'   => ['nullable', 'string', 'max:200'],
                'header_promo_link'   => ['nullable', 'url', 'max:255'],
                'shop_subtitle'       => ['nullable', 'string', 'max:255'],
                'deal_ends_at'        => ['nullable', 'date'],
                'delivery_eta_text'   => ['nullable', 'string', 'max:120'],
                'homepage_tab_count'  => ['nullable', 'integer', 'min:1', 'max:8'],
                'home_categories_title' => ['nullable', 'string', 'max:80'],
                'home_hot_deal_title'   => ['nullable', 'string', 'max:80'],
                'home_featured_title'   => ['nullable', 'string', 'max:80'],
                'home_deal_week_title'  => ['nullable', 'string', 'max:80'],
                'home_tabs_title'       => ['nullable', 'string', 'max:80'],
                'home_brands_label'     => ['nullable', 'string', 'max:120'],
                'home_view_more_label'  => ['nullable', 'string', 'max:40'],
                'default_cta_text'      => ['nullable', 'string', 'max:40'],
                'hero_fallback_badge'   => ['nullable', 'string', 'max:40'],
                'hero_fallback_title'   => ['nullable', 'string', 'max:120'],
                'hero_fallback_subtitle'=> ['nullable', 'string', 'max:255'],
                'homepage_category_sections_enabled' => ['nullable', 'boolean'],
                'homepage_category_sections_limit' => ['nullable', 'integer', 'min:0', 'max:50'],
                'homepage_category_product_order' => ['nullable', 'in:newest,shuffle'],
                'homepage_flash_sale_enabled' => ['nullable', 'boolean'],
                'homepage_flash_sale_limit' => ['nullable', 'integer', 'min:1', 'max:48'],
                'homepage_flash_sale_order' => ['nullable', 'in:manual,newest'],
            ],
            'theme' => [
                'storefront_template' => ['required', 'in:template-1,template-2'],
                'template_1_navbar_menu' => ['nullable', 'in:coza,categories'],
                'template_1_site_name_style' => ['nullable', 'in:default,particle,focus'],
                'template_1_show_search' => ['nullable', 'boolean'],
                'template_1_category_per_row' => ['nullable', 'integer', 'min:2', 'max:5'],
                'template_1_product_per_row' => ['nullable', 'integer', 'min:2', 'max:6'],
                'template_2_product_per_row' => ['nullable', 'integer', 'min:2', 'max:6'],
                'template_1_products_per_page' => ['nullable', 'integer', 'min:1', 'max:48'],
                'template_2_products_per_page' => ['nullable', 'integer', 'min:1', 'max:48'],
                'shop_hide_out_of_stock' => ['nullable', 'boolean'],
                'shop_show_availability_counts' => ['nullable', 'boolean'],
                'shop_page_auto_load_enabled' => ['nullable', 'boolean'],
                'not_found_auto_redirect_enabled' => ['nullable', 'boolean'],
                'not_found_redirect_seconds' => ['nullable', 'integer', 'min:0', 'max:30'],
                'product_page_hover_zoom_enabled' => ['nullable', 'boolean'],
                'product_page_lightbox_enabled' => ['nullable', 'boolean'],
                'product_page_zoom_scale' => ['nullable', 'in:2,2.5,3'],
                'product_page_video_position' => ['nullable', 'in:after_primary,end'],
                'product_page_video_autoplay' => ['nullable', 'boolean'],
                'product_page_video_badge_enabled' => ['nullable', 'boolean'],
                'template_1_hero_overlay_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_1_hero_overlay_opacity' => ['nullable', 'numeric', 'min:0', 'max:80'],
                'template_1_hero_text_background_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_1_hero_text_background_opacity' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'template_1_hero_text_position' => ['nullable', 'in:left,center,right'],
                'template_2_hero_overlay_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_2_hero_overlay_opacity' => ['nullable', 'numeric', 'min:0', 'max:80'],
                'template_2_hero_text_background_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_2_hero_text_background_opacity' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'template_2_hero_text_position' => ['nullable', 'in:left,center,right'],
                'template_2_category_title_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_2_category_secondary_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_2_category_overlay_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_2_category_overlay_opacity' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'template_2_category_hover_overlay_opacity' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'template_2_category_title_size' => ['nullable', 'in:12px,13px,14px,15px,16px,18px,20px,22px,24px'],
                'template_2_category_title_weight' => ['nullable', 'in:400,500,600,700,800,900'],
                'template_2_category_title_style' => ['nullable', 'in:normal,italic'],
                'template_2_category_title_transform' => ['nullable', 'in:none,capitalize,uppercase,lowercase'],
                'template_2_category_text_align' => ['nullable', 'in:left,center,right'],
                'template_2_category_text_shadow' => ['nullable', 'boolean'],
                'template_1_category_title_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_1_category_secondary_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_1_category_overlay_color' => ['nullable', 'string', 'max:20', 'regex:/^#[0-9A-Fa-f]{6}$/'],
                'template_1_category_overlay_opacity' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'template_1_category_hover_overlay_opacity' => ['nullable', 'numeric', 'min:0', 'max:100'],
                'template_1_category_title_size' => ['nullable', 'in:16px,18px,20px,22px,24px,28px,30px,32px,36px,40px,48px'],
                'template_1_category_title_weight' => ['nullable', 'in:400,500,600,700,800,900'],
                'template_1_category_title_style' => ['nullable', 'in:normal,italic'],
                'template_1_category_title_transform' => ['nullable', 'in:none,capitalize,uppercase,lowercase'],
                'template_1_category_text_align' => ['nullable', 'in:left,center,right'],
                'template_1_category_text_shadow' => ['nullable', 'boolean'],
                'template_1_overview_all_count' => ['nullable', 'integer', 'min:1', 'max:48'],
                'template_1_overview_featured_count' => ['nullable', 'integer', 'min:1', 'max:48'],
                'template_1_overview_new_count' => ['nullable', 'integer', 'min:1', 'max:48'],
                'template_1_overview_best_count' => ['nullable', 'integer', 'min:1', 'max:48'],
                'homepage_product_overview_order' => ['nullable', 'in:newest,shuffle'],
                'theme_typography_template_1' => ['required', 'json', 'max:20000'],
                'theme_typography_template_2' => ['required', 'json', 'max:20000'],
                'template_2_footer_config' => ['nullable', 'json', 'max:20000'],
            ],
            'payments' => [
                'bkash_number'  => ['nullable', 'string', 'max:40'],
                'nagad_number'  => ['nullable', 'string', 'max:40'],
                'rocket_number' => ['nullable', 'string', 'max:40'],
                'pay_cod_enabled' => ['nullable', 'boolean'],
                'pay_bkash_enabled' => ['nullable', 'boolean'],
                'pay_nagad_enabled' => ['nullable', 'boolean'],
                'pay_rocket_enabled' => ['nullable', 'boolean'],
                'show_cards_in_footer' => ['nullable', 'boolean'],
                // COD: whether to show "Pay now (delivery)" breakdown on Thank You page
                'cod_delivery_upfront' => ['nullable', 'boolean'],
            ],
            'shipping' => [
                'shipping_inside_dhaka'  => ['required', 'numeric', 'min:0'],
                'shipping_outside_dhaka' => ['required', 'numeric', 'min:0'],
                'free_shipping_min_amount' => ['nullable', 'numeric', 'min:0'],
                'shipping_pickup_enabled' => ['nullable', 'boolean'],
                'shipping_pickup_label'  => ['nullable', 'string', 'max:80'],
                'tax_percent'            => ['required', 'numeric', 'min:0', 'max:100'],
                'shipping_inside_label'  => ['nullable', 'string', 'max:80'],
                'shipping_outside_label' => ['nullable', 'string', 'max:120'],
                'shipping_charge_intro'  => ['nullable', 'string', 'max:2000'],
                'currency_symbol'        => ['nullable', 'string', 'max:20'],
                'currency_code'          => ['nullable', 'string', 'max:10'],
                'fraud_order_time_limit_minutes' => ['nullable', 'numeric', 'min:0', 'max:1440'],
                'checkout_delivery_note_enabled' => ['nullable', 'boolean'],
                'checkout_delivery_note_label'   => ['nullable', 'string', 'max:120'],
            ],
            'mail' => [
                'otp_enabled'               => ['nullable', 'boolean'],
                'customer_approval_required' => ['nullable', 'boolean'],
                'mail_mailer'               => ['required', 'in:log,smtp'],
                'mail_host'                 => ['nullable', 'string', 'max:120'],
                'mail_port'                 => ['nullable', 'numeric'],
                'mail_username'             => ['nullable', 'string', 'max:180'],
                'mail_password'             => ['nullable', 'string', 'max:180'],
                'mail_encryption'           => ['nullable', 'in:tls,ssl,none'],
                'mail_from_address'         => ['nullable', 'email', 'max:120'],
                'mail_from_name'            => ['nullable', 'string', 'max:120'],
            ],
            'seo' => [
                'default_meta_title'       => ['nullable', 'string', 'max:180'],
                'default_meta_description' => ['nullable', 'string', 'max:400'],
                'default_meta_keywords'    => ['nullable', 'string', 'max:400'],
                'seo_target_keywords'      => ['nullable', 'string', 'max:500'],
                'seo_keyword_consistency_enabled' => ['nullable', 'boolean'],
                'seo_h1_heading'           => ['nullable', 'string', 'max:180'],
                'seo_fallback_h1_enabled'  => ['nullable', 'boolean'],
                'seo_llms_txt_enabled'     => ['nullable', 'boolean'],
                'seo_llms_txt_notes'       => ['nullable', 'string', 'max:2000'],
                'seo_https_redirect_enabled' => ['nullable', 'boolean'],
                'seo_canonical_host'        => ['nullable', 'in:none,non_www,www'],
            ],
            'tracking' => [
                'tracking_ga4_mode'      => ['nullable', 'in:direct,gtm'],
                'tracking_load_mode'     => ['nullable', 'in:idle,immediate,interaction'],
                'tracking_gtm_id'        => ['nullable', 'string', 'max:20', 'regex:/^(|GTM-[A-Z0-9]+)$/i'],
                'tracking_ga4_id'        => ['nullable', 'string', 'max:20', 'regex:/^(|G-[A-Z0-9]+)$/i'],
                'tracking_meta_pixel_id' => ['nullable', 'string', 'max:20', 'regex:/^(|\d+)$/'],
                'tracking_meta_pixel_consent_required' => ['nullable', 'boolean'],
                'tracking_meta_capi_enabled' => ['nullable', 'boolean'],
                'tracking_meta_capi_access_token' => ['nullable', 'string', 'max:2000'],
                'tracking_meta_capi_clear_token' => ['nullable', 'boolean'],
                'tracking_hotjar_id'     => ['nullable', 'string', 'max:20', 'regex:/^(|\d+)$/'],
            ],
            'legal' => [
                'about_content'   => ['nullable', 'string', 'max:20000'],
                'terms_content'   => ['nullable', 'string', 'max:20000'],
                'privacy_content' => ['nullable', 'string', 'max:20000'],
                'refund_content'  => ['nullable', 'string', 'max:20000'],
                'shipping_content' => ['nullable', 'string', 'max:20000'],
                'shipping_page_enabled' => ['nullable', 'boolean'],
            ],
            'courier' => [
                'courier_default'          => ['nullable', 'in:steadfast,pathao,redx'],
                'steadfast_api_key'        => ['nullable', 'string', 'max:120'],
                'steadfast_secret_key'     => ['nullable', 'string', 'max:120'],
                'pathao_client_id'         => ['nullable', 'string', 'max:120'],
                'pathao_client_secret'     => ['nullable', 'string', 'max:120'],
                'pathao_username'          => ['nullable', 'string', 'max:120'],
                'pathao_password'          => ['nullable', 'string', 'max:120'],
                'pathao_store_id'          => ['nullable', 'string', 'max:120'],
                'redx_api_token'           => ['nullable', 'string', 'max:240'],
            ],
            'fake_order_guard' => [
                'fog_enabled'                      => ['nullable', 'boolean'],
                'fog_ip_block_enabled'             => ['nullable', 'boolean'],
                'fog_device_block_enabled'         => ['nullable', 'boolean'],
                'fog_phone_block_enabled'          => ['nullable', 'boolean'],
                'fog_fake_number_block_enabled'    => ['nullable', 'boolean'],
                'fog_ip_cooldown_minutes'          => ['nullable', 'integer', 'min:0', 'max:1440'],
                'fog_phone_cooldown_minutes'       => ['nullable', 'integer', 'min:0', 'max:1440'],
                'fog_max_orders_per_phone'         => ['nullable', 'integer', 'min:0', 'max:100'],
                'fog_auto_block_ip_on_cancel'      => ['nullable', 'boolean'],
                // BD Courier
                'fog_bdcourier_enabled'            => ['nullable', 'boolean'],
                'fog_bdcourier_api_key'            => ['nullable', 'string', 'max:200'],
                'fog_bdcourier_auto_check_checkout'=> ['nullable', 'boolean'],
                'fog_bdcourier_min_success_rate'   => ['nullable', 'integer', 'min:0', 'max:100'],
                'fog_bdcourier_block_risk_levels'  => ['nullable', 'string', 'max:100'],
            ],
            default => throw ValidationException::withMessages(['section' => 'Unknown settings section.']),
        };
    }

    private function persistSection(string $section, array $data, Request $request): void
    {
        if ($section === 'theme') {
            foreach (TemplateConfig::TEMPLATES as $template) {
                $key = 'theme_typography_' . str_replace('-', '_', $template);
                if (array_key_exists($key, $data)) {
                    $data[$key] = TemplateConfig::normalizeTypography($data[$key], $template);
                }
            }

            if (array_key_exists('template_2_footer_config', $data)) {
                $data['template_2_footer_config'] = TemplateConfig::sanitizeFooterConfig($data['template_2_footer_config']);
            }
        }

        $keys = match ($section) {
            'brand' => [
                'site_name', 'tagline', 'header_logo_height', 'header_title_size', 'header_tagline_size',
                'footer_text', 'footer_copyright_text', 'footer_copyright_url',
                'footer_developer_label', 'footer_developer_name', 'footer_developer_url',
                'contact_phone', 'contact_email', 'contact_address',
                'contact_hours', 'contact_title', 'contact_intro',
                'facebook_url', 'instagram_url', 'twitter_url', 'youtube_url',
                'search_placeholder',
            ],
            'chat' => [
                'chat_enabled', 'whatsapp_number', 'call_number', 'messenger_page',
            ],
            'homepage' => [
                'brands_marquee', 'header_promo_text', 'header_promo_link',
                'shop_subtitle', 'delivery_eta_text', 'homepage_tab_count',
                'home_categories_title', 'home_hot_deal_title', 'home_featured_title',
                'home_deal_week_title', 'home_tabs_title', 'home_brands_label',
                'home_view_more_label', 'default_cta_text',
                'hero_fallback_badge', 'hero_fallback_title', 'hero_fallback_subtitle',
                'homepage_category_sections_enabled', 'homepage_category_sections_limit', 'homepage_category_product_order',
                'homepage_flash_sale_limit', 'homepage_flash_sale_order',
            ],
            'payments' => ['bkash_number', 'nagad_number', 'rocket_number', 'cod_delivery_upfront'],
            'shipping' => [
                'shipping_inside_dhaka', 'shipping_outside_dhaka', 'free_shipping_min_amount',
                'shipping_pickup_label', 'tax_percent',
                'shipping_inside_label', 'shipping_outside_label',
                'shipping_charge_intro',
                'currency_symbol', 'currency_code', 'fraud_order_time_limit_minutes',
                'checkout_delivery_note_label',
            ],
            'mail' => [
                'mail_mailer', 'mail_host', 'mail_port', 'mail_username',
                'mail_encryption', 'mail_from_address', 'mail_from_name',
            ],
            'seo' => [
                'default_meta_title', 'default_meta_description', 'default_meta_keywords',
                'seo_target_keywords', 'seo_h1_heading', 'seo_llms_txt_notes', 'seo_canonical_host',
            ],
            'tracking' => ['tracking_gtm_id', 'tracking_ga4_id', 'tracking_ga4_mode', 'tracking_load_mode', 'tracking_meta_pixel_id', 'tracking_meta_pixel_consent_required', 'tracking_meta_capi_enabled', 'tracking_hotjar_id'],
            'legal' => ['about_content', 'terms_content', 'privacy_content', 'refund_content', 'shipping_content', 'shipping_page_enabled'],
            'courier' => [
                'courier_default', 'pathao_store_id',
            ],
            'fake_order_guard' => [
                'fog_ip_cooldown_minutes', 'fog_phone_cooldown_minutes', 'fog_max_orders_per_phone',
                'fog_bdcourier_min_success_rate', 'fog_bdcourier_block_risk_levels',
            ],
            'theme' => [
                'storefront_template', 'template_1_navbar_menu', 'template_1_site_name_style', 'template_1_category_per_row',
                'template_1_product_per_row', 'template_2_product_per_row',
                'template_1_products_per_page', 'template_2_products_per_page',
                'template_1_hero_overlay_color', 'template_1_hero_overlay_opacity',
                'template_1_hero_text_background_color',
                'template_1_hero_text_background_opacity', 'template_1_hero_text_position',
                'template_2_hero_overlay_color', 'template_2_hero_overlay_opacity',
                'template_2_hero_text_background_color',
                'template_2_hero_text_background_opacity', 'template_2_hero_text_position',
                'template_2_category_title_color', 'template_2_category_secondary_color',
                'template_2_category_overlay_color', 'template_2_category_overlay_opacity',
                'template_2_category_hover_overlay_opacity', 'template_2_category_title_size',
                'template_2_category_title_weight', 'template_2_category_title_style',
                'template_2_category_title_transform', 'template_2_category_text_align',
                'template_1_category_title_color', 'template_1_category_secondary_color',
                'template_1_category_overlay_color', 'template_1_category_overlay_opacity',
                'template_1_category_hover_overlay_opacity', 'template_1_category_title_size',
                'template_1_category_title_weight', 'template_1_category_title_style',
                'template_1_category_title_transform', 'template_1_category_text_align',
                'template_1_overview_all_count', 'template_1_overview_featured_count',
                'template_1_overview_new_count', 'template_1_overview_best_count',
                'homepage_product_overview_order',
                'product_page_zoom_scale',
                'product_page_video_position',
                'not_found_redirect_seconds',
                'theme_typography_template_1', 'theme_typography_template_2', 'template_2_footer_config',
            ],
            default => [],
        };

        $batch = [];

        foreach ($keys as $key) {
            if (! array_key_exists($key, $data)) {
                continue;
            }
            $value = (string) ($data[$key] ?? '');
            if (in_array($key, ['tracking_gtm_id', 'tracking_ga4_id'], true) && $value !== '') {
                $value = strtoupper($value);
            }
            $batch[$key] = $value;
        }

        if ($section === 'tracking') {
            $newToken = trim((string) $request->input('tracking_meta_capi_access_token', ''));
            if ($newToken !== '') {
                $batch['tracking_meta_capi_access_token'] = Crypt::encryptString($newToken);
            } elseif ($request->boolean('tracking_meta_capi_clear_token')) {
                $batch['tracking_meta_capi_access_token'] = '';
            }
            $consentRequired = $request->has('tracking_meta_pixel_consent_required')
                ? $request->boolean('tracking_meta_pixel_consent_required')
                : true;
            $batch['tracking_meta_pixel_consent_required'] = $consentRequired ? '1' : '0';
        }

        if ($section === 'shipping') {
            $batch['checkout_delivery_note_enabled'] = $request->boolean('checkout_delivery_note_enabled') ? '1' : '0';
            $batch['shipping_pickup_enabled'] = $request->boolean('shipping_pickup_enabled', true) ? '1' : '0';
        }

        if ($section === 'legal') {
            $batch['shipping_page_enabled'] = $request->boolean('shipping_page_enabled') ? '1' : '0';
        }

        if ($section === 'theme') {
            $batch['template_1_show_search'] = $request->boolean('template_1_show_search') ? '1' : '0';
            $batch['template_1_category_text_shadow'] = $request->boolean('template_1_category_text_shadow') ? '1' : '0';
            $batch['template_2_category_text_shadow'] = $request->boolean('template_2_category_text_shadow') ? '1' : '0';
            $batch['shop_hide_out_of_stock'] = $request->boolean('shop_hide_out_of_stock') ? '1' : '0';
            $batch['shop_show_availability_counts'] = $request->boolean('shop_show_availability_counts', true) ? '1' : '0';
            $batch['shop_page_auto_load_enabled'] = $request->boolean('shop_page_auto_load_enabled', true) ? '1' : '0';
            $batch['not_found_auto_redirect_enabled'] = $request->boolean('not_found_auto_redirect_enabled', true) ? '1' : '0';
            if (! isset($batch['not_found_redirect_seconds']) || $batch['not_found_redirect_seconds'] === '') {
                $batch['not_found_redirect_seconds'] = '6';
            }
            $errorConfig = app(\App\Services\ErrorRedirectConfigService::class)->getConfig();
            $errorConfig['rules']['404']['enabled'] = $batch['not_found_auto_redirect_enabled'] === '1';
            $errorConfig['rules']['404']['delay_seconds'] = max(0, min(30, (int) $batch['not_found_redirect_seconds']));
            $batch[\App\Services\ErrorRedirectConfigService::SETTING_KEY] = json_encode($errorConfig, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $batch['product_page_hover_zoom_enabled'] = $request->boolean('product_page_hover_zoom_enabled', true) ? '1' : '0';
            $batch['product_page_lightbox_enabled'] = $request->boolean('product_page_lightbox_enabled', true) ? '1' : '0';
            if (! isset($batch['product_page_zoom_scale']) || $batch['product_page_zoom_scale'] === '') {
                $batch['product_page_zoom_scale'] = '2.5';
            }
            if (! isset($batch['product_page_video_position']) || $batch['product_page_video_position'] === '') {
                $batch['product_page_video_position'] = 'after_primary';
            }
            $batch['product_page_video_autoplay'] = $request->boolean('product_page_video_autoplay', true) ? '1' : '0';
            $batch['product_page_video_badge_enabled'] = $request->boolean('product_page_video_badge_enabled', true) ? '1' : '0';
        }

        if ($section === 'mail') {
            $batch['otp_enabled'] = $request->boolean('otp_enabled') ? '1' : '0';
            $batch['customer_approval_required'] = $request->boolean('customer_approval_required') ? '1' : '0';
            // mail_password is kept out of $keys so leaving it blank preserves the saved credential
            if ($request->filled('mail_password')) {
                $batch['mail_password'] = (string) $request->input('mail_password');
            }
        }

        if ($section === 'courier') {
            foreach (['steadfast_api_key', 'steadfast_secret_key', 'pathao_client_id', 'pathao_client_secret', 'pathao_username', 'pathao_password', 'redx_api_token'] as $courierSecret) {
                if ($request->filled($courierSecret)) {
                    $batch[$courierSecret] = (string) $request->input($courierSecret);
                }
            }
        }

        if ($section === 'seo') {
            $batch['seo_keyword_consistency_enabled'] = $request->boolean('seo_keyword_consistency_enabled') ? '1' : '0';
            $batch['seo_fallback_h1_enabled'] = $request->boolean('seo_fallback_h1_enabled') ? '1' : '0';
            $batch['seo_llms_txt_enabled'] = $request->boolean('seo_llms_txt_enabled') ? '1' : '0';
            $batch['seo_https_redirect_enabled'] = $request->boolean('seo_https_redirect_enabled') ? '1' : '0';
        }

        if ($section === 'homepage') {
            $batch['homepage_category_sections_enabled'] = $request->boolean('homepage_category_sections_enabled', true) ? '1' : '0';
            if (array_key_exists('homepage_category_sections_limit', $batch) && $batch['homepage_category_sections_limit'] === '') {
                $batch['homepage_category_sections_limit'] = '0';
            }
            $batch['show_brands_marquee'] = $request->boolean('show_brands_marquee') ? '1' : '0';
            $batch['homepage_flash_sale_enabled'] = $request->boolean('homepage_flash_sale_enabled') ? '1' : '0';
            foreach (['deal_ends_at'] as $dtKey) {
                if ($request->filled($dtKey)) {
                    $raw = str_replace('T', ' ', (string) $request->input($dtKey));
                    if (strlen($raw) === 16) {
                        $raw .= ':00';
                    }
                    $batch[$dtKey] = $raw;
                } elseif (array_key_exists($dtKey, $data)) {
                    $batch[$dtKey] = '';
                }
            }
        }

        if ($section === 'brand') {
            $batch['footer_copyright_enabled'] = $request->boolean('footer_copyright_enabled') ? '1' : '0';
            $batch['footer_developer_enabled'] = $request->boolean('footer_developer_enabled') ? '1' : '0';
        }

        if ($section === 'payments') {
            $batch['pay_cod_enabled'] = $request->boolean('pay_cod_enabled') ? '1' : '0';
            $batch['pay_bkash_enabled'] = $request->boolean('pay_bkash_enabled') ? '1' : '0';
            $batch['pay_nagad_enabled'] = $request->boolean('pay_nagad_enabled') ? '1' : '0';
            $batch['pay_rocket_enabled'] = $request->boolean('pay_rocket_enabled') ? '1' : '0';
            $batch['show_cards_in_footer'] = $request->boolean('show_cards_in_footer') ? '1' : '0';
        }

        if ($section === 'fake_order_guard') {
            $batch['fog_enabled'] = $request->boolean('fog_enabled') ? '1' : '0';
            $batch['fog_ip_block_enabled'] = $request->boolean('fog_ip_block_enabled') ? '1' : '0';
            $batch['fog_device_block_enabled'] = $request->boolean('fog_device_block_enabled') ? '1' : '0';
            $batch['fog_phone_block_enabled'] = $request->boolean('fog_phone_block_enabled') ? '1' : '0';
            $batch['fog_fake_number_block_enabled'] = $request->boolean('fog_fake_number_block_enabled') ? '1' : '0';
            $batch['fog_auto_block_ip_on_cancel'] = $request->boolean('fog_auto_block_ip_on_cancel') ? '1' : '0';
            $batch['fog_bdcourier_enabled'] = $request->boolean('fog_bdcourier_enabled') ? '1' : '0';
            $batch['fog_bdcourier_auto_check_checkout'] = $request->boolean('fog_bdcourier_auto_check_checkout') ? '1' : '0';
            if ($request->filled('fog_bdcourier_api_key')) {
                $batch['fog_bdcourier_api_key'] = (string) $request->input('fog_bdcourier_api_key');
            }
        }

        Setting::putMany($batch);

        if ($section === 'brand') {
            $this->handleImage($request, 'logo_file', 'logo', 'remove_logo');
            $this->handleImage($request, 'favicon_file', 'favicon', 'remove_favicon');
            $this->handleImage($request, 'seo_image_file', 'seo_share_image', 'remove_seo_image');
        }
    }

    private function sectionLabel(string $section): string
    {
        return match ($section) {
            'brand' => 'Brand & identity',
            'chat' => 'Floating chat',
            'homepage' => 'Homepage',
            'payments' => 'Payments',
            'shipping' => 'Shipping & tax',
            'mail' => 'Email & OTP',
            'seo' => 'SEO defaults',
            'tracking' => 'Marketing & analytics',
            'legal' => 'Legal pages',
            'courier'           => 'Courier APIs',
            'fake_order_guard'  => 'Fake Order Guard',
            'theme'             => 'Template selection',
            default             => 'Settings',
        };
    }

    private function defaultCanonicalHost(): string
    {
        $host = strtolower((string) parse_url((string) config('app.url'), PHP_URL_HOST));
        if ($host === '' || $host === 'localhost' || ! str_contains($host, '.') || filter_var($host, FILTER_VALIDATE_IP)) {
            return 'none';
        }

        return str_starts_with($host, 'www.') ? 'www' : 'non_www';
    }

    private function handleImage(Request $request, string $fileField, string $settingKey, string $removeField): void
    {
        if ($request->boolean($removeField)) {
            $old = Setting::get($settingKey);
            Setting::put($settingKey, '');
            app(\App\Services\MediaLifecycleService::class)->release($old, ['setting_keys' => [$settingKey]]);

            return;
        }

        $path = PublicUploader::storeFromRequest($request, $fileField, 'branding', 'png');
        if ($path) {
            $old = Setting::get($settingKey);
            Setting::put($settingKey, $path);
            $lower = strtolower($path);
            if (! str_ends_with($lower, '.svg') && ! str_ends_with($lower, '.ico')) {
                $widths = match ($settingKey) {
                    'favicon' => [160],
                    'logo' => [160, 320],
                    default => [],
                };
                if ($widths !== []) {
                    $images = app(\App\Services\StorefrontImageService::class);
                    foreach ($widths as $width) {
                        try {
                            $images->optimized($path, $width);
                        } catch (\Throwable) {
                        }
                    }
                }
            }
            if ($old !== $path) {
                app(\App\Services\MediaLifecycleService::class)->release($old, ['setting_keys' => [$settingKey]]);
            }
        }
    }

    private function deleteStored(?string $path): void
    {
        if (! $path || str_starts_with($path, 'http')) {
            return;
        }

        $relative = ltrim($path, '/');
        if (str_starts_with($relative, 'uploads/')) {
            PublicUploader::delete($relative);

            return;
        }

        Storage::disk('public')->delete($relative);
    }
}
