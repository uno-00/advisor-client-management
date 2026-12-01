<?php

// Zips a folder (including dot-files such as .env and .htaccess, which some Windows zip tools skip).
// Usage: php scripts/zip-dir.php <folder> <zip file>
[$_, $dir, $zipPath] = $argv + [null, null, null];
if (! $dir || ! $zipPath || ! is_dir($dir)) {
    fwrite(STDERR, "Usage: php zip-dir.php <folder> <zip file>\n");
    exit(1);
}
$dir = rtrim(realpath($dir), '\\/');
$zip = new ZipArchive;
if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
    fwrite(STDERR, "Cannot create {$zipPath}\n");
    exit(1);
}
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::SELF_FIRST);
$count = 0;
foreach ($it as $file) {
    $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($dir) + 1));
    if ($file->isDir()) {
        $zip->addEmptyDir($rel);
    } else {
        $zip->addFile($file->getPathname(), $rel);
        $count++;
    }
}
$zip->close();
echo "{$count} files → {$zipPath}\n";
