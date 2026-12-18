/* Kalkulator: stanje otvorenog tendera i rad sa spiskom: otvaranje, novi, kopiranje, brisanje. Čuvanje i usaglašavanje
   sa serverom je u sync.js. (dio public/app.js, učitava se prije njega) */

function normalizeStorageUserPart(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized || "unknown";
}
async function configureStorageKeys() {
  const { data: me } = await tenderRequest("GET", "/api/me");
  if (!me.authenticated) {
    window.location.href = "/login";
    throw new Error("auth");
  }
  STORAGE_KEY = `${STORAGE_KEY_BASE}__${normalizeStorageUserPart(me.username)}`;
}
function findTender(id) {
  return allTenders.find((tender) => tender.id === id);
}
function newTenderId() {
  return `t-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
}
/** Ono što se čuva i poredi; ostalo na tenderu su podaci za spisak. */
function tenderContent(tender) {
  if (tender.id === activeTenderId) applyCurrentStateToActiveTender();
  const content = { label: tender.label || "", state: tender.state };
  if (tender.analysisId) content.analysisId = tender.analysisId;
  if (tender.lot) content.lot = tender.lot;
  return cloneValue(content);
}
function setTenderContent(tender, content) {
  tender.label = content.label || "";
  tender.state = { ...emptyTenderState(), ...cloneValue(content.state) };
  if (content.analysisId) tender.analysisId = content.analysisId;
  else delete tender.analysisId;
  if (content.lot) tender.lot = content.lot;
  else delete tender.lot;
}
function isBlankTender(tender) {
  const state = tender.state || {};
  return !(state.rows || []).length && !(state.categories || []).length && !String(state.tenderName || "").trim();
}
function setInputValue(input, value) {
  if (input && input.value !== value) input.value = value;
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
function applyCurrentStateToActiveTender() {
  const tender = findTender(activeTenderId);
  if (!tender) return;
  tender.state = currentStatePayload();
  tender.label = (tender.state.tenderName || tender.label || "Tender").trim();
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
  categoryDiscounts = isPlainObject(state.categoryDiscounts) ? state.categoryDiscounts : {};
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
  categoryReductionScenarios = (Array.isArray(state.categoryReductionScenarios) ? state.categoryReductionScenarios : [])
    .map((scenario) => ({ ...scenario, rates: isPlainObject(scenario?.rates) ? scenario.rates : {} }));
  nextCategoryReductionScenarioId = Number.isFinite(state.nextCategoryReductionScenarioId) ? state.nextCategoryReductionScenarioId : 1;
  applyAltColumnLabels(state.altColumnLabels);
  setInputValue(tenderNameInput, typeof state.tenderName === "string" ? state.tenderName : "");
  setInputValue(offerNumberInput, typeof state.offerNumber === "string" ? state.offerNumber : "");
  setInputValue(vatRateInput, state.vatRate != null ? String(state.vatRate) : "17");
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
/** Postavlja tender kao otvoren i crta ga. Samo crtanje nije izmjena, pa se ništa ne šalje. */
function openTender(tender) {
  activeTenderId = tender.id;
  presentColleagues = [];
  renderPresence();
  applyingRemote = true;
  try {
    applyStateToUI(tender.state || emptyTenderState());
    renderCategoryList();
    renderTable();
  } finally {
    applyingRemote = false;
  }
  const info = syncInfo(tender.id);
  if (info.version && !info.dirty) info.base = tenderContent(tender);
  safeLocalStorageSet(`${STORAGE_KEY}__otvoren`, tender.id);
  renderTendersList();
}
async function switchTender(tenderId) {
  if (!tenderId || tenderId === activeTenderId) return;
  const tender = findTender(tenderId);
  if (!tender) return;
  const info = syncInfo(tenderId);
  if (!tender.state || (info.version && !info.dirty)) {
    try {
      await inSyncQueue(() => loadTender(tender));
    } catch (error) {
      window.showToast?.(error.message, "error", 4000);
      return;
    }
  }
  applyCurrentStateToActiveTender();
  openTender(tender);
  pollTenders().catch(() => undefined);
}
function addTender(state, label) {
  applyCurrentStateToActiveTender();
  const tender = { id: newTenderId(), label, state };
  allTenders.unshift(tender);
  openTender(tender);
  return tender;
}
function createTender() {
  saveState();
  addTender(emptyTenderState(), newTenderLabel());
}
async function duplicateTender(tenderId) {
  const source = findTender(tenderId);
  if (!source) return;
  if (!source.state) {
    try {
      await inSyncQueue(() => loadTender(source));
    } catch (error) {
      window.showToast?.(error.message, "error", 4000);
      return;
    }
  }
  const { state } = tenderContent(source);
  state.tenderName = `${state.tenderName || source.label || "Tender"} - kopija`;
  addTender(state, state.tenderName);
  saveState();
}
async function deleteTender(tenderId) {
  const tender = findTender(tenderId);
  if (!tender) return;
  if (!window.confirm(`Obrisati tender "${tenderName(tender)}"? Briše se za sve korisnike.`)) return;
  try {
    await inSyncQueue(async () => {
      if (!syncInfo(tenderId).version) return;
      const result = await tenderRequest("DELETE", tenderUrl(tenderId));
      if (!result.ok && result.status !== 404) throw new Error(result.data.message || "Brisanje nije uspjelo.");
    });
  } catch (error) {
    window.showToast?.(error.message, "error", 4000);
    return;
  }
  dropTender(tenderId, false);
}
/** Uklanja tender iz preglednika; ako je bio otvoren, otvara sljedeći. */
function dropTender(tenderId, byColleague = true) {
  const tender = findTender(tenderId);
  if (!tender) return;
  if (byColleague) window.showToast?.(`Tender "${tenderName(tender)}" je u međuvremenu obrisan.`, "warn", 5000);
  allTenders = allTenders.filter((item) => item.id !== tenderId);
  tenderSync.delete(tenderId);
  if (activeTenderId === tenderId) {
    activeTenderId = null;
    if (!allTenders.length) openTender(newLocalTender());
    else switchTender(allTenders[0].id);
  }
  renderTendersList();
}
function newLocalTender() {
  const tender = { id: newTenderId(), label: "Tender 1", state: emptyTenderState() };
  allTenders.unshift(tender);
  return tender;
}
function tenderName(tender) {
  return tender.state?.tenderName?.trim() || tender.info?.name || tender.label || "Tender";
}
function renderTendersList() {
  if (!tendersListEl) return;
  tendersListEl.innerHTML = "";
  allTenders.forEach((tender) => {
    const row = document.createElement("div");
    row.className = `tender-row${tender.id === activeTenderId ? " active" : ""}`;
    const info = tender.info;
    const details = [
      tender.state?.offerNumber || info?.offer_number,
      info && `${info.rows} stavki`,
      info && info.net > 0 && `${formatBam(info.net)} bez PDV-a`,
      info?.owner && `autor: ${info.owner}`,
      info?.editor && `zadnja izmjena: ${info.editor}, ${window.Tk.formatDate(info.updated_at, true)}`,
    ].filter(Boolean).join(" · ");
    row.innerHTML = `
      <div class="tender-meta">
        <strong>${escapeHtml(tenderName(tender))}</strong>
        <small>${escapeHtml(details || "novi tender")}</small>
      </div>
      <div class="tender-actions">
        <button type="button" data-action="open-tender" data-tender-id="${escapeAttr(tender.id)}">Otvori</button>
        <button type="button" data-action="duplicate-tender" data-tender-id="${escapeAttr(tender.id)}">Kopiraj</button>
        ${!info || info.can_delete ? `<button type="button" data-action="delete-tender" data-tender-id="${escapeAttr(tender.id)}">Obrisi</button>` : ""}
      </div>
    `;
    tendersListEl.appendChild(row);
  });
}
/** Početno učitavanje: spisak, neposlane izmjene od ranije, pa zadnji otvoreni tender. */
async function loadState() {
  const result = await tenderRequest("GET", API_TENDERS_URL);
  if (!result.ok) throw new Error("Spisak tendera nije učitan.");
  syncStamp = result.data.stamp;
  allTenders = [];
  receiveTenderList(result.data.tenders);
  await restoreUnsaved();
  const tender = findTender(safeLocalStorageGet(`${STORAGE_KEY}__otvoren`)) || allTenders[0] || newLocalTender();
  if (!tender.state) await loadTender(tender);
  openTender(tender);
  if (allTenders.some((item) => syncInfo(item.id).dirty)) flushTenders();
  else setSaveStatus("saved");
}
