<?php
namespace Tests\Unit;
use App\Services\TenderImportService;
use PHPUnit\Framework\TestCase;
class TenderImportServiceTest extends TestCase {
 public function test_pdf_parser_preserves_categories_children_and_local_numbers():void{
  $text="I GRAĐEVINSKI RADOVI\n1. Iskop kanala i priprema podloge\nObračun po m3.\n* Ručni iskop m3 8.396,66\n* Mašinski iskop m3 12,50\n2. Odvoz materijala\nkom 4";
  $rows=(new TenderImportService)->parseTenderPdfText($text);
  $this->assertCount(3,$rows);$this->assertSame('Građevinski Radovi',$rows[0]['category']);$this->assertSame('1.1',$rows[0]['itemCode']);$this->assertSame('Ručni iskop',$rows[0]['description2']);$this->assertSame('8396.66',$rows[0]['qty']);$this->assertSame('1.2',$rows[1]['itemCode']);$this->assertSame('2',$rows[2]['itemCode']);
 }
 public function test_excel_grid_parser_matches_python_rules():void{
  $grid=[['R. br.','Opis','Jedinica mjere','Količina','Jedinična cijena'],['I - Elektro radovi'],['1','Kabl','m1','12,5','3,20'],['','Napomena: test','','',''],['UKUPNO','','','','']];
  $rows=(new TenderImportService)->worksheetRows($grid);
  $this->assertCount(1,$rows);$this->assertSame('Elektro radovi',$rows[0]['category']);$this->assertSame('1',$rows[0]['itemCode']);$this->assertSame('12,5',$rows[0]['qty']);$this->assertSame('3,20',$rows[0]['price']);
 }
}
