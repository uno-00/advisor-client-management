<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;

class ImportJob extends Model
{
    use BelongsToUser;

    protected $fillable = ['file_name', 'kind', 'status', 'total', 'created_count', 'updated_count', 'skipped_count', 'error_count'];
}
