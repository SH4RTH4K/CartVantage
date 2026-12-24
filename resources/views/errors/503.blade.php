@include('errors.layout', [
    'defaultStatus' => 503,
    'defaultBadge' => 'Maintenance',
    'defaultHeadline' => 'Storefront is under brief maintenance',
    'defaultMessage' => 'We are updating the store and will be back online shortly. This page checks automatically.',
    'defaultActionMode' => 'reload',
    'defaultCtaLabel' => 'Check Again Now',
    'defaultSeconds' => 15,
])
