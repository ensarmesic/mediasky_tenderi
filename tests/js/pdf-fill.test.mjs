// Testovi prepoznavanja polja u PDF prilozima (public/js/pdf-fill.js), bez preglednika i bez AI-a.
// Pokretanje: npm run test:js  (ili: node --test tests/js/)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../../public/js/pdf-fill.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const { textLines, blankRuns, detectFields, partValues } = sandbox.window.TkPdfFill._detect;

/** Dio teksta kakav vraća pdf.js getTextContent(): pozicija (x, y), veličina slova i širina. */
const item = (str, x, y, { size = 11, w } = {}) => ({ str, transform: [size, 0, 0, size, x, y], width: w ?? str.length * size * 0.5, height: size });
const page = (...items) => textLines({ items });
const values = {
  "tender.broj_obavjestenja": "719-1-3-144/26",
  "tender.datum_obavjestenja": "16.11.2026.",
  "firma.naziv": "Media Sky d.o.o.",
  "firma.id_broj": "4218000000000",
  "firma.adresa": "II Ulica 59a",
  "firma.mjesto": "75270 Živinice",
  "ponuda.ukupno": "1.170,00",
  "ponuda.rok_vazenja": "90",
  "ponuda.rok_vazenja_slovima": "devedeset",
  "ponuda.vazi_do": "08.03.2027.",
};
// Nizovi iz vm konteksta imaju drugi prototip: kopija u običan niz za assert.deepEqual.
const texts = (fields) => Array.from(fields, (f) => f.text || `<${f.hint}>`);

test("riječi razdvojene u pdf.js spajaju se bez lažnog razmaka", () => {
  const [line] = page(item("Uk", 74.7, 522, { w: 11 }), item("upna cijena za ugovor", 85.7, 522));
  assert.equal(line.text, "Ukupna cijena za ugovor");
});

test("crte za upis i datum [___/____/___] kao jedno polje s tri dijela", () => {
  const [plain] = page(item("Broj ponude: ________________", 56, 653, { w: 150 }));
  const runs = blankRuns(plain);
  assert.equal(runs.length, 1);
  assert.ok(runs[0].x > 56 + 60 && runs[0].x < 56 + 80, `crta počinje iza oznake (x=${runs[0].x})`);

  const [date] = page(item("tj. do [___/____/___] (datum).", 100, 400, { w: 150 }));
  const [run] = blankRuns(date);
  assert.equal(run.segments.length, 3);
});

test("crte iza poznatih oznaka dobijaju vrijednosti, nepoznate vrijednosti ostaju za ručni upis", () => {
  const lines = page(
    item("Broj obavještenja na Portalu javnih nabavki: ______________________________", 56, 680, { w: 400 }),
    item("Broj ponude: ________________", 56, 653, { w: 150 }),
    item("Ukupna cijena za ugovor (sa uračunatim popustom i PDV-om) je", 74, 522, { w: 300 }),
    item("____________ KM", 440, 521, { w: 90 }), // crta malo niže od teksta (< 4 pt)
  );
  const fields = detectFields(lines, values, [], []);
  assert.deepEqual(texts(fields), ["719-1-3-144/26", "<broj ponude>", "1.170,00"]);
});

test("rok važenja: broj dana, slovima i datum po dijelovima", () => {
  const lines = page(
    item("5. Ova ponuda važi [_____] (dana) [slovima: ____________] (broj dana se upisuje", 56, 420, { w: 480 }),
    item("od isteka roka za prijem ponuda, tj. do [___/____/___] (datum).", 74, 406, { w: 330 }),
  );
  assert.deepEqual(texts(detectFields(lines, values, [], [])), ["90", "devedeset", "08", "03", "2027"]);
});

test("prazna ćelija desno od oznake se popunjava, popunjena i ćelija do ivice tabele ne", () => {
  const verticals = [{ x: 248, y1: 200, y2: 470 }, { x: 540, y1: 200, y2: 470 }, { x: 56, y1: 200, y2: 470 }];
  const lines = page(
    item("IDB/JIB", 62, 300, { w: 40 }),
    item("Adresa", 62, 350, { w: 35 }),
    item("TRG Slobode 1", 255, 350, { w: 70 }), // već popunjeno
  );
  const fields = detectFields(lines, values, [], verticals);
  assert.deepEqual(texts(fields), ["4218000000000"]);
  assert.ok(fields[0].x > 248 && fields[0].x < 260, "vrijednost počinje odmah iza linije ćelije");
  assert.ok(fields[0].maxWidth > 250, "ćelija je omeđena i desnom linijom");

  // Red koji ide do ivice tabele (nema desne linije ćelije) nije polje.
  const open = detectFields(page(item("IDB/JIB", 62, 300, { w: 40 })), values, [], [{ x: 248, y1: 200, y2: 470 }]);
  assert.equal(open.length, 0);
});

test("zbir kategorije samo u rekapitulaciji, ne u naslovu kategorije u tabeli stavki", () => {
  const verticals = [{ x: 300, y1: 100, y2: 800 }, { x: 420, y1: 100, y2: 800 }];
  const categories = [{ title: "Pripremni radovi", net: "1.950,00" }];
  const lines = page(
    item("I PRIPREMNI RADOVI", 62, 700, { w: 110 }), // naslov kategorije u tabeli stavki
    item("ZBIRNA REKAPITULACIJA CIJENA", 200, 300, { w: 180 }),
    item("I PRIPREMNI RADOVI", 62, 280, { w: 110 }),
  );
  const fields = detectFields(lines, {}, categories, verticals);
  assert.deepEqual(texts(fields), ["1.950,00"]);
  assert.equal(Math.round(fields[0].y), 280);
});

test("izjava iz čl. 45: redoslijed crta po modelu Agencije", () => {
  const lines = page(
    item("Ja, nižepotpisani _______________(Ime i prezime), sa ličnom kartom broj: _____________________", 56, 697, { w: 480 }),
    item("izdatom od _________________, u svojstvu predstavnika privrednog društva ili obrta ili srodne djelatnosti", 56, 684, { w: 480 }),
    item("________________________________________ (Navesti položaj, naziv privrednog društva ili obrta ili", 56, 671, { w: 480 }),
    item("srodne djelatnosti), ID broj: _________________ , čije sjedište se nalazi u ___________________", 56, 657, { w: 480 }),
    item("(Grad/općina), na adresi ___________________ (Ulica i broj), kao kandidat/ponuđač u postupku javne", 56, 644, { w: 480 }),
  );
  const v = { ...values, "firma.ovlasteno_lice": "Amir Amirović", "firma.funkcija": "Direktor", mjesto: "Živinice" };
  assert.deepEqual(texts(detectFields(lines, v, [], [])), [
    "Amir Amirović", "<broj lične karte>", "<izdata od>", "Direktor, Media Sky d.o.o.", "4218000000000", "Živinice", "II Ulica 59a",
  ]);
});

test("obrazac jednog lota dobija iznose tog lota, a lot bez cijena ostaje prazan", () => {
  const data = {
    values: { "firma.naziv": "Media Sky d.o.o.", "ponuda.cijena_bez_pdv": "1.250,05", "ponuda.ukupno": "1.462,56", "ponuda.slovima": "x", "ponuda.rok_vazenja": "90" },
    lots: { 1: { "ponuda.cijena_bez_pdv": "1.000,00", "ponuda.ukupno": "1.170,00", "ponuda.slovima": "hiljadustosedamdeset i 05/100 KM" } },
  };
  const lines = page(
    item("UKUPNO BEZ PDV-a: __________________ KM", 56, 600, { w: 300 }),
    item("(Slovima: ____________________________+ ____/100)", 56, 500, { w: 400 }),
  );
  assert.deepEqual(texts(detectFields(lines, partValues(data, "1"), [], [])), ["1.000,00", "hiljadustosedamdeset", "05"]);
  assert.deepEqual(texts(detectFields(lines, partValues(data, "2"), [], [])), ["<>", "<iznos slovima>", "<feninga>"]);
  assert.equal(partValues(data, "2")["ponuda.rok_vazenja"], "90");
  assert.equal(partValues(data, "")["ponuda.ukupno"], "1.462,56");
});

test("tabela cijena po lotovima i e-mail ugovornog organa u podnožju", () => {
  const verticals = [40, 100, 190, 270, 370, 450, 560].map((x) => ({ x, y1: 300, y2: 500 }));
  const sums = { "ponuda.cijena_bez_pdv": "1.000,00", "ponuda.popust": "0,00", "ponuda.cijena_s_popustom": "1.000,00", "ponuda.pdv": "170,00", "ponuda.ukupno": "1.170,00" };
  const lines = page(
    item("Cijena bez PDV-a", 105, 480), item("popust", 200, 480), item("KM", 120, 470), item("Iznos PDV-a", 380, 470),
    item("LOT 1", 45, 400, { w: 30 }), item("LOT 2", 45, 350, { w: 30 }),
    item("E-mail: info@grad.ba ; web stranica: www.grad.ba", 100, 40, { w: 300 }),
  );
  assert.deepEqual(texts(detectFields(lines, { "firma.email": "firma@test.local" }, [], verticals, { 1: sums })), ["1.000,00", "0,00", "1.000,00", "170,00", "1.170,00"]);
});

test("već odštampani dio broja i godina datuma se ne upisuju ponovo", () => {
  const v = { "tender.broj": "01/2-04-89-2360/26", "tender.broj_obavjestenja": "719-1-3-144/26", "tender.datum_obavjestenja": "25.09.2026." };
  const lines = page(
    item("Broj", 56, 600, { w: 20 }), item("nabavke:", 79, 600, { w: 40 }), item("01/2-04-89-____/26", 121, 600, { w: 89 }),
    item("obavještenja o nabavci ____________/26, od ____.____.2026, dostavljamo", 56, 500, { w: 400 }),
  );
  assert.deepEqual(texts(detectFields(lines, v, [], [])), ["2360", "719-1-3-144", "25", "09"]);
});
