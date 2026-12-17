// Testovi računa kalkulatora (public/js/calculator/utils.js i rows.js), bez preglednika.
// Pokretanje: npm run test:js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const context = vm.createContext({});
for (const file of ["utils", "rows"]) {
  vm.runInContext(readFileSync(new URL(`../../public/js/calculator/${file}.js`, import.meta.url), "utf8"), context);
}
const { toNum, round2, formatBam, formatPriceInput, rowNet, rowAltTotal, materialMarkupValue, toRoman } = context;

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
