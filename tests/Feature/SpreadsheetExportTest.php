<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Spreadsheet\SpreadsheetMlToXlsx;
use App\Services\TenderImportService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;
use ZipArchive;

class SpreadsheetExportTest extends TestCase
{
    use RefreshDatabase;

    private const SAMPLE = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>
  <Style ss:ID="sHeader"><Alignment ss:Horizontal="Center" ss:WrapText="1"/><Font ss:Bold="1"/><Interior ss:Color="#DCEAF8" ss:Pattern="Solid"/>
   <Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2"/></Borders></Style>
  <Style ss:ID="sMoney"><NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/></Style>
 </Styles>
 <Worksheet ss:Name="Kalkulacija">
  <Table ss:DefaultRowHeight="16.5">
   <Column ss:AutoFitWidth="0" ss:Width="46"/>
   <Column ss:AutoFitWidth="0" ss:Width="420"/>
   <Row ss:Height="28"><Cell ss:MergeAcross="2" ss:StyleID="sHeader"><Data ss:Type="String">Naslov &amp; "opis" čćžšđ</Data></Cell></Row>
   <Row><Cell><Data ss:Type="Number">2</Data></Cell><Cell><Data ss:Type="Number">3.5</Data></Cell><Cell ss:StyleID="sMoney" ss:Formula="=RC[-2]*RC[-1]"><Data ss:Type="Number">7</Data></Cell></Row>
   <Row/>
   <Row><Cell ss:Index="3" ss:StyleID="sMoney" ss:Formula="=SUM(R2C3:R3C3)*(1-5/100)"><Data ss:Type="Number">6.65</Data></Cell></Row>
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup><Layout x:Orientation="Landscape"/><PageMargins x:Bottom="0.5" x:Left="0.4" x:Right="0.4" x:Top="0.5"/></PageSetup>
   <FitToPage/><Print><PaperSizeIndex>9</PaperSizeIndex><FitWidth>1</FitWidth><FitHeight>0</FitHeight></Print>
   <FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><Zoom>90</Zoom>
  </WorksheetOptions>
 </Worksheet>
</Workbook>
XML;

    private function unzip(string $bytes): array
    {
        $path = tempnam(sys_get_temp_dir(), 'xlsxtest');
        file_put_contents($path, $bytes);
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($path) === true, 'Rezultat nije ispravan ZIP (.xlsx)');
        $parts = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $parts[$zip->getNameIndex($i)] = $zip->getFromIndex($i);
        }
        $zip->close();
        @unlink($path);

        return $parts;
    }

    public function test_r1c1_formulas_are_converted_to_a1(): void
    {
        $this->assertSame('=A5*B5', SpreadsheetMlToXlsx::formulaToA1('=RC[-2]*RC[-1]', 5, 3));
        $this->assertSame('=SUM(G4:G9)*(1-5/100)', SpreadsheetMlToXlsx::formulaToA1('=SUM(R4C7:R9C7)*(1-5/100)', 10, 7));
        $this->assertSame('=G12*G13/100', SpreadsheetMlToXlsx::formulaToA1('=R12C7*R13C7/100', 14, 7));
        $this->assertSame('=SUM(G3,G8,G15)', SpreadsheetMlToXlsx::formulaToA1('=SUM(R3C7,R8C7,R15C7)', 20, 7));
        $this->assertSame('=D2+C3', SpreadsheetMlToXlsx::formulaToA1('=R[-1]C+RC[-1]', 3, 4));
        // Tekst u navodnicima i nazivi funkcija ostaju netaknuti.
        $this->assertSame('=IF(A1>0,"RC","R2C2")', SpreadsheetMlToXlsx::formulaToA1('=IF(R1C1>0,"RC","R2C2")', 4, 4));
        $this->assertSame('AA7', SpreadsheetMlToXlsx::ref(7, 27));
    }

    public function test_spreadsheet_xml_becomes_valid_xlsx_package(): void
    {
        $parts = $this->unzip(SpreadsheetMlToXlsx::convert(self::SAMPLE));

        foreach (['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml'] as $part) {
            $this->assertArrayHasKey($part, $parts);
            $this->assertNotFalse(simplexml_load_string($parts[$part]), "{$part} nije ispravan XML");
        }

        $sheet = $parts['xl/worksheets/sheet1.xml'];
        $this->assertStringContainsString('<mergeCell ref="A1:C1"/>', $sheet);
        $this->assertStringContainsString('<f>A2*B2</f><v>7</v>', $sheet);
        $this->assertStringContainsString('<f>SUM(C2:C3)*(1-5/100)</f><v>6.65</v>', $sheet);
        $this->assertStringContainsString('r="C4"', $sheet);
        $this->assertStringContainsString('ySplit="1"', $sheet);
        $this->assertStringContainsString('state="frozen"', $sheet);
        $this->assertStringContainsString('orientation="landscape"', $sheet);
        $this->assertStringContainsString('fitToWidth="1" fitToHeight="0"', $sheet);
        $this->assertStringContainsString('ht="28" customHeight="1"', $sheet);
        $this->assertStringContainsString('Naslov &amp; &quot;opis&quot; čćžšđ', $sheet);
        $this->assertStringContainsString('<cols><col min="1" max="1"', $sheet);
        $this->assertStringContainsString('<sheet name="Kalkulacija"', $parts['xl/workbook.xml']);

        $styles = $parts['xl/styles.xml'];
        $this->assertStringContainsString('rgb="FFDCEAF8"', $styles);
        $this->assertStringContainsString('formatCode="#,##0.00 &quot;KM&quot;"', $styles);
        $this->assertStringContainsString('<top style="medium">', $styles);
        $this->assertStringContainsString('wrapText="1"', $styles);
    }

    public function test_invalid_input_is_rejected(): void
    {
        $this->expectException(\RuntimeException::class);
        SpreadsheetMlToXlsx::convert('<html><body>nije excel</body></html>');
    }

    public function test_export_endpoint_requires_login_and_returns_xlsx(): void
    {
        $this->call('POST', '/api/export-xlsx', [], [], [], ['CONTENT_TYPE' => 'application/xml'], self::SAMPLE)->assertStatus(401);

        $user = User::create(['name' => 'Exp', 'username' => 'exp', 'email' => 'exp@test.local', 'password' => 'secret1', 'is_admin' => false, 'is_active' => true]);
        $response = $this->withSession(['user_id' => $user->id])->call('POST', '/api/export-xlsx', [], [], [], [
            'CONTENT_TYPE' => 'application/xml',
            'HTTP_X_FILE_NAME' => rawurlencode('tender-kalkulacija-2026-12-15.xlsx'),
        ], self::SAMPLE);

        $response->assertOk();
        $this->assertSame('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', $response->headers->get('Content-Type'));
        $this->assertStringContainsString('filename="tender-kalkulacija-2026-12-15.xlsx"', $response->headers->get('Content-Disposition'));
        $this->assertStringStartsWith('PK', $response->getContent());

        $this->withSession(['user_id' => $user->id])
            ->call('POST', '/api/export-xlsx', [], [], [], ['CONTENT_TYPE' => 'application/xml'], '<nije>xml')
            ->assertStatus(422);
    }

    public function test_exported_template_can_be_imported_back(): void
    {
        $template = <<<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Worksheet ss:Name="Stavke"><Table>
  <Row><Cell><Data ss:Type="String">Kategorija</Data></Cell><Cell><Data ss:Type="String">R. Br.</Data></Cell><Cell><Data ss:Type="String">Opis</Data></Cell><Cell><Data ss:Type="String">Opis 2</Data></Cell><Cell><Data ss:Type="String">Jedinica mjere</Data></Cell><Cell><Data ss:Type="String">Kolicina</Data></Cell><Cell><Data ss:Type="String">Jedinicna cijena</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Pripremni radovi</Data></Cell><Cell><Data ss:Type="String">1</Data></Cell><Cell><Data ss:Type="String">Primjer stavke</Data></Cell><Cell><Data ss:Type="String">Dodatni opis</Data></Cell><Cell><Data ss:Type="String">kom</Data></Cell><Cell><Data ss:Type="Number">1</Data></Cell><Cell><Data ss:Type="Number">100</Data></Cell></Row>
  <Row><Cell><Data ss:Type="String">Pripremni radovi</Data></Cell><Cell><Data ss:Type="String">2</Data></Cell><Cell><Data ss:Type="String">Druga stavka</Data></Cell><Cell/><Cell><Data ss:Type="String">m2</Data></Cell><Cell><Data ss:Type="Number">10</Data></Cell><Cell><Data ss:Type="Number">25.5</Data></Cell></Row>
 </Table></Worksheet>
</Workbook>
XML;

        $result = (new TenderImportService)->parseXlsxBytes(SpreadsheetMlToXlsx::convert($template), 'sablon.xlsx');

        $this->assertCount(2, $result['rows']);
        $this->assertSame('Primjer stavke', $result['rows'][0]['description']);
        $this->assertSame('Druga stavka', $result['rows'][1]['description']);
    }
}
