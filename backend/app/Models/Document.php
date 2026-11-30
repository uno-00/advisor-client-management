<?php

namespace App\Models;

use App\Models\Concerns\BelongsToUser;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\MorphTo;
use Illuminate\Support\Facades\Storage;

/** Metadata of an uploaded file (client, policy, payment receipt, signed delivery form). Files are stored privately. */
class Document extends Model
{
    use BelongsToUser;

    protected $fillable = ['category', 'original_name', 'stored_path', 'mime_type', 'size_bytes'];

    /** The storage path is internal; files are served only through an authorized download route. */
    protected $hidden = ['stored_path'];

    protected function casts(): array
    {
        return ['size_bytes' => 'integer'];
    }

    /** Removing the record removes its stored file too (delete through the model, not a query, so this runs). */
    protected static function booted(): void
    {
        static::deleted(function (Document $d) {
            if ($d->stored_path) {
                Storage::disk('local')->delete($d->stored_path);
            }
        });
    }

    public function documentable(): MorphTo
    {
        return $this->morphTo();
    }
}
