<?php

namespace Database\Seeders;

use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

/**
 * Intentionally empty: AdvisorDesk does not insert sample/dummy data into the real database.
 * Create the advisor's account with `php artisan advisor:create`. Automated tests use factories
 * against a temporary in-memory database instead.
 */
class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    public function run(): void
    {
        //
    }
}
