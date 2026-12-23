<?php

namespace App\Services;

use App\Models\Setting;

/**
 * Audits and synchronizes application/store brand references across Settings
 * so default browser titles, search placeholders, promos, emails, and headers
 * never disagree (e.g., CartVantage vs legacy SHARTHAK / TAQI LIFE / Shopzy).
 */
class BrandConsistencyService
{
    /** Legacy brand strings that should be flagged/normalized when no longer active. */
    private const LEGACY_BRANDS = ['SHARTHAK', 'TAQI LIFE', 'Shopzy'];

    /** Setting keys that frequently embed the store or application name. */
    public const BRAND_FIELDS = [
        'default_meta_title' => 'Default browser/SEO title',
        'default_meta_description' => 'Default SEO meta description',
        'default_meta_keywords' => 'Default SEO keywords',
        'search_placeholder' => 'Storefront search placeholder',
        'header_promo_text' => 'Topbar announcement promo',
        'footer_copyright_text' => 'Custom copyright text',
        'seo_h1_heading' => 'SEO fallback H1 heading',
        'mail_from_name' => 'Outbound email sender name',
    ];

    public function appName(): string
    {
        $name = trim((string) config('app.name', 'CartVantage'));

        return $name !== '' ? $name : 'CartVantage';
    }

    /** @return array{app_name: string, site_name: string, site_matches_app: bool, conflicts: list<array{key: string, label: string, value: string, detected_brands: list<string>}>, legacy_contacts: list<array{key: string, value: string}>, is_aligned: bool} */
    public function audit(): array
    {
        $appName = $this->appName();
        $siteName = site_name();

        $conflicts = [];
        foreach (self::BRAND_FIELDS as $key => $label) {
            $value = trim((string) setting($key, ''));
            if ($value === '') {
                continue;
            }
            $detected = $this->detectCompetingBrands($value, $siteName);
            if ($detected !== []) {
                $conflicts[] = [
                    'key' => $key,
                    'label' => $label,
                    'value' => $value,
                    'detected_brands' => $detected,
                ];
            }
        }

        $legacyContacts = [];
        foreach (['contact_email', 'mail_from_address', 'messenger_page'] as $contactKey) {
            $val = trim((string) setting($contactKey, ''));
            if ($val !== '' && preg_match('/sharthak|taqilife|shopzy/i', $val) === 1 && ! str_contains(mb_strtolower($siteName), 'taqi')) {
                $legacyContacts[] = ['key' => $contactKey, 'value' => $val];
            }
        }

        $siteMatchesApp = strcasecmp($siteName, $appName) === 0;

        return [
            'app_name' => $appName,
            'site_name' => $siteName,
            'site_matches_app' => $siteMatchesApp,
            'conflicts' => $conflicts,
            'legacy_contacts' => $legacyContacts,
            'is_aligned' => $siteMatchesApp && $conflicts === [] && $legacyContacts === [],
        ];
    }

    /**
     * Align brand references in Settings to $targetBrand.
     *
     * @return array{target: string, updated: list<string>, audit: array}
     */
    public function sync(string $targetBrand, bool $updateSiteName = false, ?string $previousSiteName = null): array
    {
        $target = trim($targetBrand) ?: $this->appName();
        $currentSiteName = site_name();
        $updates = [];

        if ($updateSiteName && $currentSiteName !== $target) {
            $updates['site_name'] = $target;
        }

        $sources = array_values(array_filter(array_unique(array_merge(
            self::LEGACY_BRANDS,
            [$this->appName(), 'TAQI', $previousSiteName ?: '', $updateSiteName ? $currentSiteName : '']
        )), static fn (string $candidate): bool => trim($candidate) !== '' && strcasecmp(trim($candidate), $target) !== 0));

        // Longest names first so "TAQI LIFE" matches before standalone "TAQI".
        usort($sources, static fn (string $a, string $b): int => mb_strlen($b) <=> mb_strlen($a));

        foreach (array_keys(self::BRAND_FIELDS) as $key) {
            $value = (string) setting($key, '');
            if (trim($value) === '') {
                continue;
            }

            $next = $this->replaceBrandTokens($value, $sources, $target);
            if ($key === 'mail_from_name' && $this->matchesAnySource($value, $sources)) {
                $next = $target;
            }

            if ($next !== $value) {
                $updates[$key] = $next;
            }
        }

        $defaultSlug = strtolower((string) preg_replace('/[^a-z0-9]+/i', '', $target)) ?: 'cartvantage';
        if (strcasecmp($target, $this->appName()) === 0) {
            $contactEmail = trim((string) setting('contact_email', ''));
            if (preg_match('/^support@(sharthak|taqilife|shopzy)\.(com|test)$/i', $contactEmail) === 1) {
                $updates['contact_email'] = "support@{$defaultSlug}.test";
            }
            $fromEmail = trim((string) setting('mail_from_address', ''));
            if (preg_match('/^no-?reply@(sharthak|taqilife|shopzy)\.(com|test)$/i', $fromEmail) === 1) {
                $updates['mail_from_address'] = "no-reply@{$defaultSlug}.test";
            }
            $messenger = trim((string) setting('messenger_page', ''));
            if (preg_match('/^(sharthak|shopzy)\.page$/i', $messenger) === 1) {
                $updates['messenger_page'] = "{$defaultSlug}.page";
            }
        }

        if ($updates !== []) {
            Setting::putMany($updates);
        }

        return [
            'target' => $target,
            'updated' => array_keys($updates),
            'audit' => $this->audit(),
        ];
    }

    /** @return list<string> */
    private function detectCompetingBrands(string $text, string $activeBrand): array
    {
        $candidates = array_merge(self::LEGACY_BRANDS, [$this->appName()]);
        $found = [];

        foreach ($candidates as $candidate) {
            if (strcasecmp($candidate, $activeBrand) === 0) {
                continue;
            }
            if ($this->containsBrandToken($text, $candidate)) {
                $found[] = $candidate;
            }
        }

        return array_values(array_unique($found));
    }

    private function containsBrandToken(string $text, string $brand): bool
    {
        $escaped = preg_quote(trim($brand), '/');
        $escaped = str_replace('\ ', '\s+', $escaped);

        return preg_match('/(?<!\p{L})' . $escaped . '(?!\p{L})/iu', $text) === 1;
    }

    /** @param list<string> $sources */
    private function matchesAnySource(string $value, array $sources): bool
    {
        $trimmed = trim($value);
        foreach ($sources as $source) {
            if (strcasecmp($trimmed, trim($source)) === 0) {
                return true;
            }
        }

        return false;
    }

    /** @param list<string> $sources */
    private function replaceBrandTokens(string $text, array $sources, string $target): string
    {
        if ($sources === []) {
            return $text;
        }

        // Match target and all source aliases in a single pass so replacements never re-match sub-tokens (e.g. "TAQI" inside "TAQI LIFE").
        $patterns = [];
        $escapedTarget = str_replace('\ ', '\s+', preg_quote(trim($target), '/'));
        if ($escapedTarget !== '') {
            $patterns[] = '(?<!\p{L})' . $escapedTarget . '(?!\p{L})';
        }

        foreach ($sources as $source) {
            $escaped = str_replace('\ ', '\s+', preg_quote(trim($source), '/'));
            if ($escaped !== '') {
                $patterns[] = '(?<!\p{L})' . $escaped . '(?!\p{L})';
            }
        }

        $regex = '/(?:' . implode('|', $patterns) . ')/iu';

        return (string) preg_replace_callback(
            $regex,
            static function (array $m) use ($target): string {
                $normalizedMatch = preg_replace('/\s+/', ' ', trim($m[0])) ?? trim($m[0]);
                if (strcasecmp($normalizedMatch, trim($target)) === 0) {
                    return $m[0];
                }

                return ($m[0] === mb_strtolower($m[0]) && mb_strlen($m[0]) > 2)
                    ? mb_strtolower($target)
                    : $target;
            },
            $text
        );
    }
}
