<?php

namespace App\Http\Controllers;

use Illuminate\Http\Response;

class SecurityTxtController extends Controller
{
    public function __invoke(): Response
    {
        $host = strtolower((string) parse_url(url('/'), PHP_URL_HOST)) ?: 'localhost';
        $fallbackSlug = strtolower((string) preg_replace('/[^a-z0-9]+/i', '', site_name())) ?: 'cartvantage';
        $fallbackDomain = str_contains($host, '.') && ! filter_var($host, FILTER_VALIDATE_IP) ? preg_replace('/^www\./', '', $host) : "{$fallbackSlug}.test";
        // Keep this aligned with the email published on the contact page.
        $contactEmail = trim((string) setting('contact_email', '')) ?: "support@{$fallbackDomain}";
        $expires = now('UTC')->addYear()->format('Y-m-d\TH:i:s\Z');
        $canonical = route('security.txt');
        $body = implode("\n", [
            'Contact: mailto:'.$contactEmail,
            'Expires: '.$expires,
            'Preferred-Languages: en, bn',
            'Canonical: '.$canonical,
            '',
        ]);

        return response($body, 200, [
            'Cache-Control' => 'public, max-age=3600',
            'Content-Type' => 'text/plain; charset=utf-8',
        ]);
    }
}
