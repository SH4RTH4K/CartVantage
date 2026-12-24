@include('errors.layout', [
    'defaultStatus' => 405,
    'defaultBadge' => 'Method Not Allowed',
    'defaultHeadline' => 'This link cannot be opened directly',
    'defaultMessage' => 'The action you requested requires a valid button click or form submission.',
    'defaultActionMode' => 'home',
    'defaultCtaLabel' => 'Go to Home Now',
    'defaultSeconds' => 6,
])
