/* Kalkulator: Ukupni iznosi, PDV i scenariji umanjenja. (dio public/app.js, učitava se prije njega) */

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
  // Isti iznos stalno vidljiv u zalijepljenoj traci na vrhu, bez skrolanja do pregleda.
  const liveNetEl = document.getElementById("liveNetTotalValue");
  if (liveNetEl) liveNetEl.textContent = formatBam(sumNet);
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
