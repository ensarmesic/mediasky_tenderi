/* Kalkulator: Čuvanje stanja: tenderi u kalkulatoru, localStorage i server, prebacivanje između tendera. (dio public/app.js, učitava se prije njega) */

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
