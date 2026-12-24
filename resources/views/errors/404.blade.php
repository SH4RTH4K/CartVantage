@php
    $brandName = $siteName ?? 'CartVantage';
    try {
        $brandName = $siteName ?? (site_name() ?: 'CartVantage');
    } catch (\Throwable) {
        $brandName = 'CartVantage';
    }
    $resolvedHeadline = $headline ?? 'Oops! That link could not be found';
    $resolvedMessage = $message ?? 'The link you followed may be broken or the product may have been removed.';
    $resolvedPath = $requestedPath ?? ('/' . ltrim(request()->path(), '/'));
    $resolvedQuery = $suggestedQuery ?? '';
    $resolvedHome = $homeUrl ?? '/';
    $resolvedShop = $shopUrl ?? '/shop';
    $resolvedAutoRedirect = (bool) ($autoRedirectEnabled ?? (setting('not_found_auto_redirect_enabled', '1') !== '0'));
    $resolvedSeconds = max(0, min(30, (int) ($redirectSeconds ?? setting('not_found_redirect_seconds', '6'))));
    $categoriesList = is_array($suggestedCategories ?? null) ? $suggestedCategories : [];
@endphp
<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', app()->getLocale()) }}">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>404 • {{ $resolvedHeadline }} | {{ $brandName }}</title>
    <style nonce="{{ csp_nonce() }}">
        :root { color-scheme: light; }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            background: #f8fafc;
            color: #0f172a;
            min-height: 100vh;
            display: flex;
            flex-direction: column;
        }
        .header {
            background: #ffffff;
            border-bottom: 1px solid #e2e8f0;
            padding: 16px 20px;
        }
        .container {
            width: 100%;
            max-width: 920px;
            margin: 0 auto;
        }
        .brand {
            font-weight: 800;
            font-size: 18px;
            color: #0f172a;
            text-decoration: none;
        }
        .main {
            flex: 1;
            padding: 28px 16px 48px;
        }
        .card {
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 20px;
            padding: 24px;
            box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
        }
        @media (min-width: 640px) {
            .card { padding: 36px; }
        }
        .badge {
            display: inline-block;
            background: rgba(241, 90, 36, 0.1);
            color: #c2410c;
            border: 1px solid rgba(241, 90, 36, 0.25);
            border-radius: 9999px;
            padding: 5px 12px;
            font-size: 12px;
            font-weight: 700;
        }
        .path-chip {
            display: inline-block;
            background: #f1f5f9;
            color: #475569;
            border-radius: 9999px;
            padding: 5px 11px;
            font-size: 12px;
            word-break: break-all;
            margin-left: 6px;
        }
        h1 {
            margin: 14px 0 10px;
            font-size: clamp(24px, 4vw, 34px);
            line-height: 1.2;
        }
        .lead {
            margin: 0 0 20px;
            color: #475569;
            font-size: 15px;
            line-height: 1.6;
        }
        .redirect-box {
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 14px;
            padding: 14px 16px;
            margin-bottom: 18px;
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
        }
        .redirect-text {
            font-size: 13px;
            font-weight: 600;
            color: #1e293b;
        }
        .search-form {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            margin-bottom: 18px;
        }
        .search-input {
            flex: 1 1 220px;
            padding: 11px 14px;
            border: 1px solid #cbd5e1;
            border-radius: 12px;
            font-size: 14px;
        }
        .btn-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 11px 18px;
            border-radius: 12px;
            background: #f15a24;
            color: #ffffff;
            text-decoration: none;
            font-weight: 700;
            font-size: 14px;
            border: none;
            cursor: pointer;
        }
        .btn-secondary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 11px 18px;
            border-radius: 12px;
            background: #ffffff;
            color: #0f172a;
            text-decoration: none;
            font-weight: 700;
            font-size: 14px;
            border: 1px solid #cbd5e1;
            cursor: pointer;
        }
        .btn-dark {
            padding: 11px 18px;
            border-radius: 12px;
            background: #0f172a;
            color: #ffffff;
            font-weight: 700;
            font-size: 14px;
            border: none;
            cursor: pointer;
        }
        .actions {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
        }
        .cats {
            margin-top: 22px;
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
        }
        .cat-pill {
            display: inline-block;
            padding: 7px 14px;
            border-radius: 9999px;
            border: 1px solid #e2e8f0;
            background: #ffffff;
            color: #334155;
            font-size: 13px;
            font-weight: 600;
            text-decoration: none;
        }
    </style>
</head>
<body>
    <header class="header">
        <div class="container">
            <a href="{{ $resolvedHome }}" class="brand">{{ $brandName }}</a>
        </div>
    </header>
    <main class="main">
        <div class="container">
            <section class="card">
                <div>
                    <span class="badge">404 • Not Found</span>
                    @if($resolvedPath !== '/')
                        <span class="path-chip">{{ $resolvedPath }}</span>
                    @endif
                </div>
                <h1>{{ $resolvedHeadline }}</h1>
                <p class="lead">{{ $resolvedMessage }}</p>

                @if($resolvedAutoRedirect && $resolvedSeconds > 0)
                    <div class="redirect-box" role="status" aria-live="polite">
                        <span class="redirect-text" id="fallback-redirect-status">
                            Smart redirect to Home Page in {{ $resolvedSeconds }} seconds...
                        </span>
                        <button type="button" id="fallback-redirect-toggle" class="btn-secondary">Pause Redirect</button>
                    </div>
                @endif

                <form action="{{ $resolvedShop }}" method="GET" class="search-form">
                    <input
                        type="search"
                        name="q"
                        id="fallback-search-input"
                        value="{{ $resolvedQuery }}"
                        placeholder="Search products, brands, or categories..."
                        aria-label="Search store products"
                        class="search-input"
                    >
                    <button type="submit" class="btn-dark">Search Products</button>
                </form>

                <div class="actions">
                    <a href="{{ $resolvedHome }}" class="btn-primary">Go to Home Now</a>
                    <a href="{{ $resolvedShop }}" class="btn-secondary">Browse Shop</a>
                </div>

                @if($categoriesList !== [])
                    <div class="cats">
                        @foreach($categoriesList as $cat)
                            <a href="/category/{{ $cat['slug'] }}" class="cat-pill">{{ $cat['name'] }}</a>
                        @endforeach
                    </div>
                @endif
            </section>
        </div>
    </main>

    @if($resolvedAutoRedirect && $resolvedSeconds > 0)
        <script nonce="{{ csp_nonce() }}">
            (function () {
                var seconds = {{ $resolvedSeconds }};
                var paused = false;
                var statusEl = document.getElementById('fallback-redirect-status');
                var toggleBtn = document.getElementById('fallback-redirect-toggle');
                var searchInput = document.getElementById('fallback-search-input');
                var homeUrl = @json($resolvedHome);
                var timerId = null;

                function updateLabel() {
                    if (!statusEl) return;
                    if (paused) {
                        statusEl.textContent = 'Auto-redirect to Home Page paused (' + seconds + 's remaining)';
                    } else if (seconds <= 0) {
                        statusEl.textContent = 'Redirecting to Home Page now...';
                    } else {
                        statusEl.textContent = 'Smart redirect to Home Page in ' + seconds + ' second' + (seconds === 1 ? '' : 's') + '...';
                    }
                }

                function tick() {
                    if (paused) return;
                    if (seconds <= 0) {
                        window.location.assign(homeUrl);
                        return;
                    }
                    seconds -= 1;
                    updateLabel();
                    if (seconds <= 0) {
                        window.location.assign(homeUrl);
                        return;
                    }
                    timerId = window.setTimeout(tick, 1000);
                }

                function pause() {
                    if (paused) return;
                    paused = true;
                    if (timerId) window.clearTimeout(timerId);
                    if (toggleBtn) toggleBtn.textContent = 'Resume Redirect';
                    updateLabel();
                }

                if (toggleBtn) {
                    toggleBtn.addEventListener('click', function () {
                        if (paused) {
                            paused = false;
                            if (seconds <= 0) seconds = 1;
                            toggleBtn.textContent = 'Pause Redirect';
                            updateLabel();
                            timerId = window.setTimeout(tick, 1000);
                        } else {
                            pause();
                        }
                    });
                }
                if (searchInput) {
                    searchInput.addEventListener('focus', pause);
                    searchInput.addEventListener('input', pause);
                }

                timerId = window.setTimeout(tick, 1000);
            })();
        </script>
    @endif
</body>
</html>
