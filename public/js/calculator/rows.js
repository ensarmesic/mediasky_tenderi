/* Kalkulator: Stavke: iznosi reda (2 decimale), materijali, šifre stavki, dodavanje, kopiranje i brisanje redova. (dio public/app.js, učitava se prije njega) */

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
