/* Kalkulator: Tabela stavki: crtanje, filteri i pretraga, kolone Cijene 1-3, visina opisa. (dio public/app.js, učitava se prije njega) */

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
