<?php

namespace App\Http\Controllers;

use App\Models\CompanyDocument;
use App\Models\CompanyProfile;
use App\Models\CompanyReference;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Podaci firme, arhiva firmenih dokumenata i reference. */
class CompanyController extends Controller
{
    private const MAX_FILE_BYTES = 20 * 1024 * 1024;
    private const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'docx', 'xlsx'];

    /* ------------------------------------------------------------ obavještenja korisnika */

    public function notifications(Request $request)
    {
        $user = $request->attributes->get('user');

        return response()->json(['notify_email' => $user->notify_email, 'reminders_enabled' => (bool) $user->reminders_enabled]);
    }

    public function saveNotifications(Request $request)
    {
        $data = $this->validated($request, ['notify_email' => 'nullable|email:filter|max:190', 'reminders_enabled' => 'nullable|boolean']);
        $user = $request->attributes->get('user');
        $user->forceFill([
            'notify_email' => trim((string) ($data['notify_email'] ?? '')) ?: null,
            'reminders_enabled' => (bool) ($data['reminders_enabled'] ?? true),
        ])->save();

        return response()->json(['ok' => true, 'notify_email' => $user->notify_email, 'reminders_enabled' => (bool) $user->reminders_enabled]);
    }

    /* ------------------------------------------------------------ profil */

    public function profile()
    {
        $profile = CompanyProfile::current();

        return response()->json([
            'profile' => $profile->values(),
            'fields' => CompanyProfile::FIELDS,
            'missing' => $profile->missingForForms(),
            'updated_at' => $profile->updated_at?->toIso8601String(),
        ]);
    }

    public function saveProfile(Request $request)
    {
        $rules = [];
        foreach (array_keys(CompanyProfile::FIELDS) as $key) {
            $rules[$key] = $key === 'in_vat_system' ? 'nullable|boolean' : 'nullable|string|max:500';
        }
        // email:filter (PHP filter_var) odbija i prelome reda, pa adresa ne može ubaciti zaglavlja u e-mail.
        $rules['email'] = 'nullable|email:filter|max:190';
        $rules['contact_email'] = 'nullable|email:filter|max:190';
        $rules['employees_count'] = 'nullable|integer|min:0|max:100000';
        $rules['default_payment_days'] = 'nullable|integer|min:0|max:365';
        $data = $this->validated($request, $rules);

        $values = [];
        foreach (array_keys(CompanyProfile::FIELDS) as $key) {
            $values[$key] = $key === 'in_vat_system' ? (bool) ($data[$key] ?? true) : trim((string) ($data[$key] ?? ''));
        }

        $profile = CompanyProfile::query()->first() ?? new CompanyProfile();
        $profile->fill(['data' => $values, 'updated_by' => $request->attributes->get('user')->id])->save();

        return response()->json(['ok' => true, 'profile' => $profile->values(), 'missing' => $profile->missingForForms()]);
    }

    /* ------------------------------------------------------------ dokumenti */

    public function documents()
    {
        $documents = CompanyDocument::orderBy('type')->orderByDesc('issued_at')->get();

        return response()->json([
            'items' => $documents->map(fn (CompanyDocument $d) => $d->toPublicArray()),
            'types' => collect(CompanyDocument::TYPES)->map(fn ($t, $key) => [
                'key' => $key,
                'label' => $t[0],
                'three_month_rule' => in_array($key, CompanyDocument::THREE_MONTH_RULE, true),
            ])->values(),
        ]);
    }

    public function storeDocument(Request $request)
    {
        $data = $this->documentData($request);
        $document = new CompanyDocument($data + ['uploaded_by' => $request->attributes->get('user')->id]);
        $document->save();
        $this->attachFile($request, $document);

        return response()->json(['document' => $document->fresh()->toPublicArray()], 201);
    }

    public function updateDocument(Request $request, int $id)
    {
        $document = CompanyDocument::findOrFail($id);
        $document->fill($this->documentData($request))->save();
        $this->attachFile($request, $document);

        return response()->json(['document' => $document->fresh()->toPublicArray()]);
    }

    public function destroyDocument(int $id)
    {
        $document = CompanyDocument::findOrFail($id);
        if ($document->path) {
            Storage::disk('local')->delete($document->path);
        }
        $document->delete();

        return response()->json(['ok' => true]);
    }

    public function downloadDocument(int $id)
    {
        $document = CompanyDocument::findOrFail($id);
        abort_unless($document->path && Storage::disk('local')->exists($document->path), 404);

        return Storage::disk('local')->download($document->path, $document->original_name ?: basename($document->path), [
            'Content-Type' => $document->mime_type ?: 'application/octet-stream',
        ]);
    }

    private function documentData(Request $request): array
    {
        $data = $this->validated($request, [
            'title' => 'required|string|max:255',
            'type' => ['required', Rule::in(array_keys(CompanyDocument::TYPES))],
            'issued_at' => 'nullable|date_format:Y-m-d',
            'valid_until' => 'nullable|date_format:Y-m-d',
            'notes' => 'nullable|string|max:2000',
            'file' => 'nullable|file',
        ]);
        unset($data['file']);
        $data['title'] = trim($data['title']);
        $data['issued_at'] = $data['issued_at'] ?? null;
        $data['valid_until'] = $data['valid_until'] ?? null;
        $data['notes'] = trim((string) ($data['notes'] ?? '')) ?: null;

        return $data;
    }

    private function attachFile(Request $request, CompanyDocument $document): void
    {
        $file = $request->file('file');
        if (!$file instanceof UploadedFile) {
            return;
        }
        $extension = strtolower($file->getClientOriginalExtension());
        if (!$file->isValid() || !in_array($extension, self::ALLOWED_EXTENSIONS, true) || $file->getSize() > self::MAX_FILE_BYTES) {
            throw ValidationException::withMessages(['file' => 'Dozvoljeni su PDF, slike, Word i Excel dokumenti do 20 MB.']);
        }
        $disk = Storage::disk('local');
        if ($document->path) {
            $disk->delete($document->path);
        }
        $path = $disk->putFileAs('company-documents', $file, $document->id.'-'.bin2hex(random_bytes(6)).'.'.$extension);
        $document->forceFill([
            'path' => $path,
            'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
            'mime_type' => $file->getMimeType() ?: 'application/octet-stream',
            'size' => $file->getSize(),
        ])->save();
    }

    /* ------------------------------------------------------------ reference */

    public function references()
    {
        return response()->json([
            'items' => CompanyReference::with('document')->orderByDesc('completed_at')->orderByDesc('id')->get()
                ->map(fn (CompanyReference $r) => $r->toPublicArray()),
            'contract_types' => CompanyReference::CONTRACT_TYPES,
        ]);
    }

    public function saveReference(Request $request, ?int $id = null)
    {
        $data = $this->validated($request, [
            'client' => 'required|string|max:255',
            'subject' => 'required|string|max:500',
            'contract_type' => ['required', Rule::in(array_keys(CompanyReference::CONTRACT_TYPES))],
            // Format se provjerava prije numeric pravila: odbija ogromne eksponente (npr. "1e999999").
            'value' => ['bail', 'required', 'regex:/^\d{1,13}(\.\d{1,4})?$/', 'numeric', 'min:0', 'max:999999999999'],
            'value_includes_vat' => 'nullable|boolean',
            'started_at' => 'nullable|date_format:Y-m-d',
            'completed_at' => 'nullable|date_format:Y-m-d',
            'location' => 'nullable|string|max:255',
            'description' => 'nullable|string|max:5000',
            'document_id' => 'nullable|integer|exists:company_documents,id',
        ]);
        $data['value_includes_vat'] = (bool) ($data['value_includes_vat'] ?? false);
        $reference = $id ? CompanyReference::findOrFail($id) : new CompanyReference();
        $reference->fill($data)->save();

        return response()->json(['reference' => $reference->fresh('document')->toPublicArray()], $id ? 200 : 201);
    }

    public function destroyReference(int $id)
    {
        CompanyReference::findOrFail($id)->delete();

        return response()->json(['ok' => true]);
    }

    /** Validacija s porukama na bosanskom, vraća 422 {error, message}. */
    private function validated(Request $request, array $rules): array
    {
        $validator = validator($request->all(), $rules, [
            'required' => 'Polje je obavezno.',
            'email' => 'E-mail adresa nije ispravna.',
            'date_format' => 'Datum mora biti u formatu GGGG-MM-DD.',
            'numeric' => 'Unesite broj.',
            'regex' => 'Unesite iznos kao broj, npr. 125000.50.',
            'integer' => 'Unesite cijeli broj.',
            'max' => 'Vrijednost je predugačka.',
            'in' => 'Odabrana vrijednost nije dozvoljena.',
            'exists' => 'Odabrani dokument ne postoji.',
        ]);
        if ($validator->fails()) {
            $field = $validator->errors()->keys()[0];
            $label = CompanyProfile::FIELDS[$field] ?? ([
                'title' => 'Naziv', 'type' => 'Vrsta', 'issued_at' => 'Datum izdavanja', 'valid_until' => 'Važi do',
                'client' => 'Naručilac', 'subject' => 'Predmet ugovora', 'contract_type' => 'Vrsta ugovora',
                'value' => 'Vrijednost', 'started_at' => 'Početak', 'notify_email' => 'E-mail za obavještenja', 'completed_at' => 'Završetak', 'file' => 'Dokument',
            ][$field] ?? $field);
            abort(response()->json([
                'error' => 'validation',
                'field' => $field,
                'message' => $label.': '.$validator->errors()->first($field),
            ], 422));
        }

        return $validator->validated();
    }
}
