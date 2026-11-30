<?php

// Full backups of AdvisorDesk (MySQL database + stored files), kept on this computer.
return [
    // Folder with mysqldump.exe and mysql.exe (XAMPP's MySQL/MariaDB client tools).
    'mysql_bin' => env('MYSQL_BIN_DIR', 'C:\\xampp\\mysql\\bin'),

    // How many backup files to keep (oldest are removed first).
    'keep' => (int) env('BACKUP_KEEP', 14),

    // Scratch database used only by `php artisan backup:verify` to prove a backup restores; never the real one.
    'check_database' => env('BACKUP_CHECK_DATABASE', 'advisordesk_check'),
];
