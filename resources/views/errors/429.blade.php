@include('errors.layout', [
    'defaultStatus' => 429,
    'defaultBadge' => 'Too Many Requests',
    'defaultHeadline' => 'Too many requests in a short time',
    'defaultMessage' => 'Please wait a few seconds before trying again.',
    'defaultActionMode' => 'reload',
    'defaultCtaLabel' => 'Retry Now',
    'defaultSeconds' => 8,
])
