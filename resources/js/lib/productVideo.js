const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);

const FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'web.facebook.com',
  'fb.com',
  'www.fb.com',
]);

function hasUnsafeInput(raw) {
  if (!raw || /[\r\n\t<>"'\\]/.test(raw)) return true;
  return /^(javascript|data|vbscript):/i.test(raw);
}

/**
 * Extract an 11-character YouTube video ID from an approved YouTube URL, or null.
 */
export function extractYoutubeId(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (hasUnsafeInput(raw)) return null;

  const candidate = /^https?:\/\//i.test(raw)
    ? raw
    : /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\//i.test(raw)
      ? `https://${raw}`
      : '';
  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (!YOUTUBE_HOSTS.has(host)) return null;

    let id = '';
    const trimmedPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    if (host === 'youtu.be') {
      id = trimmedPath.split('/')[0] || '';
    } else {
      id = parsed.searchParams.get('v') || '';
      if (!id) {
        const match = trimmedPath.match(/^(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
        if (match) id = match[1];
      }
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/**
 * Validate and canonicalize a public Facebook Video / Watch / Reel URL to www.facebook.com,
 * returning { canonicalUrl, embedUrl, isReel } or null.
 */
export function parseFacebookVideo(rawUrl, autoplay = true, depth = 0) {
  const raw = String(rawUrl || '').trim();
  if (hasUnsafeInput(raw)) return null;

  const candidate = /^https?:\/\//i.test(raw)
    ? raw
    : /^(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.com)\//i.test(raw)
      ? `https://${raw}`
      : '';
  if (!candidate) return null;

  try {
    const parsed = new URL(candidate);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '80' && parsed.port !== '443') return null;

    const host = parsed.hostname.toLowerCase();
    if (!FACEBOOK_HOSTS.has(host)) return null;

    const path = parsed.pathname.replace(/^\/+|\/+$/g, '');
    const lowerPath = path.toLowerCase();

    if (lowerPath === 'plugins/video.php' && depth < 1) {
      const innerHref = parsed.searchParams.get('href');
      return innerHref ? parseFacebookVideo(innerHref, autoplay, depth + 1) : null;
    }

    let canonicalUrl = '';
    let isReel = false;

    if (lowerPath === 'watch' || lowerPath === 'watch/live' || lowerPath === 'video.php') {
      const videoId = String(parsed.searchParams.get('v') || '').trim();
      if (/^\d{4,25}$/.test(videoId)) {
        canonicalUrl = `https://www.facebook.com/watch/?v=${videoId}`;
      }
    } else {
      const reelMatch = path.match(/^reel\/(\d{4,25})(?:\/|$)/i);
      if (reelMatch) {
        canonicalUrl = `https://www.facebook.com/reel/${reelMatch[1]}`;
        isReel = true;
      } else {
        const pageVideoMatch = path.match(/^([A-Za-z0-9._-]+)\/videos(?:\/(?:vb\.)?[A-Za-z0-9._%-]+)?\/(\d{4,25})(?:\/|$)/i);
        if (pageVideoMatch) {
          canonicalUrl = `https://www.facebook.com/${pageVideoMatch[1]}/videos/${pageVideoMatch[2]}/`;
        } else {
          const directVideoMatch = path.match(/^videos\/(\d{4,25})(?:\/|$)/i);
          if (directVideoMatch) {
            canonicalUrl = `https://www.facebook.com/videos/${directVideoMatch[1]}/`;
          } else {
            const shareMatch = path.match(/^share\/(v|r)\/([A-Za-z0-9_-]{4,64})(?:\/|$)/i);
            if (shareMatch) {
              const kind = shareMatch[1].toLowerCase();
              canonicalUrl = `https://www.facebook.com/share/${kind}/${shareMatch[2]}/`;
              isReel = kind === 'r';
            }
          }
        }
      }
    }

    if (!canonicalUrl) return null;

    const params = new URLSearchParams({
      href: canonicalUrl,
      show_text: 'false',
      autoplay: autoplay ? 'true' : 'false',
    });

    return {
      canonicalUrl,
      embedUrl: `https://www.facebook.com/plugins/video.php?${params.toString()}`,
      isReel,
    };
  } catch {
    return null;
  }
}
