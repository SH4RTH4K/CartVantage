<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Setting;
use App\Support\PublicUploader;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class AdminPopupController extends Controller
{
    public function index(Request $request): Response
    {
        $image = (string) setting('popup_image', '');
        $imageUrl = '';
        if ($image !== '') {
            $imageUrl = str_starts_with($image, 'http') ? $image : asset($image);
        }

        return Inertia::render('Admin/Marketing/PopupNotification', [
            'settings' => [
                'popup_enabled'       => setting('popup_enabled', '0') === '1',
                'popup_title'         => (string) setting('popup_title', ''),
                'popup_text'          => (string) setting('popup_text', ''),
                'popup_image'         => $imageUrl,
                'popup_image_raw'     => $image,
                'popup_link'          => (string) setting('popup_link', ''),
                'popup_btn_label'     => (string) setting('popup_btn_label', 'Shop Now'),
                'popup_delay_seconds' => (int) setting('popup_delay_seconds', '3'),
                'popup_frequency'     => (string) setting('popup_frequency', 'once_per_session'),
                'popup_version'       => max(1, (int) setting('popup_version', '1')),
            ],
            'canEdit' => $request->user()->hasPermission('popup.edit'),
        ]);
    }

    public function update(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'popup_enabled'          => ['nullable', 'boolean'],
            'popup_title'            => ['nullable', 'string', 'max:255'],
            'popup_text'             => ['nullable', 'string', 'max:5000'],
            'popup_link'             => ['nullable', 'string', 'max:500', 'regex:#^(?:https?://[^\s]+|/[^\s]*)$#i'],
            'popup_btn_label'        => ['nullable', 'string', 'max:100'],
            'popup_delay_seconds'    => ['required', 'integer', 'min:0', 'max:3600'],
            'popup_frequency'        => ['required', 'string', Rule::in(['always', 'once_per_session', 'every_24h'])],
            'popup_image_file'       => ['nullable', 'file', 'mimes:jpg,jpeg,png,webp,gif,avif', 'max:4096'],
            'popup_image_file_b64'   => ['nullable', 'string'],
            'popup_image_file_name'  => ['nullable', 'string', 'max:255'],
            'remove_image'           => ['nullable', 'boolean'],
            'reset_views'            => ['nullable', 'boolean'],
        ], [
            'popup_link.regex' => 'Enter a valid storefront path starting with / or an http(s):// URL.',
        ]);

        $enabled = $request->boolean('popup_enabled');
        $title = trim((string) ($validated['popup_title'] ?? ''));
        $text = trim((string) ($validated['popup_text'] ?? ''));
        $link = trim((string) ($validated['popup_link'] ?? ''));
        $btnLabel = trim((string) ($validated['popup_btn_label'] ?? ''));
        $removeImage = $request->boolean('remove_image');
        $oldImage = (string) setting('popup_image', '');
        $uploadedPath = PublicUploader::storeFromRequest($request, 'popup_image_file', 'popups', 'webp');
        $resultingImage = $uploadedPath ?: ($removeImage ? '' : $oldImage);

        if ($enabled && $title === '' && $text === '' && $resultingImage === '' && $btnLabel === '') {
            if ($uploadedPath) {
                $this->deleteStored($uploadedPath);
            }
            throw ValidationException::withMessages([
                'popup_enabled' => 'Add a title, message, image, or button label before enabling the popup.',
            ]);
        }

        $nextVersion = max(1, (int) setting('popup_version', '1'));
        if ($request->boolean('reset_views')) {
            $nextVersion++;
        }

        DB::transaction(function () use ($enabled, $title, $text, $link, $btnLabel, $validated, $uploadedPath, $removeImage, $nextVersion) {
            Setting::put('popup_enabled', $enabled ? '1' : '0');
            Setting::put('popup_title', $title);
            Setting::put('popup_text', $text);
            Setting::put('popup_link', $link);
            Setting::put('popup_btn_label', $btnLabel);
            Setting::put('popup_delay_seconds', (string) ($validated['popup_delay_seconds'] ?? '3'));
            Setting::put('popup_frequency', (string) ($validated['popup_frequency'] ?? 'once_per_session'));
            Setting::put('popup_version', (string) $nextVersion);

            if ($uploadedPath) {
                Setting::put('popup_image', $uploadedPath);
            } elseif ($removeImage) {
                Setting::put('popup_image', '');
            }
        });

        if (($uploadedPath || $removeImage) && $oldImage !== '' && $oldImage !== $uploadedPath) {
            $this->deleteStored($oldImage);
        }

        return back()->with('status', $request->boolean('reset_views')
            ? 'Popup Notification settings updated and visitor view history reset.'
            : 'Popup Notification settings updated successfully!');
    }

    private function deleteStored(?string $path): void
    {
        if (! $path || str_starts_with($path, 'http://') || str_starts_with($path, 'https://')) {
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
