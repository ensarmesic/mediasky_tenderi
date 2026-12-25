<?php

namespace Tests\Feature;

use App\Models\TenderAnalysis;
use App\Models\TenderDocument;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class PdfVersionTest extends TestCase
{
    use RefreshDatabase;

    /** Najmanji PDF s jednom stranicom i datim redovima. */
    private function pdf(array $lines): UploadedFile
    {
        $stream = 'BT /F1 11 Tf 50 750 Td '.implode(' 0 -16 Td ', array_map(fn ($l) => "({$l}) Tj", $lines)).' ET';
        $objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
            '<< /Length '.strlen($stream)." >>\nstream\n{$stream}\nendstream", '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
        $out = "%PDF-1.4\n";
        $offsets = [];
        foreach ($objects as $i => $object) {
            $offsets[] = strlen($out);
            $out .= ($i + 1)." 0 obj\n{$object}\nendobj\n";
        }
        $xref = strlen($out);
        $out .= "xref\n0 6\n0000000000 65535 f \n".implode('', array_map(fn ($o) => sprintf("%010d 00000 n \n", $o), $offsets))."trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF";

        return UploadedFile::fake()->createWithContent('td.pdf', $out);
    }

    public function test_pdf_version_of_word_document_enables_annexes_only_when_text_matches(): void
    {
        Storage::fake('local');
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $analysis = TenderAnalysis::create(['user_id' => $user->id, 'title' => 'Vodovod', 'status' => 'completed', 'result' => []]);
        $original = $this->docx(['ANEKS 2', 'Obrazac za dostavljanje ponude', 'Broj nabavke: 01/2-04-89-3003/26', 'Kolicina iskopa rova 96,00 m3'])->get();
        Storage::disk('local')->put('tenders/1/1.docx', $original);
        $document = TenderDocument::create(['analysis_id' => $analysis->id, 'original_name' => 'TD.docx', 'path' => 'tenders/1/1.docx', 'kind' => 'text', 'mime_type' => 'application/zip', 'size' => 1, 'role' => 'td']);
        $url = "/api/analyses/{$analysis->id}/documents/{$document->id}/pdf";
        $same = ['ANEKS 2', 'Obrazac za dostavljanje ponude', 'Broj nabavke: 01/2-04-89-3003/26', 'Kolicina iskopa rova 96,00 m3', 'Strana 1'];

        $this->postJson($url)->assertUnauthorized();
        $session = $this->withSession(['user_id' => $user->id]);
        $session->getJson("/api/analyses/{$analysis->id}/annexes")->assertOk()->assertJsonPath('documents.0.word', true)->assertJsonPath('documents.0.pdf', false);
        $session->getJson($url)->assertNotFound();

        // Drugi dokument, i ista dokumentacija s drugom količinom, se odbijaju.
        $session->post($url, ['file' => $this->pdf(['Neki drugi dokument o nabavci'])], ['Accept' => 'application/json'])->assertStatus(422)->assertJsonPath('error', 'different');
        $changed = $same;
        $changed[3] = 'Kolicina iskopa rova 69,00 m3';
        $session->post($url, ['file' => $this->pdf($changed)], ['Accept' => 'application/json'])->assertStatus(422);
        $session->post($url, ['file' => UploadedFile::fake()->createWithContent('x.pdf', 'nije pdf')], ['Accept' => 'application/json'])->assertStatus(422);
        Storage::disk('local')->assertMissing('tenders/1/1.docx.pdf');

        $session->post($url, ['file' => $this->pdf($same)], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('pages', 1)->assertJsonPath('missing', []);
        $this->assertSame($original, Storage::disk('local')->get('tenders/1/1.docx'));
        $annexes = $session->getJson("/api/analyses/{$analysis->id}/annexes")->assertOk()->json('documents.0');
        $this->assertTrue($annexes['pdf']);
        $this->assertSame($url, $annexes['url']);
        $this->assertSame('2', $annexes['annexes'][0]['number']);
        $session->get($url)->assertOk()->assertHeader('Content-Type', 'application/pdf');
    }

    private function docx(array $paragraphs, string $name = 'TD.docx'): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'docx');
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::CREATE | \ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
        $zip->addFromString('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
            .implode('', array_map(fn ($p) => "<w:p><w:r><w:t>{$p}</w:t></w:r></w:p>", $paragraphs)).'</w:body></w:document>');
        $zip->close();
        $content = file_get_contents($path);
        unlink($path);

        return UploadedFile::fake()->createWithContent($name, $content);
    }

    public function test_word_and_its_pdf_uploaded_together_are_one_document(): void
    {
        Storage::fake('local');
        Queue::fake();
        config(['services.anthropic.key' => 'test-key']);
        $user = User::create(['name' => 'T', 'username' => 'tester', 'email' => 't@test.local', 'password' => 'secret12', 'is_admin' => false, 'is_active' => true]);
        $session = $this->withSession(['user_id' => $user->id]);
        $text = ['ANEKS 2', 'Obrazac za dostavljanje ponude', 'Broj nabavke: 01/2-04-89-3003/26', 'Kolicina iskopa rova 96,00 m3'];
        $upload = fn (array $files) => $session->post('/api/analyses', ['files' => $files, 'title' => 'Proba'], ['Accept' => 'application/json'])->assertSuccessful()->json('id');

        // PDF prije Worda u spisku: svejedno ostaje jedan dokument, Word, sa svojom PDF verzijom.
        $id = $upload([$this->pdf($text), $this->docx($text)]);
        $documents = TenderDocument::where('analysis_id', $id)->get();
        $this->assertSame(['TD.docx'], $documents->pluck('original_name')->all());
        $this->assertNotNull($documents[0]->annexPath());
        $session->getJson("/api/analyses/{$id}/annexes")->assertOk()->assertJsonPath('documents.0.pdf', true)->assertJsonPath('documents.0.annexes.0.number', '2');

        // Drugi dokumenti ostaju zasebni; i cijela TD u PDF-u uz Word koji je samo jedan njen obrazac.
        $id = $upload([$this->docx($text), $this->pdf(['Tehnicka specifikacija radova i materijala', 'Kolicina iskopa rova 12,00 m3'])]);
        $this->assertSame(2, TenderDocument::where('analysis_id', $id)->count());
        $whole = [...$text, 'Uslovi za ucesce ponudjaca u postupku javne nabavke', 'Rok za dostavljanje ponuda i mjesto otvaranja ponuda', 'Garancija za uredno izvrsenje ugovora'];
        $id = $upload([$this->docx($text), $this->pdf($whole)]);
        $this->assertSame(2, TenderDocument::where('analysis_id', $id)->count());
        $this->assertNull(TenderDocument::where('analysis_id', $id)->where('original_name', 'TD.docx')->first()->annexPath());
    }

    public function test_single_changed_quantity_in_a_table_is_found(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'pdf');
        file_put_contents($path, $this->pdf(['Nabavka i ugradnja betonskog gvozdja', 'kg 224,40', 'Rok za dostavu ponuda 11.12.', '2026 godine'])->get());
        $word = fn (string $quantity) => "| Nabavka i ugradnja betonskog gvozdja | kg | {$quantity} |\nRok za dostavu ponuda 11.12.2026 godine";
        $version = new \App\Services\Offers\PdfVersion();
        $this->assertTrue($version::matches($version->compare($word('224,40'), $path)));
        $changed = $version->compare($word('242,40'), $path);
        $this->assertSame(['242.40'], $version::changedNumbers($changed));
        $this->assertFalse($version::matches($changed));
        unlink($path);
    }

    public function test_word_text_box_is_read_once(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'docx');
        $box = fn (string $tag) => "<mc:{$tag}><w:txbxContent><w:p><w:r><w:t>Dana: 11.12.2026.</w:t></w:r></w:p></w:txbxContent></mc:{$tag}>";
        $zip = new \ZipArchive();
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFromString('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><w:body><w:p><w:r><mc:AlternateContent>'
            .$box('Choice').$box('Fallback').'</mc:AlternateContent></w:r></w:p></w:body></w:document>');
        $zip->close();
        $this->assertSame('Dana: 11.12.2026.', (new \App\Services\TenderAi\DocumentTextExtractor())->extract($path, 'docx'));
        unlink($path);
    }
}
