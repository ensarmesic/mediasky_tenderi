// Testovi prepoznavanja polja u PDF prilozima (public/js/pdf-fill.js), bez preglednika i bez AI-a.
// Pokretanje: npm run test:js  (ili: node --test tests/js/)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../../public/js/pdf-fill.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const { textLines, blankRuns, detectFields, partValues, priceTable, priceNote, quantities, withKeys, applyEdits, collectEdits } = sandbox.window.TkPdfFill._detect;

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

/* ---------- Tabela stavki u obrascu za cijenu ---------- */

/** Tabela: r. br. | opis | JM | količina | jed. cijena | iznos; red = [opis, količina]. */
function priceForm(rows, { header = true, top = 700 } = {}) {
  const xs = [50, 80, 280, 330, 390, 460, 540];
  const verticals = xs.map((x) => ({ x, y1: 100, y2: 720 }));
  const horizontals = [{ y: 690, x1: 50, x2: 540 }];
  const items = header ? [item("Opis pozicije", 120, top, { w: 70 }), item("JM", 290, top, { w: 15 }), item("Količina", 335, top, { w: 45 }), item("Jed. cijena", 395, top, { w: 55 }), item("Iznos (KM)", 470, top, { w: 55 })] : [];
  rows.forEach(([text, qty], i) => {
    const y = 670 - i * 30;
    items.push(item(String(i + 1), 60, y, { w: 6 }), item(text, 85, y, { w: 180 }), item("m3", 295, y, { w: 12 }), item(qty, 340, y, { w: 30 }));
    horizontals.push({ y: y - 8, x1: 50, x2: 540 });
  });
  return { lines: page(...items), verticals: Object.assign(verticals, { horizontals }) };
}
const calcItem = (description, qty, price, amount) => ({ category: "Radovi", description, unit: "m3", qty, price, amount });
/** Popunjene cijene po redovima: [jedinična, iznos] za svaki red odozgo. */
const filledRows = (result, pageIndex = 0) => {
  const byRow = new Map();
  Array.from(result.fields[pageIndex]).forEach((f) => byRow.set(f.y, [...(byRow.get(f.y) || []), f.text]));
  return [...byRow.entries()].sort((a, b) => b[0] - a[0]).map(([, texts]) => texts);
};

test("količine: tačka i zarez kao hiljade i decimale", () => {
  assert.deepEqual(Array.from(quantities("8.396.66")), [8396.66]);
  assert.deepEqual(Array.from(quantities("8.396,66")), [8396.66]);
  assert.deepEqual(Array.from(quantities("18,00")), [18]);
  assert.deepEqual(Array.from(quantities("1.500")), [1.5, 1500]);
  assert.deepEqual(Array.from(quantities("m3")), []);
});

test("jedinične cijene i iznosi idu u red svoje stavke, i na stranici bez zaglavlja", () => {
  const first = priceForm([["Iskop rova za kanal", "18,00"], ["Planiranje dna rova", "18,00"]]);
  const second = priceForm([["Asfaltiranje površine", "125,80"]], { header: false });
  const result = priceTable([first, second], [
    calcItem("Iskop rova za kanal", 18, "10,00", "180,00"),
    calcItem("Planiranje dna rova", 18, "2,00", "36,00"),
    calcItem("Asfaltiranje površine", 125.8, "30,00", "3.774,00"),
  ], []);
  assert.deepEqual(filledRows(result), [["10,00", "180,00"], ["2,00", "36,00"]]);
  assert.deepEqual(filledRows(result, 1), [["30,00", "3.774,00"]]);
  assert.equal(priceNote(result, "Prilog 3").warning, false);
});

test("izostavljena stavka u kalkulatoru ne pomjera cijene ostalih, čak ni uz iste količine", () => {
  const form = priceForm([["Iskop rova za kanal", "18,00"], ["Planiranje dna rova", "18,00"], ["Ugradnja cijevi korugovanih", "18,00"]]);
  const result = priceTable([form], [
    calcItem("Iskop rova za kanal", 18, "10,00", "180,00"),
    calcItem("Ugradnja cijevi korugovanih", 18, "50,00", "900,00"),
  ], []);
  assert.deepEqual(filledRows(result), [["10,00", "180,00"], ["", ""], ["50,00", "900,00"]]);
  assert.equal(priceNote(result, "Prilog 3").warning, true);
});

test("izmijenjena količina, zamijenjen redoslijed i stavka bez cijene", () => {
  const form = priceForm([["Iskop rova za kanal", "18,00"], ["Planiranje dna rova", "20,00"]]);
  const changed = priceTable([form], [calcItem("Iskop rova za kanal", 25, "10,00", "250,00"), calcItem("Planiranje dna rova", 20, "2,00", "40,00")], []);
  assert.deepEqual(filledRows(changed), [["", ""], ["2,00", "40,00"]]);

  const same = priceForm([["Iskop rova za kanal", "18,00"], ["Planiranje dna rova", "18,00"]]);
  const swapped = priceTable([same], [calcItem("Planiranje dna rova", 18, "2,00", "36,00"), calcItem("Iskop rova za kanal", 18, "10,00", "180,00")], []);
  assert.deepEqual(filledRows(swapped), [["10,00", "180,00"], ["2,00", "36,00"]]);

  const unpriced = priceTable([form], [calcItem("Iskop rova za kanal", 18, "", ""), calcItem("Planiranje dna rova", 20, "2,00", "40,00")], []);
  assert.deepEqual(filledRows(unpriced), [["", ""], ["2,00", "40,00"]]);
  assert.match(priceNote(unpriced, "Prilog 3").text, /bez cijene u kalkulatoru: 1/);
});

test("obrazac za cijenu bez prepoznate tabele daje upozorenje, ostali prilozi ne", () => {
  const none = priceTable([{ lines: page(item("Tekst", 50, 700)), verticals: [] }], [], []);
  assert.equal(priceNote(none, "Prilog 3 – Obrazac za cijenu ponude").warning, true);
  assert.equal(priceNote(none, "Prilog 5 – Izjava"), null);
});

/* ---------- Crte usred rečenice ---------- */

test("nacrt ugovora: iznos bez PDV-a i s PDV-om slovima, račun na svojoj crti, riječi prelomljene u PDF-u", () => {
  const v = { ...values, "ponuda.cijena_s_popustom": "1.000,00", "ponuda.slovima": "hiljadustosedamdeset i 00/100 KM", "ponuda.slovima_bez_pdv": "hiljadu i 00/100 KM", "firma.racun": "161000", "ponuda.broj": "P-1/26", "ponuda.datum": "25.12.2026." };
  const lines = page(
    item("Obavje", 56, 700, { w: 30 }), item("š", 86, 700, { w: 5 }), item("tenje o nabavci broj", 91, 700, { w: 90 }), item("______________", 185, 700, { w: 80 }),
    item("suda u ____________ pod brojem: ___________, žiro račun broj: ______________", 56, 680, { w: 450 }),
    item("što ukupno iznosi ______________KM bez uračunatog PDV-a", 56, 660, { w: 400 }),
    item("(slovima: ______________ KM ), odnosno ______________KM sa", 56, 640, { w: 400 }),
    item("uračunatim PDV-om (slovima: ______________ KM ).", 56, 620, { w: 400 }),
  );
  assert.deepEqual(texts(detectFields(lines, v, [], [])).sort(), ["1.000,00", "1.170,00", "161000", "719-1-3-144/26", "<broj upisa u registar>", "<sjedište suda>", "hiljadu i 00/100", "hiljadustosedamdeset i 00/100"].sort());
});

test("datum ispred već odštampane godine s razmakom", () => {
  const lines = page(item("prema ponudi Izvođača broj ______________ od __. __. 2026. godine", 56, 700, { w: 400 }));
  assert.deepEqual(texts(detectFields(lines, { ...values, "ponuda.broj": "P-1/26", "ponuda.datum": "25.12.2026." }, [], [])), ["P-1/26", "25", "12"]);
});

test("broj i datum ponude, izjavu dao, i spisak dokumenata", () => {
  const v = { ...values, "ponuda.broj": "P-1/26", "ponuda.datum": "25.12.2026.", "firma.ovlasteno_lice": "Ime Prezime", mjesto: "Živinice" };
  const form = page(item("Ponuda broj:______________", 56, 700, { w: 150 }), item("Datum:______________", 56, 680, { w: 150 }), item("Izjavu dao:", 56, 600), item("______________", 56, 585, { w: 90 }),
    item("Mjesto i datum davanja izjave:", 56, 560), item("______________________________", 56, 545, { w: 200 }));
  assert.deepEqual(texts(detectFields(form, v, [], [])), ["P-1/26", "25.12.2026.", "Ime Prezime", "Živinice, 25.12.2026."]);
  const list = page(item("SADRŽAJ PONUDE", 200, 700), item("1.________________", 56, 650, { w: 200 }), item("2.________________", 56, 630, { w: 200 }), item("3.________________", 56, 610, { w: 200 }));
  assert.deepEqual(texts(detectFields(list, v, [], [], null, ["Obrazac za ponudu", "Izjava"])), ["Obrazac za ponudu", "Izjava"]);
});

/* ---------- Ručne izmjene koje ostaju sačuvane ---------- */

test("dopisano, ispravljeno, pomjereno i obrisano vraća se pri ponovnom otvaranju", () => {
  const auto = (price) => withKeys([{ x: 10, y: 20, size: 10, text: "Firma" }, { x: 30, y: 40, size: 10, text: price }, { x: 50, y: 60, size: 10, text: "DA" }, { x: 70, y: 80, size: 10, text: "Mjesto" }]);
  // Kao editor: polja s osnovnom pozicijom, pa korisnikove izmjene.
  const opened = (fields) => Array.from(fields, (f) => ({ ...f, baseX: f.x, baseY: f.y, x: f.x + (f.dx || 0), y: f.y + (f.dy || 0) }));
  const fields = opened(applyEdits(auto("1,25"), null));
  assert.deepEqual(JSON.parse(JSON.stringify(collectEdits(fields, []))), { changed: {}, deleted: [], added: [] });
  fields[0].text = "Firma ispravljena";
  fields[1].x += 5;
  const kept = [...fields.filter((f) => f.key !== "50:60"), { x: 200, y: 300, size: 11, text: "Dodano", added: true }, { x: 1, y: 1, size: 11, text: " ", added: true }];
  const edits = JSON.parse(JSON.stringify(collectEdits(kept, ["50:60"])));

  // Cijena se u kalkulatoru promijenila: samo pomjereno polje prati novu, ručni tekst ostaje.
  const again = opened(applyEdits(auto("9,99"), edits));
  assert.deepEqual(again.map((f) => [f.text, f.x, !!f.stale]), [["Firma ispravljena", 10, false], ["9,99", 35, false], ["Mjesto", 70, false], ["Dodano", 200, false]]);
  assert.deepEqual(JSON.parse(JSON.stringify(collectEdits(again, ["50:60"]))), edits);
});

test("ručna cijena se označava kad se u kalkulatoru promijeni, i ostaje označena dok se ne riješi", () => {
  const edits = { changed: { "30:40": { x: 30, y: 40, size: 10, text: "2,00", auto: "1,25" } }, deleted: [], added: [] };
  const [field] = applyEdits(withKeys([{ x: 30, y: 40, size: 10, text: "9,99" }]), edits);
  assert.deepEqual([field.text, field.auto, field.stale], ["2,00", "9,99", true]);
  const saved = collectEdits([{ ...field, baseX: field.x, baseY: field.y }], []);
  assert.equal(saved.changed["30:40"].auto, "1,25");
  // Polje koje više nije prepoznato ne nestaje.
  assert.deepEqual(Array.from(applyEdits([], edits), (f) => [f.text, f.x, f.added]), [["2,00", 30, true]]);
});

/* ---------- Obrasci kao u Word dokumentaciji (zbirna rekapitulacija, izjava bez lotova) ---------- */

const grid = (xs, ys, y1 = 100, y2 = 720) => Object.assign(xs.map((x) => ({ x, y1, y2 })), { horizontals: ys.map((y) => ({ y, x1: xs[0], x2: xs[xs.length - 1] })) });

test("rekapitulacija s više kolona: iznos u posljednju, naziv s oznakom A-L i u dva reda", () => {
  const xs = [50, 80, 280, 330, 390, 460, 540];
  const categories = [{ title: "Iskop i zatrpavanje potisnog cjevovoda", net: "4.020,00" }, { title: "ARMIRANO-BETONSKI RADOVI", net: "3.328,60" }];
  const lines = page(item("ZBIRNA REKAPITULACIJA", 200, 700), item("A", 60, 660, { w: 6 }), item("ISKOP I ZATRPAVANJE", 85, 660, { w: 120 }), item("POTISNOG Cjevovoda", 85, 646, { w: 110 }), item("B", 60, 620, { w: 6 }), item("ARMIRANO- BETONSKI RADOVI", 85, 620, { w: 160 }));
  const fields = detectFields(lines, values, categories, grid(xs, []));
  assert.deepEqual(texts(fields), ["4.020,00", "3.328,60"]);
  assert.ok(fields.every((f) => f.x > 460));
});

test("drugi red 'UKUPNO BEZ PDV-a' ispod PDV-a se ne pogađa nego označava", () => {
  const v = { ...values, "ponuda.cijena_bez_pdv": "100,00", "ponuda.pdv": "17,00" };
  const lines = page(item("UKUPNO BEZ PDV-a", 300, 600, { w: 90 }), item("PDV", 330, 580, { w: 20 }), item("UKUPNO BEZ PDV-a", 300, 560, { w: 90 }));
  assert.deepEqual(texts(detectFields(lines, v, [], grid([50, 280, 460, 540], []))), ["100,00", "17,00", "<provjeriti: sa PDV-om?>"]);
});

test("tabela cijene u izjavi bez lotova", () => {
  const v = { ...values, "ponuda.cijena_bez_pdv": "100,00", "ponuda.popust_procenat": "5,00 %", "ponuda.popust": "5,00", "ponuda.cijena_s_popustom": "95,00", "ponuda.pdv": "16,15", "ponuda.ukupno": "111,15" };
  const xs = [50, 150, 200, 310, 400, 520];
  const lines = page(item("Ukupna cijena bez PDV-a", 55, 600, { w: 90 }), item("Popust", 160, 600, { w: 30 }), item("Ukupna cijena bez PDV-a sa", 205, 610, { w: 100 }), item("uključenim popustom", 205, 596, { w: 90 }), item("Iznos PDV-a", 320, 600, { w: 60 }), item("Ukupna cijena sa uračunatim", 405, 610, { w: 110 }), item("popustom i PDV-om", 405, 596, { w: 90 }),
    ...[[95, "KM"], [170, "%"], [250, "KM"], [350, "KM"], [455, "KM"]].map(([x, t]) => item(t, x, 570, { w: 14 })));
  assert.deepEqual(texts(detectFields(lines, v, [], grid(xs, [630, 582, 562, 530]))), ["100,00", "5,00", "95,00", "16,15", "111,15"]);
});

test("obrazac samo s ukupnom cijenom upućuje na prilog sa stavkama", () => {
  const lines = page(item("UKUPNO BEZ PDV-a:", 300, 600, { w: 90 }), item("Sastavni dio Obrasca za cijenu ponude je ANEKS 10. ove TD-je", 60, 300, { w: 300 }));
  const note = priceNote(priceTable([{ lines, verticals: [] }], [calcItem("Iskop", 1, "1,00", "1,00")], []), "Prilog 3 – Obrazac za cijenu ponude");
  assert.equal(note.warning, false);
  assert.match(note.text, /samo ukupnu cijenu.*Prilogu 10/);
});
