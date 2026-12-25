<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Setting;
use App\Services\StorefrontPageCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;

class ProductCtaController extends Controller
{
    private const HEX_REGEX = '/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/';
    private const PHONE_REGEX = '/^[0-9+\-\s()]*$/';

    public function edit(Request $request)
    {
        $user = $request->user();

        return Inertia::render('Admin/ProductCta', [
            'settings' => [
                // COD Button
                'product_page_cod_enabled'         => setting('product_page_cod_enabled', '1') === '1',
                'product_page_cod_text'            => (string) setting('product_page_cod_text', 'ক্যাশ অন ডেলিভারিতে অর্ডার করুন'),
                'product_page_cod_bg_color'        => (string) setting('product_page_cod_bg_color', '#16a34a'),
                'product_page_cod_text_color'      => (string) setting('product_page_cod_text_color', '#ffffff'),

                // WhatsApp Button
                'product_page_whatsapp_enabled'    => setting('product_page_whatsapp_enabled', '1') === '1',
                'product_page_whatsapp_text'       => (string) setting('product_page_whatsapp_text', 'WhatsApp Order'),
                'product_page_whatsapp_number'     => (string) setting('product_page_whatsapp_number', setting('whatsapp_number', '+8801923443872')),
                'product_page_whatsapp_bg_color'   => (string) setting('product_page_whatsapp_bg_color', '#25D366'),
                'product_page_whatsapp_text_color' => (string) setting('product_page_whatsapp_text_color', '#ffffff'),

                // Call For Order Button
                'product_page_call_enabled'        => setting('product_page_call_enabled', '1') === '1',
                'product_page_call_text'           => (string) setting('product_page_call_text', 'Call For Order'),
                'product_page_call_number'         => (string) setting('product_page_call_number', setting('call_number', '01923443872')),
                'product_page_call_bg_color'       => (string) setting('product_page_call_bg_color', '#294294'),
                'product_page_call_text_color'     => (string) setting('product_page_call_text_color', '#ffffff'),

                // Add to Cart & Buy Now Buttons
                'product_page_add_cart_text'       => (string) setting('product_page_add_cart_text', 'ADD TO CART'),
                'product_page_add_cart_bg_color'   => (string) setting('product_page_add_cart_bg_color', '#f15a24'),
                'product_page_add_cart_text_color' => (string) setting('product_page_add_cart_text_color', '#ffffff'),
                'product_page_buy_text'            => (string) setting('product_page_buy_text', 'ORDER NOW'),
                'product_page_buy_bg_color'        => (string) setting('product_page_buy_bg_color', '#0b1c21'),
                'product_page_buy_text_color'      => (string) setting('product_page_buy_text_color', '#ffffff'),

                // Product Card Settings
                'product_card_bg_color'            => (string) setting('product_card_bg_color', '#FFFFFF'),
                'product_card_text_color'          => (string) setting('product_card_text_color', '#111827'),
                'product_card_btn_bg_color'        => (string) setting('product_card_btn_bg_color', '#f15a24'),
                'product_card_btn_text_color'      => (string) setting('product_card_btn_text_color', '#ffffff'),
                'product_card_buy_text'            => (string) setting('product_card_buy_text', 'Order Now'),
                'product_card_options_text'        => (string) setting('product_card_options_text', setting('product_card_buy_text', 'Order Now')),
                'product_cta_action'               => setting('product_cta_action', 'checkout') === 'cart' ? 'cart' : 'checkout',
                'product_card_show_add_to_cart'    => setting('product_card_show_add_to_cart', '1') !== '0',
                'product_card_add_cart_text'       => (string) setting('product_card_add_cart_text', 'Add to Cart'),
                'product_card_add_cart_bg_color'   => (string) setting('product_card_add_cart_bg_color', '#0b1c21'),
                'product_card_add_cart_text_color' => (string) setting('product_card_add_cart_text_color', '#ffffff'),
                'product_card_add_cart_behavior'   => setting('product_card_add_cart_behavior', 'toast_badge') === 'open_drawer' ? 'open_drawer' : 'toast_badge',
                'product_card_show_order_now'      => setting('product_card_show_order_now', '1') !== '0',
                'product_card_order_now_mode'      => setting('product_card_order_now_mode', 'quick_cod') === 'checkout' ? 'checkout' : 'quick_cod',
                'product_card_show_details'        => setting('product_card_show_details', '1') !== '0',
                'product_card_details_text'        => (string) setting('product_card_details_text', 'Details'),
                'product_card_details_bg_color'    => (string) setting('product_card_details_bg_color', '#f8fafc'),
                'product_card_details_text_color'  => (string) setting('product_card_details_text_color', '#334155'),
            ],
            'codPaymentEnabled' => setting('pay_cod_enabled', '1') === '1',
            'canEdit'           => $user->hasPermission('product_cta.edit'),
            'canViewSettings'   => $user->hasPermission('settings.view'),
        ]);
    }

    public function update(Request $request)
    {
        $hexRule = ['required', 'string', 'max:20', 'regex:' . self::HEX_REGEX];
        $nullableHexRule = ['nullable', 'string', 'max:20', 'regex:' . self::HEX_REGEX];
        $phoneRule = ['nullable', 'string', 'max:30', 'regex:' . self::PHONE_REGEX];

        $data = $request->validate([
            // COD Button
            'product_page_cod_enabled'         => ['nullable', 'boolean'],
            'product_page_cod_text'            => ['required', 'string', 'max:100'],
            'product_page_cod_bg_color'        => $hexRule,
            'product_page_cod_text_color'      => $hexRule,

            // WhatsApp Button
            'product_page_whatsapp_enabled'    => ['nullable', 'boolean'],
            'product_page_whatsapp_text'       => ['required', 'string', 'max:100'],
            'product_page_whatsapp_number'     => $phoneRule,
            'product_page_whatsapp_bg_color'   => $hexRule,
            'product_page_whatsapp_text_color' => $hexRule,

            // Call For Order Button
            'product_page_call_enabled'        => ['nullable', 'boolean'],
            'product_page_call_text'           => ['required', 'string', 'max:100'],
            'product_page_call_number'         => $phoneRule,
            'product_page_call_bg_color'       => $hexRule,
            'product_page_call_text_color'     => $hexRule,

            // Add to Cart & Buy Now Buttons
            'product_page_add_cart_text'       => ['required', 'string', 'max:60'],
            'product_page_add_cart_bg_color'   => $hexRule,
            'product_page_add_cart_text_color' => $hexRule,
            'product_page_buy_text'            => ['required', 'string', 'max:60'],
            'product_page_buy_bg_color'        => $hexRule,
            'product_page_buy_text_color'      => $hexRule,

            // Product Card Settings
            'product_card_bg_color'            => $hexRule,
            'product_card_text_color'          => $hexRule,
            'product_card_btn_bg_color'        => $hexRule,
            'product_card_btn_text_color'      => $hexRule,
            'product_card_buy_text'            => ['required', 'string', 'max:60'],
            'product_card_options_text'        => ['nullable', 'string', 'max:60'],
            'product_cta_action'               => ['required', 'in:checkout,cart'],
            'product_card_show_add_to_cart'    => ['nullable', 'boolean'],
            'product_card_add_cart_text'       => ['nullable', 'string', 'max:60'],
            'product_card_add_cart_bg_color'   => $nullableHexRule,
            'product_card_add_cart_text_color' => $nullableHexRule,
            'product_card_add_cart_behavior'   => ['nullable', 'in:toast_badge,open_drawer'],
            'product_card_show_order_now'      => ['nullable', 'boolean'],
            'product_card_order_now_mode'      => ['nullable', 'in:quick_cod,checkout'],
            'product_card_show_details'        => ['nullable', 'boolean'],
            'product_card_details_text'        => ['nullable', 'string', 'max:60'],
            'product_card_details_bg_color'    => $nullableHexRule,
            'product_card_details_text_color'  => $nullableHexRule,
        ], [
            '*.regex' => 'Enter a valid #RRGGBB hex color or valid phone digits.',
        ]);

        $booleanKeys = [
            'product_page_cod_enabled',
            'product_page_whatsapp_enabled',
            'product_page_call_enabled',
        ];
        $optionalBooleanKeys = [
            'product_card_show_add_to_cart',
            'product_card_show_order_now',
            'product_card_show_details',
        ];
        $nullableKeys = [
            'product_card_add_cart_text',
            'product_card_add_cart_bg_color',
            'product_card_add_cart_text_color',
            'product_card_add_cart_behavior',
            'product_card_order_now_mode',
            'product_card_details_text',
            'product_card_details_bg_color',
            'product_card_details_text_color',
        ];

        DB::transaction(function () use ($data, $booleanKeys, $optionalBooleanKeys, $nullableKeys, $request) {
            foreach ($booleanKeys as $boolKey) {
                Setting::put($boolKey, $request->boolean($boolKey) ? '1' : '0');
            }

            foreach ($optionalBooleanKeys as $optBoolKey) {
                if ($request->exists($optBoolKey)) {
                    Setting::put($optBoolKey, $request->boolean($optBoolKey) ? '1' : '0');
                }
            }

            foreach ($data as $key => $value) {
                if (in_array($key, $booleanKeys, true) || in_array($key, $optionalBooleanKeys, true)) {
                    continue;
                }
                if (in_array($key, $nullableKeys, true) && ($value === null || trim((string) $value) === '')) {
                    continue;
                }
                Setting::put($key, trim((string) $value));
            }

            // Simple and variable product-card buttons share one consistent label.
            Setting::put('product_card_options_text', trim($data['product_card_buy_text']));
        });

        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', 'Storefront buttons & CTA settings saved successfully.');
    }
}
