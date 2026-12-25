/* Kalkulator: zajednički tenderi. Svi korisnici rade na istim tenderima: svaka izmjena se odmah šalje serveru,
   a tuđe stižu svakih nekoliko sekundi i spajaju se po poljima (merge.js). (dio public/app.js, učitava se prije njega) */

const API_TENDERS_URL = "/api/calculator/tenders";
const API_SYNC_URL = "/api/calculator/sync";
const SAVE_DELAY = 400;
const SYNC_INTERVAL = 4000;
/** Po tenderu: verzija na serveru, zadnji usaglašeni sadržaj i ima li neposlanih izmjena. */
const tenderSync = new Map();
let syncQueue = Promise.resolve();
let syncStamp = "";
let saveTimer = null;
let applyingRemote = false;
let lastInputAt = 0;
let presentColleagues = [];

function tenderUrl(id) {
  return `${API_TENDERS_URL}/${encodeURIComponent(id)}`;
}
async function tenderRequest(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) {
    window.location.href = "/login";
    throw new Error("auth");
  }
  const data = await response.json().catch(() => ({}));
  return { status: response.status, ok: response.ok, data };
}
function setSaveStatus(status, message = "") {
  if (!saveStatusEl) return;
  saveStatusEl.classList.toggle("is-saving", status === "saving");
  saveStatusEl.classList.toggle("is-error", status === "error");
  saveStatusEl.textContent = status === "saving"
    ? "Čuvanje izmjena…"
    : status === "error"
      ? message || "Nije sačuvano: server nije dostupan, pokušavam ponovo"
      : "Sačuvano";
  saveStatusEl.title = status === "saved" ? "Sve izmjene su sačuvane" : saveStatusEl.textContent;
}
function syncInfo(id) {
  if (!tenderSync.has(id)) tenderSync.set(id, { version: 0, base: null, dirty: false });
  return tenderSync.get(id);
}

/* ---------- Slanje mojih izmjena ---------- */

function saveState() {
  // Crtanje tuđih izmjena nije moja izmjena.
  if (applyingRemote || !activeTenderId) return;
  applyCurrentStateToActiveTender();
  syncInfo(activeTenderId).dirty = true;
  setSaveStatus("saving");
  scheduleSave(SAVE_DELAY);
  scheduleTenderListRender();
}
function scheduleSave(delay) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushTenders, delay);
}
/** Slanje i primanje idu jedno po jedno, da starija radnja nikad ne pregazi noviju. */
function inSyncQueue(task) {
  const run = syncQueue.then(task);
  syncQueue = run.catch(() => undefined);
  return run;
}
function flushTenders() {
  clearTimeout(saveTimer);
  rememberUnsaved();
  return inSyncQueue(async () => {
    try {
      // Od najstarijeg, da novi tenderi na serveru dobiju isti redoslijed kao u spisku.
      for (const tender of [...allTenders].reverse()) {
        if (tender.state && syncInfo(tender.id).dirty) await pushTender(tender);
      }
      const pending = allTenders.some((tender) => syncInfo(tender.id).dirty);
      if (pending) scheduleSave(SAVE_DELAY);
      setSaveStatus(pending ? "saving" : "saved");
      rememberUnsaved();
      renderTendersList();
      return true;
    } catch (error) {
      setSaveStatus("error", error?.userMessage);
      scheduleSave(5000);
      return false;
    }
  });
}
async function pushTender(tender) {
  const info = syncInfo(tender.id);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const content = tenderContent(tender);
    if (info.version ? sameValue(content, info.base) : isBlankTender(tender)) {
      info.dirty = false;
      return;
    }
    const result = info.version
      ? await tenderRequest("PUT", tenderUrl(tender.id), { version: info.version, tender: content })
      : await tenderRequest("POST", API_TENDERS_URL, { tender: { ...content, id: tender.id } });
    if (result.ok) {
      info.version = result.data.meta.version;
      info.base = content;
      tender.info = result.data.meta;
      // Ako je korisnik kucao dok je zahtjev putovao, ostatak ide u sljedećem slanju.
      info.dirty = !sameValue(tenderContent(tender), content);
      return;
    }
    if (result.status === 409) {
      receiveTender(tender, result.data);
      continue;
    }
    if (result.status === 410) {
      dropTender(tender.id);
      return;
    }
    const error = new Error(`save_failed_${result.status}`);
    if (result.status === 413 || result.status === 422) error.userMessage = `Nije sačuvano: ${result.data.message}`;
    throw error;
  }
  throw new Error("save_conflict");
}

/* ---------- Primanje tuđih izmjena ---------- */

/** Novi sadržaj sa servera: spaja se s mojim neposlanim izmjenama i, ako je tender otvoren, crta na ekranu. */
function receiveTender(tender, remote) {
  const info = syncInfo(tender.id);
  const mine = tenderContent(tender);
  // Bez polaznog stanja (ponovljeno slanje novog tendera) na serveru je moja ranija verzija, pa važi sadašnja.
  const merged = mergeValue(info.base || remote.tender, mine, remote.tender);
  info.version = remote.meta.version;
  info.base = cloneValue(remote.tender);
  tender.info = remote.meta;
  const mineLeft = !sameValue(merged, remote.tender);
  setTenderContent(tender, merged);
  if (tender.id === activeTenderId) {
    showRemoteState(tender, mine.state);
    if (!mineLeft) info.base = tenderContent(tender);
  }
  info.dirty = mineLeft;
}
async function loadTender(tender) {
  const result = await tenderRequest("GET", tenderUrl(tender.id));
  if (!result.ok) throw new Error(result.status === 404 ? "Tender je u međuvremenu obrisan." : "Tender nije moguće otvoriti. Pokušajte ponovo.");
  const info = syncInfo(tender.id);
  setTenderContent(tender, result.data.tender);
  info.version = result.data.meta.version;
  info.base = cloneValue(result.data.tender);
  info.dirty = false;
  tender.info = result.data.meta;
}
/** Spisak sa servera je mjerodavan; moji još neposlani novi tenderi ostaju na vrhu. */
function receiveTenderList(list) {
  const known = new Map(allTenders.map((tender) => [tender.id, tender]));
  const listed = new Set(list.map((item) => item.id));
  const local = allTenders.filter((tender) => !listed.has(tender.id) && !syncInfo(tender.id).version);
  const open = findTender(activeTenderId);
  allTenders = [...local, ...list.map((item) => {
    const tender = known.get(item.id) || { id: item.id, label: item.name, state: null };
    tender.info = item;
    if (!tender.state) {
      syncInfo(item.id).version = item.version;
      if (item.analysis_id) tender.analysisId = item.analysis_id;
      if (item.lot) tender.lot = item.lot;
    }
    return tender;
  })];
  // Otvoreni tender ostaje dok provjera ne potvrdi da je obrisan.
  if (open && !allTenders.includes(open)) allTenders.unshift(open);
  renderTendersList();
}
async function pollTenders() {
  if (document.hidden) return;
  await inSyncQueue(async () => {
    const active = findTender(activeTenderId);
    const info = active ? syncInfo(active.id) : null;
    const query = new URLSearchParams({ stamp: syncStamp, active: info?.version ? active.id : "", version: String(info?.version || 0) });
    const result = await tenderRequest("GET", `${API_SYNC_URL}?${query}`);
    if (!result.ok) return;
    syncStamp = result.data.stamp;
    if (result.data.tenders) receiveTenderList(result.data.tenders);
    if (!active || active.id !== activeTenderId) return;
    presentColleagues = result.data.present || [];
    renderPresence();
    if (result.data.deleted) {
      dropTender(active.id);
    } else if (result.data.active && Date.now() - lastInputAt > 800) {
      // Usred kucanja se ekran ne dira; isti sadržaj stiže i u sljedećem krugu.
      receiveTender(active, result.data.active);
      if (info.dirty) scheduleSave(SAVE_DELAY);
    }
  });
}
function startTenderSync() {
  document.addEventListener("input", () => { lastInputAt = Date.now(); }, true);
  const loop = () => pollTenders().catch(() => undefined).finally(() => setTimeout(loop, SYNC_INTERVAL));
  loop();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flushTenders();
    else pollTenders().catch(() => undefined);
  });
  window.addEventListener("pagehide", rememberUnsaved);
}

/* ---------- Neposlane izmjene (prekid veze, zatvorena stranica) ---------- */

function unsavedKey() {
  return `${STORAGE_KEY}__neposlano`;
}
function readUnsaved() {
  try {
    const parsed = JSON.parse(safeLocalStorageGet(unsavedKey()) || "{}");
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
function rememberUnsaved() {
  const all = readUnsaved();
  allTenders.forEach((tender) => {
    const info = syncInfo(tender.id);
    if (tender.state && info.dirty && !(!info.version && isBlankTender(tender))) {
      all[tender.id] = { version: info.version, base: info.base, content: tenderContent(tender) };
    } else {
      delete all[tender.id];
    }
  });
  safeLocalStorageSet(unsavedKey(), JSON.stringify(all));
}
async function restoreUnsaved() {
  for (const [id, saved] of Object.entries(readUnsaved())) {
    let tender = findTender(id);
    if (saved.version && !tender) continue;
    if (!tender) {
      tender = { id, label: "", state: null };
      allTenders.unshift(tender);
      setTenderContent(tender, saved.content);
    } else {
      await loadTender(tender);
      const info = syncInfo(id);
      const remote = info.base;
      setTenderContent(tender, saved.base ? mergeValue(saved.base, saved.content, remote) : remote);
    }
    syncInfo(id).dirty = true;
  }
}

/* ---------- Prikaz tuđih izmjena ---------- */

function focusedField() {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return null;
  const row = el.closest("[data-row-id]");
  const material = el.closest("[data-material-id]");
  const scenario = el.closest("[data-scenario-id], [data-category-scenario-id]");
  let selector = "";
  if (row && material && el.dataset.materialField) {
    selector = `[data-row-id="${row.dataset.rowId}"] [data-material-id="${CSS.escape(material.dataset.materialId)}"] [data-material-field="${el.dataset.materialField}"]`;
  } else if (row && el.dataset.field) {
    selector = `[data-row-id="${row.dataset.rowId}"] [data-field="${el.dataset.field}"]`;
  } else if (scenario && el.dataset.action) {
    const own = scenario.dataset.scenarioId
      ? `[data-scenario-id="${scenario.dataset.scenarioId}"]`
      : `[data-category-scenario-id="${scenario.dataset.categoryScenarioId}"]`;
    selector = `${own} [data-action="${el.dataset.action}"]${el.dataset.category ? `[data-category="${CSS.escape(el.dataset.category)}"]` : ""}`;
  }
  if (!selector) return null;
  return { selector, value: el.value, start: el.selectionStart, end: el.selectionEnd, rowId: row ? Number(row.dataset.rowId) : null, field: el.dataset.field || "" };
}
function restoreFocusedField(focus, before) {
  if (!focus) return;
  const el = document.querySelector(focus.selector);
  if (!el) return;
  // Tek ukucan broj ("12") ne smije se pretvoriti u uređen prikaz ("12,00") dok korisnik kuca.
  const old = (before.rows || []).find((row) => row.id === focus.rowId);
  const now = rows.find((row) => row.id === focus.rowId);
  if (focus.field && old && now && String(old[focus.field] ?? "") === String(now[focus.field] ?? "")) el.value = focus.value;
  el.focus({ preventScroll: true });
  // Novo polje ne pamti da je u njemu kucano, pa se uređivanje pri izlasku pokreće ručno.
  el.addEventListener("blur", () => el.dispatchEvent(new Event("change", { bubbles: true })), { once: true });
  try {
    el.setSelectionRange(focus.start, focus.end);
  } catch {
    // Neka polja nemaju označavanje teksta.
  }
}
function showRemoteState(tender, before) {
  const focus = focusedField();
  applyingRemote = true;
  try {
    preserveViewportWhile(() => {
      applyStateToUI(tender.state);
      renderCategoryList();
      renderTable();
    });
    restoreFocusedField(focus, before);
    const old = new Map((before.rows || []).map((row) => [row.id, row]));
    rows.filter((row) => !sameValue(row, old.get(row.id))).forEach((row) => {
      rowsBody.querySelector(`tr[data-row-id="${row.id}"]`)?.classList.add("is-remote-change");
    });
  } finally {
    applyingRemote = false;
  }
}
function renderPresence() {
  const el = document.getElementById("tenderPresence");
  if (!el) return;
  el.hidden = !presentColleagues.length;
  el.textContent = presentColleagues.length ? `Na ovom tenderu su i: ${presentColleagues.join(", ")}` : "";
}
