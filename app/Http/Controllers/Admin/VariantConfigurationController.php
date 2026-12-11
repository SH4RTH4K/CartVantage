<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Services\VariantConfigurationService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class VariantConfigurationController extends Controller
{
    public function index(Request $request, VariantConfigurationService $variants): Response
    {
        $user = $request->user();

        return Inertia::render('Admin/VariantConfiguration', [
            'presets' => $variants->presets(),
            'defaults' => $variants->defaultPresets(),
            'usage' => $variants->usageSummary(),
            'canEdit' => $user->hasPermission('variant_configuration.edit'),
            'canViewProducts' => $user->hasPermission('products.view'),
            'canAddProducts' => $user->hasPermission('products.add'),
            'canViewSkuConfig' => $user->hasPermission('sku_configuration.view'),
            'canViewVariationMapping' => config('dropshipping.enabled', false) && $user->hasPermission('variation_mapping.view'),
            'canViewSettings' => $user->hasPermission('settings.view'),
        ]);
    }

    public function update(Request $request, VariantConfigurationService $variants): RedirectResponse
    {
        if ($request->boolean('reset_defaults')) {
            $variants->resetDefaults();

            return back()->with('status', 'Color & Size Variant presets restored to defaults.');
        }

        $validated = $request->validate([
            'colors' => ['present', 'array', 'max:120'],
            'colors.*.name' => ['required', 'string', 'max:60'],
            'colors.*.hex' => ['required', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'sizes' => ['present', 'array', 'max:120'],
            'sizes.*' => ['required', 'string', 'max:60'],
            'custom_templates' => ['nullable', 'array', 'max:30'],
            'custom_templates.*.name' => ['required', 'string', 'max:60'],
            'custom_templates.*.options' => ['nullable', 'array', 'max:60'],
            'custom_templates.*.options.*' => ['required', 'string', 'max:60'],
        ], [
            'colors.*.name.required' => 'Every color preset needs a label (e.g. Black or Royal Blue).',
            'colors.*.hex.regex' => 'Color hex codes must use #RRGGBB format (e.g. #1e3a8a).',
            'sizes.*.required' => 'Size labels cannot be empty.',
            'custom_templates.*.name.required' => 'Every custom variant template needs a group name.',
        ]);

        $variants->save($validated);

        return back()->with('status', 'Color Variants, Size Variants & Custom Templates updated.');
    }
}
