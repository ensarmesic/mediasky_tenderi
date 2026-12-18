/* Kalkulator: Uvoz stavki iz CSV, Excel (.xlsx, XML) i iz analize tendera. (dio public/app.js, učitava se prije njega) */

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
/** Lotovi označeni za ponudu (samo kod nabavke po lotovima). */
function selectedImportLots(result) {
  if (!result.lots?.length) return [];
  result.selectedLots ||= result.lots.map((lot) => lot.lot);
  return result.lots.filter((lot) => result.selectedLots.includes(lot.lot));
}
/** Nabavka po lotovima: bira se koji se lotovi nude, a svaki postaje zaseban tender. */
function importLotsHtml(result, selected) {
  if (!result.lots?.length) return "";
  return `<fieldset class="import-lots">
      <legend>Koje lotove nudite?</legend>
      <p>Svaki lot je zasebna ponuda, pa od svakog nastaje poseban tender sa svojim popustom, PDV-om i ukupnom cijenom.</p>
      ${result.lots.map((lot) => `<label><input type="checkbox" data-import-lot="${escapeAttr(lot.lot)}"${selected.includes(lot) ? " checked" : ""} />
        <span><strong>${lot.lot ? `Lot ${escapeHtml(lot.lot)}` : "Bez lota"}</strong> ${escapeHtml(lot.name)} <small>${result.rows.filter((row) => row.lot === lot.lot).length} stavki</small></span></label>`).join("")}
    </fieldset>`;
}
function renderImportSummary(result) {
  if (!importSummaryEl) return;
  const byLots = Boolean(result.lots?.length);
  const selected = selectedImportLots(result);
  const visible = result.rows.filter((row) => !byLots || selected.some((lot) => lot.lot === row.lot));
  const modeBox = document.querySelector(".import-mode");
  if (modeBox) modeBox.style.display = byLots ? "none" : "";
  if (confirmImportBtn) {
    confirmImportBtn.disabled = !visible.length;
    confirmImportBtn.textContent = selected.length > 1 ? `Napravi ${selected.length} tendera (po lotu)` : byLots ? "Napravi tender za lot" : "Uvezi stavke";
  }
  const categoryCounts = new Map();
  visible.forEach((row) => categoryCounts.set(row.category, (categoryCounts.get(row.category) || 0) + 1));
  const total = visible.reduce((sum, row) => round2(sum + round2(toNum(row.qty) * round2(toNum(row.price)))), 0);
  const warningCount = visible.filter((row) => !String(row.description || "").trim() || !String(row.unit || "").trim() || toNum(row.qty) <= 0).length;
  importSummaryEl.innerHTML = `${importLotsHtml(result, selected)}
    <div class="import-summary-grid">
      <div class="import-summary-stat"><span>Datoteka</span><strong>${escapeHtml(result.fileName)}</strong></div>
      <div class="import-summary-stat"><span>Pronađene stavke</span><strong>${visible.length}</strong></div>
      ${byLots ? `<div class="import-summary-stat"><span>Lotovi u ponudi</span><strong>${selected.length} od ${result.lots.length}</strong></div>` : `<div class="import-summary-stat"><span>Ukupna vrijednost</span><strong>${formatBam(total)}</strong></div>`}
      <div class="import-summary-stat${warningCount ? " has-warning" : ""}"><span>Za provjeru</span><strong>${warningCount}</strong></div>
    </div>
    <p class="import-category-list"><strong>Kategorije:</strong> ${Array.from(categoryCounts, ([name, count]) => `${escapeHtml(name)} (${count})`).join(", ")}</p>
    <div class="import-preview-wrap">
      <table class="import-preview-table">
        <thead><tr><th>R. br.</th><th>Kategorija</th><th>Opis</th><th>J. mjere</th><th>Količina</th><th></th></tr></thead>
        <tbody>${result.rows.map((row, index) => (!visible.includes(row) ? "" : `${byLots && row.lot !== result.rows[index - 1]?.lot ? `
          <tr class="import-lot-row"><td colspan="6">Lot ${escapeHtml(row.lot)}</td></tr>` : ""}
          <tr class="${!String(row.description || "").trim() || !String(row.unit || "").trim() || toNum(row.qty) <= 0 ? "import-row-warning" : ""}">
            <td><input data-import-index="${index}" data-import-field="itemCode" value="${escapeAttr(row.itemCode)}" aria-label="Redni broj" /></td>
            <td><input data-import-index="${index}" data-import-field="category" value="${escapeAttr(row.category)}" aria-label="Kategorija" /></td>
            <td><textarea data-import-index="${index}" data-import-field="description" aria-label="Opis">${escapeHtml(row.description)}</textarea></td>
            <td><input data-import-index="${index}" data-import-field="unit" value="${escapeAttr(row.unit)}" aria-label="Jedinica mjere" /></td>
            <td><input data-import-index="${index}" data-import-field="qty" value="${escapeAttr(row.qty)}" aria-label="Količina" /></td>
            <td><button type="button" data-remove-import-row="${index}" aria-label="Ukloni stavku">Ukloni</button></td>
          </tr>`)).join("")}</tbody>
      </table>
    </div>
  `;
}
/** Naziv tendera za jedan lot: broj i naziv lota su prvi, da se tenderi razlikuju u spisku. */
function lotTenderName(lot, title) {
  return [`Lot ${lot.lot}`, lot.name, title].filter(Boolean).join(" – ");
}
function applyPendingImport() {
  if (!pendingImport) return;
  const lots = selectedImportLots(pendingImport);
  if (pendingImport.lots?.length) {
    if (!lots.length) return;
    // Novi tender ide na vrh spiska: od zadnjeg prema prvom, pa na kraju ostaje otvoren prvi lot.
    [...lots].reverse().forEach((lot) => {
      createTender();
      if (tenderNameInput) tenderNameInput.value = lotTenderName(lot, pendingImport.fileName);
      importRowsIntoTender(pendingImport.rows.filter((row) => row.lot === lot.lot), true);
      linkTenderToAnalysis(pendingImport.analysisId, lot.lot);
      saveState();
    });
    finishImport(lots.length > 1 ? `Napravljeno ${lots.length} tendera, po jedan za svaki lot. Otvorite ih pod "Tenderi".` : `Lot ${lots[0].lot} je uvezen kao zaseban tender.`);
    return;
  }
  const mode = document.querySelector('input[name="importMode"]:checked')?.value || "new";
  if (mode === "new") {
    createTender();
    const importedName = pendingImport.source === "analysis"
      ? String(pendingImport.fileName || "")
      : String(pendingImport.fileName || "").replace(/\.[^.]+$/, "");
    if (tenderNameInput) tenderNameInput.value = importedName;
  }
  importRowsIntoTender(pendingImport.rows, mode === "replace" || mode === "new");
  if (pendingImport.altLabels) applyAltColumnLabels(pendingImport.altLabels);
  if (pendingImport.source === "analysis") linkTenderToAnalysis(pendingImport.analysisId);
  finishImport(`Uvezeno ${pendingImport.rows.length} stavki.`);
}
function linkTenderToAnalysis(analysisId, lot = "") {
  const activeTender = allTenders.find((t) => t.id === activeTenderId);
  if (!activeTender || !analysisId) return;
  activeTender.analysisId = Number(analysisId);
  if (lot) activeTender.lot = String(lot);
  else delete activeTender.lot;
}
function finishImport(message) {
  renderCategoryList();
  renderTable();
  syncPrintMeta();
  saveState();
  importDialog?.close();
  if (typeof window.showToast === "function") window.showToast(message, "success");
  pendingImport = null;
}
function importRowsIntoTender(sources, clear) {
  if (clear) {
    rows = [];
    categories = [];
    categoryDiscounts = {};
    nextRowId = 1;
  }
  sources.forEach((source) => {
    const category = normalizeCategory(source.category);
    if (!categories.includes(category)) categories.push(category);
    if (!(category in categoryDiscounts)) categoryDiscounts[category] = "0";
    rows.push({
      id: uniqueId(), category,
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
    // Tenderi su zajednički: ako ga je neko već prebacio, nudi se njegov umjesto duplikata bez cijena.
    const existing = allTenders.find((t) => Number(t.analysisId) === Number(analysisId) && (!lot || t.lot === lot));
    if (existing) {
      const again = await window.Tk.confirmDialog({
        title: "Ovaj tender je već u kalkulatoru",
        message: `Već postoji „${tenderName(existing)}“${existing.info?.owner ? ` (autor: ${existing.info.owner})` : ""}. Dugme „Odustani“ otvara taj tender. Ponovo ga prebacite samo ako je predmjer promijenjen: nastaje novi tender bez cijena, a obrasci koriste njega.`,
        confirmLabel: "Prebaci ponovo",
      });
      if (!again) {
        await switchTender(existing.id);
        return;
      }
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
