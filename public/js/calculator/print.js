/* Kalkulator: Ispis kalkulacije. (dio public/app.js, učitava se prije njega) */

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
