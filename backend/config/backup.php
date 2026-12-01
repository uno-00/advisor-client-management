<?php

// Full backups of AdvisorDesk (MySQL database + stored files), kept on this computer.
return [
    // Folder with mysqldump.exe and mysql.exe (XAMPP's MySQL/MariaDB client tools).
    'mysql_bin' => env('MYSQL_BIN_DIR', 'C:\\xampp\\mysql\\bin'),

    // How many backup files to keep (oldest are removed first).
    'keep' => (int) env('BACKUP_KEEP', 14),

    // Name prefix of the temporary databases a restore / verify loads a backup into (never the real database).
    // The app's MySQL user has rights on databases starting with this prefix.
    'work_prefix' => 'advisordesk_',
];
