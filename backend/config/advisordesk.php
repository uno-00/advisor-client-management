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

    /*
    | Reading clients' replies from the advisor's mailbox (read-only, same account and App Password as sending).
    | Empty IMAP_HOST = derived from MAIL_HOST (smtp.gmail.com → imap.gmail.com).
    */
    'imap_host' => env('IMAP_HOST'),
    'imap_port' => (int) env('IMAP_PORT', 993),
];
