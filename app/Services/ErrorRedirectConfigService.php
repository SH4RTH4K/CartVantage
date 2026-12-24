<?php

namespace App\Services;

use App\Models\Setting;
use Illuminate\Support\Facades\DB;
use Throwable;

class ErrorRedirectConfigService
{
    public const SETTING_KEY = 'error_redirect_config';

    /** @var list<int> */
    public const STATUS_ORDER = [404, 401, 403, 405, 419, 429, 500, 503];

    /** @var list<string> */
    public const TARGET_MODES = ['home', 'shop', 'login', 'reload', 'previous', 'custom'];

    /**
     * @return array{
     *     global: array{
     *         admin_stay_in_portal: bool,
     *         show_search_on_errors: bool,
     *         show_suggestions_on_404: bool,
     *         show_support_cta: bool
     *     },
     *     rules: array<string, array{
     *         code: int,
     *         label: string,
     *         group: string,
     *         trigger_hint: string,
     *         enabled: bool,
     *         delay_seconds: int,
     *         target_mode: string,
     *         custom_url: string,
     *         title: string,
     *         message: string,
     *         cta_label: string
     *     }>
     * }
     */
    public static function defaults(): array
    {
        return [
            'global' => [
                'admin_stay_in_portal' => true,
                'show_search_on_errors' => true,
                'show_suggestions_on_404' => true,
                'show_support_cta' => true,
            ],
            'rules' => [
                '404' => [
                    'code' => 404,
                    'label' => 'Not Found (Broken Links & Deleted Items)',
                    'group' => '4xx',
                    'trigger_hint' => 'Triggered on deleted products, missing categories, or broken page URLs.',
                    'enabled' => true,
                    'delay_seconds' => 6,
                    'target_mode' => 'home',
                    'custom_url' => '',
                    'title' => 'This page or product is no longer available',
                    'message' => 'The link you opened may have expired, moved, or been removed. Check suggestions below or continue.',
                    'cta_label' => 'Go to Home Now',
                ],
                '401' => [
                    'code' => 401,
                    'label' => 'Unauthorized (Sign In Required)',
                    'group' => '4xx',
                    'trigger_hint' => 'Triggered when an unauthenticated visitor hits a sign-in required resource.',
                    'enabled' => true,
                    'delay_seconds' => 5,
                    'target_mode' => 'login',
                    'custom_url' => '',
                    'title' => 'Sign in required to continue',
                    'message' => 'Please sign in to your account to view this page.',
                    'cta_label' => 'Sign In Now',
                ],
                '403' => [
                    'code' => 403,
                    'label' => 'Forbidden (Access Restricted)',
                    'group' => '4xx',
                    'trigger_hint' => 'Triggered by role/permission boundaries or restricted customer account links.',
                    'enabled' => true,
                    'delay_seconds' => 8,
                    'target_mode' => 'home',
                    'custom_url' => '',
                    'title' => 'Access to this page is restricted',
                    'message' => 'You do not have permission to view this page or complete this action.',
                    'cta_label' => 'Return Safely',
                ],
                '405' => [
                    'code' => 405,
                    'label' => 'Method Not Allowed (Invalid Link Action)',
                    'group' => '4xx',
                    'trigger_hint' => 'Triggered when an action-only endpoint (PUT/POST/DELETE) is opened incorrectly.',
                    'enabled' => true,
                    'delay_seconds' => 6,
                    'target_mode' => 'home',
                    'custom_url' => '',
                    'title' => 'This link cannot be opened directly',
                    'message' => 'The action you tried requires a valid form or button submission. Taking you back shortly.',
                    'cta_label' => 'Go to Home Now',
                ],
                '419' => [
                    'code' => 419,
                    'label' => 'Page Expired (Session / Security Token Timeout)',
                    'group' => '4xx',
                    'trigger_hint' => 'Triggered when a checkout, login, or admin form stays idle past session lifetime.',
                    'enabled' => true,
                    'delay_seconds' => 4,
                    'target_mode' => 'reload',
                    'custom_url' => '',
                    'title' => 'Your session timed out',
                    'message' => 'For your security, stale forms expire after inactivity. Refreshing loads a fresh security token.',
                    'cta_label' => 'Refresh Page Now',
                ],
                '429' => [
                    'code' => 429,
                    'label' => 'Too Many Requests (Rate Limit Protection)',
                    'group' => '4xx',
                    'trigger_hint' => 'Triggered when login, OTP, search, or checkout actions exceed per-minute limits.',
                    'enabled' => true,
                    'delay_seconds' => 8,
                    'target_mode' => 'reload',
                    'custom_url' => '',
                    'title' => 'Too many requests in a short time',
                    'message' => 'Please wait a few seconds before trying again.',
                    'cta_label' => 'Retry Now',
                ],
                '500' => [
                    'code' => 500,
                    'label' => 'Server Error (500 / 502 / 504)',
                    'group' => '5xx',
                    'trigger_hint' => 'Triggered on unexpected server or upstream errors while APP_DEBUG is disabled.',
                    'enabled' => true,
                    'delay_seconds' => 10,
                    'target_mode' => 'home',
                    'custom_url' => '',
                    'title' => 'Something went wrong on our side',
                    'message' => 'We encountered an unexpected server issue. Please return home or try again shortly.',
                    'cta_label' => 'Go to Home Now',
                ],
                '503' => [
                    'code' => 503,
                    'label' => 'Service Unavailable (Maintenance Mode)',
                    'group' => '5xx',
                    'trigger_hint' => 'Triggered during deployments or planned maintenance (auto-retry avoids loops).',
                    'enabled' => true,
                    'delay_seconds' => 15,
                    'target_mode' => 'reload',
                    'custom_url' => '',
                    'title' => 'Storefront is under brief maintenance',
                    'message' => 'We are updating the store and will be right back online. This screen checks automatically.',
                    'cta_label' => 'Check Again Now',
                ],
            ],
        ];
    }

    /** @return list<string> */
    public static function allowedTargetModesFor(int $code): array
    {
        // Maintenance (503) must never redirect back to / or /shop (both return 503 -> browser loop).
        if ($code === 503) {
            return ['reload', 'custom'];
        }

        return self::TARGET_MODES;
    }

    /** @return array<string, mixed> */
    public function getConfig(): array
    {
        $defaults = self::defaults();
        $savedRaw = null;
        $legacyEnabled = null;
        $legacySeconds = null;

        try {
            $savedRaw = Setting::get(self::SETTING_KEY);
            $legacyEnabled = Setting::get('not_found_auto_redirect_enabled');
            $legacySeconds = Setting::get('not_found_redirect_seconds');
        } catch (Throwable) {
            return $defaults;
        }

        $decoded = [];
        if (is_array($savedRaw)) {
            $decoded = $savedRaw;
        } elseif (is_string($savedRaw) && trim($savedRaw) !== '') {
            $parsed = json_decode($savedRaw, true);
            if (is_array($parsed)) {
                $decoded = $parsed;
            }
        }

        $normalized = $this->normalizeConfig($decoded, $defaults);

        // Keep Theme settings' explicit 404 flags synchronized if present.
        if ($legacyEnabled !== null && $legacyEnabled !== '') {
            $normalized['rules']['404']['enabled'] = $legacyEnabled !== '0' && $legacyEnabled !== false && $legacyEnabled !== 0;
        }
        if ($legacySeconds !== null && $legacySeconds !== '') {
            $normalized['rules']['404']['delay_seconds'] = max(0, min(30, (int) $legacySeconds));
        }

        return $normalized;
    }

    /** @return array<string, mixed> */
    public function ruleForStatus(int $status): array
    {
        $code = $this->canonicalStatusCode($status);
        $config = $this->getConfig();

        return $config['rules'][(string) $code] ?? $config['rules']['500'];
    }

    public function canonicalStatusCode(int $status): int
    {
        $key = (string) $status;
        if (array_key_exists($key, self::defaults()['rules'])) {
            return $status;
        }

        if ($status >= 500) {
            return 500;
        }

        if ($status === 419 || $status === 429 || $status === 401 || $status === 403 || $status === 404 || $status === 405) {
            return $status;
        }

        return $status >= 400 && $status < 500 ? 404 : 500;
    }

    /** @return array<string, mixed> */
    public function updateConfig(array $input): array
    {
        $normalized = $this->normalizeConfig($input, self::defaults());
        $rule404 = $normalized['rules']['404'];

        DB::transaction(function () use ($normalized, $rule404): void {
            Setting::putMany([
                self::SETTING_KEY => json_encode($normalized, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                'not_found_auto_redirect_enabled' => $rule404['enabled'] ? '1' : '0',
                'not_found_redirect_seconds' => (string) $rule404['delay_seconds'],
            ]);
        });

        app(StorefrontPageCache::class)->invalidate();

        return $normalized;
    }

    /** Sync only 404 rule fields when saved from the Theme tab. */
    public function syncNotFoundFromTheme(bool $enabled, int $seconds): void
    {
        $config = $this->getConfig();
        $config['rules']['404']['enabled'] = $enabled;
        $config['rules']['404']['delay_seconds'] = max(0, min(30, $seconds));

        Setting::put(
            self::SETTING_KEY,
            json_encode($config, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        );
    }

    /** @return array<string, mixed> */
    public function resetDefaults(): array
    {
        $defaults = self::defaults();

        DB::transaction(function () use ($defaults): void {
            Setting::putMany([
                self::SETTING_KEY => json_encode($defaults, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                'not_found_auto_redirect_enabled' => $defaults['rules']['404']['enabled'] ? '1' : '0',
                'not_found_redirect_seconds' => (string) $defaults['rules']['404']['delay_seconds'],
            ]);
        });

        app(StorefrontPageCache::class)->invalidate();

        return $defaults;
    }

    public static function sanitizeInternalPath(?string $raw): string
    {
        $value = trim((string) $raw);
        if ($value === '' || preg_match('/[\x00-\x1F\x7F\\\\]/', $value) === 1) {
            return '';
        }

        if (! str_starts_with($value, '/') || str_starts_with($value, '//')) {
            return '';
        }

        return mb_substr($value, 0, 255);
    }

    /**
     * @param  array<string, mixed>  $input
     * @param  array<string, mixed>  $defaults
     * @return array<string, mixed>
     */
    private function normalizeConfig(array $input, array $defaults): array
    {
        $rawGlobal = is_array($input['global'] ?? null) ? $input['global'] : [];
        $global = [
            'admin_stay_in_portal' => array_key_exists('admin_stay_in_portal', $rawGlobal)
                ? filter_var($rawGlobal['admin_stay_in_portal'], FILTER_VALIDATE_BOOLEAN)
                : $defaults['global']['admin_stay_in_portal'],
            'show_search_on_errors' => array_key_exists('show_search_on_errors', $rawGlobal)
                ? filter_var($rawGlobal['show_search_on_errors'], FILTER_VALIDATE_BOOLEAN)
                : $defaults['global']['show_search_on_errors'],
            'show_suggestions_on_404' => array_key_exists('show_suggestions_on_404', $rawGlobal)
                ? filter_var($rawGlobal['show_suggestions_on_404'], FILTER_VALIDATE_BOOLEAN)
                : $defaults['global']['show_suggestions_on_404'],
            'show_support_cta' => array_key_exists('show_support_cta', $rawGlobal)
                ? filter_var($rawGlobal['show_support_cta'], FILTER_VALIDATE_BOOLEAN)
                : $defaults['global']['show_support_cta'],
        ];

        $rawRules = is_array($input['rules'] ?? null) ? $input['rules'] : [];
        $rules = [];

        foreach (self::STATUS_ORDER as $code) {
            $key = (string) $code;
            $base = $defaults['rules'][$key];
            $override = is_array($rawRules[$key] ?? null) ? $rawRules[$key] : [];

            $allowedModes = self::allowedTargetModesFor($code);
            $requestedMode = strtolower(trim((string) ($override['target_mode'] ?? $base['target_mode'])));
            $targetMode = in_array($requestedMode, $allowedModes, true) ? $requestedMode : $base['target_mode'];

            $customUrl = self::sanitizeInternalPath((string) ($override['custom_url'] ?? $base['custom_url']));
            if ($targetMode === 'custom' && $customUrl === '') {
                $targetMode = $base['target_mode'];
            }

            $delayRaw = $override['delay_seconds'] ?? $base['delay_seconds'];
            $delaySeconds = is_numeric($delayRaw) ? max(0, min(30, (int) $delayRaw)) : $base['delay_seconds'];

            $title = trim((string) ($override['title'] ?? ''));
            $message = trim((string) ($override['message'] ?? ''));
            $ctaLabel = trim((string) ($override['cta_label'] ?? ''));

            $rules[$key] = [
                'code' => $code,
                'label' => $base['label'],
                'group' => $base['group'],
                'trigger_hint' => $base['trigger_hint'],
                'enabled' => array_key_exists('enabled', $override)
                    ? filter_var($override['enabled'], FILTER_VALIDATE_BOOLEAN)
                    : $base['enabled'],
                'delay_seconds' => $delaySeconds,
                'target_mode' => $targetMode,
                'custom_url' => $customUrl,
                'title' => $title !== '' ? mb_substr($title, 0, 140) : $base['title'],
                'message' => $message !== '' ? mb_substr($message, 0, 400) : $base['message'],
                'cta_label' => $ctaLabel !== '' ? mb_substr($ctaLabel, 0, 60) : $base['cta_label'],
            ];
        }

        return [
            'global' => $global,
            'rules' => $rules,
        ];
    }
}
