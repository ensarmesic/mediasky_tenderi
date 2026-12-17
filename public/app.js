const rowsBody = document.getElementById("rowsBody");
const exportExcelBtn = document.getElementById("exportExcelBtn");
const exportBasicExcelBtn = document.getElementById("exportBasicExcelBtn");
const printBtn = document.getElementById("printBtn");
const toggleTendersBtn = document.getElementById("toggleTendersBtn");
const saveTenderBtn = document.getElementById("saveTenderBtn");
const tendersPanel = document.getElementById("tendersPanel");
const tendersListEl = document.getElementById("tendersList");
const newTenderBtn = document.getElementById("newTenderBtn");
const categoryInput = document.getElementById("categoryInput");
const addCategoryBtn = document.getElementById("addCategoryBtn");
const categoryListEl = document.getElementById("categoryList");
const tenderNameInput = document.getElementById("tenderName");
const offerNumberInput = document.getElementById("offerNumber");
const vatRateInput = document.getElementById("vatRate");
const printTenderNameEl = document.getElementById("printTenderName");
const printOfferNumberEl = document.getElementById("printOfferNumber");
const printVatRateEl = document.getElementById("printVatRate");
const sumNetEl = document.getElementById("sumNet");
const sumVatEl = document.getElementById("sumVat");
const sumGrossEl = document.getElementById("sumGross");
const sumAlt1NetEl = document.getElementById("sumAlt1Net");
const sumAlt1VatEl = document.getElementById("sumAlt1Vat");
const sumAlt1GrossEl = document.getElementById("sumAlt1Gross");
const sumAlt2NetEl = document.getElementById("sumAlt2Net");
const sumAlt2VatEl = document.getElementById("sumAlt2Vat");
const sumAlt2GrossEl = document.getElementById("sumAlt2Gross");
const sumAlt3NetEl = document.getElementById("sumAlt3Net");
const sumAlt3VatEl = document.getElementById("sumAlt3Vat");
const sumAlt3GrossEl = document.getElementById("sumAlt3Gross");
const altPrice1LabelInput = document.getElementById("altPrice1Label");
const altTotal1LabelInput = document.getElementById("altTotal1Label");
const altPrice2LabelInput = document.getElementById("altPrice2Label");
const altTotal2LabelInput = document.getElementById("altTotal2Label");
const altPrice3LabelInput = document.getElementById("altPrice3Label");
const altTotal3LabelInput = document.getElementById("altTotal3Label");
const maxBasePriceEl = document.getElementById("maxBasePrice");
const maxBasePriceByCategoryEl = document.getElementById("maxBasePriceByCategory");
const reductionScenariosBody = document.getElementById("reductionScenariosBody");
const addReductionScenarioBtn = document.getElementById("addReductionScenarioBtn");
const categoryReductionScenariosHeadRow = document.getElementById("categoryReductionScenariosHeadRow");
const categoryReductionScenariosBody = document.getElementById("categoryReductionScenariosBody");
const addCategoryReductionScenarioBtn = document.getElementById("addCategoryReductionScenarioBtn");
const saveStatusEl = document.getElementById("saveStatus");
const themeToggleBtn = document.getElementById("themeToggleBtn");
const itemSearchInput = document.getElementById("itemSearch");
const itemFilterSelect = document.getElementById("itemFilter");
const compactTableBtn = document.getElementById("compactTableBtn");
const laptopViewBtn = document.getElementById("laptopViewBtn");
const altPricesBtn = document.getElementById("altPricesBtn");
const collapseAllBtn = document.getElementById("collapseAllBtn");
const expandAllBtn = document.getElementById("expandAllBtn");
const rowQualitySummaryEl = document.getElementById("rowQualitySummary");
const importExcelBtn = document.getElementById("importExcelBtn");
const importFileInput = document.getElementById("importFileInput");
const importDialog = document.getElementById("importDialog");
const importSummaryEl = document.getElementById("importSummary");
const confirmImportBtn = document.getElementById("confirmImportBtn");
const downloadImportTemplateBtn = document.getElementById("downloadImportTemplateBtn");
const sectionNavLinks = Array.from(document.querySelectorAll("[data-section-link]"));

let categories = [];
let categoryDiscounts = {};
let rows = [];
let nextRowId = 1;
let reductionScenarios = [
  { id: 1, name: "Scenarij 1", rate: "5" },
  { id: 2, name: "Scenarij 2", rate: "10" },
  { id: 3, name: "Scenarij 3", rate: "15" },
];
let nextReductionScenarioId = 4;
let categoryReductionScenarios = [
  { id: 1, name: "Kategorijski scenarij 1", rates: {} },
  { id: 2, name: "Kategorijski scenarij 2", rates: {} },
];
let nextCategoryReductionScenarioId = 3;
let allTenders = [];
let activeTenderId = null;
let remoteSaveTimer = null;
let remoteSaveQueue = Promise.resolve();
let tenderListRenderPending = false;
const collapsedCategories = new Set();
let pendingImport = null;
const STORAGE_KEY_BASE = "tender_kalkulator_state_v2_user";
const LEGACY_STORAGE_KEY_BASE = "tender_kalkulator_state_v1_user";
let STORAGE_KEY = `${STORAGE_KEY_BASE}__unknown`;
let LEGACY_STORAGE_KEY = `${LEGACY_STORAGE_KEY_BASE}__unknown`;
const API_STATE_URL = "/api/state";
let printLayoutPrepared = false;
const ALT_PRICE_FIELDS = ["altPrice1", "altPrice2", "altPrice3"];
const ALT_SUMMARY_FIELDS = [
  { field: "altPrice1", netEl: sumAlt1NetEl, vatEl: sumAlt1VatEl, grossEl: sumAlt1GrossEl },
  { field: "altPrice2", netEl: sumAlt2NetEl, vatEl: sumAlt2VatEl, grossEl: sumAlt2GrossEl },
  { field: "altPrice3", netEl: sumAlt3NetEl, vatEl: sumAlt3VatEl, grossEl: sumAlt3GrossEl },
];
const MATERIAL_MARKUP_RATES = [20, 30, 40, 50];
const DEFAULT_ALT_COLUMN_LABELS = {
  altPrice1: "Jedinicna cijena 1",
  altTotal1: "Ukupan iznos 1",
  altPrice2: "Jedinicna cijena 2",
  altTotal2: "Ukupan iznos 2",
  altPrice3: "Jedinicna cijena 3",
  altTotal3: "Ukupan iznos 3",
};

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

const NUMERIC_INPUT_SELECTOR = [
  '#vatRate',
  '[data-field="qty"]',
  '[data-field="price"]',
  '[data-field="altPrice1"]',
  '[data-field="altPrice2"]',
  '[data-field="altPrice3"]',
  '[data-material-field="price"]',
  '[data-import-field="qty"]',
  '[data-action="scenario-rate"]',
  '[data-action="category-scenario-rate"]',
].join(',');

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

document.addEventListener('input', (event) => {
  const target = event.target;
  if (!isNumericInput(target)) return;
  const sanitized = sanitizeNumericValue(target.value);
  if (target.value !== sanitized) target.value = sanitized;
}, true);

document.addEventListener('keydown', (event) => {
  const target = event.target;
  if (!isNumericInput(target) || event.ctrlKey || event.metaKey || event.altKey) return;
  const allowedKeys = new Set(['Backspace', 'Delete', 'Tab', 'Enter', 'Escape', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);
  if (allowedKeys.has(event.key) || /^\d$/.test(event.key)) return;
  if ((event.key === ',' || event.key === '.') && !/[,.]/.test(target.value)) return;
  event.preventDefault();
}, true);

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

function parseBundle(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    return null;
  }
  return null;
}

function normalizeStorageUserPart(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized || "unknown";
}

async function configureStorageKeys() {
  const response = await fetch("/api/me", { method: "GET" });
  if (!response.ok) {
    window.location.href = "/login";
    throw new Error("auth");
  }
  const me = await response.json();
  const userPart = normalizeStorageUserPart(me?.username);
  STORAGE_KEY = `${STORAGE_KEY_BASE}__${userPart}`;
  LEGACY_STORAGE_KEY = `${LEGACY_STORAGE_KEY_BASE}__${userPart}`;
}

function bundleTenderCount(bundle) {
  if (!bundle || typeof bundle !== "object") return 0;
  if (Array.isArray(bundle.allTenders)) return bundle.allTenders.length;
  return 0;
}

function bundleTotalRows(bundle) {
  if (!bundle || typeof bundle !== "object") return 0;
  if (!Array.isArray(bundle.allTenders)) return 0;
  return bundle.allTenders.reduce((acc, tender) => {
    const rows = tender?.state?.rows;
    return acc + (Array.isArray(rows) ? rows.length : 0);
  }, 0);
}

async function fetchRemoteState() {
  try {
    const response = await fetch(API_STATE_URL, { method: "GET" });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function pushRemoteState(payload) {
  // Serialize saves so a slower, older request can never overwrite newer data.
  remoteSaveQueue = remoteSaveQueue
    .catch(() => undefined)
    .then(async () => {
      const response = await fetch(API_STATE_URL, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new Error(`save_failed_${response.status}`);
      }
      setSaveStatus("saved");
    })
    .catch(() => {
      // The local copy remains authoritative until the next successful save.
      setSaveStatus("error");
    });
  return remoteSaveQueue;
}

function setSaveStatus(status) {
  if (!saveStatusEl) return;
  saveStatusEl.classList.toggle("is-saving", status === "saving");
  saveStatusEl.classList.toggle("is-error", status === "error");
  saveStatusEl.textContent = status === "saving"
    ? "Čuvanje izmjena…"
    : status === "error"
      ? "Sačuvano lokalno — server nije dostupan"
      : "Sve izmjene su sačuvane";
}

function normalizeImportHeader(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseDelimitedLine(line, delimiter) {
  const values = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      values.push(value.trim());
      value = "";
    } else {
      value += char;
    }
  }
  values.push(value.trim());
  return values;
}

function findImportColumn(headers, aliases) {
  return headers.findIndex((header) => aliases.some((alias) => header === alias || header.includes(alias)));
}

function parseCsvImport(text, fileName) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error("CSV datoteka nema dovoljno podataka.");
  const sample = lines.slice(0, 4).join("\n");
  const delimiters = [";", "\t", ","];
  const delimiter = delimiters.sort((a, b) => sample.split(b).length - sample.split(a).length)[0];
  const rawHeaders = parseDelimitedLine(lines[0], delimiter);
  const headers = rawHeaders.map(normalizeImportHeader);
  const columns = {
    category: findImportColumn(headers, ["kategorija", "category", "grupa"]),
    itemCode: findImportColumn(headers, ["r br", "redni broj", "sifra", "broj stavke"]),
    description: findImportColumn(headers, ["opis", "naziv stavke"]),
    description2: findImportColumn(headers, ["opis 2", "dodatni opis"]),
    unit: findImportColumn(headers, ["jedinica mjere", "jm", "jedinica"]),
    qty: findImportColumn(headers, ["kolicina", "quantity"]),
    price: findImportColumn(headers, ["jedinicna cijena", "cijena", "price"]),
  };
  if (columns.description < 0) throw new Error("Nije pronađena kolona Opis.");
  const importedRows = lines.slice(1).map((line) => {
    const cells = parseDelimitedLine(line, delimiter);
    const get = (index) => index >= 0 ? String(cells[index] ?? "").trim() : "";
    return {
      category: get(columns.category) || "Uvezene stavke",
      itemCode: get(columns.itemCode),
      description: get(columns.description),
      description2: get(columns.description2),
      unit: get(columns.unit),
      qty: get(columns.qty) || "1",
      price: get(columns.price) || "0",
      altPrice1: "", altPrice2: "", altPrice3: "", altDescription: "",
    };
  }).filter((row) => row.description || row.itemCode);
  return { fileName, rows: importedRows, altLabels: null };
}

function spreadsheetCellValues(rowEl) {
  const result = [];
  let position = 0;
  Array.from(rowEl.getElementsByTagNameNS("*", "Cell")).forEach((cell) => {
    const indexed = Number(cell.getAttribute("ss:Index") || cell.getAttributeNS("urn:schemas-microsoft-com:office:spreadsheet", "Index"));
    if (Number.isFinite(indexed) && indexed > 0) position = indexed - 1;
    const data = cell.getElementsByTagNameNS("*", "Data")[0];
    result[position] = data?.textContent?.trim() || "";
    position += 1;
  });
  return result;
}

function parseSpreadsheetXmlImport(text, fileName) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("Excel XML datoteka nije ispravna.");
  const xmlRows = Array.from(doc.getElementsByTagNameNS("*", "Row"));
  let header = null;
  let currentCategory = "Uvezene stavke";
  const importedRows = [];
  let altLabels = null;

  xmlRows.forEach((rowEl) => {
    const cells = spreadsheetCellValues(rowEl);
    const normalized = cells.map(normalizeImportHeader);
    if (!header && normalized.includes("opis") && normalized.some((value) => value === "r br" || value === "red br")) {
      header = cells;
      if (cells.length >= 14) {
        altLabels = { altPrice1: cells[7], altTotal1: cells[8], altPrice2: cells[9], altTotal2: cells[10], altPrice3: cells[11], altTotal3: cells[12] };
      }
      return;
    }
    if (!header) return;

    const firstCell = rowEl.getElementsByTagNameNS("*", "Cell")[0];
    const style = firstCell?.getAttribute("ss:StyleID") || firstCell?.getAttributeNS("urn:schemas-microsoft-com:office:spreadsheet", "StyleID") || "";
    const first = String(cells[0] || "").trim();
    if (style.toLowerCase().includes("category") || (/^[IVXLCDM]+\s*-\s*.+/i.test(first) && cells.filter(Boolean).length === 1)) {
      currentCategory = first.replace(/^[IVXLCDM]+\s*-\s*/i, "").trim() || "Uvezene stavke";
      return;
    }
    if (!first || normalizeImportHeader(first) === "ukupno" || normalizeImportHeader(first).startsWith("ukupno ")) return;
    if (!cells[1]) return;

    const full = header.length >= 14;
    importedRows.push({
      category: currentCategory,
      itemCode: first,
      description: cells[1] || "",
      description2: full ? (cells[2] || "") : "",
      unit: cells[full ? 3 : 2] || "",
      qty: cells[full ? 4 : 3] || "1",
      price: cells[full ? 5 : 4] || "0",
      altPrice1: full ? (cells[7] || "") : "",
      altPrice2: full ? (cells[9] || "") : "",
      altPrice3: full ? (cells[11] || "") : "",
      altDescription: full ? (cells[13] || "") : "",
    });
  });
  if (!importedRows.length) throw new Error("Nisu pronađene stavke za uvoz.");
  return { fileName, rows: importedRows, altLabels };
}

function worksheetGridToImport(grid, fileName) {
  const headerIndex = grid.findIndex((cells) => cells.map(normalizeImportHeader).includes("opis"));
  if (headerIndex < 0) throw new Error("Nije pronađen red zaglavlja sa kolonom Opis.");
  const rawHeaders = grid[headerIndex];
  const headers = rawHeaders.map(normalizeImportHeader);
  const columns = {
    category: findImportColumn(headers, ["kategorija", "category", "grupa"]),
    itemCode: findImportColumn(headers, ["r br", "redni broj", "sifra", "broj stavke"]),
    description: findImportColumn(headers, ["opis", "naziv stavke"]),
    description2: findImportColumn(headers, ["opis 2", "dodatni opis"]),
    unit: findImportColumn(headers, ["jedinica mjere", "jm", "jedinica"]),
    qty: findImportColumn(headers, ["kolicina", "quantity"]),
    price: findImportColumn(headers, ["jedinicna cijena", "cijena", "price"]),
  };
  let currentCategory = "Uvezene stavke";
  const importedRows = [];
  grid.slice(headerIndex + 1).forEach((cells) => {
    const get = (index) => index >= 0 ? String(cells[index] ?? "").trim() : "";
    const populated = cells.filter((value) => String(value ?? "").trim());
    const first = get(0);
    if (columns.category < 0 && populated.length === 1 && (/^[IVXLCDM]+\s*-\s*.+/i.test(first) || !/^\d+(?:\.\d+)*$/.test(first))) {
      currentCategory = first.replace(/^[IVXLCDM]+\s*-\s*/i, "").trim() || currentCategory;
      return;
    }
    const description = get(columns.description);
    const itemCode = get(columns.itemCode);
    if (!description || normalizeImportHeader(first) === "ukupno") return;
    importedRows.push({
      category: get(columns.category) || currentCategory,
      itemCode,
      description,
      description2: get(columns.description2),
      unit: get(columns.unit),
      qty: get(columns.qty) || "1",
      price: get(columns.price) || "0",
      altPrice1: "", altPrice2: "", altPrice3: "", altDescription: "",
    });
  });
  if (!importedRows.length) throw new Error("Nisu pronađene stavke za uvoz.");
  return { fileName, rows: importedRows, altLabels: null };
}

async function inflateZipEntry(bytes, method) {
  if (method === 0) return bytes;
  if (method !== 8 || typeof DecompressionStream === "undefined") throw new Error("Preglednik ne može otvoriti ovaj .xlsx format.");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readXlsxEntries(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error(".xlsx datoteka nije ispravna.");
  const entryCount = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder("utf-8");
  const entries = new Map();
  for (let index = 0; index < entryCount; index += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLength));
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const inflated = await inflateZipEntry(bytes.slice(dataStart, dataStart + compressedSize), method);
    entries.set(name, decoder.decode(inflated));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function parseXlsxImport(file) {
  const entries = await readXlsxEntries(await file.arrayBuffer());
  const sharedXml = entries.get("xl/sharedStrings.xml");
  const shared = [];
  if (sharedXml) {
    const doc = new DOMParser().parseFromString(sharedXml, "application/xml");
    Array.from(doc.getElementsByTagNameNS("*", "si")).forEach((item) => {
      shared.push(Array.from(item.getElementsByTagNameNS("*", "t")).map((el) => el.textContent || "").join(""));
    });
  }
  const sheetName = Array.from(entries.keys()).filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)).sort()[0];
  if (!sheetName) throw new Error("Excel datoteka nema radni list.");
  const sheetDoc = new DOMParser().parseFromString(entries.get(sheetName), "application/xml");
  const grid = Array.from(sheetDoc.getElementsByTagNameNS("*", "row")).map((rowEl) => {
    const cells = [];
    Array.from(rowEl.getElementsByTagNameNS("*", "c")).forEach((cell) => {
      const ref = cell.getAttribute("r") || "A1";
      const letters = ref.match(/[A-Z]+/i)?.[0]?.toUpperCase() || "A";
      let column = 0;
      for (const letter of letters) column = column * 26 + letter.charCodeAt(0) - 64;
      const type = cell.getAttribute("t") || "";
      const valueEl = cell.getElementsByTagNameNS("*", "v")[0];
      const inlineText = Array.from(cell.getElementsByTagNameNS("*", "t")).map((el) => el.textContent || "").join("");
      const raw = valueEl?.textContent || inlineText || "";
      cells[column - 1] = type === "s" ? (shared[Number(raw)] ?? "") : raw;
    });
    return cells;
  });
  return worksheetGridToImport(grid, file.name);
}

async function readImportFile(file) {
  if (/\.pdf$/i.test(file.name)) {
    const response = await fetch("/api/import-pdf", {
      method: "POST",
      headers: {
        "Content-Type": "application/pdf",
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: file,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        pdf_needs_ocr: "PDF je skeniran i zahtijeva OCR prepoznavanje teksta.",
        pdf_no_rows: "U PDF-u nisu pronađene stavke sa jedinicom mjere i količinom.",
        pdf_too_large: "PDF je veći od dozvoljenih 20 MB.",
        invalid_pdf: "Odabrana datoteka nije ispravan PDF.",
        pdf_reader_missing: "PDF čitač nije dostupan na serveru.",
      };
      throw new Error(messages[result.error] || "PDF nije moguće obraditi.");
    }
    return result;
  }
  if (/\.xlsx$/i.test(file.name)) {
    const response = await fetch("/api/import-xlsx", {
      method: "POST",
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: file,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const messages = {
        xlsx_header_missing: "Nije pronađen red zaglavlja sa kolonom Opis.",
        xlsx_no_rows: "U Excel dokumentu nisu pronađene stavke za uvoz.",
        xlsx_no_sheet: "Excel dokument nema radni list.",
        xlsx_too_large: "Excel dokument je veći od dozvoljenih 20 MB.",
        invalid_xlsx: "Odabrana datoteka nije ispravan .xlsx dokument.",
      };
      throw new Error(messages[result.error] || "Excel dokument nije moguće obraditi.");
    }
    return result;
  }
  const text = await file.text();
  const trimmed = text.trimStart();
  if (trimmed.startsWith("<?xml") || trimmed.includes("<Workbook")) {
    return parseSpreadsheetXmlImport(text, file.name);
  }
  if (/\.(csv|txt)$/i.test(file.name)) return parseCsvImport(text, file.name);
  throw new Error("Ovaj format nije podržan. Za Excel koristi .xlsx (u Excelu: Sačuvaj kao → Excel radna knjiga .xlsx), a može i PDF ili CSV.");
}

function renderImportSummary(result) {
  if (!importSummaryEl) return;
  const categoryCounts = new Map();
  result.rows.forEach((row) => categoryCounts.set(row.category, (categoryCounts.get(row.category) || 0) + 1));
  const total = result.rows.reduce((sum, row) => round2(sum + round2(toNum(row.qty) * round2(toNum(row.price)))), 0);
  const warningCount = result.rows.filter((row) => !String(row.description || "").trim() || !String(row.unit || "").trim() || toNum(row.qty) <= 0).length;
  importSummaryEl.innerHTML = `
    <div class="import-summary-grid">
      <div class="import-summary-stat"><span>Datoteka</span><strong>${escapeHtml(result.fileName)}</strong></div>
      <div class="import-summary-stat"><span>Pronađene stavke</span><strong>${result.rows.length}</strong></div>
      <div class="import-summary-stat"><span>Ukupna vrijednost</span><strong>${formatBam(total)}</strong></div>
      <div class="import-summary-stat${warningCount ? " has-warning" : ""}"><span>Za provjeru</span><strong>${warningCount}</strong></div>
    </div>
    <p class="import-category-list"><strong>Kategorije:</strong> ${Array.from(categoryCounts, ([name, count]) => `${escapeHtml(name)} (${count})`).join(", ")}</p>
    <div class="import-preview-wrap">
      <table class="import-preview-table">
        <thead><tr><th>R. br.</th><th>Kategorija</th><th>Opis</th><th>J. mjere</th><th>Količina</th><th></th></tr></thead>
        <tbody>${result.rows.map((row, index) => `
          <tr class="${!String(row.description || "").trim() || !String(row.unit || "").trim() || toNum(row.qty) <= 0 ? "import-row-warning" : ""}">
            <td><input data-import-index="${index}" data-import-field="itemCode" value="${escapeAttr(row.itemCode)}" aria-label="Redni broj" /></td>
            <td><input data-import-index="${index}" data-import-field="category" value="${escapeAttr(row.category)}" aria-label="Kategorija" /></td>
            <td><textarea data-import-index="${index}" data-import-field="description" aria-label="Opis">${escapeHtml(row.description)}</textarea></td>
            <td><input data-import-index="${index}" data-import-field="unit" value="${escapeAttr(row.unit)}" aria-label="Jedinica mjere" /></td>
            <td><input data-import-index="${index}" data-import-field="qty" value="${escapeAttr(row.qty)}" aria-label="Količina" /></td>
            <td><button type="button" data-remove-import-row="${index}" aria-label="Ukloni stavku">Ukloni</button></td>
          </tr>`).join("")}</tbody>
      </table>
    </div>
  `;
}

function applyPendingImport() {
  if (!pendingImport) return;
  const mode = document.querySelector('input[name="importMode"]:checked')?.value || "new";
  if (mode === "new") {
    createTender();
    const importedName = pendingImport.source === "analysis"
      ? String(pendingImport.fileName || "")
      : String(pendingImport.fileName || "").replace(/\.[^.]+$/, "");
    if (tenderNameInput) tenderNameInput.value = importedName;
  }
  if (mode === "replace" || mode === "new") {
    rows = [];
    categories = [];
    categoryDiscounts = {};
    nextRowId = 1;
  }
  pendingImport.rows.forEach((source) => {
    const category = normalizeCategory(source.category);
    if (!categories.includes(category)) categories.push(category);
    if (!(category in categoryDiscounts)) categoryDiscounts[category] = "0";
    rows.push({
      id: nextRowId++, category,
      itemCode: normalizeItemCode(source.itemCode),
      description: source.description || "",
      description2: source.description2 || "",
      unit: source.unit || "",
      qty: String(source.qty ?? "1"),
      price: String(source.price ?? "0"),
      altPrice1: String(source.altPrice1 ?? ""),
      altPrice2: String(source.altPrice2 ?? ""),
      altPrice3: String(source.altPrice3 ?? ""),
      altDescription: source.altDescription || "",
      materials: normalizeMaterialEntries([]),
    });
  });
  if (pendingImport.altLabels) applyAltColumnLabels(pendingImport.altLabels);
  if (pendingImport.source === "analysis" && pendingImport.analysisId) {
    const activeTender = allTenders.find((t) => t.id === activeTenderId);
    if (activeTender) activeTender.analysisId = Number(pendingImport.analysisId);
  }
  renderCategoryList();
  renderTable();
  syncPrintMeta();
  saveState();
  importDialog?.close();
  if (typeof window.showToast === "function") window.showToast(`Uvezeno ${pendingImport.rows.length} stavki.`, "success");
  pendingImport = null;
}

function downloadImportTemplate() {
  const header = ["Kategorija", "R. Br.", "Opis", "Opis 2", "Jedinica mjere", "Kolicina", "Jedinicna cijena"];
  const examples = [
    ["Pripremni radovi", "1", "Primjer stavke", "Dodatni opis", "kom", 1, 100],
    ["Pripremni radovi", "2", "Druga stavka", "", "m2", 10, 25.5],
  ];
  const cell = (value, style) => (typeof value === "number"
    ? `<Cell ss:StyleID="${style}"><Data ss:Type="Number">${value}</Data></Cell>`
    : `<Cell ss:StyleID="${style}"><Data ss:Type="String">${escapeHtml(String(value))}</Data></Cell>`);
  const border = '<Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/></Borders>';
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" xmlns:x="urn:schemas-microsoft-com:office:excel">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Calibri" ss:Size="11"/></Style>
  <Style ss:ID="sHead"><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/><Interior ss:Color="#DCEAF8" ss:Pattern="Solid"/>${border}</Style>
  <Style ss:ID="sText"><Alignment ss:Vertical="Top" ss:WrapText="1"/>${border}</Style>
  <Style ss:ID="sNum"><Alignment ss:Horizontal="Right" ss:Vertical="Top"/>${border}<NumberFormat ss:Format="#,##0.00"/></Style>
 </Styles>
 <Worksheet ss:Name="Stavke">
  <Table>
   <Column ss:Width="130"/><Column ss:Width="50"/><Column ss:Width="320"/><Column ss:Width="160"/><Column ss:Width="80"/><Column ss:Width="70"/><Column ss:Width="95"/>
   <Row ss:Height="30">${header.map((h) => cell(h, "sHead")).join("")}</Row>
   ${examples.map((r) => `<Row>${r.map((v) => cell(v, typeof v === "number" ? "sNum" : "sText")).join("")}</Row>`).join("\n   ")}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>
 </Worksheet>
</Workbook>`;
  return downloadXlsx(xml, "sablon-za-uvoz-stavki.xlsx", downloadImportTemplateBtn);
}

function currentStatePayload() {
  return {
    categories,
    categoryDiscounts,
    rows,
    nextRowId,
    reductionScenarios,
    nextReductionScenarioId,
    categoryReductionScenarios,
    nextCategoryReductionScenarioId,
    tenderName: tenderNameInput ? tenderNameInput.value : "",
    offerNumber: offerNumberInput ? offerNumberInput.value : "",
    vatRate: vatRateInput ? vatRateInput.value : "17",
    altColumnLabels: getAltColumnLabels(),
  };
}

function emptyTenderState() {
  return {
    categories: [],
    categoryDiscounts: {},
    rows: [],
    nextRowId: 1,
    reductionScenarios: [
      { id: 1, name: "Scenarij 1", rate: "5" },
      { id: 2, name: "Scenarij 2", rate: "10" },
      { id: 3, name: "Scenarij 3", rate: "15" },
    ],
    nextReductionScenarioId: 4,
    categoryReductionScenarios: [
      { id: 1, name: "Kategorijski scenarij 1", rates: {} },
      { id: 2, name: "Kategorijski scenarij 2", rates: {} },
    ],
    nextCategoryReductionScenarioId: 3,
    tenderName: "",
    offerNumber: "",
    vatRate: "17",
    altColumnLabels: { ...DEFAULT_ALT_COLUMN_LABELS },
  };
}

function getAltColumnLabels() {
  return {
    altPrice1: altPrice1LabelInput?.value?.trim() || DEFAULT_ALT_COLUMN_LABELS.altPrice1,
    altTotal1: altTotal1LabelInput?.value?.trim() || DEFAULT_ALT_COLUMN_LABELS.altTotal1,
    altPrice2: altPrice2LabelInput?.value?.trim() || DEFAULT_ALT_COLUMN_LABELS.altPrice2,
    altTotal2: altTotal2LabelInput?.value?.trim() || DEFAULT_ALT_COLUMN_LABELS.altTotal2,
    altPrice3: altPrice3LabelInput?.value?.trim() || DEFAULT_ALT_COLUMN_LABELS.altPrice3,
    altTotal3: altTotal3LabelInput?.value?.trim() || DEFAULT_ALT_COLUMN_LABELS.altTotal3,
  };
}

function applyAltColumnLabels(labels) {
  const nextLabels = { ...DEFAULT_ALT_COLUMN_LABELS, ...(labels && typeof labels === "object" ? labels : {}) };
  if (altPrice1LabelInput) altPrice1LabelInput.value = String(nextLabels.altPrice1 || DEFAULT_ALT_COLUMN_LABELS.altPrice1);
  if (altTotal1LabelInput) altTotal1LabelInput.value = String(nextLabels.altTotal1 || DEFAULT_ALT_COLUMN_LABELS.altTotal1);
  if (altPrice2LabelInput) altPrice2LabelInput.value = String(nextLabels.altPrice2 || DEFAULT_ALT_COLUMN_LABELS.altPrice2);
  if (altTotal2LabelInput) altTotal2LabelInput.value = String(nextLabels.altTotal2 || DEFAULT_ALT_COLUMN_LABELS.altTotal2);
  if (altPrice3LabelInput) altPrice3LabelInput.value = String(nextLabels.altPrice3 || DEFAULT_ALT_COLUMN_LABELS.altPrice3);
  if (altTotal3LabelInput) altTotal3LabelInput.value = String(nextLabels.altTotal3 || DEFAULT_ALT_COLUMN_LABELS.altTotal3);
}

function newTenderLabel() {
  return `Tender ${allTenders.length + 1}`;
}

function saveStorageBundle() {
  const payload = {
    allTenders,
    activeTenderId,
  };
  safeLocalStorageSet(STORAGE_KEY, JSON.stringify(payload));
  setSaveStatus("saving");
  const remotePayload = {
    ...payload,
    _allowEmptyOverwrite: bundleTotalRows(payload) === 0,
  };
  if (remoteSaveTimer) {
    clearTimeout(remoteSaveTimer);
  }
  remoteSaveTimer = setTimeout(() => {
    pushRemoteState(remotePayload);
  }, 250);
}

function applyCurrentStateToActiveTender() {
  if (!activeTenderId) return;
  const tender = allTenders.find((t) => t.id === activeTenderId);
  if (!tender) return;
  tender.state = currentStatePayload();
  tender.updatedAt = new Date().toISOString();
  tender.label = (tender.state.tenderName || tender.label || "Tender").trim();
}

function saveState() {
  applyCurrentStateToActiveTender();
  saveStorageBundle();
  scheduleTenderListRender();
}

function scheduleTenderListRender() {
  if (tenderListRenderPending) return;
  tenderListRenderPending = true;
  requestAnimationFrame(() => {
    tenderListRenderPending = false;
    renderTendersList();
  });
}

function applyStateToUI(state) {
  categories = Array.isArray(state.categories) ? state.categories.map((v) => String(v || "").trim()).filter(Boolean) : [];
  categoryDiscounts = state.categoryDiscounts && typeof state.categoryDiscounts === "object" ? state.categoryDiscounts : {};
  rows = Array.isArray(state.rows) ? state.rows.map((row) => ({
    ...row,
    itemCode: normalizeItemCode(row?.itemCode),
    description2: String(row?.description2 ?? ""),
    altPrice1: String(row?.altPrice1 ?? ""),
    altPrice2: String(row?.altPrice2 ?? ""),
    altPrice3: String(row?.altPrice3 ?? ""),
    altDescription: String(row?.altDescription ?? ""),
    materials: normalizeMaterialEntries(row?.materials),
  })) : [];
  nextRowId = Number.isFinite(state.nextRowId) ? state.nextRowId : 1;
  reductionScenarios = Array.isArray(state.reductionScenarios) ? state.reductionScenarios : [];
  nextReductionScenarioId = Number.isFinite(state.nextReductionScenarioId) ? state.nextReductionScenarioId : 1;
  categoryReductionScenarios = Array.isArray(state.categoryReductionScenarios) ? state.categoryReductionScenarios : [];
  nextCategoryReductionScenarioId = Number.isFinite(state.nextCategoryReductionScenarioId) ? state.nextCategoryReductionScenarioId : 1;
  applyAltColumnLabels(state.altColumnLabels);
  if (tenderNameInput) tenderNameInput.value = typeof state.tenderName === "string" ? state.tenderName : "";
  if (offerNumberInput) offerNumberInput.value = typeof state.offerNumber === "string" ? state.offerNumber : "";
  if (vatRateInput) vatRateInput.value = state.vatRate != null ? String(state.vatRate) : "17";
  syncPrintMeta();
}

function syncPrintMeta() {
  if (printTenderNameEl) {
    const value = (tenderNameInput?.value || "").trim();
    printTenderNameEl.textContent = value || "-";
  }
  if (printOfferNumberEl) {
    const value = (offerNumberInput?.value || "").trim();
    printOfferNumberEl.textContent = value || "-";
  }
  if (printVatRateEl) {
    const value = (vatRateInput?.value || "").trim();
    printVatRateEl.textContent = value || "17";
  }
}

function switchTender(tenderId) {
  if (!tenderId || tenderId === activeTenderId) return;
  applyCurrentStateToActiveTender();
  const tender = allTenders.find((t) => t.id === tenderId);
  if (!tender) return;
  activeTenderId = tenderId;
  applyStateToUI(tender.state || emptyTenderState());
  renderCategoryList();
  renderTable();
  renderTendersList();
  saveStorageBundle();
}

function createTender() {
  saveState();
  const id = `t-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const tender = {
    id,
    label: newTenderLabel(),
    updatedAt: new Date().toISOString(),
    state: emptyTenderState(),
  };
  allTenders.unshift(tender);
  activeTenderId = id;
  applyStateToUI(tender.state);
  renderCategoryList();
  renderTable();
  renderTendersList();
  saveStorageBundle();
}

function duplicateTender(tenderId) {
  applyCurrentStateToActiveTender();
  const source = allTenders.find((tender) => tender.id === tenderId);
  if (!source) return;
  const id = `t-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const state = JSON.parse(JSON.stringify(source.state || emptyTenderState()));
  state.tenderName = `${state.tenderName || source.label || "Tender"} - kopija`;
  const copy = { id, label: state.tenderName, updatedAt: new Date().toISOString(), state };
  allTenders.unshift(copy);
  activeTenderId = id;
  applyStateToUI(state);
  renderCategoryList();
  renderTable();
  renderTendersList();
  saveStorageBundle();
}

function deleteTender(tenderId) {
  const tender = allTenders.find((t) => t.id === tenderId);
  const label = tender?.label || "Tender";
  if (!window.confirm(`Obrisati tender "${label}"?`)) return;
  allTenders = allTenders.filter((t) => t.id !== tenderId);
  if (activeTenderId === tenderId) {
    activeTenderId = allTenders[0]?.id || null;
    const next = allTenders.find((t) => t.id === activeTenderId);
    applyStateToUI(next?.state || emptyTenderState());
    renderCategoryList();
    renderTable();
  }
  renderTendersList();
  saveStorageBundle();
}

function renderTendersList() {
  if (!tendersListEl) return;
  tendersListEl.innerHTML = "";
  allTenders.forEach((tender) => {
    const row = document.createElement("div");
    row.className = `tender-row${tender.id === activeTenderId ? " active" : ""}`;
    const name = tender.state?.tenderName?.trim() || tender.label || "Tender";
    row.innerHTML = `
      <div class="tender-meta">
        <strong>${escapeHtml(name)}</strong>
        <small>${escapeHtml(tender.state?.offerNumber || "")}</small>
      </div>
      <div class="tender-actions">
        <button type="button" data-action="open-tender" data-tender-id="${escapeAttr(tender.id)}">Otvori</button>
        <button type="button" data-action="duplicate-tender" data-tender-id="${escapeAttr(tender.id)}">Kopiraj</button>
        <button type="button" data-action="delete-tender" data-tender-id="${escapeAttr(tender.id)}">Obrisi</button>
      </div>
    `;
    tendersListEl.appendChild(row);
  });
}

function loadState() {
  const raw = safeLocalStorageGet(STORAGE_KEY);
  if (!raw) {
    const id = `t-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    allTenders = [{ id, label: "Tender 1", updatedAt: new Date().toISOString(), state: emptyTenderState() }];
    activeTenderId = id;
    applyStateToUI(allTenders[0].state);
    return;
  }

  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.allTenders) && parsed.allTenders.length) {
      allTenders = parsed.allTenders;
      activeTenderId = parsed.activeTenderId || allTenders[0].id;
      const active = allTenders.find((t) => t.id === activeTenderId) || allTenders[0];
      activeTenderId = active.id;
      applyStateToUI(active.state || emptyTenderState());
      return;
    }
    // Backward compatibility for old single-tender format
    const id = `t-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    allTenders = [{ id, label: "Tender 1", updatedAt: new Date().toISOString(), state: parsed }];
    activeTenderId = id;
    applyStateToUI(parsed);
  } catch {
    const id = `t-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    allTenders = [{ id, label: "Tender 1", updatedAt: new Date().toISOString(), state: emptyTenderState() }];
    activeTenderId = id;
    applyStateToUI(allTenders[0].state);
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

function rowNet(row) {
  const qty = toNum(row.qty);
  const price = round2(toNum(row.price));
  return round2(qty * price);
}

function rowAltTotal(row, field) {
  const qty = toNum(row?.qty);
  const price = round2(toNum(row?.[field]));
  return round2(qty * price);
}

function normalizeMaterialEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [{ id: `mat-${Date.now()}-${Math.floor(Math.random() * 100000)}`, name: "", price: "" }];
  }
  return entries.map((entry, index) => ({
    id: String(entry?.id || `mat-${Date.now()}-${index}-${Math.floor(Math.random() * 100000)}`),
    name: String(entry?.name ?? ""),
    price: String(entry?.price ?? ""),
  }));
}

function materialMarkupValue(entry, rate) {
  return round2(round2(toNum(entry?.price)) * (1 + rate / 100));
}

function renderMaterialsCell(row, toneClass = "") {
  const entries = normalizeMaterialEntries(row?.materials);
  row.materials = entries;
  const headerHtml = MATERIAL_MARKUP_RATES.map((rate) => `<span>+${rate}%</span>`).join("");
  const bodyHtml = entries.map((entry) => `
    <div class="material-entry" data-material-id="${escapeAttr(entry.id)}">
      <input data-material-field="name" type="text" value="${escapeAttr(entry.name)}" placeholder="Materijal" />
      <input data-material-field="price" type="text" inputmode="decimal" value="${escapeAttr(formatPriceInput(entry.price))}" placeholder="Cijena" />
      ${MATERIAL_MARKUP_RATES.map((rate) => `<span>${formatBam(materialMarkupValue(entry, rate))}</span>`).join("")}
      <button type="button" data-action="remove-material-entry">X</button>
    </div>
  `).join("");
  const totals = MATERIAL_MARKUP_RATES.map((rate) =>
    round2(entries.reduce((acc, entry) => acc + materialMarkupValue(entry, rate), 0))
  );
  const baseTotal = round2(entries.reduce((acc, entry) => acc + round2(toNum(entry?.price)), 0));
  return `
    <div class="materials-cell-box ${toneClass}">
      <div class="material-entry material-entry-head">
        <span>Naziv</span>
        <span>Cijena</span>
        ${headerHtml}
        <span>Akcija</span>
      </div>
      <div class="materials-zebra-wrap">
      ${bodyHtml}
      </div>
      <div class="material-entry material-entry-total">
        <strong>Ukupno</strong>
        <strong>${formatBam(baseTotal)}</strong>
        ${totals.map((total) => `<strong>${formatBam(total)}</strong>`).join("")}
        <button type="button" data-action="add-material-entry">+</button>
      </div>
    </div>
  `;
}

function formatRowNetDisplay(row) {
  const qtyEmpty = String(row?.qty ?? "").trim() === "";
  const priceEmpty = String(row?.price ?? "").trim() === "";
  if (qtyEmpty && priceEmpty) {
    return "";
  }
  return formatBam(rowNet(row));
}

function formatAltTotalDisplay(row, field) {
  const qtyEmpty = String(row?.qty ?? "").trim() === "";
  const priceEmpty = String(row?.[field] ?? "").trim() === "";
  if (qtyEmpty && priceEmpty) {
    return "";
  }
  return formatBam(rowAltTotal(row, field));
}

function normalizeItemCode(value) {
  const text = String(value ?? "").trim().replace(/\s+/g, "");
  if (!text) return "";
  if (!/^\d+(?:\.\d+)*$/.test(text)) return "";
  return text;
}

function ensureCategoryRowCodes(categoryRows) {
  let fallback = 1;
  const usedCodes = new Set();
  categoryRows.forEach((row) => {
    const normalized = normalizeItemCode(row.itemCode);
    if (normalized && !usedCodes.has(normalized)) {
      row.itemCode = normalized;
      usedCodes.add(normalized);
      return;
    }
    while (usedCodes.has(String(fallback))) {
      fallback += 1;
    }
    row.itemCode = String(fallback);
    usedCodes.add(row.itemCode);
    fallback += 1;
  });
}

function nextTopLevelItemCode(categoryRows) {
  let maxTopLevel = 0;
  categoryRows.forEach((row) => {
    const code = normalizeItemCode(row.itemCode);
    if (!code || code.includes(".")) return;
    const value = Number(code);
    if (Number.isFinite(value) && value > maxTopLevel) {
      maxTopLevel = value;
    }
  });
  return String(maxTopLevel + 1);
}

function nextSubItemCode(categoryRows, parentCode) {
  const base = normalizeItemCode(parentCode);
  if (!base) return "";
  const pattern = new RegExp(`^${base.replace(/\./g, "\\.")}\\.(\\d+)$`);
  let maxChild = 0;
  categoryRows.forEach((row) => {
    const code = normalizeItemCode(row.itemCode);
    if (!code) return;
    const match = code.match(pattern);
    if (!match) return;
    const child = Number(match[1]);
    if (Number.isFinite(child) && child > maxChild) {
      maxChild = child;
    }
  });
  return `${base}.${maxChild + 1}`;
}

function preserveViewportWhile(action) {
  const x = window.scrollX || window.pageXOffset || 0;
  const y = window.scrollY || window.pageYOffset || 0;
  action();
  window.scrollTo(x, y);
}

function normalizeCalcTableStructure() {
  const calcTable = document.getElementById("calcTable");
  if (!calcTable) return;

  // Force explicit column widths because the first header row uses colspan.
  const desiredWidths = ["90px", "360px", "340px", "760px", "110px", "90px", "130px", "130px", "130px", "130px", "130px", "130px", "130px", "130px", "220px", "180px"];
  let colgroup = calcTable.querySelector("colgroup");
  if (!colgroup) {
    colgroup = document.createElement("colgroup");
    desiredWidths.forEach((width) => {
      const col = document.createElement("col");
      col.style.width = width;
      colgroup.appendChild(col);
    });
    calcTable.insertBefore(colgroup, calcTable.firstChild);
  } else {
    const cols = Array.from(colgroup.querySelectorAll("col"));
    if (cols.length === desiredWidths.length) {
      cols.forEach((col, idx) => {
        col.style.width = desiredWidths[idx];
      });
    }
  }

  const specTitleCell = calcTable.querySelector("thead tr.spec-title th");
  if (specTitleCell) {
    specTitleCell.colSpan = altPricesVisible() ? 16 : 10;
  }

  const headerRow = calcTable.querySelector("thead tr:not(.spec-title)");
  if (!headerRow) return;
  const firstHeader = headerRow.querySelector("th:first-child");
  if (firstHeader) {
    firstHeader.textContent = "R. Br.";
  }
  const rabatHeader = Array.from(headerRow.querySelectorAll("th")).find((th) =>
    th.textContent && th.textContent.trim().toLowerCase().includes("rabat")
  );
  if (rabatHeader) {
    rabatHeader.remove();
  }
}

function renderCategoryList() {
  categoryListEl.innerHTML = "";
  const label = document.createElement("span");
  label.textContent = "Aktivne kategorije:";
  categoryListEl.appendChild(label);

  categories.forEach((category) => {
    const chip = document.createElement("span");
    chip.className = "category-chip";

    const name = document.createElement("span");
    name.textContent = category;

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "category-delete-btn";
    delBtn.setAttribute("data-action", "delete-category");
    delBtn.setAttribute("data-category", category);
    delBtn.textContent = "Obrisi";

    chip.appendChild(name);
    chip.appendChild(delBtn);
    categoryListEl.appendChild(chip);
  });
}

function orderedCategories() {
  const extras = Array.from(new Set(rows.map((r) => normalizeCategory(r.category))))
    .filter((category) => !categories.includes(category));
  return [...categories, ...extras];
}

function getCategoryDiscountRate(category) {
  const raw = categoryDiscounts[category] ?? "0";
  return Math.min(100, Math.max(0, toNum(raw)));
}

function setCategoryDiscount(category, value) {
  categoryDiscounts[category] = String(value ?? "");
}

function syncCategoryReductionScenarioRates(categoriesInOrder) {
  categoryReductionScenarios.forEach((scenario) => {
    categoriesInOrder.forEach((category) => {
      if (!(category in scenario.rates)) {
        scenario.rates[category] = "0";
      }
    });
    Object.keys(scenario.rates).forEach((category) => {
      if (!categoriesInOrder.includes(category)) {
        delete scenario.rates[category];
      }
    });
  });
}

function computeCategoryTotals(categoriesInOrder) {
  const baseTotals = new Map();
  const adjustedTotals = new Map();

  categoriesInOrder.forEach((category) => {
    const baseTotal = rows
      .filter((row) => normalizeCategory(row.category) === category)
      .reduce((acc, row) => acc + rowNet(row), 0);
    const adjustedTotal = round2(round2(baseTotal) * (1 - getCategoryDiscountRate(category) / 100));
    baseTotals.set(category, round2(baseTotal));
    adjustedTotals.set(category, adjustedTotal);
  });

  return { baseTotals, adjustedTotals };
}

function computeFixedBaseNet() {
  const categoriesInOrder = orderedCategories();
  const { baseTotals } = computeCategoryTotals(categoriesInOrder);
  return Array.from(baseTotals.values()).reduce((acc, v) => acc + v, 0);
}

function isParentRow(row) {
  const code = normalizeItemCode(row?.itemCode);
  if (!code) return false;
  const category = normalizeCategory(row?.category);
  const childPrefix = `${code}.`;
  return rows.some((candidate) => candidate.id !== row.id
    && normalizeCategory(candidate.category) === category
    && normalizeItemCode(candidate.itemCode).startsWith(childPrefix));
}

function isNonPricedRow(row) {
  return !String(row?.qty ?? "").trim()
    && !String(row?.price ?? "").trim();
}

function isRowIncomplete(row) {
  if (!String(row?.description || "").trim()) return true;
  // Parent/group rows and explicitly non-priced descriptive rows are valid.
  if (isParentRow(row) || isNonPricedRow(row)) return false;
  return !String(row?.qty ?? "").trim()
    || !String(row?.price ?? "").trim();
}

function rowSearchText(row) {
  const materialText = normalizeMaterialEntries(row?.materials)
    .map((entry) => `${entry.name} ${entry.price}`)
    .join(" ");
  return [
    row?.itemCode,
    row?.description,
    row?.description2,
    row?.category,
    row?.unit,
    row?.altDescription,
    materialText,
  ].join(" ").toLocaleLowerCase("bs");
}

function updateRowPresentation(tr, row) {
  if (!tr || !row) return;
  const parent = isParentRow(row);
  const nonPriced = isNonPricedRow(row);
  const incomplete = isRowIncomplete(row);
  tr.dataset.search = rowSearchText(row);
  tr.dataset.incomplete = incomplete ? "true" : "false";
  tr.classList.toggle("is-incomplete", incomplete);
  const critical = !String(row.description || "").trim()
    || (!parent && !nonPriced && (!String(row.unit || "").trim() || toNum(row.qty) <= 0));
  const status = critical ? "critical" : parent ? "group" : nonPriced ? "no-price" : incomplete ? "warning" : "complete";
  tr.dataset.rowStatus = status;
  const badge = tr.querySelector(".row-status-badge");
  if (badge) {
    badge.className = `row-status-badge is-${status}`;
    badge.textContent = status === "complete" ? "Kompletna" : status === "group" ? "Grupa" : status === "no-price" ? "Bez cijene" : status === "warning" ? "Provjeri" : "Nedostaje";
    badge.setAttribute("title", status === "group" || status === "no-price"
      ? "Opisna stavka bez vlastite cijene"
      : status === "complete" ? "Stavka je kompletna" : "Provjeri obavezna polja stavke");
  }
}

function updateQualitySummary() {
  if (!rowQualitySummaryEl) return;
  const incompleteCount = rows.filter(isRowIncomplete).length;
  rowQualitySummaryEl.classList.toggle("has-warnings", incompleteCount > 0);
  rowQualitySummaryEl.textContent = incompleteCount > 0
    ? `${rows.length} stavki · ${incompleteCount} nepotpunih`
    : `${rows.length} stavki · sve kompletne`;
}

function applyTableFilters() {
  const searchTerm = (itemSearchInput?.value || "").trim().toLocaleLowerCase("bs");
  const filter = itemFilterSelect?.value || "all";
  const categoryVisibility = new Map();

  rowsBody.querySelectorAll('tr[data-row-id]').forEach((tr) => {
    const category = tr.dataset.category || "";
    const matchesSearch = !searchTerm || (tr.dataset.search || "").includes(searchTerm);
    const incomplete = tr.dataset.incomplete === "true";
    const matchesFilter = filter === "all"
      || (filter === "incomplete" && incomplete)
      || (filter === "complete" && !incomplete);
    const matches = matchesSearch && matchesFilter;
    categoryVisibility.set(category, (categoryVisibility.get(category) || 0) + (matches ? 1 : 0));
    tr.classList.toggle("is-filtered-out", !matches || collapsedCategories.has(category));
  });

  const filtersActive = Boolean(searchTerm) || filter !== "all";
  rowsBody.querySelectorAll('tr.category-title-row').forEach((tr) => {
    const category = tr.dataset.category || "";
    const hasMatches = (categoryVisibility.get(category) || 0) > 0;
    tr.classList.toggle("is-filtered-out", filtersActive && !hasMatches);
    const button = tr.querySelector('[data-action="toggle-category"]');
    if (button) {
      const collapsed = collapsedCategories.has(category);
      button.textContent = collapsed ? "+" : "−";
      button.setAttribute("aria-expanded", collapsed ? "false" : "true");
      button.setAttribute("title", collapsed ? "Proširi kategoriju" : "Sažmi kategoriju");
    }
  });

  rowsBody.querySelectorAll('tr.category-subtotal-row').forEach((tr) => {
    const category = tr.dataset.category || "";
    const hasMatches = (categoryVisibility.get(category) || 0) > 0;
    tr.classList.toggle("is-filtered-out", collapsedCategories.has(category) || (filtersActive && !hasMatches));
  });
  updateQualitySummary();
}

function renderTable() {
  rowsBody.innerHTML = "";
  const categoriesInOrder = orderedCategories();
  syncCategoryReductionScenarioRates(categoriesInOrder);

  categoriesInOrder.forEach((category, index) => {
    if (!(category in categoryDiscounts)) {
      categoryDiscounts[category] = "0";
    }
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    ensureCategoryRowCodes(categoryRows);
    const categoryNet = categoryRows.reduce((acc, row) => acc + rowNet(row), 0);

    const titleRow = document.createElement("tr");
    titleRow.className = "category-title-row";
    titleRow.dataset.category = category;

    const titleCell = document.createElement("td");
    titleCell.colSpan = altPricesVisible() ? 15 : 9;
    const titleContent = document.createElement("div");
    titleContent.className = "category-title-content";
    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "category-toggle-btn";
    toggleBtn.setAttribute("data-action", "toggle-category");
    toggleBtn.setAttribute("data-category", category);
    const titleText = document.createElement("span");
    titleText.textContent = `${toRoman(index + 1)} - ${category.toUpperCase()}`;
    titleContent.append(toggleBtn, titleText);
    titleCell.appendChild(titleContent);

    const actionCell = document.createElement("td");
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.setAttribute("data-action", "add-in-category");
    addBtn.setAttribute("data-category", category);
    addBtn.textContent = "+ Stavka";
    actionCell.appendChild(addBtn);

    titleRow.appendChild(titleCell);
    titleRow.appendChild(actionCell);
    rowsBody.appendChild(titleRow);

    categoryRows.forEach((row, rowIndex) => {
      const materialsToneClass = rowIndex % 2 === 0 ? "materials-tone-a" : "materials-tone-b";
      const parent = isParentRow(row);
      const subitem = normalizeItemCode(row.itemCode).includes(".");
      const lockedPriceAttrs = parent
        ? ' readonly aria-readonly="true" title="Cijena se unosi u podstavke"'
        : "";
      const tr = document.createElement("tr");
      tr.setAttribute("data-row-id", String(row.id));
      tr.dataset.category = category;
      tr.classList.toggle("is-parent-item", parent);
      tr.classList.toggle("is-subitem", subitem);
      tr.innerHTML = `
        <td class="row-num"><input data-field="itemCode" type="text" value="${escapeAttr(row.itemCode || "")}" placeholder="1.1" /><span class="row-status-badge" aria-live="polite"></span></td>
        <td><textarea data-field="description" class="calc-description-input" rows="2" placeholder="Opis stavke">${escapeAttr(row.description)}</textarea></td>
        <td><textarea data-field="description2" class="calc-description-input" rows="2" placeholder="Opis 2">${escapeAttr(row.description2 ?? "")}</textarea></td>
        <td class="materials-cell">${renderMaterialsCell(row, materialsToneClass)}</td>
        <td><input data-field="unit" type="text" value="${escapeAttr(row.unit)}" placeholder="kom, m2..." /></td>
        <td><input data-field="qty" type="text" inputmode="decimal" value="${escapeAttr(row.qty)}" /></td>
        <td><input data-field="price" type="text" inputmode="decimal" value="${escapeAttr(formatPriceInput(row.price))}"${lockedPriceAttrs} /></td>
        <td class="row-net">${formatRowNetDisplay(row)}</td>
        <td class="calc-col-alt1"><input data-field="altPrice1" type="text" inputmode="decimal" value="${escapeAttr(formatPriceInput(row.altPrice1))}"${lockedPriceAttrs} /></td>
        <td class="row-alt-total calc-col-alt1" data-total-field="altPrice1">${formatAltTotalDisplay(row, "altPrice1")}</td>
        <td class="calc-col-alt2"><input data-field="altPrice2" type="text" inputmode="decimal" value="${escapeAttr(formatPriceInput(row.altPrice2))}"${lockedPriceAttrs} /></td>
        <td class="row-alt-total calc-col-alt2" data-total-field="altPrice2">${formatAltTotalDisplay(row, "altPrice2")}</td>
        <td class="calc-col-alt3"><input data-field="altPrice3" type="text" inputmode="decimal" value="${escapeAttr(formatPriceInput(row.altPrice3))}"${lockedPriceAttrs} /></td>
        <td class="row-alt-total calc-col-alt3" data-total-field="altPrice3">${formatAltTotalDisplay(row, "altPrice3")}</td>
        <td><textarea data-field="altDescription" class="calc-alt-description-input" rows="2" placeholder="Dodatni opis">${escapeAttr(row.altDescription ?? "")}</textarea></td>
        <td class="row-actions">
          <div class="row-actions-wrap">
            <button data-action="add-subitem" type="button">+ Podstavka</button>
            <button data-action="duplicate-row" type="button">Kopiraj</button>
            <button data-action="remove" type="button">Obrisi</button>
          </div>
        </td>
      `;
      updateRowPresentation(tr, row);
      rowsBody.appendChild(tr);
      const descriptionEl = tr.querySelector('textarea[data-field="description"]');
      if (descriptionEl) {
        autoResizeDescription(descriptionEl);
      }
      const description2El = tr.querySelector('textarea[data-field="description2"]');
      if (description2El) {
        autoResizeDescription(description2El);
      }
      const altDescriptionEl = tr.querySelector('textarea[data-field="altDescription"]');
      if (altDescriptionEl) {
        autoResizeDescription(altDescriptionEl);
      }
    });

    const categoryAltTotals = ALT_PRICE_FIELDS.map((field) =>
      round2(categoryRows.reduce((acc, row) => acc + rowAltTotal(row, field), 0))
    );
    const subtotalRow = document.createElement("tr");
    subtotalRow.className = "category-subtotal-row";
    subtotalRow.setAttribute("data-category", category);
    subtotalRow.innerHTML = `
      <td colspan="7">UKUPNO</td>
      <td class="category-subtotal-net">${formatBam(round2(round2(categoryNet) * (1 - getCategoryDiscountRate(category) / 100)))}</td>
      <td class="category-subtotal-alt calc-col-alt1"></td>
      <td class="category-subtotal-alt calc-col-alt1" data-alt-field="altPrice1">${formatBam(categoryAltTotals[0])}</td>
      <td class="category-subtotal-alt calc-col-alt2"></td>
      <td class="category-subtotal-alt calc-col-alt2" data-alt-field="altPrice2">${formatBam(categoryAltTotals[1])}</td>
      <td class="category-subtotal-alt calc-col-alt3"></td>
      <td class="category-subtotal-alt calc-col-alt3" data-alt-field="altPrice3">${formatBam(categoryAltTotals[2])}</td>
      <td></td>
      <td></td>
    `;
    rowsBody.appendChild(subtotalRow);
  });

  refreshComputedSections();
  applyTableFilters();
  updateAltPricesButton();
}

// Kolone "Cijene 1-3" (uporedne cijene) su početno sakrivene; izbor se pamti.
function altPricesVisible() {
  return !document.body.classList.contains("calc-alt-hidden");
}

function altPricesFilled() {
  return rows.some((row) => ALT_PRICE_FIELDS.some((field) => String(row?.[field] ?? "").trim() !== ""));
}

function updateAltPricesButton() {
  if (!altPricesBtn) return;
  const visible = altPricesVisible();
  altPricesBtn.setAttribute("aria-pressed", visible ? "true" : "false");
  altPricesBtn.textContent = visible ? "Sakrij cijene 1–3" : (altPricesFilled() ? "Cijene 1–3 •" : "Cijene 1–3");
  altPricesBtn.title = !visible && altPricesFilled()
    ? "Sakrivene kolone sadrže unesene cijene"
    : "Dodatne kolone za uporedne cijene (npr. ponude dobavljača)";
}

function setAltPricesVisible(visible) {
  document.body.classList.toggle("calc-alt-hidden", !visible);
  safeLocalStorageSet("tender_alt_prices", visible ? "1" : "0");
  const calcTable = document.getElementById("calcTable");
  const specTitleCell = calcTable?.querySelector("thead tr.spec-title th");
  if (specTitleCell) specTitleCell.colSpan = visible ? 16 : 10;
  calcTable?.querySelectorAll("tr.category-title-row > td:first-child").forEach((td) => { td.colSpan = visible ? 15 : 9; });
  updateAltPricesButton();
  resizeAllDescriptions();
}

function autoResizeDescription(el) {
  el.style.height = "auto";
  el.style.height = `${Math.max(el.scrollHeight, 46)}px`;
}

function resizeAllDescriptions() {
  const descriptionEls = document.querySelectorAll('#calcTable textarea');
  descriptionEls.forEach((el) => {
    if (!(el instanceof HTMLTextAreaElement)) return;
    autoResizeDescription(el);
  });
}

function renderDedicatedPrintTable() {
  const container = document.getElementById("printCalcTableWrap");
  if (!container) return;
  const categorySections = orderedCategories().map((category, categoryIndex) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    ensureCategoryRowCodes(categoryRows);
    const categoryNet = round2(round2(categoryRows.reduce((sum, row) => sum + rowNet(row), 0))
      * (1 - getCategoryDiscountRate(category) / 100));
    const detailRows = categoryRows.map((row) => {
      const nonPriced = isNonPricedRow(row);
      const parent = isParentRow(row);
      const subitem = normalizeItemCode(row.itemCode).includes(".");
      return `
        <tr class="${parent ? "print-parent-item" : ""} ${subitem ? "print-subitem" : ""}">
          <td class="print-col-code">${escapeHtml(row.itemCode || "")}</td>
          <td>${escapeHtml(row.description || "")}</td>
          <td>${escapeHtml(row.description2 || "")}</td>
          <td class="print-col-unit">${escapeHtml(row.unit || "")}</td>
          <td class="print-col-number">${escapeHtml(row.qty || "")}</td>
          <td class="print-col-number">${nonPriced ? "" : formatBam(round2(toNum(row.price)))}</td>
          <td class="print-col-number print-row-total">${nonPriced ? "" : formatBam(rowNet(row))}</td>
        </tr>`;
    }).join("");
    return `
      <tr class="print-category-row"><td colspan="7">${toRoman(categoryIndex + 1)} - ${escapeHtml(category.toUpperCase())}</td></tr>
      ${detailRows}
      <tr class="print-subtotal-row"><td colspan="6">UKUPNO</td><td>${formatBam(categoryNet)}</td></tr>`;
  }).join("");

  container.innerHTML = `
    <table class="print-calc-table">
      <colgroup>
        <col style="width:6%"><col style="width:38%"><col style="width:20%">
        <col style="width:7%"><col style="width:8%"><col style="width:10%"><col style="width:11%">
      </colgroup>
      <thead>
        <tr class="print-spec-title"><th colspan="7">SPECIFIKACIJA RADOVA</th></tr>
        <tr><th>R. br.</th><th>Opis</th><th>Opis 2</th><th>Jedinica mjere</th><th>Količina</th><th>Jedinična cijena</th><th>Iznos bez PDV-a</th></tr>
      </thead>
      <tbody>${categorySections}</tbody>
    </table>`;
}

function prepareCalculatorPrintLayout() {
  if (printLayoutPrepared) return;
  renderDedicatedPrintTable();
  const descriptionEls = document.querySelectorAll('#calcTable textarea');
  descriptionEls.forEach((el) => {
    if (!(el instanceof HTMLTextAreaElement)) return;
    const textValue = el.value || "";
    const printTextEl = document.createElement("div");
    printTextEl.className = "print-description-text";
    printTextEl.textContent = textValue;
    el.insertAdjacentElement("afterend", printTextEl);
    el.classList.add("print-hidden-control");
    el.dataset.prePrintHeight = el.style.height || "";
    el.style.height = "auto";
    el.style.minHeight = "0";
    el.style.overflow = "visible";
    el.style.height = `${Math.max(el.scrollHeight, 1)}px`;
  });
  printLayoutPrepared = true;
}

function restoreCalculatorPrintLayout() {
  if (!printLayoutPrepared) return;
  const descriptionEls = document.querySelectorAll('#calcTable textarea');
  descriptionEls.forEach((el) => {
    if (!(el instanceof HTMLTextAreaElement)) return;
    const nextEl = el.nextElementSibling;
    if (nextEl instanceof HTMLElement && nextEl.classList.contains("print-description-text")) {
      nextEl.remove();
    }
    el.classList.remove("print-hidden-control");
    if ("prePrintHeight" in el.dataset) {
      el.style.height = el.dataset.prePrintHeight || "";
      delete el.dataset.prePrintHeight;
    } else {
      el.style.height = "";
    }
    el.style.minHeight = "";
    el.style.overflow = "";
    autoResizeDescription(el);
  });
  printLayoutPrepared = false;
}

function renderGrandTotals(vatRate) {
  const categoriesInOrder = orderedCategories();
  const sumNet = categoriesInOrder.reduce((acc, category) => {
    const categoryBase = rows
      .filter((row) => normalizeCategory(row.category) === category)
      .reduce((inner, row) => inner + rowNet(row), 0);
    const categoryAdjusted = round2(round2(categoryBase) * (1 - getCategoryDiscountRate(category) / 100));
    return round2(acc + categoryAdjusted);
  }, 0);
  const sumVat = round2((sumNet * vatRate) / 100);
  const sumGross = round2(sumNet + sumVat);

  sumNetEl.textContent = formatBam(sumNet);
  sumVatEl.textContent = formatBam(sumVat);
  sumGrossEl.textContent = formatBam(sumGross);
  ALT_SUMMARY_FIELDS.forEach(({ field, netEl, vatEl, grossEl }) => {
    const altNet = round2(rows.reduce((acc, row) => acc + rowAltTotal(row, field), 0));
    const altVat = round2((altNet * vatRate) / 100);
    const altGross = round2(altNet + altVat);
    if (netEl) netEl.textContent = formatBam(altNet);
    if (vatEl) vatEl.textContent = formatBam(altVat);
    if (grossEl) grossEl.textContent = formatBam(altGross);
  });
  return { sumNet, sumVat, sumGross };
}

function refreshComputedSections() {
  const vatRate = Math.max(0, toNum(vatRateInput.value));
  const categoriesInOrder = orderedCategories();
  const { baseTotals, adjustedTotals } = computeCategoryTotals(categoriesInOrder);
  const fixedBaseNet = computeFixedBaseNet();

  Array.from(rowsBody.querySelectorAll('tr.category-subtotal-row')).forEach((rowEl) => {
    const category = rowEl.getAttribute("data-category") || "";
    const total = adjustedTotals.get(category) || 0;
    const cell = rowEl.querySelector(".category-subtotal-net");
    if (cell) {
      cell.textContent = formatBam(total);
    }
    ALT_PRICE_FIELDS.forEach((field) => {
      const altCell = rowEl.querySelector(`[data-alt-field="${field}"]`);
      if (!altCell) return;
      const altTotal = rows
        .filter((row) => normalizeCategory(row.category) === category)
        .reduce((acc, row) => acc + rowAltTotal(row, field), 0);
      altCell.textContent = formatBam(altTotal);
    });
  });

  renderGrandTotals(vatRate);
  renderReductionScenarios(fixedBaseNet);
  if (maxBasePriceByCategoryEl) {
    maxBasePriceByCategoryEl.textContent = formatBam(fixedBaseNet);
  }
  renderCategoryReductionScenarios(categoriesInOrder, baseTotals);
  saveState();
}

function renderReductionScenarios(maxBasePrice) {
  if (!reductionScenariosBody) return;
  if (maxBasePriceEl) {
    maxBasePriceEl.textContent = formatBam(maxBasePrice);
  }
  reductionScenariosBody.innerHTML = "";

  reductionScenarios.forEach((scenario, idx) => {
    const rate = Math.min(100, Math.max(0, toNum(scenario.rate)));
    const price = round2(maxBasePrice * (1 - rate / 100));
    const tr = document.createElement("tr");
    tr.setAttribute("data-scenario-id", String(scenario.id));
    tr.innerHTML = `
      <td>
        <input
          type="text"
          data-action="scenario-name"
          value="${escapeAttr(scenario.name || `Scenarij ${idx + 1}`)}"
        />
      </td>
      <td>
        <input
          type="text"
          inputmode="decimal"
          data-action="scenario-rate"
          value="${escapeAttr(scenario.rate)}"
        />
      </td>
      <td>${formatBam(price)}</td>
      <td><button type="button" data-action="remove-scenario">Obrisi</button></td>
    `;
    reductionScenariosBody.appendChild(tr);
  });
}

function categoryScenarioNetTotal(scenario, categoriesInOrder, baseTotals) {
  return categoriesInOrder.reduce((acc, category) => {
    const categoryNet = baseTotals.get(category) || 0;
    const rate = Math.min(100, Math.max(0, toNum(scenario.rates[category] ?? "0")));
    return round2(acc + round2(categoryNet * (1 - rate / 100)));
  }, 0);
}

function renderCategoryReductionScenarios(categoriesInOrder, baseTotals) {
  if (!categoryReductionScenariosBody || !categoryReductionScenariosHeadRow) return;
  syncCategoryReductionScenarioRates(categoriesInOrder);

  categoryReductionScenariosHeadRow.innerHTML = "";
  const headScenario = document.createElement("th");
  headScenario.textContent = "Scenarij";
  categoryReductionScenariosHeadRow.appendChild(headScenario);
  categoriesInOrder.forEach((category) => {
    const th = document.createElement("th");
    th.textContent = `${category} %`;
    categoryReductionScenariosHeadRow.appendChild(th);
  });
  const headTotal = document.createElement("th");
  headTotal.textContent = "Ukupna cijena (bez PDV-a)";
  categoryReductionScenariosHeadRow.appendChild(headTotal);
  const headAction = document.createElement("th");
  headAction.textContent = "Akcija";
  categoryReductionScenariosHeadRow.appendChild(headAction);

  categoryReductionScenariosBody.innerHTML = "";
  categoryReductionScenarios.forEach((scenario, idx) => {
    const tr = document.createElement("tr");
    tr.setAttribute("data-category-scenario-id", String(scenario.id));

    const tdName = document.createElement("td");
    tdName.innerHTML = `
      <input
        type="text"
        data-action="category-scenario-name"
        value="${escapeAttr(scenario.name || `Kategorijski scenarij ${idx + 1}`)}"
      />
    `;
    tr.appendChild(tdName);

    categoriesInOrder.forEach((category) => {
      const td = document.createElement("td");
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.value = scenario.rates[category] ?? "0";
      input.setAttribute("data-action", "category-scenario-rate");
      input.setAttribute("data-category", category);
      td.appendChild(input);
      tr.appendChild(td);
    });

    const tdTotal = document.createElement("td");
    tdTotal.className = "category-scenario-total";
    tdTotal.textContent = formatBam(categoryScenarioNetTotal(scenario, categoriesInOrder, baseTotals));
    tr.appendChild(tdTotal);

    const tdAction = document.createElement("td");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Obrisi";
    btn.setAttribute("data-action", "remove-category-scenario");
    tdAction.appendChild(btn);
    tr.appendChild(tdAction);

    categoryReductionScenariosBody.appendChild(tr);
  });
}

function addRow(data = {}) {
  const category = normalizeCategory(data.category || categories[0]);
  const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
  ensureCategoryRowCodes(categoryRows);
  rows.push({
    id: nextRowId++,
    category,
    itemCode: normalizeItemCode(data.itemCode) || nextTopLevelItemCode(categoryRows),
    description: data.description || "",
    description2: data.description2 || "",
    unit: data.unit || "",
    qty: String(data.qty ?? "1"),
    price: String(data.price ?? "0"),
    altPrice1: String(data.altPrice1 ?? ""),
    altPrice2: String(data.altPrice2 ?? ""),
    altPrice3: String(data.altPrice3 ?? ""),
    altDescription: String(data.altDescription ?? ""),
    materials: normalizeMaterialEntries(data.materials),
  });
  preserveViewportWhile(() => {
    renderTable();
  });
}

function addSubItem(parentId) {
  const parentRow = rows.find((row) => row.id === parentId);
  if (!parentRow) return;
  const category = normalizeCategory(parentRow.category);
  const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
  ensureCategoryRowCodes(categoryRows);
  const parentCode = normalizeItemCode(parentRow.itemCode);
  const itemCode = nextSubItemCode(categoryRows, parentCode) || nextTopLevelItemCode(categoryRows);
  const prefix = parentCode ? `${parentCode}.` : "";
  let insertIndex = rows.findIndex((row) => row.id === parentId);
  if (insertIndex >= 0 && prefix) {
    for (let idx = 0; idx < rows.length; idx += 1) {
      const row = rows[idx];
      if (normalizeCategory(row.category) !== category) continue;
      const code = normalizeItemCode(row.itemCode);
      if (row.id === parentId || (code && code.startsWith(prefix))) {
        insertIndex = idx;
      }
    }
  }
  const newRow = {
    id: nextRowId++,
    category,
    itemCode,
    description: "",
    description2: "",
    unit: parentRow.unit || "",
    qty: "1",
    price: "0",
    altPrice1: "",
    altPrice2: "",
    altPrice3: "",
    altDescription: "",
    materials: normalizeMaterialEntries(parentRow.materials),
  };
  if (insertIndex < 0) {
    rows.push(newRow);
  } else {
    rows.splice(insertIndex + 1, 0, newRow);
  }
  preserveViewportWhile(() => {
    renderTable();
  });
}

function duplicateRow(rowId) {
  const sourceIndex = rows.findIndex((row) => row.id === rowId);
  if (sourceIndex < 0) return;
  const source = rows[sourceIndex];
  const category = normalizeCategory(source.category);
  const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
  const copy = JSON.parse(JSON.stringify(source));
  copy.id = nextRowId++;
  copy.itemCode = nextTopLevelItemCode(categoryRows);
  copy.materials = normalizeMaterialEntries(copy.materials).map((entry) => ({
    ...entry,
    id: `mat-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
  }));
  rows.splice(sourceIndex + 1, 0, copy);
  renderTable();
}

function removeRow(id) {
  rows = rows.filter((row) => row.id !== id);
  renderTable();
}

function updateRowField(id, field, value) {
  const row = rows.find((r) => r.id === id);
  if (!row) return;
  row[field] = String(value ?? "");
}

function addMaterialEntry(rowId) {
  const row = rows.find((r) => r.id === rowId);
  if (!row) return;
  row.materials = normalizeMaterialEntries(row.materials);
  row.materials.push({
    id: `mat-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    name: "",
    price: "",
  });
  preserveViewportWhile(() => {
    renderTable();
  });
}

function removeMaterialEntry(rowId, materialId) {
  const row = rows.find((r) => r.id === rowId);
  if (!row) return;
  row.materials = normalizeMaterialEntries(row.materials).filter((entry) => entry.id !== materialId);
  if (row.materials.length === 0) {
    row.materials = normalizeMaterialEntries([]);
  }
  preserveViewportWhile(() => {
    renderTable();
  });
}

function updateMaterialEntry(rowId, materialId, field, value) {
  const row = rows.find((r) => r.id === rowId);
  if (!row) return;
  row.materials = normalizeMaterialEntries(row.materials);
  const entry = row.materials.find((item) => item.id === materialId);
  if (!entry) return;
  entry[field] = String(value ?? "");
}

function addCategory() {
  const newCategory = normalizeCategory(categoryInput.value);
  if (!newCategory || categories.includes(newCategory)) {
    categoryInput.value = "";
    return;
  }
  categories.push(newCategory);
  categoryDiscounts[newCategory] = "0";
  categoryInput.value = "";
  renderCategoryList();
  renderTable();
  saveState();
}

function deleteCategory(category) {
  if (!categories.includes(category)) return;

  const count = rows.filter((row) => normalizeCategory(row.category) === category).length;
  const message = count > 0
    ? `Obrisati kategoriju "${category}" i ${count} pripadajucih stavki?`
    : `Obrisati kategoriju "${category}"?`;

  if (!window.confirm(message)) return;

  categories = categories.filter((c) => c !== category);
  delete categoryDiscounts[category];
  rows = rows.filter((row) => normalizeCategory(row.category) !== category);
  renderCategoryList();
  renderTable();
  saveState();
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

function estimateExportRowHeight(description, approxCharsPerLine = 58) {
  const text = String(description ?? "");
  const lineUnits = text
    .split(/\r?\n/)
    .reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / approxCharsPerLine)), 0);
  const minHeight = 21;
  const extraPerLine = 15;
  const maxHeight = 360;
  return Math.min(maxHeight, minHeight + Math.max(0, lineUnits - 1) * extraPerLine);
}

function estimateExportRowHeightForColumns(columns) {
  return Math.max(
    21,
    ...columns.map(({ text, chars }) => estimateExportRowHeight(text, chars))
  );
}

/** Tabela pripremljena u pregledniku (Excel XML) server pretvara u pravi .xlsx dokument. */
async function downloadXlsx(workbookXml, fileName, button) {
  const notify = (message, type) => {
    if (window.Tk && typeof window.Tk.showToast === "function") window.Tk.showToast(message, type);
    else if (type === "error") window.alert(message);
  };
  if (button) button.disabled = true;
  try {
    const response = await fetch("/api/export-xlsx", {
      method: "POST",
      headers: {
        "Content-Type": "application/xml;charset=utf-8",
        "X-File-Name": encodeURIComponent(fileName),
      },
      body: workbookXml,
    });
    if (!response.ok) throw new Error("export_failed");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    notify("Izvoz u Excel (.xlsx) nije uspio. Provjerite vezu sa serverom i pokušajte ponovo.", "error");
  } finally {
    if (button) button.disabled = false;
  }
}

function exportExcel() {
  const altColumnLabels = getAltColumnLabels();
  const categoriesInOrder = orderedCategories();
  categoriesInOrder.forEach((category) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    ensureCategoryRowCodes(categoryRows);
  });

  const vatRate = Math.max(0, toNum(vatRateInput.value));
  const { adjustedTotals } = computeCategoryTotals(categoriesInOrder);
  const sumNet = round2(categoriesInOrder.reduce((acc, category) => acc + (adjustedTotals.get(category) || 0), 0));
  const sumVat = round2((sumNet * vatRate) / 100);
  const sumGross = round2(sumNet + sumVat);
  const altTotals = ALT_SUMMARY_FIELDS.map(({ field }) => {
    const net = round2(rows.reduce((acc, row) => acc + rowAltTotal(row, field), 0));
    const vat = round2((net * vatRate) / 100);
    const gross = round2(net + vat);
    return { field, net, vat, gross };
  });

  const rowXml = [];
  let excelRow = 0;
  const pushRow = (xml) => {
    rowXml.push(xml);
    excelRow += 1;
    return excelRow;
  };

  pushRow('<Row ss:Height="28"><Cell ss:MergeAcross="13" ss:StyleID="sTitle"><Data ss:Type="String">SPECIFIKACIJA RADOVA</Data></Cell></Row>');
  rowXml.push(
    '<Row ss:Height="34">'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">R. Br.</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis 2</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinica mjere</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Kolicina</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinicna cijena</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Iznos bez PDV</Data></Cell>'
    + `<Cell ss:StyleID="sHeaderAlt1"><Data ss:Type="String">${xmlEscape(altColumnLabels.altPrice1)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt1"><Data ss:Type="String">${xmlEscape(altColumnLabels.altTotal1)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt2"><Data ss:Type="String">${xmlEscape(altColumnLabels.altPrice2)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt2"><Data ss:Type="String">${xmlEscape(altColumnLabels.altTotal2)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt3"><Data ss:Type="String">${xmlEscape(altColumnLabels.altPrice3)}</Data></Cell>`
    + `<Cell ss:StyleID="sHeaderAlt3"><Data ss:Type="String">${xmlEscape(altColumnLabels.altTotal3)}</Data></Cell>`
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis</Data></Cell>'
    + "</Row>"
  );
  excelRow += 1;
  const subtotalRows = [];

  categoriesInOrder.forEach((category, index) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    const categoryTitle = `${toRoman(index + 1)} - ${String(category || "").toUpperCase()}`;
    pushRow(
      '<Row ss:Height="24">'
      + `<Cell ss:MergeAcross="13" ss:StyleID="sCategory"><Data ss:Type="String">${xmlEscape(categoryTitle)}</Data></Cell>`
      + "</Row>"
    );
    const firstDetailRow = excelRow + 1;
    categoryRows.forEach((row) => {
      const nonPriced = isNonPricedRow(row);
      const rowHeight = estimateExportRowHeightForColumns([
        { text: row.description, chars: 62 },
        { text: row.description2, chars: 32 },
        { text: row.altDescription, chars: 32 },
      ]);
      pushRow(
        `<Row ss:Height="${rowHeight}">`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.itemCode || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.description || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.description2 || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.unit || "")}</Data></Cell>`
        + (nonPriced ? '<Cell ss:StyleID="sNumber"/><Cell ss:StyleID="sMoney"/><Cell ss:StyleID="sMoney"/>' : `<Cell ss:StyleID="sNumber"><Data ss:Type="Number">${toNum(row.qty)}</Data></Cell><Cell ss:StyleID="sMoney"><Data ss:Type="Number">${round2(toNum(row.price))}</Data></Cell><Cell ss:StyleID="sMoney" ss:Formula="=ROUND(RC[-2]*RC[-1],2)"><Data ss:Type="Number">${rowNet(row)}</Data></Cell>`)
        + (nonPriced ? '<Cell ss:StyleID="sMoneyAlt1"/><Cell ss:StyleID="sMoneyAlt1"/>' : `<Cell ss:StyleID="sMoneyAlt1"><Data ss:Type="Number">${round2(toNum(row.altPrice1))}</Data></Cell><Cell ss:StyleID="sMoneyAlt1" ss:Formula="=ROUND(RC[-4]*RC[-1],2)"><Data ss:Type="Number">${rowAltTotal(row, "altPrice1")}</Data></Cell>`)
        + (nonPriced ? '<Cell ss:StyleID="sMoneyAlt2"/><Cell ss:StyleID="sMoneyAlt2"/>' : `<Cell ss:StyleID="sMoneyAlt2"><Data ss:Type="Number">${round2(toNum(row.altPrice2))}</Data></Cell><Cell ss:StyleID="sMoneyAlt2" ss:Formula="=ROUND(RC[-6]*RC[-1],2)"><Data ss:Type="Number">${rowAltTotal(row, "altPrice2")}</Data></Cell>`)
        + (nonPriced ? '<Cell ss:StyleID="sMoneyAlt3"/><Cell ss:StyleID="sMoneyAlt3"/>' : `<Cell ss:StyleID="sMoneyAlt3"><Data ss:Type="Number">${round2(toNum(row.altPrice3))}</Data></Cell><Cell ss:StyleID="sMoneyAlt3" ss:Formula="=ROUND(RC[-8]*RC[-1],2)"><Data ss:Type="Number">${rowAltTotal(row, "altPrice3")}</Data></Cell>`)
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.altDescription || "")}</Data></Cell>`
        + "</Row>"
      );
    });
    const lastDetailRow = excelRow;
    const categoryDiscountRate = getCategoryDiscountRate(category);
    const categoryAdjustedTotal = adjustedTotals.get(category) || 0;
    const categoryAltTotals = ALT_PRICE_FIELDS.map((field) =>
      round2(categoryRows.reduce((acc, row) => acc + rowAltTotal(row, field), 0))
    );
    const subtotalFormula = categoryRows.length
      ? `=ROUND(SUM(R${firstDetailRow}C7:R${lastDetailRow}C7)*(1-${categoryDiscountRate}/100),2)`
      : "=0";
    const subtotalRow = pushRow(
      '<Row ss:Height="24">'
      + '<Cell ss:MergeAcross="5" ss:StyleID="sSubtotalLabel"><Data ss:Type="String">UKUPNO</Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue" ss:Formula="${subtotalFormula}"><Data ss:Type="Number">${categoryAdjustedTotal}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryAltTotals[0]}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryAltTotals[1]}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryAltTotals[2]}</Data></Cell>`
      + '<Cell ss:StyleID="sSubtotalLabel"><Data ss:Type="String"></Data></Cell>'
      + "</Row>"
    );
    subtotalRows.push(subtotalRow);
  });

  pushRow("<Row/>");
  const sumNetFormula = subtotalRows.length
    ? `=SUM(${subtotalRows.map((rowIndex) => `R${rowIndex}C7`).join(",")})`
    : "=0";
  const sumNetRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Ukupno bez PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue" ss:Formula="${sumNetFormula}"><Data ss:Type="Number">${sumNet}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sSummaryValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );
  const vatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sSummaryLabel"><Data ss:Type="String">PDV (%)</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryNumber"><Data ss:Type="Number">${vatRate}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sSummaryValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );
  const sumVatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Iznos PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue" ss:Formula="=ROUND(R${sumNetRow}C7*R${vatRow}C7/100,2)"><Data ss:Type="Number">${sumVat}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sSummaryValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );
  pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="5" ss:StyleID="sGrandTotalLabel"><Data ss:Type="String">Ukupno sa PDV-om</Data></Cell>'
    + `<Cell ss:StyleID="sGrandTotalValue" ss:Formula="=R${sumNetRow}C7+R${sumVatRow}C7"><Data ss:Type="Number">${sumGross}</Data></Cell>`
    + '<Cell ss:MergeAcross="6" ss:StyleID="sGrandTotalValue"><Data ss:Type="String"></Data></Cell>'
    + "</Row>"
  );

  pushRow("<Row/>");
  altTotals.forEach((altTotal, index) => {
    pushRow(
      "<Row>"
      + `<Cell ss:MergeAcross="12" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Cijena ${index + 1} bez PDV-a</Data></Cell>`
      + `<Cell ss:StyleID="sSummaryValueAlt${index + 1}"><Data ss:Type="Number">${altTotal.net}</Data></Cell>`
      + "</Row>"
    );
    pushRow(
      "<Row>"
      + `<Cell ss:MergeAcross="12" ss:StyleID="sSummaryLabelAlt${index + 1}"><Data ss:Type="String">PDV cijena ${index + 1}</Data></Cell>`
      + `<Cell ss:StyleID="sSummaryValueAlt${index + 1}"><Data ss:Type="Number">${altTotal.vat}</Data></Cell>`
      + "</Row>"
    );
    pushRow(
      "<Row>"
      + `<Cell ss:MergeAcross="12" ss:StyleID="sSummaryLabelAlt${index + 1}"><Data ss:Type="String">Cijena ${index + 1} sa PDV-om</Data></Cell>`
      + `<Cell ss:StyleID="sSummaryValueAlt${index + 1}"><Data ss:Type="Number">${altTotal.gross}</Data></Cell>`
      + "</Row>"
    );
  });

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Borders/>
   <Font ss:FontName="Calibri" ss:Size="11"/>
  </Style>
  <Style ss:ID="sTitle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DCEAF8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt1">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt2">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt3">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCategory">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#EAF2F8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sText">
   <Alignment ss:Vertical="Top" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoney">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
 </Styles>
 <Worksheet ss:Name="Kalkulacija">
  <Table ss:DefaultColumnWidth="80" ss:DefaultRowHeight="16.5">
   <Column ss:AutoFitWidth="0" ss:Width="46"/>
   <Column ss:AutoFitWidth="0" ss:Width="420"/>
   <Column ss:AutoFitWidth="0" ss:Width="220"/>
   <Column ss:AutoFitWidth="0" ss:Width="76"/>
   <Column ss:AutoFitWidth="0" ss:Width="62"/>
   <Column ss:AutoFitWidth="0" ss:Width="84"/>
   <Column ss:AutoFitWidth="0" ss:Width="96"/>
   <Column ss:AutoFitWidth="0" ss:Width="78"/>
   <Column ss:AutoFitWidth="0" ss:Width="90"/>
   <Column ss:AutoFitWidth="0" ss:Width="78"/>
   <Column ss:AutoFitWidth="0" ss:Width="90"/>
   <Column ss:AutoFitWidth="0" ss:Width="78"/>
   <Column ss:AutoFitWidth="0" ss:Width="90"/>
   <Column ss:AutoFitWidth="0" ss:Width="220"/>
   ${rowXml.join("\n")}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup>
    <Layout x:Orientation="Landscape"/>
    <Header x:Margin="0.3"/>
    <Footer x:Margin="0.3"/>
    <PageMargins x:Bottom="0.5" x:Left="0.4" x:Right="0.4" x:Top="0.5"/>
   </PageSetup>
   <FitToPage/>
   <Print>
    <ValidPrinterInfo/>
    <PaperSizeIndex>9</PaperSizeIndex>
    <FitWidth>1</FitWidth>
    <FitHeight>0</FitHeight>
    <HorizontalResolution>600</HorizontalResolution>
    <VerticalResolution>600</VerticalResolution>
   </Print>
   <FreezePanes/>
   <FrozenNoSplit/>
   <SplitHorizontal>2</SplitHorizontal>
   <TopRowBottomPane>2</TopRowBottomPane>
   <ActivePane>2</ActivePane>
   <Zoom>90</Zoom>
  </WorksheetOptions>
 </Worksheet>
</Workbook>`;

  return downloadXlsx(workbookXml, `tender-kalkulacija-${new Date().toISOString().slice(0, 10)}.xlsx`, exportExcelBtn);
}

function exportBasicExcel() {
  const categoriesInOrder = orderedCategories();
  categoriesInOrder.forEach((category) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    ensureCategoryRowCodes(categoryRows);
  });

  const vatRate = Math.max(0, toNum(vatRateInput?.value));
  const sumNet = categoriesInOrder.reduce((acc, category) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    return round2(acc + categoryRows.reduce((rowAcc, row) => rowAcc + rowNet(row), 0));
  }, 0);
  const sumVat = round2((sumNet * vatRate) / 100);
  const sumGross = round2(sumNet + sumVat);

  const rowXml = [];
  let excelRow = 0;
  const pushRow = (xml) => {
    rowXml.push(xml);
    excelRow += 1;
    return excelRow;
  };
  const subtotalRows = [];

  pushRow('<Row ss:Height="28"><Cell ss:MergeAcross="5" ss:StyleID="sTitle"><Data ss:Type="String">SPECIFIKACIJA RADOVA</Data></Cell></Row>');
  pushRow(
    '<Row ss:Height="34">'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">R. Br.</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Opis</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinica mjere</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Kolicina</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Jedinicna cijena</Data></Cell>'
    + '<Cell ss:StyleID="sHeader"><Data ss:Type="String">Iznos bez PDV</Data></Cell>'
    + "</Row>"
  );

  categoriesInOrder.forEach((category, index) => {
    const categoryRows = rows.filter((row) => normalizeCategory(row.category) === category);
    const categoryTitle = `${toRoman(index + 1)} - ${String(category || "").toUpperCase()}`;
    pushRow(
      '<Row ss:Height="24">'
      + `<Cell ss:MergeAcross="5" ss:StyleID="sCategory"><Data ss:Type="String">${xmlEscape(categoryTitle)}</Data></Cell>`
      + "</Row>"
    );

    categoryRows.forEach((row) => {
      const nonPriced = isNonPricedRow(row);
      const rowHeight = estimateExportRowHeight(row.description, 58);
      pushRow(
        `<Row ss:Height="${rowHeight}">`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.itemCode || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sText"><Data ss:Type="String">${xmlEscape(row.description || "")}</Data></Cell>`
        + `<Cell ss:StyleID="sCenter"><Data ss:Type="String">${xmlEscape(row.unit || "")}</Data></Cell>`
        + (nonPriced ? '<Cell ss:StyleID="sNumber"/><Cell ss:StyleID="sMoney"/><Cell ss:StyleID="sMoney"/>' : `<Cell ss:StyleID="sNumber"><Data ss:Type="Number">${toNum(row.qty)}</Data></Cell><Cell ss:StyleID="sMoney"><Data ss:Type="Number">${round2(toNum(row.price))}</Data></Cell><Cell ss:StyleID="sMoney" ss:Formula="=ROUND(RC[-2]*RC[-1],2)"><Data ss:Type="Number">${rowNet(row)}</Data></Cell>`)
        + "</Row>"
      );
    });

    const categoryTotal = round2(categoryRows.reduce((acc, row) => acc + rowNet(row), 0));
    const subtotalRow = pushRow(
      '<Row ss:Height="24">'
      + '<Cell ss:MergeAcross="4" ss:StyleID="sSubtotalLabel"><Data ss:Type="String">UKUPNO</Data></Cell>'
      + `<Cell ss:StyleID="sSubtotalValue"><Data ss:Type="Number">${categoryTotal}</Data></Cell>`
      + "</Row>"
    );
    subtotalRows.push(subtotalRow);
  });

  pushRow("<Row/>");
  const sumNetFormula = subtotalRows.length
    ? `=SUM(${subtotalRows.map((rowIndex) => `R${rowIndex}C6`).join(",")})`
    : "=0";
  const sumNetRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Ukupno bez PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue"><Data ss:Type="Number">${sumNet}</Data></Cell>`
    + "</Row>"
  );
  const vatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sSummaryLabel"><Data ss:Type="String">PDV (%)</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryNumber"><Data ss:Type="Number">${vatRate}</Data></Cell>`
    + "</Row>"
  );
  const sumVatRow = pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sSummaryLabel"><Data ss:Type="String">Iznos PDV-a</Data></Cell>'
    + `<Cell ss:StyleID="sSummaryValue"><Data ss:Type="Number">${sumVat}</Data></Cell>`
    + "</Row>"
  );
  pushRow(
    "<Row>"
    + '<Cell ss:MergeAcross="4" ss:StyleID="sGrandTotalLabel"><Data ss:Type="String">Ukupno sa PDV-om</Data></Cell>'
    + `<Cell ss:StyleID="sGrandTotalValue"><Data ss:Type="Number">${sumGross}</Data></Cell>`
    + "</Row>"
  );

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Borders/>
   <Font ss:FontName="Calibri" ss:Size="11"/>
  </Style>
  <Style ss:ID="sTitle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="14" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DCEAF8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt1">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt2">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sHeaderAlt3">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCategory">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1"/>
   <Interior ss:Color="#EAF2F8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sText">
   <Alignment ss:Vertical="Top" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoney">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sMoneyAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSubtotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryNumber">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <NumberFormat ss:Format="#,##0.00"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FDE4D8" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt1">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#FEF3EE" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#E3F0D9" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt2">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#F0F7EA" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryLabelAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#DDEBF7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sSummaryValueAlt3">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1"/>
   <Interior ss:Color="#EEF5FC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalLabel">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
  <Style ss:ID="sGrandTotalValue">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/>
   <NumberFormat ss:Format="#,##0.00 &quot;KM&quot;"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
   </Borders>
  </Style>
 </Styles>
 <Worksheet ss:Name="Kalkulacija osnovna">
  <Table ss:DefaultColumnWidth="80" ss:DefaultRowHeight="16.5">
   <Column ss:AutoFitWidth="0" ss:Width="50"/>
   <Column ss:AutoFitWidth="0" ss:Width="390"/>
   <Column ss:AutoFitWidth="0" ss:Width="82"/>
   <Column ss:AutoFitWidth="0" ss:Width="70"/>
   <Column ss:AutoFitWidth="0" ss:Width="94"/>
   <Column ss:AutoFitWidth="0" ss:Width="110"/>
   ${rowXml.join("\n")}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup>
    <Layout x:Orientation="Portrait"/>
    <Header x:Margin="0.3"/>
    <Footer x:Margin="0.3"/>
    <PageMargins x:Bottom="0.5" x:Left="0.4" x:Right="0.4" x:Top="0.5"/>
   </PageSetup>
   <FitToPage/>
   <Print>
    <ValidPrinterInfo/>
    <PaperSizeIndex>9</PaperSizeIndex>
    <FitWidth>1</FitWidth>
    <FitHeight>0</FitHeight>
    <HorizontalResolution>600</HorizontalResolution>
    <VerticalResolution>600</VerticalResolution>
   </Print>
   <FreezePanes/>
   <FrozenNoSplit/>
   <SplitHorizontal>2</SplitHorizontal>
   <TopRowBottomPane>2</TopRowBottomPane>
   <ActivePane>2</ActivePane>
   <Zoom>90</Zoom>
  </WorksheetOptions>
 </Worksheet>
</Workbook>`;

  return downloadXlsx(workbookXml, `tender-kalkulacija-osnovna-ukupno-${new Date().toISOString().slice(0, 10)}.xlsx`, exportBasicExcelBtn);
}

rowsBody.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.matches('[data-action="toggle-category"]')) {
    const category = target.getAttribute("data-category") || "";
    if (collapsedCategories.has(category)) {
      collapsedCategories.delete(category);
    } else {
      collapsedCategories.add(category);
    }
    applyTableFilters();
    return;
  }

  if (target.matches('[data-action="remove"]')) {
    const tr = target.closest("tr[data-row-id]");
    if (!tr) return;
    if (!window.confirm("Potvrdi brisanje stavke?")) return;
    removeRow(Number(tr.getAttribute("data-row-id")));
    return;
  }

  if (target.matches('[data-action="add-in-category"]')) {
    addRow({ category: target.getAttribute("data-category") || categories[0] });
    return;
  }

  if (target.matches('[data-action="add-subitem"]')) {
    const tr = target.closest("tr[data-row-id]");
    if (!tr) return;
    addSubItem(Number(tr.getAttribute("data-row-id")));
    return;
  }

  if (target.matches('[data-action="duplicate-row"]')) {
    const tr = target.closest("tr[data-row-id]");
    if (!tr) return;
    duplicateRow(Number(tr.getAttribute("data-row-id")));
    return;
  }

  if (target.matches('[data-action="add-material-entry"]')) {
    const tr = target.closest("tr[data-row-id]");
    if (!tr) return;
    addMaterialEntry(Number(tr.getAttribute("data-row-id")));
    saveState();
    return;
  }

  if (target.matches('[data-action="remove-material-entry"]')) {
    const tr = target.closest("tr[data-row-id]");
    const materialRow = target.closest("[data-material-id]");
    if (!tr || !materialRow) return;
    removeMaterialEntry(
      Number(tr.getAttribute("data-row-id")),
      materialRow.getAttribute("data-material-id") || ""
    );
    saveState();
    return;
  }

});

categoryListEl.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (!target.matches('[data-action="delete-category"]')) return;
  deleteCategory(target.getAttribute("data-category") || "");
});

rowsBody.addEventListener("input", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;

  const field = target.getAttribute("data-field");
  const materialField = target.getAttribute("data-material-field");
  if (materialField) {
    const tr = target.closest("tr[data-row-id]");
    const materialRow = target.closest("[data-material-id]");
    if (!tr || !materialRow) return;
    updateMaterialEntry(
      Number(tr.getAttribute("data-row-id")),
      materialRow.getAttribute("data-material-id") || "",
      materialField,
      target.value
    );
    const materialRowData = rows.find((row) => row.id === Number(tr.getAttribute("data-row-id")));
    if (materialRowData) updateRowPresentation(tr, materialRowData);
    saveState();
    applyTableFilters();
    return;
  }

  if (!field) return;
  const tr = target.closest("tr[data-row-id]");
  if (!tr) return;
  const rowId = Number(tr.getAttribute("data-row-id"));
  updateRowField(rowId, field, target.value);
  const editedRow = rows.find((r) => r.id === rowId);
  if (editedRow) updateRowPresentation(tr, editedRow);
  if ((field === "description" || field === "description2" || field === "altDescription") && target instanceof HTMLTextAreaElement) {
    autoResizeDescription(target);
  }

  if (field === "qty" || field === "price" || ALT_PRICE_FIELDS.includes(field)) {
    const row = rows.find((r) => r.id === rowId);
    const rowNetEl = tr.querySelector(".row-net");
    if (row && rowNetEl) {
      rowNetEl.textContent = formatRowNetDisplay(row);
    }
    ALT_PRICE_FIELDS.forEach((priceField) => {
      const totalEl = tr.querySelector(`[data-total-field="${priceField}"]`);
      if (row && totalEl) {
        totalEl.textContent = formatAltTotalDisplay(row, priceField);
      }
    });
    refreshComputedSections();
    applyTableFilters();
    return;
  }
  saveState();
  applyTableFilters();
});

rowsBody.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;

  const field = target.getAttribute("data-field");
  const materialField = target.getAttribute("data-material-field");
  if (materialField) {
    const tr = target.closest("tr[data-row-id]");
    const materialRow = target.closest("[data-material-id]");
    if (!tr || !materialRow) return;
    if (materialField === "price") {
      target.value = formatPriceInput(target.value);
    }
    updateMaterialEntry(
      Number(tr.getAttribute("data-row-id")),
      materialRow.getAttribute("data-material-id") || "",
      materialField,
      target.value
    );
    preserveViewportWhile(() => {
      renderTable();
    });
    saveState();
    return;
  }
  if (!field) return;
  if (field === "qty" || field === "price" || ALT_PRICE_FIELDS.includes(field)) {
    target.value = field === "qty" ? target.value.replace(/\./g, ",") : formatPriceInput(target.value);
    const tr = target.closest("tr[data-row-id]");
    if (!tr) return;
    const rowId = Number(tr.getAttribute("data-row-id"));
    updateRowField(rowId, field, target.value);
    const row = rows.find((r) => r.id === rowId);
    const rowNetEl = tr.querySelector(".row-net");
    if (row && rowNetEl) {
      rowNetEl.textContent = formatRowNetDisplay(row);
    }
    ALT_PRICE_FIELDS.forEach((priceField) => {
      const totalEl = tr.querySelector(`[data-total-field="${priceField}"]`);
      if (row && totalEl) {
        totalEl.textContent = formatAltTotalDisplay(row, priceField);
      }
    });
    refreshComputedSections();
    return;
  }
  if (field === "itemCode") {
    const tr = target.closest("tr[data-row-id]");
    if (!tr) return;
    const rowId = Number(tr.getAttribute("data-row-id"));
    const normalized = normalizeItemCode(target.value);
    target.value = normalized;
    updateRowField(rowId, field, normalized);
    saveState();
  }
  if (field === "description" || field === "description2" || field === "altDescription" || field === "unit") {
    saveState();
  }
});

if (reductionScenariosBody) {
  reductionScenariosBody.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const tr = target.closest("tr[data-scenario-id]");
    if (!tr) return;
    const id = Number(tr.getAttribute("data-scenario-id"));
    const scenario = reductionScenarios.find((s) => s.id === id);
    if (!scenario) return;
    if (target.matches('[data-action="scenario-name"]')) {
      scenario.name = target.value;
      saveState();
      return;
    }
    if (target.matches('[data-action="scenario-rate"]')) {
      scenario.rate = target.value;
      const fixedBaseNet = computeFixedBaseNet();
      const priceCell = tr.children[2];
      if (priceCell) {
        const rate = Math.min(100, Math.max(0, toNum(scenario.rate)));
        priceCell.textContent = formatBam(round2(fixedBaseNet * (1 - rate / 100)));
      }
      saveState();
    }
  });

  reductionScenariosBody.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (!target.matches('[data-action="scenario-rate"]')) return;
    target.value = target.value.replace(/\./g, ",");
    const tr = target.closest("tr[data-scenario-id]");
    if (!tr) return;
    const id = Number(tr.getAttribute("data-scenario-id"));
    const scenario = reductionScenarios.find((s) => s.id === id);
    if (!scenario) return;
    scenario.rate = target.value;
    const fixedBaseNet = computeFixedBaseNet();
    const priceCell = tr.children[2];
    if (priceCell) {
      const rate = Math.min(100, Math.max(0, toNum(scenario.rate)));
      priceCell.textContent = formatBam(round2(fixedBaseNet * (1 - rate / 100)));
    }
    saveState();
  });

  reductionScenariosBody.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches('[data-action="remove-scenario"]')) return;
    const tr = target.closest("tr[data-scenario-id]");
    if (!tr) return;
    const id = Number(tr.getAttribute("data-scenario-id"));
    if (!window.confirm("Potvrdi brisanje scenarija?")) return;
    reductionScenarios = reductionScenarios.filter((s) => s.id !== id);
    refreshComputedSections();
    saveState();
  });
}

if (addReductionScenarioBtn) {
  addReductionScenarioBtn.addEventListener("click", () => {
    reductionScenarios.push({
      id: nextReductionScenarioId++,
      name: `Scenarij ${reductionScenarios.length + 1}`,
      rate: "0",
    });
    refreshComputedSections();
    saveState();
  });
}

if (categoryReductionScenariosBody) {
  categoryReductionScenariosBody.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const tr = target.closest("tr[data-category-scenario-id]");
    if (!tr) return;
    const id = Number(tr.getAttribute("data-category-scenario-id"));
    const scenario = categoryReductionScenarios.find((s) => s.id === id);
    if (!scenario) return;
    if (target.matches('[data-action="category-scenario-name"]')) {
      scenario.name = target.value;
      saveState();
      return;
    }
    if (!target.matches('[data-action="category-scenario-rate"]')) return;
    const category = target.getAttribute("data-category") || "";
    scenario.rates[category] = target.value;

    const categoriesInOrder = orderedCategories();
    const { baseTotals } = computeCategoryTotals(categoriesInOrder);
    const totalEl = tr.querySelector(".category-scenario-total");
    if (totalEl) {
      totalEl.textContent = formatBam(categoryScenarioNetTotal(scenario, categoriesInOrder, baseTotals));
    }
    saveState();
  });

  categoryReductionScenariosBody.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches('[data-action="remove-category-scenario"]')) return;
    const tr = target.closest("tr[data-category-scenario-id]");
    if (!tr) return;
    const id = Number(tr.getAttribute("data-category-scenario-id"));
    if (!window.confirm("Potvrdi brisanje kategorijskog scenarija?")) return;
    categoryReductionScenarios = categoryReductionScenarios.filter((s) => s.id !== id);
    refreshComputedSections();
    saveState();
  });
}

if (addCategoryReductionScenarioBtn) {
  addCategoryReductionScenarioBtn.addEventListener("click", () => {
    categoryReductionScenarios.push({
      id: nextCategoryReductionScenarioId++,
      name: `Kategorijski scenarij ${categoryReductionScenarios.length + 1}`,
      rates: {},
    });
    refreshComputedSections();
    saveState();
  });
}

if (toggleTendersBtn && tendersPanel) {
  toggleTendersBtn.addEventListener("click", () => {
    tendersPanel.classList.toggle("hidden");
    toggleTendersBtn.setAttribute("aria-expanded", tendersPanel.classList.contains("hidden") ? "false" : "true");
  });
}

if (newTenderBtn) {
  newTenderBtn.addEventListener("click", () => {
    createTender();
  });
}

if (saveTenderBtn) {
  saveTenderBtn.addEventListener("click", () => {
    saveState();
    if (typeof window.showToast === "function") {
      window.showToast("Tender je sacuvan.", "success");
    }
  });
}

if (tendersListEl) {
  tendersListEl.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.matches('[data-action="open-tender"]')) {
      switchTender(target.getAttribute("data-tender-id") || "");
      return;
    }
    if (target.matches('[data-action="duplicate-tender"]')) {
      duplicateTender(target.getAttribute("data-tender-id") || "");
      return;
    }
    if (target.matches('[data-action="delete-tender"]')) {
      deleteTender(target.getAttribute("data-tender-id") || "");
    }
  });
}

if (exportExcelBtn) exportExcelBtn.addEventListener("click", exportExcel);
if (exportBasicExcelBtn) exportBasicExcelBtn.addEventListener("click", exportBasicExcel);
if (importExcelBtn && importFileInput) {
  importExcelBtn.addEventListener("click", () => {
    importFileInput.value = "";
    importFileInput.click();
  });
  importFileInput.addEventListener("change", async () => {
    const file = importFileInput.files?.[0];
    if (!file) return;
    try {
      pendingImport = await readImportFile(file);
      renderImportSummary(pendingImport);
      importDialog?.showModal();
    } catch (error) {
      pendingImport = null;
      const message = error instanceof Error ? error.message : "Uvoz nije uspio.";
      if (typeof window.showToast === "function") window.showToast(message, "warn");
      else window.alert(message);
    }
  });
}
if (confirmImportBtn) confirmImportBtn.addEventListener("click", applyPendingImport);
if (importSummaryEl) {
  importSummaryEl.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) || !pendingImport) return;
    const index = Number(target.dataset.importIndex);
    const field = target.dataset.importField;
    if (!Number.isInteger(index) || !field || !pendingImport.rows[index]) return;
    pendingImport.rows[index][field] = target.value;
  });
  importSummaryEl.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !pendingImport) return;
    const button = target.closest("[data-remove-import-row]");
    if (!(button instanceof HTMLElement)) return;
    const index = Number(button.dataset.removeImportRow);
    if (!Number.isInteger(index) || !pendingImport.rows[index]) return;
    pendingImport.rows.splice(index, 1);
    renderImportSummary(pendingImport);
  });
}
if (downloadImportTemplateBtn) downloadImportTemplateBtn.addEventListener("click", downloadImportTemplate);
sectionNavLinks.forEach((link) => {
  link.addEventListener("click", () => {
    sectionNavLinks.forEach((item) => item.classList.toggle("is-active", item === link));
  });
});
if ("IntersectionObserver" in window && sectionNavLinks.length) {
  const sectionObserver = new IntersectionObserver((entries) => {
    const visible = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (!visible) return;
    sectionNavLinks.forEach((link) => {
      link.classList.toggle("is-active", link.dataset.sectionLink === visible.target.id);
    });
  }, { rootMargin: "-28% 0px -58% 0px", threshold: [0, 0.1, 0.35] });
  sectionNavLinks.forEach((link) => {
    const section = document.getElementById(link.dataset.sectionLink || "");
    if (section) sectionObserver.observe(section);
  });
}
if (itemSearchInput) itemSearchInput.addEventListener("input", applyTableFilters);
if (itemFilterSelect) itemFilterSelect.addEventListener("change", applyTableFilters);
if (themeToggleBtn) {
  const setTheme = (dark) => {
    document.body.classList.toggle("theme-dark", dark);
    themeToggleBtn.setAttribute("aria-pressed", dark ? "true" : "false");
    themeToggleBtn.textContent = dark ? "Svijetla tema" : "Tamna tema";
    safeLocalStorageSet("tender_dark_theme", dark ? "1" : "0");
  };
  setTheme(safeLocalStorageGet("tender_dark_theme") === "1");
  themeToggleBtn.addEventListener("click", () => setTheme(!document.body.classList.contains("theme-dark")));
}
if (laptopViewBtn) {
  const fitLaptopTable = () => {
    const table = document.getElementById("calcTable");
    const wrap = table?.closest(".calc-table-wrap");
    if (!(table instanceof HTMLElement) || !(wrap instanceof HTMLElement)) return;
    if (!document.body.classList.contains("laptop-view")) {
      table.style.removeProperty("--laptop-table-scale");
      return;
    }
    const targetWidth = window.innerWidth <= 1366 ? 2420 : 2675;
    const availableWidth = Math.max(320, wrap.clientWidth - 4);
    table.style.setProperty("--laptop-table-scale", String(Math.min(1, availableWidth / targetWidth)));
  };
  const setLaptopView = (enabled) => {
    document.body.classList.toggle("laptop-view", enabled);
    laptopViewBtn.setAttribute("aria-pressed", enabled ? "true" : "false");
    laptopViewBtn.textContent = enabled ? "Desktop prikaz" : "Laptop prikaz";
    safeLocalStorageSet("tender_laptop_view", enabled ? "1" : "0");
    resizeAllDescriptions();
    requestAnimationFrame(fitLaptopTable);
  };
  setLaptopView(safeLocalStorageGet("tender_laptop_view") === "1");
  laptopViewBtn.addEventListener("click", () => setLaptopView(!document.body.classList.contains("laptop-view")));
  window.addEventListener("resize", fitLaptopTable);
}
if (altPricesBtn) {
  setAltPricesVisible(safeLocalStorageGet("tender_alt_prices") === "1");
  altPricesBtn.addEventListener("click", () => setAltPricesVisible(!altPricesVisible()));
}
if (compactTableBtn) {
  compactTableBtn.addEventListener("click", () => {
    const compact = document.body.classList.toggle("table-compact");
    compactTableBtn.setAttribute("aria-pressed", compact ? "true" : "false");
    compactTableBtn.textContent = compact ? "Standardni prikaz" : "Kompaktni prikaz";
    resizeAllDescriptions();
  });
}
if (collapseAllBtn) {
  collapseAllBtn.addEventListener("click", () => {
    orderedCategories().forEach((category) => collapsedCategories.add(category));
    applyTableFilters();
  });
}
if (expandAllBtn) {
  expandAllBtn.addEventListener("click", () => {
    collapsedCategories.clear();
    applyTableFilters();
  });
}
[
  altPrice1LabelInput,
  altTotal1LabelInput,
  altPrice2LabelInput,
  altTotal2LabelInput,
  altPrice3LabelInput,
  altTotal3LabelInput,
].forEach((input) => {
  if (!input) return;
  input.addEventListener("input", saveState);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      input.blur();
    }
  });
  input.addEventListener("blur", () => {
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
      input.value = input.value.replace(/\s+/g, " ").trim() || DEFAULT_ALT_COLUMN_LABELS[input.id.replace("Label", "")];
    }
    saveState();
  });
});
if (printBtn) {
  printBtn.addEventListener("click", async () => {
    prepareCalculatorPrintLayout();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.print();
  });
}
addCategoryBtn.addEventListener("click", addCategory);
categoryInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addCategory();
  }
});
vatRateInput.addEventListener("input", renderTable);
if (vatRateInput) vatRateInput.addEventListener("input", syncPrintMeta);
if (tenderNameInput) tenderNameInput.addEventListener("input", () => {
  syncPrintMeta();
  saveState();
});
if (offerNumberInput) offerNumberInput.addEventListener("input", () => {
  syncPrintMeta();
  saveState();
});

async function bootstrap() {
  await configureStorageKeys();
  const remote = await fetchRemoteState();
  const localCurrent = parseBundle(safeLocalStorageGet(STORAGE_KEY));
  const localLegacy = parseBundle(safeLocalStorageGet(LEGACY_STORAGE_KEY));
  const localPreferred = localCurrent || localLegacy;

  const remoteCount = bundleTenderCount(remote);
  const localCount = bundleTenderCount(localPreferred);
  const remoteRows = bundleTotalRows(remote);
  const localRows = bundleTotalRows(localPreferred);

  const shouldPreferLocal = !!localPreferred
    && (
      localCount > remoteCount
      || (localCount === remoteCount && localRows > remoteRows)
    );

  if (shouldPreferLocal) {
    safeLocalStorageSet(STORAGE_KEY, JSON.stringify(localPreferred));
    await pushRemoteState({
      ...localPreferred,
      _allowEmptyOverwrite: bundleTotalRows(localPreferred) === 0,
    });
  } else if (remote && typeof remote === "object") {
    safeLocalStorageSet(STORAGE_KEY, JSON.stringify(remote));
  } else if (localPreferred) {
    safeLocalStorageSet(STORAGE_KEY, JSON.stringify(localPreferred));
  }

  loadState();
  normalizeCalcTableStructure();
  renderCategoryList();
  renderTable();
  resizeAllDescriptions();
  renderTendersList();
  syncPrintMeta();
  saveStorageBundle();
}

function finishInitialLoad() {
  document.body.classList.remove("app-loading");
  const loadingScreen = document.getElementById("appLoadingScreen");
  if (loadingScreen) loadingScreen.hidden = true;
}

/* Stavke koje je Claude izdvojio iz tenderske dokumentacije (/kalkulator?analiza=ID[&lot=N])
   prolaze kroz isti dijalog za provjeru i uvoz kao PDF/Excel uvoz. */
async function importFromAnalysisIfRequested() {
  const params = new URLSearchParams(window.location.search);
  const analysisId = params.get("analiza");
  if (!analysisId || !/^\d+$/.test(analysisId)) return;
  const lot = params.get("lot") || "";
  window.history.replaceState(null, "", window.location.pathname);
  try {
    const query = lot ? `?lot=${encodeURIComponent(lot)}` : "";
    const response = await fetch(`/api/analyses/${analysisId}/calculator-import${query}`, { headers: { Accept: "application/json" } });
    const result = await response.json().catch(() => ({}));
    if (response.status === 404) {
      throw new Error("Analiza ne postoji ili nemate pristup.");
    }
    if (!response.ok || !Array.isArray(result.rows)) {
      throw new Error(result.message || "Stavke iz analize nije moguće učitati.");
    }
    pendingImport = result;
    renderImportSummary(pendingImport);
    importDialog?.showModal();
  } catch (error) {
    pendingImport = null;
    const message = error instanceof Error ? error.message : "Stavke iz analize nije moguće učitati.";
    if (typeof window.showToast === "function") window.showToast(message, "warn", 4000);
  }
}

bootstrap()
  .catch((error) => {
    console.error("Početno učitavanje aplikacije nije uspjelo:", error);
  })
  .finally(() => {
    finishInitialLoad();
    importFromAnalysisIfRequested();
  });

if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    resizeAllDescriptions();
  }).catch(() => {
    // Ignore font API errors.
  });
}

window.addEventListener("resize", resizeAllDescriptions);
window.addEventListener("beforeprint", prepareCalculatorPrintLayout);
window.addEventListener("afterprint", restoreCalculatorPrintLayout);






/* Obrazac za cijenu ponude (Word) iz trenutnog tendera: popust, PDV, iznos slovima. */
const priceFormBtn = document.getElementById("priceFormBtn");
if (priceFormBtn) {
  priceFormBtn.addEventListener("click", () => {
    if (!rows.some((row) => toNum(row.qty) > 0 && toNum(row.price) > 0)) {
      window.showToast?.("Unesite količine i cijene prije izrade obrasca.", "warn", 3500);
      return;
    }
    const activeTender = allTenders.find((t) => t.id === activeTenderId);
    const dialog = document.createElement("dialog");
    dialog.className = "tk-dialog";
    dialog.innerHTML = `<form method="dialog">
      <div class="tk-dialog-body">
        <h3 style="font-size:18px;margin:0">Obrazac za cijenu ponude</h3>
        <p style="margin:0;color:var(--tk-muted);font-size:14px">Word dokument sa svim stavkama, ukupnim iznosima po lotovima, popustom, PDV-om i iznosom slovima.</p>
        <label class="tk-field"><span class="tk-label">Popust (%)</span><input name="discount" type="number" min="0" max="100" step="0.01" value="0" class="tk-input" /></label>
        <label class="tk-field"><span class="tk-label">Rok plaćanja (dana od prijema računa)</span><input name="days" type="number" min="0" max="365" value="" class="tk-input" placeholder="npr. 30" /></label>
      </div>
      <div class="tk-dialog-actions"><button type="button" class="tk-btn" data-cancel>Odustani</button><button type="submit" class="tk-btn tk-btn-primary">Preuzmi .docx</button></div>
    </form>`;
    document.body.appendChild(dialog);
    const form = dialog.querySelector("form");
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      submit.textContent = "Priprema…";
      try {
        const response = await fetch("/api/price-form", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            tender: { ...currentStatePayload(), analysisId: activeTender?.analysisId || null },
            discount_percent: Number(String(form.elements.discount.value || "0").replace(",", ".")) || 0,
            payment_days: Number(form.elements.days.value || 0) || 0,
          }),
        });
        if (!response.ok) {
          const err = await response.json().catch(() => ({}));
          throw new Error(err.message || "Obrazac nije moguće napraviti.");
        }
        const blob = await response.blob();
        const disposition = response.headers.get("Content-Disposition") || "";
        const match = disposition.match(/filename="?([^";]+)"?/i);
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = match ? match[1] : "obrazac-za-cijenu.docx";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        dialog.close();
      } catch (error) {
        window.showToast?.(error.message, "warn", 4000);
        submit.disabled = false;
        submit.textContent = "Preuzmi .docx";
      }
    });
    dialog.showModal();
  });
}


/* Prijedlog cijena iz ranijih kalkulacija za stavke bez cijene. */
const priceHistoryBtn = document.getElementById("priceHistoryBtn");
if (priceHistoryBtn) {
  priceHistoryBtn.addEventListener("click", async () => {
    const candidates = rows.filter((row) => !isParentRow(row) && String(row.description || "").trim() && toNum(row.price) <= 0);
    if (!candidates.length) {
      window.showToast?.("Sve stavke već imaju cijenu.", "info", 3000);
      return;
    }
    priceHistoryBtn.disabled = true;
    let suggestions = {};
    try {
      const response = await fetch("/api/price-history/suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          tender_id: activeTenderId || "",
          items: candidates.map((row) => ({ key: String(row.id), description: `${row.description || ""} ${row.description2 || ""}`, unit: row.unit || "" })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Historija cijena nije dostupna.");
      suggestions = data.suggestions || {};
    } catch (error) {
      window.showToast?.(error.message, "warn", 4000);
      priceHistoryBtn.disabled = false;
      return;
    }
    priceHistoryBtn.disabled = false;
    const found = candidates.filter((row) => suggestions[String(row.id)]);
    if (!found.length) {
      window.showToast?.("Za ove stavke nema sličnih stavki s cijenom u ranijim kalkulacijama.", "info", 4000);
      return;
    }
    const dialog = document.createElement("dialog");
    dialog.className = "tk-dialog";
    dialog.style.width = "min(980px, calc(100vw - 32px))";
    dialog.innerHTML = `<form method="dialog">
      <div class="tk-dialog-body">
        <h3 style="font-size:18px;margin:0">Cijene iz ranijih kalkulacija</h3>
        <p style="margin:0;color:var(--tk-muted);font-size:14px">Pronađeno ${found.length} od ${candidates.length} stavki bez cijene. Označite cijene koje želite preuzeti: prijedlog je zadnja cijena najsličnije stavke.</p>
        <div style="max-height:58vh;overflow:auto;border:1px solid var(--tk-border);border-radius:10px">
          <table class="tk-history-table">
            <colgroup><col style="width:44px" /><col /><col /><col style="width:160px" /></colgroup>
            <thead><tr><th><input type="checkbox" data-all checked aria-label="Odaberi sve" /></th><th>Stavka</th><th>Najsličnija ranija stavka</th><th style="text-align:right">Cijena (KM)</th></tr></thead>
            <tbody>${found.map((row) => {
              const s = suggestions[String(row.id)];
              const range = s.count > 1 && s.min !== s.max ? `<div style="color:var(--tk-muted)">${s.count} sličnih: ${formatBam(s.min)} – ${formatBam(s.max)}</div>` : "";
              return `<tr>
                <td><input type="checkbox" data-row="${row.id}" checked /></td>
                <td><b>${escapeHtml(row.itemCode || "")}</b> ${escapeHtml(String(row.description || "").slice(0, 140))}<div style="color:var(--tk-muted)">${escapeHtml(row.unit || "")}</div></td>
                <td>${escapeHtml(String(s.description).slice(0, 140))}<div style="color:var(--tk-muted)">${escapeHtml(s.tender || "")} · sličnost ${Math.round(s.score * 100)}%${s.unit_match ? "" : " · druga jedinica mjere"}</div></td>
                <td style="text-align:right"><input data-price="${row.id}" value="${escapeAttr(String(s.price).replace(".", ","))}" aria-label="Cijena" />${range}</td>
              </tr>`;
            }).join("")}</tbody>
          </table>
        </div>
      </div>
      <div class="tk-dialog-actions"><button type="button" class="tk-btn" data-cancel>Odustani</button><button type="submit" class="tk-btn tk-btn-primary">Primijeni odabrane cijene</button></div>
    </form>`;
    document.body.appendChild(dialog);
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    dialog.querySelector("[data-all]").addEventListener("change", (event) => {
      dialog.querySelectorAll("[data-row]").forEach((box) => { box.checked = event.target.checked; });
    });
    dialog.querySelector("form").addEventListener("submit", (event) => {
      event.preventDefault();
      let applied = 0;
      dialog.querySelectorAll("[data-row]").forEach((box) => {
        if (!box.checked) return;
        const row = rows.find((r) => String(r.id) === box.dataset.row);
        const value = dialog.querySelector(`[data-price="${box.dataset.row}"]`).value.trim();
        if (row && toNum(value) > 0) {
          row.price = value;
          applied++;
        }
      });
      dialog.close();
      if (applied) {
        renderTable();
        saveState();
        window.showToast?.(`Preuzeto ${applied} cijena iz historije.`, "success", 3000);
      }
    });
    dialog.showModal();
  });
}
