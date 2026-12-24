<?php

namespace App\Support;

/**
 * Strict YouTube & Facebook video URL validation/normalization and server-safe product video upload caps.
 */
class ProductVideo
{
    private const YOUTUBE_HOSTS = [
        'youtube.com',
        'www.youtube.com',
        'm.youtube.com',
        'music.youtube.com',
        'youtube-nocookie.com',
        'www.youtube-nocookie.com',
        'youtu.be',
    ];

    private const FACEBOOK_HOSTS = [
        'facebook.com',
        'www.facebook.com',
        'm.facebook.com',
        'web.facebook.com',
        'fb.com',
        'www.fb.com',
    ];

    /** Validate raw URL shape and extract parsed URI parts when free of unsafe control/credential tokens. */
    private static function parseSafeHttpUrl(?string $url, string $bareHostPattern, array $allowedHosts): ?array
    {
        $raw = trim((string) $url);
        if ($raw === '' || strpbrk($raw, "\r\n\t<>\"'\\") !== false) {
            return null;
        }

        $lower = strtolower($raw);
        if (str_starts_with($lower, 'javascript:') || str_starts_with($lower, 'data:') || str_starts_with($lower, 'vbscript:')) {
            return null;
        }

        if (! preg_match('#^https?://#i', $raw)) {
            if (preg_match($bareHostPattern, $raw)) {
                $raw = 'https://'.$raw;
            } else {
                return null;
            }
        }

        $parts = @parse_url($raw);
        if (! is_array($parts)) {
            return null;
        }

        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower((string) ($parts['host'] ?? ''));
        if (! in_array($scheme, ['http', 'https'], true) || ! in_array($host, $allowedHosts, true)) {
            return null;
        }

        if (isset($parts['user']) || isset($parts['pass'])) {
            return null;
        }

        if (isset($parts['port']) && ! in_array((int) $parts['port'], [80, 443], true)) {
            return null;
        }

        return $parts;
    }

    /** Extract a canonical 11-character YouTube video ID from an approved YouTube URL, or null. */
    public static function extractYoutubeId(?string $url): ?string
    {
        $parts = self::parseSafeHttpUrl(
            $url,
            '#^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)/#i',
            self::YOUTUBE_HOSTS,
        );
        if ($parts === null) {
            return null;
        }

        $host = strtolower((string) ($parts['host'] ?? ''));
        $path = trim((string) ($parts['path'] ?? ''), '/');
        $id = null;

        if ($host === 'youtu.be') {
            $segment = explode('/', $path)[0] ?? '';
            $id = self::validId($segment);
        } else {
            if (! empty($parts['query'])) {
                $query = [];
                parse_str((string) $parts['query'], $query);
                if (! empty($query['v']) && is_string($query['v'])) {
                    $id = self::validId($query['v']);
                }
            }

            if ($id === null && preg_match('~^(?:embed|shorts|live|v)/([A-Za-z0-9_-]{11})(?:[/?#]|$)~', $path, $matches)) {
                $id = self::validId($matches[1] ?? '');
            }
        }

        return $id;
    }

    /**
     * Validate and normalize an approved public Facebook Video / Watch / Reel URL to https://www.facebook.com/...
     */
    public static function normalizeFacebookUrl(?string $url, int $depth = 0): ?string
    {
        $parts = self::parseSafeHttpUrl(
            $url,
            '#^(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.com)/#i',
            self::FACEBOOK_HOSTS,
        );
        if ($parts === null) {
            return null;
        }

        $path = trim((string) ($parts['path'] ?? ''), '/');
        $lowerPath = strtolower($path);
        $query = [];
        if (! empty($parts['query'])) {
            parse_str((string) $parts['query'], $query);
        }

        if ($lowerPath === 'plugins/video.php' && $depth < 1) {
            $inner = is_string($query['href'] ?? null) ? $query['href'] : '';

            return $inner !== '' ? self::normalizeFacebookUrl($inner, $depth + 1) : null;
        }

        if (in_array($lowerPath, ['watch', 'watch/live', 'video.php'], true)) {
            $videoId = is_string($query['v'] ?? null) ? trim($query['v']) : '';

            return preg_match('/^\d{4,25}$/', $videoId) === 1
                ? 'https://www.facebook.com/watch/?v='.$videoId
                : null;
        }

        if (preg_match('#^reel/(\d{4,25})(?:/|$)#i', $path, $matches)) {
            return 'https://www.facebook.com/reel/'.$matches[1];
        }

        if (preg_match('#^([A-Za-z0-9._-]+)/videos(?:/(?:vb\.)?[A-Za-z0-9._%-]+)?/(\d{4,25})(?:/|$)#i', $path, $matches)) {
            return 'https://www.facebook.com/'.$matches[1].'/videos/'.$matches[2].'/';
        }

        if (preg_match('#^videos/(\d{4,25})(?:/|$)#i', $path, $matches)) {
            return 'https://www.facebook.com/videos/'.$matches[1].'/';
        }

        if (preg_match('#^share/(v|r)/([A-Za-z0-9_-]{4,64})(?:/|$)#i', $path, $matches)) {
            return 'https://www.facebook.com/share/'.strtolower($matches[1]).'/'.$matches[2].'/';
        }

        return null;
    }

    /** Determine whether a validated Facebook video URL points to a vertical Reel. */
    public static function isFacebookReel(?string $url): bool
    {
        $normalized = self::normalizeFacebookUrl($url);

        return $normalized !== null && preg_match('#^https://www\.facebook\.com/(?:reel/|share/r/)#', $normalized) === 1;
    }

    /** Build a CSP-compliant www.facebook.com/plugins/video.php iframe URL, or null when invalid. */
    public static function facebookEmbedUrl(?string $url, bool $autoplay = true): ?string
    {
        $normalized = self::normalizeFacebookUrl($url);
        if ($normalized === null) {
            return null;
        }

        return 'https://www.facebook.com/plugins/video.php?'.http_build_query([
            'href' => $normalized,
            'show_text' => 'false',
            'autoplay' => $autoplay ? 'true' : 'false',
        ]);
    }

    /** Normalize an approved YouTube URL to https://www.youtube.com/watch?v={id}, or return null when empty/invalid. */
    public static function normalizeYoutubeUrl(?string $url): ?string
    {
        $id = self::extractYoutubeId($url);

        return $id !== null ? 'https://www.youtube.com/watch?v='.$id : null;
    }

    public static function embedUrl(?string $url): ?string
    {
        $id = self::extractYoutubeId($url);

        return $id !== null ? 'https://www.youtube-nocookie.com/embed/'.$id : null;
    }

    public static function posterUrl(?string $url): ?string
    {
        $id = self::extractYoutubeId($url);

        return $id !== null ? 'https://i.ytimg.com/vi/'.$id.'/hqdefault.jpg' : null;
    }

    /** Effective max uploaded video size in MB, capped by configured cPanel limit and PHP ini ceilings. */
    public static function maxVideoUploadMb(): int
    {
        $configuredMb = max(1, (int) config('storefront.max_product_video_mb', 20));
        $candidates = [$configuredMb];

        foreach (['upload_max_filesize', 'post_max_size'] as $iniKey) {
            $bytes = self::parseIniBytes((string) @ini_get($iniKey));
            if ($bytes > 0) {
                $candidates[] = max(1, (int) floor($bytes / 1048576));
            }
        }

        return max(1, min($candidates));
    }

    public static function maxVideoUploadKilobytes(): int
    {
        return self::maxVideoUploadMb() * 1024;
    }

    public static function maxVideoUploadBytes(): int
    {
        return self::maxVideoUploadMb() * 1024 * 1024;
    }

    private static function validId(string $candidate): ?string
    {
        $clean = trim($candidate);

        return preg_match('/^[A-Za-z0-9_-]{11}$/', $clean) === 1 ? $clean : null;
    }

    private static function parseIniBytes(string $raw): int
    {
        $trimmed = trim($raw);
        if ($trimmed === '' || $trimmed === '0' || $trimmed === '-1') {
            return 0;
        }

        $unit = strtolower(substr($trimmed, -1));
        $value = (int) $trimmed;

        return match ($unit) {
            'g' => $value * 1024 * 1024 * 1024,
            'm' => $value * 1024 * 1024,
            'k' => $value * 1024,
            default => $value,
        };
    }
}
