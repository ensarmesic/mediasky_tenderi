/* Kalkulator: Pomoćne funkcije: brojevi, zaokruživanje na 2 decimale, formatiranje iznosa, escape, localStorage. (dio public/app.js, učitava se prije njega) */

function toNum(value) {
  const raw = String(value ?? "").trim().replace(/\s/g, "");
  if (!raw) return 0;
  let normalized = raw;
  if (raw.includes(",")) {
    normalized = raw.replace(/\./g, "").replace(",", ".");
  } else {
    const dotCount = (raw.match(/\./g) || []).length;
    if (dotCount > 1) {
      normalized = raw.replace(/\./g, "");
    }
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : 0;
}
// Novac se uvijek vodi na 2 decimale (zaokruživanje pola naviše, kao round() u PHP-u i ROUND u Excelu).
function round2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const cents = Math.round(Number((Math.abs(num) * 100).toPrecision(15)));
  return (num < 0 && cents !== 0 ? -cents : cents) / 100;
}
// Cijena upisana u polje: prazno ostaje prazno, inače tačno 2 decimale sa zarezom (12,345 -> 12,35; 12 -> 12,00).
function formatPriceInput(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  return round2(toNum(raw)).toFixed(2).replace(".", ",");
}
function sanitizeNumericValue(value) {
  let result = '';
  let hasDecimalSeparator = false;
  for (const char of String(value ?? '')) {
    if (char >= '0' && char <= '9') {
      result += char;
      continue;
    }
    if ((char === ',' || char === '.') && !hasDecimalSeparator) {
      result += char;
      hasDecimalSeparator = true;
    }
  }
  if (result.startsWith(',') || result.startsWith('.')) result = `0${result}`;
  return result;
}
function isNumericInput(target) {
  return target instanceof HTMLInputElement && target.matches(NUMERIC_INPUT_SELECTOR);
}
function safeLocalStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
function safeLocalStorageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function normalizeCategory(value) {
  const text = String(value || "").trim();
  return text || "Bez kategorije";
}
function normalizeScenarioName(value, fallback) {
  const text = String(value || "").trim();
  return text || fallback;
}
function formatBam(value) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  const sign = round2(safe) < 0 ? "-" : "";
  const abs = Math.abs(round2(safe));
  const fixed = abs.toFixed(2);
  const parts = fixed.split(".");
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const decPart = parts[1] || "00";
  return `${sign}${intPart},${decPart} KM`;
}
function toRoman(num) {
  const map = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
    [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
    [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let n = Math.max(1, num);
  let out = "";
  map.forEach(([value, symbol]) => {
    while (n >= value) {
      out += symbol;
      n -= value;
    }
  });
  return out;
}
function normalizeItemCode(value) {
  const text = String(value ?? "").trim().replace(/\s+/g, "");
  if (!text) return "";
  if (!/^\d+(?:\.\d+)*$/.test(text)) return "";
  return text;
}
function escapeAttr(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
function xmlEscape(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
