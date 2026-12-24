<?php

namespace App\Support;

/**
 * Strict YouTube URL validation/normalization and server-safe product video upload caps.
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

    /** Extract a canonical 11-character YouTube video ID from an approved YouTube URL, or null. */
    public static function extractYoutubeId(?string $url): ?string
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
            if (preg_match('#^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)/#i', $raw)) {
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
        if (! in_array($scheme, ['http', 'https'], true) || ! in_array($host, self::YOUTUBE_HOSTS, true)) {
            return null;
        }

        if (isset($parts['user']) || isset($parts['pass'])) {
            return null;
        }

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
