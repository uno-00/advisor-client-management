<?php

namespace App\Support;

/** In-memory pagination for computed lists, same shape as the React app's Paginated<T>: { data, meta: {page, perPage, total, lastPage} }. */
final class Paging
{
    /** @return array{data: array, meta: array{page: int, perPage: int, total: int, lastPage: int}} */
    public static function slice(array $rows, mixed $page, mixed $perPage): array
    {
        $perPage = min(100, max(1, (int) $perPage ?: 25));
        $lastPage = max(1, (int) ceil(count($rows) / $perPage));
        $page = min(max(1, (int) $page ?: 1), $lastPage);

        return ['data' => array_slice($rows, ($page - 1) * $perPage, $perPage), 'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => count($rows), 'lastPage' => $lastPage]];
    }
}
