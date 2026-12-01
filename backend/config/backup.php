<?php

// Full backups of AdvisorDesk (MySQL database + stored files), kept on this computer.
return [
    // Folder with mysqldump.exe and mysql.exe (XAMPP's MySQL/MariaDB client tools).
    // Folder with mysqldump and mysql: XAMPP's on Windows, the system's on a Linux server (e.g. Hostinger).
    'mysql_bin' => env('MYSQL_BIN_DIR', PHP_OS_FAMILY === 'Windows' ? 'C:\\xampp\\mysql\\bin' : '/usr/bin'),

    // Make backups in PHP instead of with mysqldump. Automatic when proc_open is disabled (web hosting);
    // BACKUP_PHP_DUMP=true forces it.
    'php_dump' => (bool) env('BACKUP_PHP_DUMP', false),

    // How many backup files to keep (oldest are removed first).
    'keep' => (int) env('BACKUP_KEEP', 14),

    // Name prefix of the temporary databases a restore / verify loads a backup into (never the real database).
    // The app's MySQL user has rights on databases starting with this prefix.
    'work_prefix' => 'advisordesk_',
];
