<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Ručne izmjene na jednoj stranici popunjenog priloga; automatski upisane vrijednosti se ne čuvaju. */
class TenderFormEdit extends Model
{
    protected $fillable = ['analysis_id', 'document_id', 'page', 'data', 'updated_by'];

    protected $casts = ['data' => 'array', 'page' => 'integer'];
}
