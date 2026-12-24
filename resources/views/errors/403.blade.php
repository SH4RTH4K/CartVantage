@include('errors.layout', [
    'defaultStatus' => 403,
    'defaultBadge' => 'Forbidden',
    'defaultHeadline' => 'Access to this page is restricted',
    'defaultMessage' => 'You do not have permission to view this page or perform this action.',
    'defaultActionMode' => 'home',
    'defaultCtaLabel' => 'Return Safely',
    'defaultSeconds' => 8,
])
