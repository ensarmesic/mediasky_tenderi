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
  importSummaryEl.addEventListener("change", (event) => {
    const lot = event.target instanceof HTMLInputElement ? event.target.dataset.importLot : undefined;
    if (lot === undefined || !pendingImport) return;
    const selected = new Set(pendingImport.selectedLots);
    if (event.target.checked) selected.add(lot);
    else selected.delete(lot);
    pendingImport.selectedLots = [...selected];
    renderImportSummary(pendingImport);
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
