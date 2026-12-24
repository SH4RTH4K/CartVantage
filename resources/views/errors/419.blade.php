@include('errors.layout', [
    'defaultStatus' => 419,
    'defaultBadge' => 'Page Expired',
    'defaultHeadline' => 'Your session timed out',
    'defaultMessage' => 'For your security, inactive forms expire. Refreshing loads a fresh security token.',
    'defaultActionMode' => 'reload',
    'defaultCtaLabel' => 'Refresh Page Now',
    'defaultSeconds' => 4,
])
