<?php

return [
    /*
    | Business dates (birthdays, due dates, issue dates) are Manila dates. Timestamps are stored in UTC.
    */
    'business_timezone' => 'Asia/Manila',

    /*
    | The React app. Used for password-reset links and CORS. Example: http://localhost:5173
    */
    'frontend_url' => rtrim((string) env('FRONTEND_URL', 'http://localhost:5173'), '/'),
];
