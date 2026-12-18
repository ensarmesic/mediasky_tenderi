// Testovi računa kalkulatora (public/js/calculator/utils.js i rows.js), bez preglednika.
// Pokretanje: npm run test:js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const context = vm.createContext({});
for (const file of ["utils", "merge", "rows"]) {
  vm.runInContext(readFileSync(new URL(`../../public/js/calculator/${file}.js`, import.meta.url), "utf8"), context);
}
const { toNum, round2, formatBam, formatPriceInput, rowNet, rowAltTotal, materialMarkupValue, toRoman, mergeValue, uniqueId } = context;

test("unos brojeva: zarez, tačka i hiljade", () => {
  assert.equal(toNum("12,5"), 12.5);
  assert.equal(toNum("1.234,56"), 1234.56);
  assert.equal(toNum("8396.66"), 8396.66);
  assert.equal(toNum("1.234.567"), 1234567);
  assert.equal(toNum(""), 0);
  assert.equal(toNum("abc"), 0);
});

test("zaokruživanje na 2 decimale: pola feninga naviše, kao round() u PHP-u i ROUND u Excelu", () => {
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(2.675), 2.68);
  assert.equal(round2(0.125), 0.13);
  assert.equal(round2(-1.005), -1.01);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(-0.004), 0);
});

test("prikaz iznosa u KM i cijene u polju", () => {
  assert.equal(formatBam(103698.751), "103.698,75 KM");
  assert.equal(formatBam(1.005), "1,01 KM");
  assert.equal(formatBam(-1234.5), "-1.234,50 KM");
  assert.equal(formatPriceInput("12,345"), "12,35");
  assert.equal(formatPriceInput("12"), "12,00");
  assert.equal(formatPriceInput(""), "");
});

test("iznos stavke = količina × cijena zaokružena na 2 decimale", () => {
  assert.equal(rowNet({ qty: "8396.66", price: "12,345" }), 103698.75);
  assert.equal(rowNet({ qty: "3,6", price: "3,3333" }), 11.99);
  assert.equal(rowAltTotal({ qty: "10", altPrice1: "2,5" }, "altPrice1"), 25);
  assert.equal(materialMarkupValue({ price: "10,005" }, 20), 12.01);
});

test("rimski brojevi za kategorije", () => {
  assert.deepEqual(Array.from([1, 4, 9, 14, 40], (n) => toRoman(n)), ["I", "IV", "IX", "XIV", "XL"]);
});

/** Uvoz nabavke po lotovima: storage.js i import.js s minimalnim zamjenama za dijelove stranice. */
function lotImport(selectedLots) {
  const c = vm.createContext({ console, Date, Math, JSON, setTimeout: () => 0, clearTimeout: () => {}, requestAnimationFrame: () => {},
    window: {}, document: { querySelector: () => null, getElementById: () => null, querySelectorAll: () => [] } });
  vm.runInContext(`var STORAGE_KEY = "k", DEFAULT_ALT_COLUMN_LABELS = {}, allTenders = [], activeTenderId = null, rows = [], categories = [], categoryDiscounts = {},
    nextRowId = 1, reductionScenarios = [], nextReductionScenarioId = 1, categoryReductionScenarios = [], nextCategoryReductionScenarioId = 1,
    saveStatusEl = null, rowsBody = null, tenderListRenderPending = false, tenderNameInput = { value: "" }, offerNumberInput = null, vatRateInput = { value: "17" },
    altPrice1LabelInput = null, altTotal1LabelInput = null, altPrice2LabelInput = null, altTotal2LabelInput = null, altPrice3LabelInput = null, altTotal3LabelInput = null,
    printTenderNameEl = null, printOfferNumberEl = null, printVatRateEl = null, tendersListEl = null, importSummaryEl = null, importDialog = null, confirmImportBtn = null,
    downloadImportTemplateBtn = null, pendingImport = null;`, c);
  for (const file of ["utils", "merge", "rows", "sync", "storage", "import"]) {
    vm.runInContext(readFileSync(new URL(`../../public/js/calculator/${file}.js`, import.meta.url), "utf8"), c);
  }
  vm.runInContext("renderCategoryList = renderTable = renderTendersList = setSaveStatus = safeLocalStorageSet = function () {};", c);
  const row = (lot, qty) => ({ lot, category: "Radovi", description: `x${lot}`, unit: "m", qty, price: "0" });
  c.input = { source: "analysis", analysisId: 10, fileName: "Kanali", selectedLots,
    lots: [{ lot: "1", name: "Jelah" }, { lot: "2", name: "" }, { lot: "3", name: "Gračanica" }], rows: [row("1", "5"), row("1", "6"), row("2", "7"), row("3", "8")] };
  vm.runInContext("pendingImport = input; applyPendingImport();", c);
  return JSON.parse(JSON.stringify(c.allTenders)).map((t) => [t.lot, t.analysisId, t.state.tenderName, t.state.rows.map((r) => r.qty)]);
}

test("svaki izabrani lot postaje zaseban tender, samo sa svojim stavkama", () => {
  assert.deepEqual(lotImport(undefined), [
    ["1", 10, "Lot 1 – Jelah – Kanali", ["5", "6"]],
    ["2", 10, "Lot 2 – Kanali", ["7"]],
    ["3", 10, "Lot 3 – Gračanica – Kanali", ["8"]],
  ]);
  assert.deepEqual(lotImport(["3"]), [["3", 10, "Lot 3 – Gračanica – Kanali", ["8"]]]);
});

/* ---------- Zajednički rad: spajanje izmjena dvoje ljudi ---------- */

const plain = (value) => JSON.parse(JSON.stringify(value));
const tenderState = (rows, extra = {}) => ({ tenderName: "Kanal", vatRate: "17", categories: ["Radovi"], categoryDiscounts: { Radovi: "0" }, rows, ...extra });
const item = (id, price, extra = {}) => ({ id, category: "Radovi", qty: "1", price, ...extra });
const merge = (base, mine, theirs) => plain(mergeValue(base, mine, theirs));

test("dvoje mijenja različite stavke i različita polja iste stavke: ostaje sve", () => {
  const base = tenderState([item(1, "0"), item(2, "0")]);
  const mine = tenderState([item(1, "10"), item(2, "0", { qty: "5" })], { offerNumber: "7" });
  const theirs = tenderState([item(1, "0"), item(2, "20")], { vatRate: "0" });
  const out = merge(base, mine, theirs);
  assert.deepEqual(out.rows, [item(1, "10"), item(2, "20", { qty: "5" })]);
  assert.equal(out.offerNumber, "7");
  assert.equal(out.vatRate, "0");
});

test("isto polje: važi vrijednost onoga ko čuva zadnji", () => {
  const out = merge(tenderState([item(1, "0")]), tenderState([item(1, "10")]), tenderState([item(1, "20")]));
  assert.equal(out.rows[0].price, "10");
});

test("dvoje dodaje stavke i kategorije: ostaju obje, na svom mjestu", () => {
  const base = tenderState([item(1, "1"), item(2, "2")]);
  const mine = tenderState([item(1, "1"), item(50, "5"), item(2, "2")], { categories: ["Radovi", "Moja"] });
  const theirs = tenderState([item(1, "1"), item(2, "2"), item(60, "6")], { categories: ["Radovi", "Tuđa"] });
  const out = merge(base, mine, theirs);
  assert.deepEqual(out.rows.map((r) => r.id), [1, 50, 2, 60]);
  assert.deepEqual([...out.categories].sort(), ["Moja", "Radovi", "Tuđa"]);
});

test("brisanje prolazi, ali ne briše stavku koju je kolega u međuvremenu mijenjao", () => {
  const base = tenderState([item(1, "1"), item(2, "2"), item(3, "3")]);
  const mine = tenderState([item(3, "3")]);
  const theirs = tenderState([item(1, "1"), item(2, "99"), item(3, "3")]);
  assert.deepEqual(merge(base, mine, theirs).rows.map((r) => r.id), [2, 3]);
  assert.deepEqual(merge(base, theirs, mine).rows.map((r) => r.id), [2, 3]);
});

test("ko nije ništa mijenjao dobija tačno tuđe stanje", () => {
  const base = tenderState([item(1, "1")]);
  const theirs = tenderState([item(1, "2"), item(9, "3")]);
  assert.deepEqual(merge(base, plain(base), theirs), theirs);
  assert.equal(new Set(Array.from({ length: 500 }, () => uniqueId())).size, 500);
});
