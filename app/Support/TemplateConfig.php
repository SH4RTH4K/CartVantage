<?php

namespace App\Support;

use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Single source of truth for storefront template selection, preview overrides,
 * typography defaults/normalization, and footer configuration safety.
 */
class TemplateConfig
{
    public const TEMPLATES = ['template-1', 'template-2'];

    public const FONTS = [
        'CozaPoppins, Arial, sans-serif',
        'CozaPlayfair, Georgia, serif',
        'InterTight, ui-sans-serif, system-ui, sans-serif',
        'Mulish, ui-sans-serif, system-ui, sans-serif',
        'Outfit, Mulish, ui-sans-serif, system-ui, sans-serif',
        'Arial, sans-serif',
        'Georgia, serif',
        'system-ui, sans-serif',
    ];

    public const FONT_SIZES = [
        '12px', '13px', '14px', '15px', '16px', '18px', '20px', '22px', '24px',
        '28px', '30px', '32px', '36px', '40px', '48px',
    ];

    public const FONT_WEIGHTS = ['300', '400', '500', '600', '700', '800', '900'];

    public const FONT_STYLES = ['normal', 'italic'];

    public const FONT_TRANSFORMS = ['none', 'uppercase', 'lowercase', 'capitalize'];

    public const TYPOGRAPHY_DEFAULTS = [
        'template-1' => [
            'body'    => ['font' => 'CozaPoppins, Arial, sans-serif', 'color' => '#666666', 'size' => '14px', 'weight' => '400', 'style' => 'normal', 'transform' => 'none'],
            'header'  => ['font' => 'CozaPoppins, Arial, sans-serif', 'color' => '#333333', 'size' => '14px', 'weight' => '700', 'style' => 'normal', 'transform' => 'none'],
            'hero'    => ['font' => 'CozaPoppins, Arial, sans-serif', 'color' => '#333333', 'size' => '16px', 'weight' => '400', 'style' => 'normal', 'transform' => 'none'],
            'section' => ['font' => 'CozaPoppins, Arial, sans-serif', 'color' => '#222222', 'size' => '30px', 'weight' => '700', 'style' => 'normal', 'transform' => 'none'],
            'product' => ['font' => 'CozaPoppins, Arial, sans-serif', 'color' => '#333333', 'size' => '14px', 'weight' => '400', 'style' => 'normal', 'transform' => 'none'],
            'button'  => ['font' => 'CozaPoppins, Arial, sans-serif', 'color' => '#ffffff', 'size' => '14px', 'weight' => '700', 'style' => 'normal', 'transform' => 'uppercase'],
            'footer'  => ['font' => 'CozaPoppins, Arial, sans-serif', 'color' => '#b2b2b2', 'size' => '13px', 'weight' => '400', 'style' => 'normal', 'transform' => 'none'],
        ],
        'template-2' => [
            'body'    => ['font' => 'Mulish, ui-sans-serif, system-ui, sans-serif', 'color' => '#334155', 'size' => '14px', 'weight' => '400', 'style' => 'normal', 'transform' => 'none'],
            'header'  => ['font' => 'Outfit, Mulish, ui-sans-serif, system-ui, sans-serif', 'color' => '#0f172a', 'size' => '14px', 'weight' => '700', 'style' => 'normal', 'transform' => 'none'],
            'hero'    => ['font' => 'Outfit, Mulish, ui-sans-serif, system-ui, sans-serif', 'color' => '#ffffff', 'size' => '36px', 'weight' => '800', 'style' => 'normal', 'transform' => 'none'],
            'section' => ['font' => 'Outfit, Mulish, ui-sans-serif, system-ui, sans-serif', 'color' => '#0f172a', 'size' => '24px', 'weight' => '800', 'style' => 'normal', 'transform' => 'none'],
            'product' => ['font' => 'Mulish, ui-sans-serif, system-ui, sans-serif', 'color' => '#0f172a', 'size' => '14px', 'weight' => '600', 'style' => 'normal', 'transform' => 'none'],
            'button'  => ['font' => 'Outfit, Mulish, ui-sans-serif, system-ui, sans-serif', 'color' => '#ffffff', 'size' => '13px', 'weight' => '700', 'style' => 'normal', 'transform' => 'none'],
            'footer'  => ['font' => 'Mulish, ui-sans-serif, system-ui, sans-serif', 'color' => '#475569', 'size' => '13px', 'weight' => '400', 'style' => 'normal', 'transform' => 'none'],
        ],
    ];

    public static function normalizeTemplate(?string $value): string
    {
        return in_array($value, self::TEMPLATES, true) ? $value : 'template-2';
    }

    /**
     * Resolve the active storefront template, honoring ?preview_template= only
     * for authenticated admin/staff users.
     */
    public static function resolveActiveTemplate(?Request $request = null): string
    {
        $request ??= request();

        if ($request) {
            $preview = $request->query('preview_template');
            if (in_array($preview, self::TEMPLATES, true) && $request->user()?->isAdmin()) {
                return $preview;
            }
        }

        return self::normalizeTemplate((string) setting('storefront_template', 'template-2'));
    }

    public static function isPreviewingTemplate(?Request $request = null): bool
    {
        $request ??= request();
        if (! $request) {
            return false;
        }

        $preview = $request->query('preview_template');

        return in_array($preview, self::TEMPLATES, true) && (bool) $request->user()?->isAdmin();
    }

    public static function normalizeTypography(mixed $value, string $template): string
    {
        $template = self::normalizeTemplate($template);
        $decoded = is_array($value) ? $value : json_decode((string) $value, true);

        if (! is_array($decoded)) {
            throw ValidationException::withMessages([
                'theme_typography_' . str_replace('-', '_', $template) => 'Typography settings must be valid JSON.',
            ]);
        }

        $normalized = [];

        foreach (self::TYPOGRAPHY_DEFAULTS[$template] as $area => $defaults) {
            $input = is_array($decoded[$area] ?? null) ? $decoded[$area] : [];
            $color = (string) ($input['color'] ?? $defaults['color']);
            if (! preg_match('/^#[0-9A-Fa-f]{6}$/', $color)) {
                $color = $defaults['color'];
            }

            $normalized[$area] = [
                'font'      => in_array($input['font'] ?? null, self::FONTS, true) ? $input['font'] : $defaults['font'],
                'color'     => $color,
                'size'      => in_array($input['size'] ?? null, self::FONT_SIZES, true) ? $input['size'] : $defaults['size'],
                'weight'    => in_array((string) ($input['weight'] ?? ''), self::FONT_WEIGHTS, true) ? (string) $input['weight'] : $defaults['weight'],
                'style'     => in_array($input['style'] ?? null, self::FONT_STYLES, true) ? $input['style'] : $defaults['style'],
                'transform' => in_array($input['transform'] ?? null, self::FONT_TRANSFORMS, true) ? $input['transform'] : $defaults['transform'],
            ];
        }

        return (string) json_encode($normalized, JSON_UNESCAPED_SLASHES);
    }

    /** @return array<string, array<string, string>> */
    public static function typographySettings(string $template): array
    {
        $template = self::normalizeTemplate($template);
        $raw = setting('theme_typography_' . str_replace('-', '_', $template), '');
        $saved = json_decode((string) $raw, true);

        return array_replace_recursive(
            self::TYPOGRAPHY_DEFAULTS[$template],
            is_array($saved) ? $saved : []
        );
    }

    public static function isSafeFooterUrl(?string $url): bool
    {
        $trimmed = trim((string) $url);
        if ($trimmed === '') {
            return true;
        }

        if (preg_match('/[\x00-\x1f\x7f]/', $trimmed)) {
            return false;
        }

        // Relative store path (disallow protocol-relative //evil.example)
        if (str_starts_with($trimmed, '/')) {
            return ! str_starts_with($trimmed, '//');
        }

        return (bool) preg_match('#^(https?://|mailto:|tel:)#i', $trimmed);
    }

    public static function sanitizeFooterConfig(mixed $value): string
    {
        if ($value === null || (! is_array($value) && trim((string) $value) === '')) {
            return '';
        }

        $decoded = is_array($value) ? $value : json_decode((string) $value, true);
        if (! is_array($decoded)) {
            throw ValidationException::withMessages([
                'template_2_footer_config' => 'Template 2 footer configuration must be valid JSON.',
            ]);
        }

        foreach (['shop', 'quick'] as $column) {
            if (! isset($decoded[$column]) || ! is_array($decoded[$column])) {
                continue;
            }
            if (isset($decoded[$column]['title'])) {
                $decoded[$column]['title'] = strip_tags(trim((string) $decoded[$column]['title']));
            }
            if (isset($decoded[$column]['links']) && is_array($decoded[$column]['links'])) {
                foreach ($decoded[$column]['links'] as $index => $link) {
                    if (! is_array($link)) {
                        continue;
                    }
                    $url = trim((string) ($link['url'] ?? ''));
                    if (! self::isSafeFooterUrl($url)) {
                        throw ValidationException::withMessages([
                            'template_2_footer_config' => 'Footer links must use relative paths (/shop) or http(s), mailto:, or tel: URLs.',
                        ]);
                    }
                    $decoded[$column]['links'][$index] = [
                        'label' => strip_tags(trim((string) ($link['label'] ?? ''))),
                        'url'   => $url,
                    ];
                }
            }
        }

        foreach (['services', 'stats'] as $listKey) {
            if (! isset($decoded[$listKey]) || ! is_array($decoded[$listKey])) {
                continue;
            }
            foreach ($decoded[$listKey] as $index => $item) {
                if (! is_array($item)) {
                    continue;
                }
                $decoded[$listKey][$index] = [
                    'title' => strip_tags(trim((string) ($item['title'] ?? ''))),
                    'text'  => strip_tags(trim((string) ($item['text'] ?? ''))),
                ];
            }
        }

        if (isset($decoded['payment_labels']) && is_array($decoded['payment_labels'])) {
            foreach ($decoded['payment_labels'] as $labelKey => $labelVal) {
                $decoded['payment_labels'][$labelKey] = strip_tags(trim((string) $labelVal));
            }
        }

        foreach (['show_categories', 'include_offer_zone'] as $boolKey) {
            if (array_key_exists($boolKey, $decoded)) {
                $decoded[$boolKey] = filter_var($decoded[$boolKey], FILTER_VALIDATE_BOOLEAN);
            }
        }

        foreach (['categories_title', 'contact_title', 'contact_empty_text', 'stats_title', 'newsletter_title', 'newsletter_text', 'newsletter_placeholder', 'newsletter_button'] as $textKey) {
            if (array_key_exists($textKey, $decoded)) {
                $decoded[$textKey] = strip_tags(trim((string) $decoded[$textKey]));
            }
        }

        return (string) json_encode($decoded, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    /** @return list<array{surface: string, level: string, notes: string}> */
    public static function coverageMatrix(): array
    {
        return [
            ['surface' => 'Header, Navbar & Footer (`StorefrontLayout`)', 'level' => 'Full', 'notes' => 'Dedicated layout, navigation mode, newsletter/footer builder, dynamic search placeholder & typography CSS variables per template.'],
            ['surface' => 'Homepage (`Home`)', 'level' => 'Full', 'notes' => 'Dedicated hero + side promo, Features trust bar, middle banners, category carousel, Flash Sale & configurable Category Product Sections.'],
            ['surface' => 'Shop Catalog (`Shop`)', 'level' => 'Full', 'notes' => 'Template-specific grid columns, pagination (`products_per_page` & `?per_page=`), filter chips, mobile filter drawer, free shipping & availability filters.'],
            ['surface' => 'Product Detail (`Product`), Cart, Contact, About, Custom Pages', 'level' => 'Full', 'notes' => 'Dedicated Template 1 & Template 2 layouts, typography tokens & CTA parity.'],
            ['surface' => 'Blog, Track Order & Wishlist', 'level' => 'Full', 'notes' => 'Styled via active theme tokens with responsive mobile grids, inline confirmations & SPA navigation.'],
            ['surface' => 'Checkout, Order Confirmation, Account & Auth', 'level' => 'Shared', 'notes' => 'Unified conversion-focused checkout and customer account tabs free of duplicate headers or overlapping mobile bars.'],
        ];
    }
}
