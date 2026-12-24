<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Services\ErrorRedirectConfigService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class ErrorRedirectController extends Controller
{
    public function index(Request $request, ErrorRedirectConfigService $service)
    {
        $user = $request->user();

        return Inertia::render('Admin/ErrorRedirects', [
            'config' => $service->getConfig(),
            'defaults' => ErrorRedirectConfigService::defaults(),
            'statusOrder' => ErrorRedirectConfigService::STATUS_ORDER,
            'targetOptions' => $this->targetOptions(),
            'canEdit' => (bool) $user?->hasPermission('error_redirects.edit'),
            'canViewSettings' => (bool) $user?->hasPermission('settings.view'),
            'canViewSystemHealth' => (bool) $user?->hasPermission('system_health.view'),
            'storeContact' => [
                'phone' => (string) setting('contact_phone', ''),
                'email' => (string) setting('contact_email', ''),
                'siteName' => site_name(),
            ],
        ]);
    }

    public function update(Request $request, ErrorRedirectConfigService $service)
    {
        $rulesValidation = [];
        foreach (ErrorRedirectConfigService::STATUS_ORDER as $code) {
            $key = (string) $code;
            $allowedModes = ErrorRedirectConfigService::allowedTargetModesFor($code);
            $rulesValidation["rules.{$key}.enabled"] = ['required', 'boolean'];
            $rulesValidation["rules.{$key}.delay_seconds"] = ['required', 'integer', 'min:0', 'max:30'];
            $rulesValidation["rules.{$key}.target_mode"] = ['required', 'string', Rule::in($allowedModes)];
            $rulesValidation["rules.{$key}.custom_url"] = ['nullable', 'string', 'max:255'];
            $rulesValidation["rules.{$key}.title"] = ['nullable', 'string', 'max:140'];
            $rulesValidation["rules.{$key}.message"] = ['nullable', 'string', 'max:400'];
            $rulesValidation["rules.{$key}.cta_label"] = ['nullable', 'string', 'max:60'];
        }

        $validator = Validator::make($request->all(), array_merge([
            'global.admin_stay_in_portal' => ['required', 'boolean'],
            'global.show_search_on_errors' => ['required', 'boolean'],
            'global.show_suggestions_on_404' => ['required', 'boolean'],
            'global.show_support_cta' => ['required', 'boolean'],
        ], $rulesValidation));

        // Enforce strict safe internal path validation alongside mode rules in one pass.
        $validator->after(function ($validator) use ($request): void {
            $inputRules = (array) $request->input('rules', []);
            foreach (ErrorRedirectConfigService::STATUS_ORDER as $code) {
                $key = (string) $code;
                $rule = (array) ($inputRules[$key] ?? []);
                $mode = (string) ($rule['target_mode'] ?? '');
                $rawCustom = trim((string) ($rule['custom_url'] ?? ''));

                if ($mode === 'custom' && ErrorRedirectConfigService::sanitizeInternalPath($rawCustom) === '') {
                    $validator->errors()->add(
                        "rules.{$key}.custom_url",
                        'Enter a valid internal path starting with "/" (for example /shop or /contact). External URLs and "//" are not allowed.',
                    );
                } elseif ($rawCustom !== '' && ErrorRedirectConfigService::sanitizeInternalPath($rawCustom) === '') {
                    $validator->errors()->add(
                        "rules.{$key}.custom_url",
                        'Custom URL must be an internal path starting with "/" (without "\\" or "//").',
                    );
                }
            }
        });

        $validated = $validator->validate();

        $service->updateConfig($validated);

        return back()->with('status', 'Error pages and smart redirect rules updated.');
    }

    public function reset(ErrorRedirectConfigService $service)
    {
        $service->resetDefaults();

        return back()->with('status', 'Error pages and smart redirect rules restored to defaults.');
    }

    /** @return array<int, array{value: string, label: string, description: string}> */
    private function targetOptions(): array
    {
        return [
            ['value' => 'home', 'label' => 'Home Page (/)', 'description' => 'Redirect storefront visitors to / and staff in /admin/* to Admin Dashboard.'],
            ['value' => 'shop', 'label' => 'Shop Catalog (/shop)', 'description' => 'Redirect shoppers to the full catalog (staff stay in /admin when protected).'],
            ['value' => 'login', 'label' => 'Sign In (/login)', 'description' => 'Redirect to /login on storefront or /admin/login inside Admin.'],
            ['value' => 'reload', 'label' => 'Reload / Retry Current Page', 'description' => 'Re-fetch the current page (best for 419 session expiry, 429 rate limits, and 503 maintenance).'],
            ['value' => 'previous', 'label' => 'Previous Page (Fallback Home)', 'description' => 'Return to the referring internal page or Home if unavailable.'],
            ['value' => 'custom', 'label' => 'Custom Internal Path', 'description' => 'Redirect to a specific safe path like /shop or /contact.'],
        ];
    }
}
