/* Kalkulator: Kategorije: redoslijed, popusti po kategoriji, zbirovi kategorija. (dio public/app.js, učitava se prije njega) */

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
