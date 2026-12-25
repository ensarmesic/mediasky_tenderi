(function () {
  "use strict";
  const Tk = window.Tk;
  const { api, ICONS, escapeHtml, formatDate, formatBytes, formatNumber, relativeDays, timeAgo, dateTile, showToast, confirmDialog, renderMarkdown, aiNotice, plural } = Tk;

  const match = window.location.pathname.match(/\/analize\/(\d+)/);
  const ANALYSIS_ID = match ? Number(match[1]) : null;

  const els = {
    crumb: document.getElementById("crumb"),
    title: document.getElementById("titleEdit"),
    status: document.getElementById("statusBadge"),
    meta: document.getElementById("metaRow"),
    actions: document.getElementById("headerActions"),
    notice: document.getElementById("notice"),
    content: document.getElementById("content"),
  };

  const STATUS = {
    queued: ["U redu čekanja", "tk-badge-info is-pulsing"],
    processing: ["Analiza u toku", "tk-badge-info is-pulsing"],
    completed: ["Završeno", "tk-badge-success"],
    failed: ["Greška", "tk-badge-danger"],
  };

  const CATEGORY_LABELS = {
    exclusion: "Lična sposobnost (razlozi za isključenje)",
    professional: "Sposobnost obavljanja profesionalne djelatnosti",
    economic_financial: "Ekonomska i finansijska sposobnost",
    technical_professional: "Tehnička i profesionalna sposobnost",
    quality_standards: "Standardi kvaliteta",
    technical_specification: "Tehnička specifikacija",
    formal: "Formalni zahtjevi ponude",
    other: "Ostali uslovi",
  };

  const SEVERITY = {
    high: ["Visok rizik", "tk-badge-danger", 0],
    medium: ["Srednji rizik", "tk-badge-warning", 1],
    low: ["Nizak rizik", "tk-badge-info", 2],
  };

  const TABS = [
    { key: "pregled", label: "Pregled" },
    { key: "uslovi", label: "Uslovi", count: (r) => r.requirements.filter((x) => !isExecution(x)).length },
    { key: "dokumenti", label: "Dokumenti za ponudu", count: (r) => r.required_documents.length },
    { key: "rokovi", label: "Rokovi", count: (r) => r.deadlines.length },
    { key: "stavke", label: "Stavke", count: (r) => r.items.length },
    { key: "obrasci", label: "Obrasci za ponudu" },
    { key: "provjera", label: "Provjera ponude" },
    { key: "rizici", label: "Rizici", count: (r) => r.risks.length },
    { key: "pitanja", label: "Pitaj Claude" },
    { key: "otvaranje", label: "Otvaranje ponuda" },
    { key: "izvori", label: "Izvori" },
  ];

  const SUGGESTIONS = [
    "Koji su tačno uslovi za reference i kako se dokazuju?",
    "Kolika je garancija za ozbiljnost ponude i u kojoj formi se dostavlja?",
    "Da li je dozvoljeno podugovaranje i pod kojim uslovima?",
    "Koji su penali za kašnjenje i ima li ograničenja?",
  ];

  const state = {
    analysis: null,
    documents: [],
    questions: [],
    archive: {},
    drafts: [],
    pipelineLabels: {},
    extrasTimer: null,
    offer: null,
    offerLoaded: false,
    ai: null,
    activeTab: "pregled",
    filters: { reqQuery: "", reqStatus: "all", itemQuery: "", itemLot: "" },
    pollTimer: null,
    questionTimer: null,
    renderedStatus: null,
  };

  if (!ANALYSIS_ID) {
    els.content.innerHTML = errorBox("Analiza nije pronađena.");
    return;
  }

  /* ---------- Pomoćne ---------- */

  function errorBox(message) {
    return `<div class="tk-alert tk-alert-danger">${ICONS.alert}<div>${escapeHtml(message)}</div></div>`;
  }

  const STAGE_BADGES = {
    with_offer: '<span class="tk-badge tk-badge-brand no-dot" title="Dokaz se dostavlja uz ponudu">Uz ponudu</span>',
    after_award: '<span class="tk-badge tk-badge-warning no-dot" title="Dostavlja samo izabrani ponuđač, u roku koji odredi ugovorni organ">Nakon izbora</span>',
  };

  function stageBadge(stage) {
    return STAGE_BADGES[stage] || "";
  }

  function legal(text) {
    return text ? `<div class="tk-source tk-legal">${ICONS.shield}<span>${escapeHtml(text)}</span></div>` : "";
  }

  function source(text) {
    return text ? `<div class="tk-source">${ICONS.file}<span>${escapeHtml(text)}</span></div>` : "";
  }

  function result() {
    return state.analysis?.result || null;
  }

  function progressOf(section, index) {
    return state.analysis?.progress?.[`${section}.${index}`] || null;
  }

  /** Tehnički zahtjev bez dokaza uz ponudu ne prikazuje se u uslovima: to su osobine stavki predmjera (isto pravilo u TenderAnalysis). */
  const isExecution = (r) => r.category === "technical_specification" && r.evidence_stage !== "with_offer";

  function counts(section) {
    const list = (result()?.[section] || []).map((x, i) => ({ x, i })).filter(({ x }) => section !== "requirements" || !isExecution(x));
    const done = list.filter(({ i }) => progressOf(section, i)?.done).length;
    return { done, total: list.length, percent: list.length ? Math.round((done / list.length) * 100) : 0 };
  }

  function value(text) {
    return text ? `<div class="tk-kv-value">${escapeHtml(text)}</div>` : '<div class="tk-kv-value is-empty">Nije navedeno</div>';
  }

  function emptyState(icon, title, text) {
    return `<div class="tk-card"><div class="tk-empty"><span class="tk-empty-icon">${ICONS[icon]}</span><strong>${escapeHtml(title)}</strong><span>${escapeHtml(text)}</span></div></div>`;
  }

  function calculatorUrl(lot = "") {
    return `/kalkulator?analiza=${ANALYSIS_ID}${lot ? `&lot=${encodeURIComponent(lot)}` : ""}`;
  }

  /* ---------- Zaglavlje ---------- */

  function renderHeader() {
    const a = state.analysis;
    document.title = `${a.title} | ${Tk.APP_NAME}`;
    els.crumb.textContent = a.title;
    if (document.activeElement !== els.title) els.title.textContent = a.title;
    els.title.contentEditable = "true";

    const [label, cls] = STATUS[a.status] || [a.status, ""];
    els.status.innerHTML = `<span class="tk-badge ${cls}">${escapeHtml(label)}</span>`;

    const meta = [];
    if (a.contracting_authority) meta.push(`<span>${ICONS.building}${escapeHtml(a.contracting_authority)}</span>`);
    if (a.procurement_number) meta.push(`<span>${ICONS.hash}${escapeHtml(a.procurement_number)}</span>`);
    if (a.submission_deadline) meta.push(`<span>${ICONS.calendar}Rok za ponude: <b style="color:var(--tk-text)">${escapeHtml(formatDate(a.submission_deadline))}</b> (${escapeHtml(relativeDays(a.submission_deadline))})</span>`);
    meta.push(`<span>${ICONS.file}${state.documents.length} ${plural(state.documents.length, "dokument", "dokumenta", "dokumenata")}</span>`);
    if (a.owner) meta.push(`<span>${ICONS.user}${escapeHtml(a.owner)}</span>`);
    if (Number(a.cost_usd) > 0) meta.push(`<span title="Procijenjena cijena svih Claude zahtjeva za ovaj tender (analiza, pitanja, procjena, dopisi)">${ICONS.sparkle}AI trošak: ${escapeHtml(Tk.formatUsd(a.cost_usd))}</span>`);
    els.meta.innerHTML = meta.join("");

    const buttons = [];
    if (a.status === "completed") {
      if ((a.result?.items || []).length) {
        buttons.push(`<a class="tk-btn tk-btn-primary" href="${calculatorUrl()}">${ICONS.calculator}<span>Prebaci u kalkulator</span></a>`);
      }
      buttons.push(`<button type="button" class="tk-btn" data-action="print">${ICONS.print}<span>Ispis</span></button>`);
    }
    if (a.status === "completed") {
      buttons.push(`<button type="button" class="tk-btn" data-action="amend" title="Izmjena ili pojašnjenje tenderske dokumentacije">${ICONS.upload}<span>Dodaj izmjenu TD</span></button>`);
    }
    if (a.status === "completed" || a.status === "failed") {
      buttons.push(`<button type="button" class="tk-btn" data-action="retry">${ICONS.refresh}<span>${a.status === "failed" ? "Pokušaj ponovo" : "Ponovi analizu"}</span></button>`);
    }
    if (a.can_delete) buttons.push(`<button type="button" class="tk-btn tk-btn-danger" data-action="delete"${a.status === "processing" ? " disabled" : ""}>${ICONS.trash}<span>Obriši</span></button>`);
    els.actions.innerHTML = buttons.join("");
  }

  els.actions.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "print") window.print();
    if (action === "retry") retry();
    if (action === "delete") remove();
    if (action === "amend") amendDialog();
  });

  /** Izmjena TD: dokumenti se dodaju analizi i Claude ponovo analizira cijelu dokumentaciju. */
  function amendDialog() {
    const dialog = document.createElement("dialog");
    dialog.className = "tk-dialog";
    dialog.innerHTML = `<form method="dialog" class="tk-stack" style="gap:0">
      <div class="tk-card-head"><div class="tk-card-title">Izmjena tenderske dokumentacije</div></div>
      <div class="tk-dialog-body tk-form">
        <p class="tk-small" style="margin:0">Ubacite izmjenu, ispravku ili pojašnjenje TD koje je objavio ugovorni organ. Claude ponovo analizira dokumentaciju zajedno s izmjenom (izmjene imaju prednost), a vi dobijate spisak promjena: rokovi, uslovi, dokumenti, garancije i predmjer. Označene stavke checkliste ostaju označene, a prilozi se uzimaju iz nove dokumentacije.</p>
        <label class="tk-dropzone" style="padding:22px"><input type="file" name="files" multiple accept=".pdf,.docx,.xlsx,.txt,.csv,application/pdf" required /><strong>Odaberite dokument(e) izmjene</strong><span class="tk-muted tk-small">PDF, Word, Excel · do 50 MB po dokumentu. Uz Word dodajte i njegov PDF, jer se prilozi popunjavaju na PDF-u</span></label>
        <div class="tk-file-list" data-files></div>
        <p class="tk-small tk-muted" style="margin:0">Traje kao nova analiza (2 do 8 minuta) i košta otprilike isto. Ako obrada ne uspije, dosadašnja analiza ostaje važeća.</p>
        <div class="tk-alert tk-alert-danger" data-error hidden></div>
      </div>
      <div class="tk-dialog-actions"><button type="button" class="tk-btn" data-cancel>Odustani</button><button type="submit" class="tk-btn tk-btn-primary" data-submit>${ICONS.sparkle}<span>Obradi izmjenu</span></button></div>
    </form>`;
    document.body.appendChild(dialog);
    const input = dialog.querySelector('input[type="file"]');
    input.addEventListener("change", () => {
      dialog.querySelector("[data-files]").innerHTML = [...input.files].map((f) => `<div class="tk-file"><span class="tk-file-icon">${escapeHtml((f.name.split(".").pop() || "").toLowerCase())}</span><span class="tk-file-name">${escapeHtml(f.name)}</span><span class="tk-file-size">${escapeHtml(formatBytes(f.size))}</span></div>`).join("");
    });
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    dialog.querySelector("form").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!input.files.length) return;
      const button = dialog.querySelector("[data-submit]");
      const error = dialog.querySelector("[data-error]");
      button.disabled = true;
      error.hidden = true;
      const data = new FormData();
      [...input.files].forEach((f) => data.append("files[]", f));
      try {
        const response = await fetch(`/api/analyses/${ANALYSIS_ID}/amendments`, { method: "POST", body: data, credentials: "same-origin", headers: { Accept: "application/json" } });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || "Izmjena nije poslana. Pokušajte ponovo.");
        dialog.close();
        showToast("Izmjena je primljena. Claude ponovo analizira dokumentaciju.", "success");
        state.renderedStatus = null;
        load();
      } catch (e) {
        error.textContent = e.message;
        error.hidden = false;
        button.disabled = false;
      }
    });
    dialog.showModal();
  }

  const CHANGE_ICONS = { deadline: "calendar", deadline_added: "calendar", requirement_added: "check", requirement_removed: "trash", requirement_changed: "refresh", document_added: "file", document_removed: "trash", document_changed: "refresh", risk: "alert", guarantee: "shield", items: "list", item: "list", amendment: "note", overview: "info" };

  /** Kartica s promjenama nakon izmjene TD (najnovija izmjena + ranije). */
  function revisionsCard() {
    const revisions = state.analysis.revisions || [];
    if (!revisions.length) return "";
    const row = (c) => `<li class="tk-change is-${escapeHtml(c.type)}"><span class="tk-change-icon">${ICONS[CHANGE_ICONS[c.type] || "info"]}</span><div><div class="tk-change-title">${escapeHtml(c.title)}</div>${c.before || c.after ? `<div class="tk-change-diff">${c.before ? `<s>${escapeHtml(c.before)}</s>` : ""}${c.before && c.after ? " → " : ""}${c.after ? `<b>${escapeHtml(c.after)}</b>` : ""}</div>` : ""}</div></li>`;
    const block = (rev, open) => {
      const docs = (rev.documents || []).length ? rev.documents.map((d) => escapeHtml(d)).join(", ") : "ponovljena analiza";
      const changes = rev.changes || [];
      return `<div class="tk-revision"><div class="tk-small tk-muted" style="margin-bottom:8px">${escapeHtml(formatDate(rev.at, true))} · ${docs}</div>
        ${changes.length ? `<ul class="tk-changes">${changes.slice(0, open ? changes.length : 12).map(row).join("")}</ul>${!open && changes.length > 12 ? `<details class="tk-changes-more"><summary>Prikaži još ${changes.length - 12}</summary><ul class="tk-changes">${changes.slice(12).map(row).join("")}</ul></details>` : ""}` : '<p class="tk-small" style="margin:0">Nema promjena u rokovima, uslovima, dokumentima, garancijama ni predmjeru.</p>'}</div>`;
    };
    const latest = revisions[0];
    return `<section class="tk-card tk-revisions" style="margin-bottom:20px">
      <div class="tk-card-head"><div><div class="tk-card-title">Izmjene tenderske dokumentacije</div><div class="tk-card-sub">${(latest.changes || []).length} ${plural((latest.changes || []).length, "promjena", "promjene", "promjena")} u posljednjoj izmjeni · analiza i checklista su ažurirani</div></div></div>
      <div class="tk-card-body">${block(latest, false)}
        ${revisions.length > 1 ? `<details class="tk-disclosure" style="margin:12px -20px -18px"><summary>Ranije izmjene (${revisions.length - 1})</summary><div class="tk-card-body tk-stack" style="gap:16px">${revisions.slice(1).map((r) => block(r, true)).join("")}</div></details>` : ""}
      </div>
    </section>`;
  }

  async function saveTitle() {
    const title = els.title.textContent.trim();
    if (!state.analysis || title === state.analysis.title) return;
    if (!title) {
      els.title.textContent = state.analysis.title;
      return;
    }
    try {
      await api(`/api/analyses/${ANALYSIS_ID}`, { method: "PATCH", json: { title } });
      state.analysis.title = title;
      renderHeader();
      showToast("Naziv je sačuvan.", "success");
    } catch (error) {
      els.title.textContent = state.analysis.title;
      showToast(error.message, "error");
    }
  }

  els.title.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      els.title.blur();
    }
    if (event.key === "Escape") {
      els.title.textContent = state.analysis?.title || "";
      els.title.blur();
    }
  });
  els.title.addEventListener("blur", saveTitle);
  els.title.addEventListener("paste", (event) => {
    event.preventDefault();
    const text = (event.clipboardData?.getData("text/plain") || "").replace(/\s+/g, " ");
    document.execCommand("insertText", false, text);
  });

  async function retry() {
    const completed = state.analysis.status === "completed";
    if (completed) {
      const ok = await confirmDialog({
        title: "Ponoviti analizu?",
        message: "Claude će ponovo pročitati dokumentaciju. Postojeći rezultat i označene stavke checkliste bit će zamijenjeni novim. Analiza se ponovo naplaćuje.",
        confirmLabel: "Ponovi analizu",
      });
      if (!ok) return;
    }
    try {
      await api(`/api/analyses/${ANALYSIS_ID}/retry`, { method: "POST" });
      showToast("Analiza je ponovo pokrenuta.", "success");
      state.renderedStatus = null;
      load();
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  async function remove() {
    const ok = await confirmDialog({
      title: "Obrisati analizu?",
      message: "Analiza, checklista, pitanja i uploadovani dokumenti bit će trajno obrisani.",
      confirmLabel: "Obriši",
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/analyses/${ANALYSIS_ID}`, { method: "DELETE" });
      showToast("Analiza je obrisana.", "success");
      window.location.href = "/analize";
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  /* ---------- Stanja obrade ---------- */

  function renderProcessing() {
    const a = state.analysis;
    const processing = a.status === "processing";
    const started = a.started_at ? Math.max(0, Math.round((Date.now() - new Date(a.started_at).getTime()) / 1000)) : 0;
    const elapsed = started ? `${Math.floor(started / 60)}:${String(started % 60).padStart(2, "0")}` : "";
    const step = (label, status) => `<div class="tk-processing-step ${status}">${status === "is-done" ? ICONS.checkCircle : status === "is-active" ? '<span class="tk-spinner"></span>' : ICONS.clock}<span>${label}</span></div>`;

    els.content.innerHTML = `<section class="tk-card"><div class="tk-processing">
      <div class="tk-processing-orb">${ICONS.claude}</div>
      <div>
        <h2 style="font-size:20px">${a.amending ? "Claude obrađuje izmjenu tenderske dokumentacije" : processing ? "Claude analizira dokumentaciju" : "Analiza čeka na red"}</h2>
        <p class="tk-muted" style="margin-top:6px;max-width:520px">Analiza obično traje 2 do 8 minuta, zavisno od obima dokumentacije. Možete napustiti ovu stranicu: rezultat ostaje sačuvan i pojavit će se automatski.</p>
      </div>
      <div class="tk-processing-steps">
        ${step(`Dokumenti primljeni (${state.documents.length})`, "is-done")}
        ${step("Claude čita dokumentaciju, tabele i obrasce", processing ? "is-active" : "")}
        ${step("Izdvajanje uslova, dokumenata, rokova i predmjera", "")}
        ${step("Obrasci iz TD, spremni za popunjavanje", "")}
        ${step("Checklista spremna", "")}
      </div>
      ${elapsed ? `<div class="tk-small tk-muted">Proteklo vrijeme: <span id="elapsed">${elapsed}</span></div>` : ""}
    </div></section>`;
  }

  function renderFailed() {
    const a = state.analysis;
    els.content.innerHTML = `<div class="tk-alert tk-alert-danger">${ICONS.alert}<div><strong>Analiza nije uspjela</strong>${escapeHtml(a.error_message || "Došlo je do greške.")}</div></div>
      <div class="tk-row" style="margin-top:16px"><button type="button" class="tk-btn tk-btn-primary" id="retryInline">${ICONS.refresh}<span>Pokušaj ponovo</span></button></div>
      <section class="tk-card tk-section"><div class="tk-card-head"><div class="tk-card-title">Uploadovani dokumenti</div></div>${documentsList()}</section>`;
    document.getElementById("retryInline").addEventListener("click", retry);
  }

  /* ---------- Završena analiza ---------- */

  function renderCompleted() {
    const r = result();
    const tabs = TABS.map((t) => {
      const count = t.count ? t.count(r) : null;
      return `<button type="button" class="tk-tab${t.key === state.activeTab ? " is-active" : ""}" role="tab" id="tab-${t.key}" aria-controls="panel-${t.key}" aria-selected="${t.key === state.activeTab}" data-tab="${t.key}">${escapeHtml(t.label)}${count !== null ? `<span class="tk-tab-count">${count}</span>` : ""}</button>`;
    }).join("");

    els.content.innerHTML = `
      <div class="tk-tabs" role="tablist" aria-label="Dijelovi analize">${tabs}</div>
      ${TABS.map((t) => `<section class="tk-tab-panel" role="tabpanel" id="panel-${t.key}" aria-labelledby="tab-${t.key}"${t.key === state.activeTab ? "" : " hidden"}></section>`).join("")}
    `;
    renderOverview();
    renderRequirements();
    renderDocumentsChecklist();
    renderDeadlines();
    renderItems();
    renderRisks();
    renderQuestions();
    renderSources();
    renderOffer();
    window.TkOfferCheck?.mount(document.getElementById("panel-provjera"), ANALYSIS_ID);
    window.TkOpening?.mount(document.getElementById("panel-otvaranje"), ANALYSIS_ID, state.analysis);
  }

  function selectTab(key, updateHash = true) {
    if (!TABS.some((t) => t.key === key)) key = "pregled";
    state.activeTab = key;
    document.querySelectorAll(".tk-tab").forEach((tab) => {
      const active = tab.dataset.tab === key;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tk-tab-panel").forEach((panel) => {
      panel.hidden = panel.id !== `panel-${key}`;
    });
    if (updateHash) history.replaceState(null, "", `#${key}`);
    if (key === "pitanja") scrollChat();
  }

  els.content.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-tab]");
    if (tab) {
      selectTab(tab.dataset.tab);
      return;
    }
    const goto = event.target.closest("[data-goto]");
    if (goto) {
      event.preventDefault();
      selectTab(goto.dataset.goto);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  els.content.addEventListener("keydown", (event) => {
    const tab = event.target.closest(".tk-tab");
    if (!tab || !["ArrowRight", "ArrowLeft"].includes(event.key)) return;
    const keys = TABS.map((t) => t.key);
    const next = keys[(keys.indexOf(tab.dataset.tab) + (event.key === "ArrowRight" ? 1 : keys.length - 1)) % keys.length];
    selectTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  });

  window.addEventListener("hashchange", () => selectTab(window.location.hash.slice(1), false));

  // Kartica "Provjera ponude" javlja promjenu statusa; osvježava se "Spremnost ponude" na pregledu.
  document.addEventListener("tk:offercheck", (event) => {
    if (!state.analysis || state.analysis.status !== "completed") return;
    if (JSON.stringify(state.analysis.offer_check || null) === JSON.stringify(event.detail || null)) return;
    state.analysis.offer_check = event.detail;
    renderOverview();
  });

  /* Pregled */

  function renderOverview() {
    const r = result();
    const a = state.analysis;
    const o = r.overview;
    const req = counts("requirements");
    const docs = counts("required_documents");
    const upcoming = r.deadlines.filter((d) => d.date_iso).sort((a, b) => a.date_iso.localeCompare(b.date_iso)).slice(0, 4);
    const highRisks = r.risks.filter((x) => x.severity === "high").slice(0, 3);

    const kv = [
      ["Predmet nabavke", o.subject],
      ["Vrsta postupka", o.procedure_type],
      ["Vrsta ugovora", o.procurement_type],
      ["Procijenjena vrijednost", o.estimated_value],
      ["Kriterij za dodjelu", o.award_criterion],
      ["E-aukcija", o.e_auction],
      ["Trajanje ugovora", o.contract_duration],
      ["Mjesto isporuke / izvođenja", o.delivery_location],
      ["Okvirni sporazum", o.framework_agreement],
      ["Ugovorni organ", o.contracting_authority],
    ].map(([label, text]) => `<div class="tk-kv-item"><div class="tk-kv-label">${escapeHtml(label)}</div>${value(text)}</div>`).join("");

    const amendments = r.amendments.length ? `<section class="tk-card"><div class="tk-card-head"><div><div class="tk-card-title">Izmjene i pojašnjenja dokumentacije</div><div class="tk-card-sub">Već primijenjene u rokovima, uslovima i predmjeru</div></div><span class="tk-badge tk-badge-warning no-dot">${r.amendments.length}</span></div><ul class="tk-timeline">
      ${r.amendments.map((m) => `<li><span class="tk-stat-icon is-amber">${ICONS.note}</span><div style="min-width:0"><div class="tk-timeline-label">${escapeHtml(m.document || "Izmjena dokumentacije")}${m.date_iso ? ` <span class="tk-muted tk-small">· ${escapeHtml(formatDate(m.date_iso))}</span>` : ""}</div><div class="tk-timeline-desc" style="color:var(--tk-text-2);white-space:pre-line">${escapeHtml(m.change)}</div>${source(m.source)}</div></li>`).join("")}
      </ul></section>` : "";

    const lots = o.lots.length ? `<section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Lotovi</div><span class="tk-badge tk-badge-brand no-dot">${o.lots.length}</span></div>
      <div class="tk-table-wrap"><table class="tk-table"><thead><tr><th>Lot</th><th>Naziv</th><th class="tk-num">Procijenjena vrijednost</th></tr></thead><tbody>
      ${o.lots.map((l) => `<tr><td class="tk-nowrap tk-strong">${escapeHtml(l.number)}</td><td>${escapeHtml(l.name)}</td><td class="tk-num">${escapeHtml(l.estimated_value || "—")}</td></tr>`).join("")}
      </tbody></table></div></section>` : "";

    const guarantees = r.guarantees.length ? `<section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Garancije</div></div><ul class="tk-timeline">
      ${r.guarantees.map((g) => `<li><span class="tk-stat-icon is-amber">${ICONS.shield}</span><div style="min-width:0"><div class="tk-timeline-label">${escapeHtml(g.type)}</div>
        <div class="tk-small" style="margin-top:2px">${[g.amount && `<b>${escapeHtml(g.amount)}</b>`, g.validity && `važenje: ${escapeHtml(g.validity)}`, g.form && escapeHtml(g.form)].filter(Boolean).join(" · ")}</div>${source(g.source)}</div></li>`).join("")}
      </ul></section>` : "";

    const criteria = r.evaluation_criteria.length ? `<section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Kriteriji za dodjelu ugovora</div></div>
      <div class="tk-table-wrap"><table class="tk-table"><thead><tr><th>Kriterij</th><th class="tk-num">Ponder</th></tr></thead><tbody>
      ${r.evaluation_criteria.map((c) => `<tr><td><div class="tk-strong">${escapeHtml(c.name)}</div>${c.description ? `<div class="tk-small tk-muted">${escapeHtml(c.description)}</div>` : ""}</td><td class="tk-num tk-strong">${escapeHtml(c.weight || "—")}</td></tr>`).join("")}
      </tbody></table></div></section>` : "";

    const bar = (label, c, tab) => `<div><div class="tk-row" style="justify-content:space-between;margin-bottom:6px"><a href="#${tab}" data-goto="${tab}" class="tk-strong" style="color:var(--tk-text)">${label}</a><span class="tk-small tk-muted">${c.done} / ${c.total}</span></div><div class="tk-progress"><span style="width:${c.percent}%"></span></div></div>`;

    document.getElementById("panel-pregled").innerHTML = `${revisionsCard()}<div class="tk-split">
      <div class="tk-stack" style="gap:20px">
        <section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Sažetak</div><span class="tk-badge tk-badge-brand no-dot">${ICONS.claude.replace("<svg", '<svg width="12" height="12"')} Claude</span></div>
          <div class="tk-card-body"><p class="tk-summary-text">${escapeHtml(r.executive_summary || "Sažetak nije dostupan.")}</p></div></section>
        <section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Osnovni podaci</div></div><div class="tk-kv">${kv}</div></section>
        ${amendments}${lots}${guarantees}${criteria}
      </div>
      <aside class="tk-stack" style="gap:20px">
        ${assessmentCard()}
        ${pipelineCard()}
        <section class="tk-card tk-card-body tk-stack" style="gap:16px">
          <div class="tk-card-title">Spremnost ponude</div>
          ${bar("Uslovi kvalifikacije", req, "uslovi")}
          ${bar("Dokumenti za ponudu", docs, "dokumenti")}
          <p class="tk-small tk-muted">Označavajte stavke kako prikupljate dokaze. Napredak vidi cijeli tim.</p>
          <div class="tk-offer-step">
            <div><div class="tk-strong" style="font-size:14px">Provjera skenirane ponude</div>
            <div class="tk-small tk-muted">${a.offer_check ? (a.offer_check.completed_at ? `Posljednja ${escapeHtml(timeAgo(a.offer_check.completed_at))}` : "Claude pregleda ponudu") : "Kad sklopite ponudu, skenirajte je i provjerite prije predaje"}</div></div>
            ${a.offer_check ? `<a href="#provjera" data-goto="provjera" style="text-decoration:none">${window.Tk.offerBadge(a.offer_check)}</a>` : '<a href="#provjera" data-goto="provjera" class="tk-btn tk-btn-sm">Provjeri ponudu</a>'}
          </div>
        </section>
        <section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Ključni rokovi</div><a href="#rokovi" data-goto="rokovi" class="tk-small tk-strong">Svi rokovi</a></div>
          ${upcoming.length ? `<ul class="tk-list">${upcoming.map((d) => `<li class="tk-list-item">${dateTile(d.date_iso)}<div class="tk-list-main"><div class="tk-list-title">${escapeHtml(d.label)}</div><div class="tk-list-sub">${escapeHtml([formatDate(d.date_iso), d.time, relativeDays(d.date_iso)].filter(Boolean).join(" · "))}</div></div></li>`).join("")}</ul>`
            : '<div class="tk-card-body tk-muted tk-small">Rokovi s tačnim datumom nisu pronađeni.</div>'}
        </section>
        <section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Najveći rizici</div><a href="#rizici" data-goto="rizici" class="tk-small tk-strong">Svi rizici</a></div>
          <div class="tk-card-body tk-stack" style="gap:10px">${highRisks.length ? highRisks.map((x) => `<div><div class="tk-row" style="gap:8px"><span class="tk-badge tk-badge-danger no-dot">Visok</span><span class="tk-strong">${escapeHtml(x.title)}</span></div>${x.recommendation ? `<div class="tk-small tk-muted" style="margin-top:4px">${escapeHtml(x.recommendation)}</div>` : ""}</div>`).join("")
            : '<span class="tk-small tk-muted">Claude nije označio visoke rizike.</span>'}</div>
        </section>
        ${r.items.length ? `<section class="tk-card tk-card-body tk-stack" style="gap:10px"><div class="tk-card-title">Predmjer: ${r.items.length} ${plural(r.items.length, "stavka", "stavke", "stavki")}</div><p class="tk-small tk-muted">Prebacite stavke u kalkulator i odmah unosite cijene.</p><a class="tk-btn tk-btn-primary tk-btn-block" href="${calculatorUrl()}">${ICONS.calculator}<span>Prebaci u kalkulator</span></a></section>` : ""}
      </aside>
    </div>`;
  }

  /* Checklista: uslovi i dokumenti */

  function checkItem(section, index, title, bodyHtml, badgesHtml) {
    const p = progressOf(section, index);
    const done = !!p?.done;
    const note = p?.note || "";
    return `<article class="tk-check-item${done ? " is-done" : ""}" data-section="${section}" data-index="${index}">
      <button type="button" class="tk-checkbox" role="checkbox" aria-checked="${done}" aria-label="Označi: ${escapeHtml(title)}" data-check>${ICONS.check}</button>
      <div style="min-width:0">
        <div class="tk-check-title">${escapeHtml(title)}</div>
        ${bodyHtml}
        ${archiveChips(section, index)}
        ${note ? `<div class="tk-check-note">${ICONS.note}<span><b>Bilješka:</b> ${escapeHtml(note)}${p?.by ? ` <span class="tk-muted">(${escapeHtml(p.by)})</span>` : ""}</span></div>` : ""}
        <div class="tk-note-editor" hidden>
          <textarea rows="2" maxlength="2000" placeholder="Npr. naručeno u sudu 12.01., stiže do petka">${escapeHtml(note)}</textarea>
          <div class="tk-row"><button type="button" class="tk-btn tk-btn-primary tk-btn-sm" data-note-save>Sačuvaj bilješku</button><button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" data-note-cancel>Odustani</button></div>
        </div>
      </div>
      <div class="tk-check-side">${badgesHtml}${assigneeChip(p)}<button type="button" class="tk-btn tk-btn-ghost tk-btn-sm tk-no-print" data-note>${ICONS.note}<span>${note ? "Uredi" : "Bilješka"}</span></button></div>
      <div class="tk-assign-editor tk-no-print" hidden>
        <label class="tk-field"><span class="tk-label">Zadužen</span><select data-assign-user><option value="">— niko —</option>${(state.team || []).map((u) => `<option value="${u.id}"${Number(p?.assignee_id) === u.id ? " selected" : ""}>${escapeHtml(u.name)}</option>`).join("")}</select></label>
        <label class="tk-field"><span class="tk-label">Do</span><input type="date" data-assign-due value="${escapeHtml(p?.due || "")}" /></label>
        <div class="tk-row" style="align-self:flex-end"><button type="button" class="tk-btn tk-btn-primary tk-btn-sm" data-assign-save>Sačuvaj</button><button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" data-assign-cancel>Odustani</button></div>
      </div>
    </article>`;
  }

  /** Ko prikuplja stavku i do kada (ili dugme za dodjelu). */
  function assigneeChip(p) {
    const user = (state.team || []).find((u) => u.id === Number(p?.assignee_id));
    if (!user && !p?.due) {
      return `<button type="button" class="tk-btn tk-btn-ghost tk-btn-sm tk-no-print" data-assign title="Ko prikuplja ovu stavku i do kada">${ICONS.user}<span>Zaduži</span></button>`;
    }
    const days = p?.due ? window.Tk.daysUntil(p.due) : null;
    const tone = p?.done ? "" : days !== null && days < 0 ? " is-late" : days !== null && days <= 2 ? " is-soon" : "";
    return `<button type="button" class="tk-assignee${tone}" data-assign title="Zaduženje: ${escapeHtml(user?.name || "niko")}${p?.due ? `, rok ${escapeHtml(formatDate(p.due))}` : ""}">
      <span class="tk-assignee-avatar">${escapeHtml(window.Tk.initials(user?.name || "?"))}</span><span>${escapeHtml(user ? user.name.split(" ")[0] : "Niko")}${p?.due ? ` · ${escapeHtml(formatDate(p.due).replace(/\.\d{4}\.$/, "."))}` : ""}</span></button>`;
  }

  const ARCHIVE_LABELS = { valid: "važi", expiring: "uskoro ističe", expired: "istekao", unknown: "bez roka" };

  function archiveChips(section, index) {
    const docs = state.archive?.[`${section}.${index}`];
    if (!docs || !docs.length) return "";
    return `<div class="tk-archive-match">${docs.map((d) => {
      const until = d.usable_until ? ` do ${formatDate(d.usable_until)}` : "";
      return `<a class="tk-archive-chip is-${escapeHtml(d.status)}" href="/firma#dokumenti" title="${escapeHtml(d.type_label)}">${d.status === "valid" ? ICONS.checkCircle : ICONS.clock}<span>U arhivi: ${escapeHtml(d.title)} · ${escapeHtml(ARCHIVE_LABELS[d.status] || "")}${escapeHtml(d.status === "unknown" ? "" : until)}</span></a>`;
    }).join("")}</div>`;
  }

  function checklistToolbar(prefix) {
    return `<div class="tk-checklist-toolbar tk-no-print">
      <div class="tk-search">${ICONS.search}<input type="search" data-filter="${prefix}Query" placeholder="Pretraži…" value="${escapeHtml(state.filters.reqQuery)}" aria-label="Pretraga" /></div>
      <select data-filter="reqStatus" aria-label="Prikaz">
        <option value="all"${state.filters.reqStatus === "all" ? " selected" : ""}>Sve stavke</option>
        <option value="open"${state.filters.reqStatus === "open" ? " selected" : ""}>Samo otvorene</option>
        <option value="done"${state.filters.reqStatus === "done" ? " selected" : ""}>Samo završene</option>
      </select>
    </div>`;
  }

  function passesFilter(section, index, text) {
    const q = state.filters.reqQuery.trim().toLowerCase();
    const done = !!progressOf(section, index)?.done;
    if (state.filters.reqStatus === "open" && done) return false;
    if (state.filters.reqStatus === "done" && !done) return false;
    return !q || text.toLowerCase().includes(q);
  }

  function renderRequirements() {
    const panel = document.getElementById("panel-uslovi");
    const reqs = result().requirements;
    if (!reqs.length) {
      panel.innerHTML = emptyState("list", "Nema izdvojenih uslova", "Claude nije pronašao uslove kvalifikacije u dokumentaciji.");
      return;
    }
    const c = counts("requirements");
    const all = reqs.map((r, i) => ({ r, i })).filter(({ r }) => !isExecution(r));
    const groups = Object.keys(CATEGORY_LABELS).map((cat) => ({ label: CATEGORY_LABELS[cat], items: all.filter(({ r }) => r.category === cat) })).filter((g) => g.items.length);

    const html = groups.map((g) => {
      const visible = g.items.filter(({ r, i }) => passesFilter("requirements", i, [r.title, r.description, r.evidence, r.source].join(" ")));
      if (!visible.length) return "";
      const done = g.items.filter(({ i }) => progressOf("requirements", i)?.done).length;
      return `<div class="tk-group"><div class="tk-group-title">${escapeHtml(g.label)}<span class="tk-muted">${done}/${g.items.length}</span></div>
        ${visible.map(({ r, i }) => checkItem("requirements", i, r.title,
          `${r.description ? `<div class="tk-check-desc">${escapeHtml(r.description)}</div>` : ""}${r.evidence ? `<div class="tk-check-evidence"><b>Dokaz:</b> ${escapeHtml(r.evidence)}</div>` : ""}<div class="tk-row" style="gap:4px 14px">${source(r.source)}${legal(r.legal_basis)}</div>`,
          `${r.mandatory ? '<span class="tk-badge tk-badge-danger no-dot">Obavezno</span>' : '<span class="tk-badge no-dot">Neobavezno</span>'}${stageBadge(r.evidence_stage)}`)).join("")}
      </div>`;
    }).join("");

    panel.innerHTML = `<div class="tk-card tk-card-body" style="margin-bottom:16px"><div class="tk-row" style="justify-content:space-between"><div><div class="tk-card-title">Uslovi kvalifikacije i prihvatljivosti</div><div class="tk-small tk-muted">${c.done} od ${c.total} ispunjeno</div></div><div style="flex:0 1 280px;min-width:160px"><div class="tk-progress"><span style="width:${c.percent}%"></span></div></div></div></div>
      ${checklistToolbar("req")}
      ${html || '<p class="tk-muted" style="padding:20px;text-align:center">Nijedna stavka ne odgovara filteru.</p>'}`;
  }

  function renderDocumentsChecklist() {
    const panel = document.getElementById("panel-dokumenti");
    const docs = result().required_documents;
    if (!docs.length) {
      panel.innerHTML = emptyState("file", "Nema spiska dokumenata", "Claude nije pronašao spisak dokumenata koje ponuda mora sadržavati.");
      return;
    }
    const c = counts("required_documents");
    const visible = docs.map((d, i) => ({ d, i })).filter(({ d, i }) => passesFilter("required_documents", i, [d.name, d.description, d.issued_by].join(" ")));
    panel.innerHTML = `<div class="tk-card tk-card-body" style="margin-bottom:16px"><div class="tk-row" style="justify-content:space-between"><div><div class="tk-card-title">Sadržaj ponude</div><div class="tk-small tk-muted">${c.done} od ${c.total} dokumenata pripremljeno</div></div><div style="flex:0 1 280px;min-width:160px"><div class="tk-progress"><span style="width:${c.percent}%"></span></div></div></div></div>
      ${checklistToolbar("req")}
      ${[
        ["U ponudi", visible.filter(({ d }) => d.stage !== "after_award")],
        ["Nakon izbora (dostavlja samo izabrani ponuđač)", visible.filter(({ d }) => d.stage === "after_award")],
      ].filter(([, list]) => list.length).map(([title, list]) => `<div class="tk-group"><div class="tk-group-title">${escapeHtml(title)}<span class="tk-muted">${list.length}</span></div>
        ${list.map(({ d, i }) => {
          const details = [d.form && `<b>Forma:</b> ${escapeHtml(d.form)}`, d.issued_by && `<b>Izdaje:</b> ${escapeHtml(d.issued_by)}`, d.max_age && `<b>Starost:</b> ${escapeHtml(d.max_age)}`].filter(Boolean).join(" · ");
          return checkItem("required_documents", i, `${i + 1}. ${d.name}`,
            `${d.description ? `<div class="tk-check-desc">${escapeHtml(d.description)}</div>` : ""}${details ? `<div class="tk-check-evidence">${details}</div>` : ""}${source(d.source)}`, "");
        }).join("")}</div>`).join("") || '<p class="tk-muted" style="padding:20px;text-align:center">Nijedna stavka ne odgovara filteru.</p>'}`;
  }

  function rerenderChecklists() {
    renderRequirements();
    renderDocumentsChecklist();
    renderOverview();
    renderHeader();
  }

  els.content.addEventListener("input", (event) => {
    const filter = event.target.dataset?.filter;
    if (!filter) return;
    const key = filter === "reqStatus" ? "reqStatus" : filter === "itemQuery" || filter === "itemLot" ? filter : "reqQuery";
    state.filters[key] = event.target.value;
    if (key.startsWith("item")) {
      renderItems(true);
    } else {
      const panelId = event.target.closest(".tk-tab-panel")?.id;
      const cursor = event.target.selectionStart;
      renderRequirements();
      renderDocumentsChecklist();
      const again = document.querySelector(`#${panelId} [data-filter="${filter}"]`);
      if (again && filter !== "reqStatus") {
        again.focus();
        try { again.setSelectionRange(cursor, cursor); } catch { /* select */ }
      }
    }
  });

  els.content.addEventListener("click", async (event) => {
    const item = event.target.closest(".tk-check-item");
    if (!item) return;
    const section = item.dataset.section;
    const index = Number(item.dataset.index);
    const current = progressOf(section, index) || {};
    const editor = item.querySelector(".tk-note-editor");

    const assignEditor = item.querySelector(".tk-assign-editor");
    if (event.target.closest("[data-assign]")) {
      assignEditor.hidden = !assignEditor.hidden;
      return;
    }
    if (event.target.closest("[data-assign-cancel]")) {
      assignEditor.hidden = true;
      return;
    }
    if (event.target.closest("[data-assign-save]")) {
      const assignee = assignEditor.querySelector("[data-assign-user]").value;
      const due = assignEditor.querySelector("[data-assign-due]").value;
      await saveProgress(section, index, !!current.done, current.note || "", { assignee_id: assignee ? Number(assignee) : null, due: due || null });
      return;
    }
    if (event.target.closest("[data-check]")) {
      await saveProgress(section, index, !current.done, current.note || "");
    } else if (event.target.closest("[data-note]")) {
      editor.hidden = !editor.hidden;
      if (!editor.hidden) editor.querySelector("textarea").focus();
    } else if (event.target.closest("[data-note-cancel]")) {
      editor.hidden = true;
    } else if (event.target.closest("[data-note-save]")) {
      await saveProgress(section, index, !!current.done, editor.querySelector("textarea").value.trim());
    }
  });

  async function saveProgress(section, index, done, note, extra = {}) {
    const key = `${section}.${index}`;
    const before = state.analysis.progress[key];
    state.analysis.progress[key] = { ...(before || {}), done, note, ...extra };
    rerenderChecklists();
    try {
      const data = await api(`/api/analyses/${ANALYSIS_ID}/progress`, { method: "PUT", json: { section, index, done, note, ...extra } });
      if (extra.assignee_id !== undefined) showToast(extra.assignee_id ? "Zaduženje je sačuvano." : "Zaduženje je uklonjeno.", "success");
      state.analysis.progress = data.progress || {};
      rerenderChecklists();
    } catch (error) {
      if (before) state.analysis.progress[key] = before;
      else delete state.analysis.progress[key];
      rerenderChecklists();
      showToast(error.message, "error");
    }
  }

  /* Rokovi */

  function renderDeadlines() {
    const panel = document.getElementById("panel-rokovi");
    const list = [...result().deadlines].sort((a, b) => (a.date_iso || "9999").localeCompare(b.date_iso || "9999"));
    if (!list.length) {
      panel.innerHTML = emptyState("calendar", "Nema rokova", "Claude nije pronašao rokove u dokumentaciji.");
      return;
    }
    panel.innerHTML = `<section class="tk-card"><ul class="tk-timeline">${list.map((d) => {
      const when = d.date_iso ? [formatDate(d.date_iso), d.time, relativeDays(d.date_iso)].filter(Boolean).join(" · ") : d.time;
      return `<li>${d.date_iso ? dateTile(d.date_iso) : `<span class="tk-stat-icon">${ICONS.clock}</span>`}
        <div style="min-width:0;flex:1"><div class="tk-row" style="gap:8px"><span class="tk-timeline-label">${escapeHtml(d.label)}</span>${d.kind === "submission" ? '<span class="tk-badge tk-badge-danger no-dot">Rok za ponude</span>' : d.kind === "appeal" ? '<span class="tk-badge tk-badge-info no-dot">Rok za žalbu</span>' : ""}</div>
        ${when ? `<div class="tk-small tk-strong" style="color:var(--tk-brand);margin-top:2px">${escapeHtml(when)}</div>` : ""}
        ${d.description ? `<div class="tk-timeline-desc" style="margin-top:4px">${escapeHtml(d.description)}</div>` : ""}${source(d.source)}</div></li>`;
    }).join("")}</ul></section>`;
  }

  /* Stavke predmjera */

  function renderItems(onlyBody = false) {
    const panel = document.getElementById("panel-stavke");
    const items = result().items;
    if (!items.length) {
      panel.innerHTML = emptyState("list", "Nema stavki predmjera", "Dokumentacija ne sadrži predmjer ili obrazac za cijenu.");
      return;
    }
    const lots = [...new Set(items.map((i) => i.lot).filter(Boolean))];
    const q = state.filters.itemQuery.trim().toLowerCase();
    const filtered = items.filter((i) => (!state.filters.itemLot || i.lot === state.filters.itemLot)
      && (!q || [i.item_code, i.description, i.category, i.note].join(" ").toLowerCase().includes(q)));

    let lastCategory = null;
    const rows = filtered.map((i) => {
      const category = [lots.length > 1 && i.lot ? `Lot ${i.lot}` : "", i.category].filter(Boolean).join(" – ");
      const head = category !== lastCategory ? `<tr class="tk-item-cat"><td colspan="5">${escapeHtml(category || "Bez kategorije")}</td></tr>` : "";
      lastCategory = category;
      const qty = Number(i.quantity);
      return `${head}<tr><td class="tk-nowrap tk-muted">${escapeHtml(i.item_code)}</td><td>${escapeHtml(i.description)}</td><td class="tk-nowrap">${escapeHtml(i.unit)}</td><td class="tk-num tk-strong">${escapeHtml(Number.isFinite(qty) && i.quantity !== "" ? formatNumber(qty) : i.quantity)}</td><td class="tk-small tk-muted">${escapeHtml(i.note)}</td></tr>`;
    }).join("");

    const tbody = rows || '<tr><td colspan="5" class="tk-muted" style="text-align:center;padding:24px">Nijedna stavka ne odgovara pretrazi.</td></tr>';
    if (onlyBody && panel.querySelector("tbody")) {
      panel.querySelector("tbody").innerHTML = tbody;
      panel.querySelector("[data-count]").textContent = `${filtered.length} od ${items.length}`;
      const link = panel.querySelector("[data-calc-link]");
      if (link) link.href = calculatorUrl(state.filters.itemLot);
      return;
    }
    panel.innerHTML = `<section class="tk-card">
      <div class="tk-items-toolbar">
        <div class="tk-search">${ICONS.search}<input type="search" data-filter="itemQuery" placeholder="Pretraži stavke…" value="${escapeHtml(state.filters.itemQuery)}" aria-label="Pretraga stavki" /></div>
        ${lots.length > 1 ? `<select data-filter="itemLot" aria-label="Lot"><option value="">Svi lotovi</option>${lots.map((l) => `<option value="${escapeHtml(l)}"${state.filters.itemLot === l ? " selected" : ""}>Lot ${escapeHtml(l)}</option>`).join("")}</select>` : ""}
        <span class="tk-small tk-muted" data-count>${filtered.length} od ${items.length}</span>
        <span class="tk-spacer"></span>
        <a class="tk-btn tk-btn-primary tk-btn-sm" data-calc-link href="${calculatorUrl(state.filters.itemLot)}">${ICONS.calculator}<span>Prebaci u kalkulator</span></a>
      </div>
      <div class="tk-table-wrap"><table class="tk-table"><thead><tr><th style="width:80px">R. br.</th><th>Opis</th><th>J. mj.</th><th class="tk-num">Količina</th><th>Napomena</th></tr></thead><tbody>${tbody}</tbody></table></div>
    </section>
    <p class="tk-small tk-muted" style="margin-top:10px">Količine i opise provjerite u originalnom predmjeru prije predaje ponude. U kalkulatoru ih možete urediti prije uvoza.</p>`;
  }

  /* Rizici, pojašnjenja, napomene */

  function renderRisks() {
    const r = result();
    const panel = document.getElementById("panel-rizici");
    const risks = [...r.risks].sort((a, b) => (SEVERITY[a.severity]?.[2] ?? 3) - (SEVERITY[b.severity]?.[2] ?? 3));
    const riskHtml = risks.length ? risks.map((x) => {
      const [label, cls] = SEVERITY[x.severity] || ["Rizik", ""];
      return `<article class="tk-risk is-${escapeHtml(x.severity)}"><div class="tk-risk-head"><span class="tk-risk-title">${escapeHtml(x.title)}</span><span class="tk-badge ${cls} no-dot">${label}</span></div>
        ${x.description ? `<p>${escapeHtml(x.description)}</p>` : ""}
        ${x.recommendation ? `<div class="tk-risk-rec"><b>Preporuka:</b> ${escapeHtml(x.recommendation)}</div>` : ""}<div class="tk-row" style="gap:4px 14px">${source(x.source)}${legal(x.legal_basis)}</div></article>`;
    }).join("") : emptyState("shield", "Nema označenih rizika", "Claude nije pronašao posebne rizike u dokumentaciji.");

    const clar = r.clarifications.length ? `<section class="tk-card tk-section"><div class="tk-card-head"><div><div class="tk-card-title">Pitanja za ugovorni organ</div><div class="tk-card-sub">Nejasnoće i kontradikcije za koje vrijedi tražiti pojašnjenje</div></div></div>
      <ul class="tk-timeline">${r.clarifications.map((c, i) => `<li><span class="tk-stat-icon">${i + 1}</span><div><div class="tk-timeline-label">${escapeHtml(c.question)}</div>${c.reason ? `<div class="tk-timeline-desc">${escapeHtml(c.reason)}</div>` : ""}</div></li>`).join("")}</ul></section>` : "";

    const notes = r.notes.length ? `<section class="tk-card tk-section"><div class="tk-card-head"><div class="tk-card-title">Napomene o dokumentaciji</div></div><ul class="tk-timeline">${r.notes.map((n) => `<li><span class="tk-stat-icon is-amber">${ICONS.info}</span><div class="tk-timeline-desc" style="color:var(--tk-text-2)">${escapeHtml(n)}</div></li>`).join("")}</ul></section>` : "";

    panel.innerHTML = riskHtml + clar + notes + draftsSection();
  }

  /* Pitanja */

  function questionHtml(q) {
    const userMsg = `<div class="tk-chat-msg is-user"><div><div class="tk-chat-bubble">${escapeHtml(q.question)}</div><div class="tk-chat-meta" style="text-align:right">${escapeHtml([q.asked_by, timeAgo(q.created_at)].filter(Boolean).join(" · "))}</div></div></div>`;
    let answer;
    if (q.status === "completed") answer = `<div class="tk-chat-bubble">${renderMarkdown(q.answer)}</div>`;
    else if (q.status === "failed") answer = `<div class="tk-chat-bubble" style="border-color:var(--tk-danger);color:var(--tk-danger)">${escapeHtml(q.error_message || "Odgovor nije uspio.")}</div>`;
    else answer = '<div class="tk-chat-bubble"><span class="tk-row" style="gap:8px"><span class="tk-spinner"></span><span class="tk-muted">Claude čita dokumentaciju…</span></span></div>';
    return `${userMsg}<div class="tk-chat-msg"><span class="tk-chat-avatar">${ICONS.claude}</span><div style="min-width:0">${answer}</div></div>`;
  }

  function renderQuestions() {
    const panel = document.getElementById("panel-pitanja");
    if (!panel) return;
    const pending = state.questions.some((q) => q.status === "queued" || q.status === "processing");
    const log = state.questions.length
      ? state.questions.map(questionHtml).join("")
      : `<div class="tk-empty" style="margin:auto"><span class="tk-empty-icon">${ICONS.chat}</span><strong>Pitajte Claude o ovom tenderu</strong><span>Odgovori se zasnivaju na uploadovanoj dokumentaciji, s navedenim izvorom.</span>
          <div class="tk-chat-suggestions">${SUGGESTIONS.map((s) => `<button type="button" class="tk-chip" data-suggest="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join("")}</div></div>`;

    const existingInput = panel.querySelector("textarea");
    const draft = existingInput ? existingInput.value : "";
    const hadFocus = existingInput && document.activeElement === existingInput;

    panel.innerHTML = `<section class="tk-card tk-chat">
      <div class="tk-chat-log" id="chatLog">${log}</div>
      <form class="tk-chat-input" id="chatForm">
        <textarea rows="1" maxlength="2000" placeholder="Npr. Koje reference moramo dostaviti?" aria-label="Pitanje za Claude"${pending ? " disabled" : ""}>${escapeHtml(draft)}</textarea>
        <button type="submit" class="tk-btn tk-btn-primary"${pending ? " disabled" : ""}>${pending ? '<span class="tk-spinner"></span>' : ICONS.send}<span>Pošalji</span></button>
      </form>
    </section>`;
    const input = panel.querySelector("textarea");
    if (hadFocus && !pending) input.focus();
    scrollChat();
  }

  function scrollChat() {
    const log = document.getElementById("chatLog");
    if (log) log.scrollTop = log.scrollHeight;
  }

  els.content.addEventListener("submit", async (event) => {
    if (event.target.id !== "chatForm") return;
    event.preventDefault();
    const input = event.target.querySelector("textarea");
    const question = input.value.trim();
    if (question.length < 3) {
      showToast("Pitanje je prekratko.", "warn");
      return;
    }
    await ask(question, input);
  });

  els.content.addEventListener("keydown", (event) => {
    if (event.target.matches?.("#chatForm textarea") && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.target.form.requestSubmit();
    }
  });

  els.content.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-suggest]");
    if (chip) ask(chip.dataset.suggest);
  });

  async function ask(question, input) {
    try {
      const data = await api(`/api/analyses/${ANALYSIS_ID}/questions`, { method: "POST", json: { question } });
      if (input) input.value = "";
      state.questions.push(data.question);
      renderQuestions();
      pollQuestions();
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  function pollQuestions() {
    clearTimeout(state.questionTimer);
    if (!state.questions.some((q) => q.status === "queued" || q.status === "processing")) return;
    state.questionTimer = setTimeout(async () => {
      try {
        const data = await api(`/api/analyses/${ANALYSIS_ID}/questions`);
        const changed = JSON.stringify(data.items) !== JSON.stringify(state.questions);
        state.questions = data.items || [];
        if (changed) renderQuestions();
      } catch {
        /* pokušaj ponovo */
      }
      pollQuestions();
    }, 3000);
  }

  /* Izvori */

  function documentsList() {
    return state.documents.length ? state.documents.map((d) => {
      const ext = (d.name.split(".").pop() || "").toLowerCase();
      const amendment = d.role === "amendment" ? ` <span class="tk-badge tk-badge-warning no-dot">Izmjena${d.created_at ? ` · ${escapeHtml(formatDate(d.created_at))}` : ""}</span>` : "";
      return `<div class="tk-doc-row"><span class="tk-file-icon is-${escapeHtml(ext)}">${escapeHtml(ext)}</span><div class="tk-list-main"><div class="tk-list-title">${escapeHtml(d.name)}${amendment}</div><div class="tk-list-sub">${formatBytes(d.size)}</div></div>
        <a class="tk-btn tk-btn-sm" href="/api/analyses/${ANALYSIS_ID}/documents/${d.id}">${ICONS.download}<span>Preuzmi</span></a></div>`;
    }).join("") : '<div class="tk-card-body tk-muted">Nema dokumenata.</div>';
  }

  /* Obrasci za ponudu */

  async function loadOffer() {
    const [offer, annexes] = await Promise.allSettled([
      api(`/api/analyses/${ANALYSIS_ID}/forms`),
      api(`/api/analyses/${ANALYSIS_ID}/annexes`),
    ]);
    state.offer = offer.status === "fulfilled" ? offer.value : { error: offer.reason?.message || "Greška pri učitavanju." };
    state.annexes = annexes.status === "fulfilled" ? annexes.value.documents || [] : [];
    state.offerLoaded = true;
    renderOffer();
  }

  function offerQuery() {
    const panel = document.getElementById("panel-obrasci");
    const discount = panel?.querySelector("#offerDiscount")?.value || "0";
    const days = panel?.querySelector("#offerPaymentDays")?.value || "";
    const perLot = [...(panel?.querySelectorAll("[data-lot-discount]") || [])]
      .map((input) => `&lot_discount[${encodeURIComponent(input.dataset.lotDiscount)}]=${encodeURIComponent((input.value || "0").replace(",", "."))}`).join("");
    const number = panel?.querySelector("#offerNumber")?.value.trim() || "";
    const date = panel?.querySelector("#offerDate")?.value || "";
    return `?discount=${encodeURIComponent(discount.replace(",", "."))}&payment_days=${encodeURIComponent(days)}&offer_number=${encodeURIComponent(number)}&offer_date=${encodeURIComponent(date)}${perLot}`;
  }

  /* Prilozi iz TD: originalne stranice iz PDF-a ugovornog organa, izdvojene u pregledniku (bez AI-a). */

  const ANNEX_KINDS = [
    ["form", "Obrasci uz ponudu", "Popunjavaju se, potpisuju i prilažu uz ponudu"],
    ["contract", "Nacrt ugovora", "Prilaže se ako TD tako traži (parafiran ili potpisan)"],
    ["bank", "Garancije", "Obrazac koji popunjava i izdaje banka"],
    ["info", "Informativno", ""],
  ];

  /** Svi prilozi redom po broju; obrazac iz izmjene dolazi na mjesto onog koji zamjenjuje. */
  function annexParts() {
    return (state.annexes || []).flatMap((doc) => (doc.annexes || []).map((a) => ({ ...a, doc })))
      .sort((a, b) => Number(a.number) - Number(b.number) || Number(!!a.replaced_by) - Number(!!b.replaced_by));
  }

  /** Lotovi koji se nude = oni koji su prebačeni u kalkulator; bez kalkulacije se ne zna, pa važe svi. */
  function isOffered(annex) {
    const lots = (state.offer?.calculator?.lots || []).map((l) => l.lot).filter(Boolean);
    return !annex.lot || !lots.length || lots.includes(annex.lot);
  }

  /** Dokumentacija u Wordu: prilozi se popunjavaju tek na njenoj PDF verziji, koju aplikacija uporedi s Wordom. */
  function pdfVersionCard() {
    const docs = (state.annexes || []).filter((d) => d.word);
    if (!docs.length) return "";
    return `<section class="tk-card tk-card-body tk-stack" style="gap:12px">${docs.map((d) => `
      <div class="tk-row" style="gap:12px;justify-content:space-between;flex-wrap:wrap"><div style="min-width:0;flex:1 1 320px">
        <div class="tk-card-title">${d.pdf ? "Prilozi su iz PDF verzije" : "Dodajte PDF ovog dokumenta"}</div>
        <p class="tk-small tk-muted">${escapeHtml(d.name)} ${d.pdf ? "je Word dokument, a prilozi se popunjavaju na dodanom PDF-u." : "je Word dokument, a prilozi se popunjavaju samo na PDF-u. Otvorite ga u Wordu, izaberite <b>Datoteka → Sačuvaj kao → PDF</b> i dodajte ga ovdje. Aplikacija provjeri da je tekst isti; analiza se ne ponavlja i ništa se ne plaća."}</p></div>
        <label class="tk-btn tk-btn-sm ${d.pdf ? "" : "tk-btn-primary"}">${ICONS.upload || ""}<span>${d.pdf ? "Zamijeni PDF" : "Dodaj PDF"}</span><input type="file" accept=".pdf,application/pdf" data-pdf-version="${d.id}" class="tk-visually-hidden" /></label></div>`).join("")}</section>`;
  }

  els.content.addEventListener("change", async (event) => {
    const input = event.target.closest("[data-pdf-version]");
    const file = input?.files?.[0];
    if (!file) return;
    const label = input.closest("label").querySelector("span");
    const original = label.textContent;
    label.textContent = "Provjeravam…";
    input.disabled = true;
    try {
      const body = new FormData();
      body.append("file", file);
      const data = await api(`/api/analyses/${ANALYSIS_ID}/documents/${input.dataset.pdfVersion}/pdf`, { method: "POST", body });
      sourcePdfs.clear();
      window.TkPdfFill?.forget?.();
      if (data.missing.length) showToast(`PDF je dodan, ali se ${data.missing.length} od ${data.checked} dijelova teksta ne nalazi u njemu (npr. "${data.missing[0]}"). Provjerite da je iz iste verzije Word dokumenta.`, "info", 12000);
      else showToast(`PDF je dodan: ${data.pages} str. Sav tekst je isti kao u Wordu.`, "success", 6000);
      await loadOffer();
    } catch (error) {
      showToast(error.message || "PDF nije dodan.", "error", 9000);
      label.textContent = original;
      input.disabled = false;
      input.value = "";
    }
  });

  function annexesCard() {
    const docs = (state.annexes || []).filter((d) => !d.word || d.pdf);
    if (!docs.length) return "";
    const parts = annexParts();
    const many = docs.filter((d) => (d.annexes || []).length).length > 1;
    const head = `<div class="tk-card-head"><div><div class="tk-card-title">Prilozi iz tenderske dokumentacije</div><div class="tk-card-sub">Originalne stranice iz PDF-a ugovornog organa, razvrstane po prilozima: samo odštampajte i popunite</div></div>
      ${parts.some((a) => a.kind === "form" && !a.replaced_by) ? `<div class="tk-row" style="gap:8px;flex-wrap:wrap;justify-content:flex-end">
        <button type="button" class="tk-btn tk-btn-sm" data-annex-all="form">${ICONS.download}<span>Svi obrasci (1 PDF)</span></button>
        <button type="button" class="tk-btn tk-btn-primary tk-btn-sm" data-annex-fill-all="form">${ICONS.note}<span>Popuni sve obrasce</span></button></div>` : ""}</div>`;
    if (!parts.length) {
      const pdf = docs.some((d) => d.pdf);
      return `<section class="tk-card">${head}<div class="tk-card-body tk-small tk-muted">${pdf ? "U PDF-u tenderske dokumentacije nisu pronađene stranice s naslovom \"PRILOG\". Obrasce uzmite direktno iz TD." : "Prilozi se izdvajaju i popunjavaju samo iz PDF-a; ova tenderska dokumentacija nije u PDF-u."}</div></section>`;
    }
    const rows = ANNEX_KINDS.map(([kind, label, hint]) => {
      const list = parts.map((a, index) => ({ a, index })).filter(({ a }) => a.kind === kind);
      if (!list.length) return "";
      return `<div class="tk-annex-group"><span>${escapeHtml(label)}</span>${hint ? `<small>${escapeHtml(hint)}</small>` : ""}</div>` + list.map(({ a, index }) => {
        const pages = a.from === a.to ? `str. ${a.from}` : `str. ${a.from}–${a.to}`;
        const source = many || a.doc.role === "amendment" ? ` · ${escapeHtml(a.doc.name)}` : "";
        const amended = a.replaced_by ? ' <span class="tk-badge tk-badge-danger no-dot">Van snage</span>'
          : a.doc.role === "amendment" ? ' <span class="tk-badge tk-badge-warning no-dot">Važeći, iz izmjene</span>' : "";
        const skipped = isOffered(a) ? "" : ' <span class="tk-badge no-dot" title="Lot nije prebačen u kalkulator, pa se njegov obrazac ne uključuje u zajednički PDF">Ne nudi se</span>';
        const replaced = a.replaced_by ? ` · zamijenjen novim: ${escapeHtml(a.replaced_by)}` : "";
        return `<div class="tk-doc-row"><span class="tk-file-icon is-pdf">pdf</span>
          <div class="tk-list-main"><div class="tk-list-title">Prilog ${escapeHtml(a.number)} – ${escapeHtml(a.title)}${amended}${skipped}</div><div class="tk-list-sub">${pages}${source}${replaced}</div></div>
          ${kind !== "bank" && !a.replaced_by ? `<button type="button" class="tk-btn tk-btn-sm tk-btn-ghost" data-annex-fill="${index}" title="Upiši podatke firme, tendera i cijene u originalne stranice">${ICONS.note}<span>Popuni</span></button>` : ""}
          <button type="button" class="tk-btn tk-btn-sm" data-annex="${index}">${ICONS.download}<span>Preuzmi PDF</span></button></div>`;
      }).join("");
    }).join("");
    const missing = docs.flatMap((d) => d.missing || []).filter((m) => !parts.some((a) => a.number === m.number));
    const note = missing.length ? `<div class="tk-card-body tk-small tk-muted" style="border-top:1px solid var(--tk-border)">Nisu u PDF-u: ${missing.map((m) => `Prilog ${escapeHtml(m.number)} – ${escapeHtml(m.title)}`).join("; ")}${missing.some((m) => m.kind === "info") ? " (obavještenje je objavljeno na Portalu javnih nabavki)" : ""}.</div>` : "";
    return `<section class="tk-card">${head}${rows}${note}</section>`;
  }

  let pdfLibLoading = null;
  function loadPdfLib() {
    if (window.PDFLib) return Promise.resolve(window.PDFLib);
    pdfLibLoading ||= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/js/vendor/pdf-lib.min.js?v=1.17.1";
      script.onload = () => resolve(window.PDFLib);
      script.onerror = () => { pdfLibLoading = null; reject(new Error("Alat za PDF se nije učitao. Provjerite internet vezu i pokušajte ponovo.")); };
      document.head.appendChild(script);
    });
    return pdfLibLoading;
  }

  const sourcePdfs = new Map();
  function sourcePdf(doc, PDFDocument) {
    if (!sourcePdfs.has(doc.id)) {
      sourcePdfs.set(doc.id, fetch(doc.url, { credentials: "same-origin" })
        .then((response) => {
          if (!response.ok) throw new Error("Tenderska dokumentacija se ne može preuzeti.");
          return response.arrayBuffer();
        })
        .then((bytes) => PDFDocument.load(bytes, { ignoreEncryption: true }))
        .catch((error) => { sourcePdfs.delete(doc.id); throw error; }));
    }
    return sourcePdfs.get(doc.id);
  }

  function annexFileName(text) {
    const slug = text.replace(/đ/g, "dj").replace(/Đ/g, "Dj").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
    return `${slug || "prilog"}.pdf`;
  }

  /** Izdvaja stranice priloga iz originalnog PDF-a (redom kako su dati) i preuzima ih kao jedan PDF. */
  async function downloadAnnexes(parts, name) {
    const { PDFDocument } = await loadPdfLib();
    const out = await PDFDocument.create();
    for (const part of parts) {
      const source = await sourcePdf(part.doc, PDFDocument);
      const indices = [];
      for (let page = part.from; page <= Math.min(part.to, source.getPageCount()); page += 1) indices.push(page - 1);
      (await out.copyPages(source, indices)).forEach((page) => out.addPage(page));
    }
    const url = URL.createObjectURL(new Blob([await out.save()], { type: "application/pdf" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: annexFileName(name) });
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  els.content.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-annex], [data-annex-all]");
    if (!button || button.disabled) return;
    const parts = annexParts();
    let selected;
    let name;
    if (button.dataset.annexAll) {
      selected = parts.filter((a) => a.kind === button.dataset.annexAll && !a.replaced_by && isOffered(a));
      name = `Prilozi ${selected.map((a) => a.number).join(", ")} - ${result()?.overview?.title || "obrasci"}`;
    } else {
      const annex = parts[Number(button.dataset.annex)];
      if (!annex) return;
      selected = [annex];
      name = `Prilog ${annex.number} - ${annex.title}`;
    }
    const label = button.querySelector("span");
    const original = label?.textContent;
    button.disabled = true;
    if (label) label.textContent = "Pripremam…";
    try {
      await downloadAnnexes(selected, name);
    } catch (error) {
      showToast(error.message || "PDF nije napravljen.", "error");
    } finally {
      button.disabled = false;
      if (label) label.textContent = original;
    }
  });

  els.content.addEventListener("click", (event) => {
    const button = event.target.closest("[data-annex-fill], [data-annex-fill-all]");
    if (!button || !window.TkPdfFill) return;
    const parts = annexParts();
    const selected = button.dataset.annexFillAll
      ? parts.filter((a) => a.kind === button.dataset.annexFillAll && !a.replaced_by && isOffered(a))
      : [parts[Number(button.dataset.annexFill)]].filter(Boolean);
    if (!selected.length) return;
    const one = selected.length === 1 ? selected[0] : null;
    const title = one ? `Prilog ${one.number} – ${one.title}` : `Obrasci uz ponudu (prilozi ${[...new Set(selected.map((a) => a.number))].join(", ")})`;
    window.TkPdfFill.open({
      title,
      fileName: annexFileName(`${one ? `Prilog ${one.number} - ${one.title}` : `Prilozi ${selected.map((a) => a.number).join(", ")}`} - popunjen`),
      parts: selected.map((a) => ({ doc: a.doc, from: a.from, to: a.to, lot: a.lot || "", title: `Prilog ${a.number} – ${a.title}` })),
      valuesUrl: `/api/analyses/${ANALYSIS_ID}/fill-values${offerQuery()}`,
      editsUrl: `/api/analyses/${ANALYSIS_ID}/form-edits`,
    });
  });

  /** Broj i datum ponude, popust i rok plaćanja ostaju upisani za ovaj tender (i kolegama). */
  async function saveOfferSettings(input) {
    const panel = document.getElementById("panel-obrasci");
    const read = (selector) => panel.querySelector(selector)?.value.trim() || "";
    const percent = (value) => String(value || "0").replace(",", ".");
    const saved = state.offer.settings || {};
    try {
      const data = await api(`/api/analyses/${ANALYSIS_ID}/offer-settings`, {
        method: "PUT",
        json: {
          number: read("#offerNumber"),
          // Datum koji korisnik nije mijenjao ostaje "današnji", i sutra.
          date: input.id === "offerDate" || saved.date ? read("#offerDate") : "",
          payment_days: input.id === "offerPaymentDays" || saved.payment_days ? read("#offerPaymentDays") : "",
          discount: percent(read("#offerDiscount")),
          lot_discounts: Object.fromEntries([...panel.querySelectorAll("[data-lot-discount]")].map((el) => [el.dataset.lotDiscount, percent(el.value)])),
        },
      });
      state.offer.settings = data.settings;
      showToast("Sačuvano.", "success");
    } catch (error) {
      showToast(error.message || "Nije sačuvano.", "error");
    }
  }
  els.content.addEventListener("change", (event) => {
    if (event.target.matches("#offerNumber, #offerDate, #offerPaymentDays, #offerDiscount, [data-lot-discount]")) saveOfferSettings(event.target);
  });

  /** Današnji datum po lokalnom vremenu, za polje tipa date. */
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  /** Broj i datum obavještenja s portala: upisuje se jednom i ide u sve priloge (u TD ga često nema). */
  function noticeCard(n) {
    if (!n) return "";
    const found = [n.found_number && `broj ${escapeHtml(n.found_number)}`, n.found_date && `datum objave ${escapeHtml(formatDate(n.found_date))}`].filter(Boolean).join(", ");
    const status = n.number
      ? `<span class="tk-badge tk-badge-success no-dot">Upisuje se u priloge</span>`
      : `<span class="tk-badge tk-badge-warning no-dot">Nije upisan</span>`;
    return `<section class="tk-card tk-card-body tk-stack" style="gap:12px" id="noticeCard">
      <div class="tk-row" style="justify-content:space-between;gap:8px"><div class="tk-card-title">Obavještenje o nabavci</div>${status}</div>
      <div class="tk-form-row">
        <div class="tk-field"><label class="tk-label" for="noticeNumber">Broj s Portala JN</label><input id="noticeNumber" type="text" maxlength="100" placeholder="${escapeHtml(n.found_number || "npr. 719-1-3-144/26")}" value="${escapeHtml(n.manual_number)}" /></div>
        <div class="tk-field"><label class="tk-label" for="noticeDate">Datum objave</label><input id="noticeDate" type="date" value="${escapeHtml(n.manual_date || n.found_date || "")}" /></div>
      </div>
      <button type="button" class="tk-btn tk-btn-primary tk-btn-sm" data-notice-save>Sačuvaj</button>
      <p class="tk-small tk-muted">${found ? `Iz tenderske dokumentacije: ${found.replace(/\.$/, "")}. Ono što upišete ovdje ima prednost.` : "Broj dodjeljuje Portal javnih nabavki tek pri objavi, pa ga u tenderskoj dokumentaciji obično nema. Upišite ga jednom i upisuje se u sve priloge kad kliknete \"Popuni\"."}</p>
    </section>`;
  }

  els.content.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-notice-save]");
    if (!button || button.disabled) return;
    const card = document.getElementById("noticeCard");
    button.disabled = true;
    try {
      const data = await api(`/api/analyses/${ANALYSIS_ID}/portal-notice`, {
        method: "PUT",
        json: { number: card.querySelector("#noticeNumber").value, date: card.querySelector("#noticeDate").value },
      });
      state.offer.notice = data.notice;
      // Samo ova kartica: ostala polja (popust, broj ponude) zadržavaju upisano.
      card.outerHTML = noticeCard(data.notice);
      showToast("Obavještenje je sačuvano. Upisuje se u priloge kad kliknete \"Popuni\".", "success");
    } catch (error) {
      showToast(error.message || "Nije sačuvano.", "error");
      button.disabled = false;
    }
  });

  function renderOffer() {
    const panel = document.getElementById("panel-obrasci");
    if (!panel) return;
    if (!state.offerLoaded) {
      panel.innerHTML = '<div class="tk-card tk-card-body"><span class="tk-skeleton" style="width:40%"></span></div>';
      loadOffer();
      return;
    }
    const o = state.offer;
    if (o.error) {
      panel.innerHTML = errorBox(o.error);
      return;
    }
    const calc = o.calculator;
    const missing = o.missing_profile || [];
    /* Word obrasci su uklonjeni: prilozi se popunjavaju direktno na originalnim PDF stranicama TD. */
    panel.innerHTML = `<div class="tk-split">
      <div class="tk-stack" style="gap:20px">
      ${pdfVersionCard()}
      ${annexesCard() || (state.annexes || []).some((d) => d.word) ? annexesCard() : '<section class="tk-card tk-card-body tk-small tk-muted">Tenderska dokumentacija nema dokumenata iz kojih se mogu izdvojiti prilozi.</section>'}
      </div>
      <aside class="tk-stack" style="gap:20px">
        ${noticeCard(o.notice)}
        ${missing.length ? `<div class="tk-alert tk-alert-warning">${ICONS.alert}<div><strong>Podaci firme nisu potpuni</strong>Nedostaje: ${missing.map((k) => escapeHtml(o.profile_labels?.[k] || k)).join(", ")}. Unosi ih administrator na stranici <a href="/firma">Firma</a>.</div></div>` : ""}
        ${(o.recommended_profile || []).length ? `<div class="tk-alert">${ICONS.alert}<div><strong>Za potpuno popunjene priloge</strong>U podacima firme još nije upisano: ${o.recommended_profile.map(escapeHtml).join(", ")}. Ta polja u prilozima ostaju prazna. Unosi ih administrator na stranici <a href="/firma">Firma</a>.</div></div>` : ""}
        <section class="tk-card tk-card-body tk-stack" style="gap:12px">
          <div class="tk-card-title">Broj i datum ponude</div>
          <div class="tk-form-row">
            <div class="tk-field"><label class="tk-label" for="offerNumber">Broj ponude</label><input id="offerNumber" type="text" maxlength="60" value="${escapeHtml(o.settings?.number || "")}" placeholder="${escapeHtml(o.offer_number || "")}" /></div>
            <div class="tk-field"><label class="tk-label" for="offerDate">Datum ponude</label><input id="offerDate" type="date" value="${escapeHtml(o.settings?.date || today())}" /></div>
          </div>
          <p class="tk-small tk-muted">Broj dolazi iz kalkulatora (polje "Broj ponude"); lot koji tamo ima svoj broj koristi njega. Datum se upisuje i kod "Mjesto i datum" u izjavama, pa ga za izjave koje se ovjeravaju postavite na dan ovjere.</p>
        </section>
        <section class="tk-card tk-card-body tk-stack" style="gap:12px">
          <div class="tk-card-title">Cijene iz kalkulatora</div>
          ${calc ? `<div class="tk-small">Povezana kalkulacija: <b>${escapeHtml(calc.tender_name || "tender")}</b></div>
            <table class="tk-table">${calc.lots.length > 1 ? '<thead><tr><th>Lot</th><th class="tk-num">Cijena bez PDV-a</th><th class="tk-num">Popust (%)</th></tr></thead>' : ""}<tbody>${calc.lots.map((l) => `<tr><td>${l.lot ? `Lot ${escapeHtml(l.lot)}` : "Ukupno"}</td><td class="tk-num tk-strong">${Tk.formatMoney(l.net)}</td>${calc.lots.length > 1 ? `<td class="tk-num"><input data-lot-discount="${escapeHtml(l.lot)}" type="number" min="0" max="100" step="0.01" value="${Number(o.settings?.lot_discounts?.[l.lot] || 0)}" style="width:80px" aria-label="Popust za lot ${escapeHtml(l.lot)} (%)" /></td>` : ""}</tr>`).join("")}</tbody></table>
            ${calc.lots.length > 1 ? '<p class="tk-small tk-muted">Svaki lot je zasebna ponuda: iznosi se ne sabiraju, a u obrazac svakog lota ide samo njegova cijena.</p>' : ""}
            <div class="tk-form-row">
              ${calc.lots.length > 1 ? "" : `<div class="tk-field"><label class="tk-label" for="offerDiscount">Popust (%)</label><input id="offerDiscount" type="number" min="0" max="100" step="0.01" value="${Number(o.settings?.discount || 0)}" /></div>`}
              <div class="tk-field"><label class="tk-label" for="offerPaymentDays">Rok plaćanja (dana)</label><input id="offerPaymentDays" type="number" min="0" max="365" value="${escapeHtml(String(o.settings?.payment_days || o.default_payment_days || ""))}" /></div>
            </div>
            <p class="tk-small tk-muted">Popust, rok plaćanja i cijene svih stavki se upisuju u priloge kad kliknete "Popuni". Iznosi se računaju kao u kalkulatoru, uključujući popuste po kategorijama.</p>`
            : `<p class="tk-small tk-muted">Kalkulacija za ovaj tender još ne postoji. Prebacite stavke u kalkulator i unesite cijene: kod popunjavanja priloga se tada upisuju iznosi, iznos slovima i rekapitulacija.</p>
            ${(result()?.items || []).length ? `<a class="tk-btn tk-btn-primary" href="${calculatorUrl()}">${ICONS.calculator}<span>Prebaci u kalkulator</span></a>` : ""}`}
        </section>
        <section class="tk-card tk-card-body tk-stack" style="gap:8px">
          <div class="tk-card-title">Prije predaje</div>
          <p class="tk-small">Prilozi su originalne stranice iz TD ugovornog organa. Prije potpisivanja provjerite upisane podatke, posebno nakon izmjena TD.</p>
          <p class="tk-small">Izjave iz čl. 45 i čl. 52 ovjeravaju se kod notara ili nadležnog organa uprave i ne smiju biti starije od datuma objave obavještenja o nabavci.</p>
        </section>
      </aside>
    </div>`;
  }

  /* Procjena učešća (Claude) */

  const VERDICTS = {
    go: ["Preporuka: učestvovati", "tk-badge-success"],
    conditional: ["Uslovno: potrebne radnje", "tk-badge-warning"],
    no_go: ["Preporuka: ne učestvovati", "tk-badge-danger"],
  };
  const CHECK = {
    met: ["Ispunjeno", "tk-badge-success"],
    likely_met: ["Vjerovatno", "tk-badge-info"],
    not_met: ["Nije ispunjeno", "tk-badge-danger"],
    unknown: ["Nepoznato", ""],
  };

  function assessmentCard() {
    const a = state.analysis;
    const status = a.assessment_status;
    const busy = status === "queued" || status === "processing";
    const x = a.assessment;
    let body;
    if (busy) {
      body = '<div class="tk-row" style="gap:10px"><span class="tk-spinner"></span><span class="tk-small">Claude upoređuje uslove s podacima firme…</span></div>';
    } else if (x) {
      const [label, cls] = VERDICTS[x.verdict] || VERDICTS.conditional;
      const list = (title, items) => items.length ? `<div class="tk-small tk-strong" style="margin-top:6px">${title}</div><ul style="margin:4px 0 0;padding-left:18px" class="tk-small">${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>` : "";
      body = `<div class="tk-row" style="justify-content:space-between"><span class="tk-badge ${cls} no-dot">${label}</span><span class="tk-strong">${x.score}/100</span></div>
        <div class="tk-progress"><span style="width:${x.score}%"></span></div>
        <p class="tk-small" style="color:var(--tk-text-2)">${escapeHtml(x.summary)}</p>
        ${list("Sljedeći koraci", x.next_steps)}
        ${x.requirement_checks.length || x.missing_documents.length || x.concerns.length ? `<details><summary class="tk-small tk-strong" style="cursor:pointer;color:var(--tk-brand)">Detalji po uslovima</summary>
          <div class="tk-stack" style="gap:8px;margin-top:8px">${x.requirement_checks.map((c) => {
            const [l, k] = CHECK[c.status] || CHECK.unknown;
            return `<div class="tk-small"><div class="tk-row" style="gap:6px"><span class="tk-badge ${k} no-dot">${l}</span><b>${escapeHtml(c.requirement)}</b></div>${c.reason ? `<div class="tk-muted" style="margin-top:2px">${escapeHtml(c.reason)}</div>` : ""}${c.action ? `<div style="margin-top:2px">→ ${escapeHtml(c.action)}</div>` : ""}</div>`;
          }).join("")}${list("Nedostaju dokumenti", x.missing_documents)}${list("Zabrinutosti", x.concerns)}${list("Prednosti", x.strengths)}</div></details>` : ""}
        <div class="tk-row"><span class="tk-small tk-muted">${a.assessed_at ? `Procijenjeno ${escapeHtml(timeAgo(a.assessed_at))}` : ""}</span><span class="tk-spacer"></span><button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" data-assess>${ICONS.refresh}<span>Ponovi</span></button></div>`;
    } else {
      body = `${status === "failed" ? `<div class="tk-alert tk-alert-danger" style="padding:10px 12px">${ICONS.alert}<div class="tk-small">${escapeHtml(a.assessment_error || "Procjena nije uspjela.")}</div></div>` : ""}
        <p class="tk-small tk-muted">Claude upoređuje uslove tendera s podacima firme, referencama i dokumentima iz arhive i preporučuje da li učestvovati. Za tačniju procjenu prvo dopunite <a href="/firma#reference">reference</a> i <a href="/firma#dokumenti">dokumente</a>.</p>
        <button type="button" class="tk-btn tk-btn-primary tk-btn-block" data-assess>${ICONS.sparkle}<span>Procijeni učešće</span></button>`;
    }
    return `<section class="tk-card tk-card-body tk-stack" style="gap:10px"><div class="tk-card-title">Procjena učešća</div>${body}</section>`;
  }

  function pipelineCard() {
    const a = state.analysis;
    const options = Object.entries(state.pipelineLabels).map(([k, v]) => `<option value="${k}"${a.pipeline_status === k ? " selected" : ""}>${escapeHtml(v)}</option>`).join("");
    return `<form class="tk-card tk-card-body tk-stack" style="gap:10px" id="pipelineForm">
      <div class="tk-card-title">Status tendera</div>
      <div class="tk-form-row">
        <div class="tk-field"><label class="tk-label" for="pipelineStatus">Status</label><select id="pipelineStatus" name="pipeline_status">${options}</select></div>
        <div class="tk-field"><label class="tk-label" for="offerValue">Ponuda bez PDV-a (KM)</label><input id="offerValue" name="offer_value" type="number" min="0" step="0.01" placeholder="0,00" value="${a.offer_value ?? ""}" /></div>
      </div>
      <div class="tk-field"><label class="tk-label" for="pipelineNote">Napomena</label><textarea id="pipelineNote" name="pipeline_note" rows="2" maxlength="2000" placeholder="Npr. predato 14.12. lično na protokol">${escapeHtml(a.pipeline_note || "")}</textarea></div>
      <button type="submit" class="tk-btn tk-btn-sm" style="align-self:flex-end">Sačuvaj status</button>
    </form>`;
  }

  els.content.addEventListener("submit", async (event) => {
    if (event.target.id !== "pipelineForm") return;
    event.preventDefault();
    const f = event.target.elements;
    try {
      const data = await api(`/api/analyses/${ANALYSIS_ID}/pipeline`, { method: "PUT", json: {
        pipeline_status: f.pipeline_status.value,
        offer_value: f.offer_value.value === "" ? null : f.offer_value.value,
        pipeline_note: f.pipeline_note.value,
      } });
      Object.assign(state.analysis, { pipeline_status: data.analysis.pipeline_status, offer_value: data.analysis.offer_value, pipeline_note: f.pipeline_note.value });
      showToast(data.reference_created ? "Status je sačuvan, a tender je dodan u reference firme. Nakon izvršenja administrator dopunjava datume i potvrdu na stranici Firma." : "Status tendera je sačuvan.", "success", data.reference_created ? 6000 : 2600);
    } catch (error) {
      showToast(error.message, "error");
    }
  });

  /* Dopisi ugovornom organu (Claude nacrti) */

  function draftsSection() {
    const busy = state.drafts.some((d) => d.status === "queued" || d.status === "processing");
    const items = state.drafts.slice().reverse().map((d) => {
      let body;
      if (d.status === "completed") {
        body = `<textarea class="tk-mono" rows="14" data-draft-text="${d.id}" style="font-family:var(--tk-font);font-size:14px">${escapeHtml(d.content)}</textarea>
          <div class="tk-row"><button type="button" class="tk-btn tk-btn-sm" data-draft-save="${d.id}">Sačuvaj izmjene</button><button type="button" class="tk-btn tk-btn-sm" data-draft-copy="${d.id}">Kopiraj</button><a class="tk-btn tk-btn-sm" href="/api/analyses/${ANALYSIS_ID}/drafts/${d.id}/docx">${ICONS.download}<span>Word</span></a><span class="tk-spacer"></span><button type="button" class="tk-icon-btn" data-draft-delete="${d.id}" aria-label="Obriši">${ICONS.trash}</button></div>`;
      } else if (d.status === "failed") {
        body = `<div class="tk-alert tk-alert-danger">${ICONS.alert}<div>${escapeHtml(d.error_message || "Nacrt nije uspio.")}</div></div><div class="tk-row"><span class="tk-spacer"></span><button type="button" class="tk-icon-btn" data-draft-delete="${d.id}" aria-label="Obriši">${ICONS.trash}</button></div>`;
      } else {
        body = '<div class="tk-row" style="gap:10px"><span class="tk-spinner"></span><span class="tk-small">Claude piše nacrt na osnovu dokumentacije…</span></div>';
      }
      return `<div class="tk-card tk-card-body tk-stack" style="gap:10px;margin-top:12px"><div class="tk-row"><span class="tk-strong">${escapeHtml(d.kind_label)}</span><span class="tk-small tk-muted">${escapeHtml([d.created_by, timeAgo(d.created_at)].filter(Boolean).join(" · "))}</span></div>${d.instructions ? `<div class="tk-small tk-muted">Upute: ${escapeHtml(d.instructions)}</div>` : ""}${body}</div>`;
    }).join("");
    return `<section class="tk-card tk-section tk-no-print"><div class="tk-card-head"><div><div class="tk-card-title">Dopisi ugovornom organu</div><div class="tk-card-sub">Claude piše nacrt na osnovu dokumentacije, analize i ZJN-a. Pregledajte ga i prilagodite prije slanja.</div></div></div>
      <div class="tk-card-body tk-stack" style="gap:10px">
        <div class="tk-field"><label class="tk-label" for="draftInstructions">Dodatne upute (nije obavezno)</label><textarea id="draftInstructions" rows="2" maxlength="3000" placeholder="Npr. pitaj i za rok isporuke za lot 2; žalba samo na visinu garancije"></textarea></div>
        <div class="tk-row"><button type="button" class="tk-btn" data-draft-new="clarification"${busy ? " disabled" : ""}>${ICONS.chat}<span>Zahtjev za pojašnjenje</span></button><button type="button" class="tk-btn" data-draft-new="appeal"${busy ? " disabled" : ""}>${ICONS.shield}<span>Nacrt žalbe na TD</span></button></div>
        <p class="tk-small tk-muted">Pojašnjenje se traži najkasnije deset dana prije roka za ponude (čl. 56 ZJN). Žalba na TD izjavljuje se u roku od deset dana od objave, uz dokaz o uplati naknade (čl. 101, 105 i 108 ZJN).</p>
      </div>
      ${items ? `<div style="padding:0 16px 16px">${items}</div>` : ""}</section>`;
  }

  els.content.addEventListener("click", async (event) => {
    const t = event.target;
    if (t.closest("[data-assess]")) {
      try {
        await api(`/api/analyses/${ANALYSIS_ID}/assessment`, { method: "POST" });
        state.analysis.assessment_status = "queued";
        renderOverview();
        pollExtras();
      } catch (error) {
        showToast(error.message, "error");
      }
      return;
    }
    const create = t.closest("[data-draft-new]");
    if (create) {
      const instructions = document.getElementById("draftInstructions")?.value || "";
      try {
        const data = await api(`/api/analyses/${ANALYSIS_ID}/drafts`, { method: "POST", json: { kind: create.dataset.draftNew, instructions } });
        state.drafts.push(data.draft);
        renderRisks();
        pollExtras();
      } catch (error) {
        showToast(error.message, "error");
      }
      return;
    }
    const save = t.closest("[data-draft-save]");
    if (save) {
      const id = Number(save.dataset.draftSave);
      const content = document.querySelector(`[data-draft-text="${id}"]`).value;
      try {
        const data = await api(`/api/analyses/${ANALYSIS_ID}/drafts/${id}`, { method: "PUT", json: { content } });
        state.drafts = state.drafts.map((d) => (d.id === id ? data.draft : d));
        showToast("Izmjene su sačuvane.", "success");
      } catch (error) {
        showToast(error.message, "error");
      }
      return;
    }
    const copy = t.closest("[data-draft-copy]");
    if (copy) {
      const text = document.querySelector(`[data-draft-text="${copy.dataset.draftCopy}"]`).value;
      try {
        await navigator.clipboard.writeText(text);
        showToast("Tekst je kopiran.", "success");
      } catch {
        showToast("Kopiranje nije dozvoljeno u ovom pregledniku.", "warn");
      }
      return;
    }
    const del = t.closest("[data-draft-delete]");
    if (del) {
      if (!(await confirmDialog({ title: "Obrisati nacrt?", message: "Nacrt dopisa bit će obrisan.", confirmLabel: "Obriši", danger: true }))) return;
      try {
        await api(`/api/analyses/${ANALYSIS_ID}/drafts/${del.dataset.draftDelete}`, { method: "DELETE" });
        state.drafts = state.drafts.filter((d) => d.id !== Number(del.dataset.draftDelete));
        renderRisks();
      } catch (error) {
        showToast(error.message, "error");
      }
    }
  });

  /** Osvježava procjenu i nacrte dok su u obradi. */
  function pollExtras() {
    clearTimeout(state.extrasTimer);
    const busy = ["queued", "processing"].includes(state.analysis?.assessment_status)
      || state.drafts.some((d) => d.status === "queued" || d.status === "processing");
    if (!busy) return;
    state.extrasTimer = setTimeout(async () => {
      try {
        const data = await api(`/api/analyses/${ANALYSIS_ID}`);
        const before = JSON.stringify([state.analysis.assessment_status, state.drafts.map((d) => d.status)]);
        ["assessment", "assessment_status", "assessment_error", "assessed_at", "verdict"].forEach((k) => { state.analysis[k] = data.analysis[k]; });
        state.drafts = data.drafts || [];
        if (JSON.stringify([state.analysis.assessment_status, state.drafts.map((d) => d.status)]) !== before) {
          renderOverview();
          renderRisks();
        }
      } catch {
        /* pokušaj ponovo */
      }
      pollExtras();
    }, 3000);
  }

  function renderSources() {
    const a = state.analysis;
    const duration = a.started_at && a.completed_at ? Math.max(1, Math.round((new Date(a.completed_at) - new Date(a.started_at)) / 1000)) : null;
    document.getElementById("panel-izvori").innerHTML = `<div class="tk-split">
      <section class="tk-card"><div class="tk-card-head"><div class="tk-card-title">Uploadovana dokumentacija</div></div>${documentsList()}</section>
      <section class="tk-card tk-card-body tk-stack" style="gap:10px">
        <div class="tk-card-title">O analizi</div>
        <div class="tk-small"><span class="tk-muted">Model:</span> <b>${escapeHtml(a.model || "—")}</b></div>
        <div class="tk-small"><span class="tk-muted">Završeno:</span> <b>${escapeHtml(formatDate(a.completed_at, true))}</b>${duration ? ` <span class="tk-muted">(${Math.floor(duration / 60)} min ${duration % 60} s)</span>` : ""}</div>
        <div class="tk-small"><span class="tk-muted">Potrošeni tokeni:</span> <b>${formatNumber(a.input_tokens)}</b> ulaz · <b>${formatNumber(a.output_tokens)}</b> izlaz</div>
        <p class="tk-small tk-muted" style="margin-top:6px">Claude može pogriješiti. Ključne uslove, iznose i rokove uvijek provjerite u originalnoj dokumentaciji, na mjestu navedenom kao izvor.</p>
      </section>
    </div>`;
  }

  /* ---------- Učitavanje ---------- */

  function render() {
    const a = state.analysis;
    renderHeader();
    els.notice.innerHTML = aiNotice(state.ai, a.queue_stalled)
      + (a.status === "completed" && a.error_code === "amendment_failed" && a.error_message ? `<div class="tk-alert tk-alert-warning">${ICONS.alert}<div><strong>Izmjena TD nije obrađena</strong>${escapeHtml(a.error_message)}</div></div>` : "");

    if (a.status === "completed") {
      if (state.renderedStatus !== "completed") {
        const fromHash = window.location.hash.slice(1);
        state.activeTab = TABS.some((t) => t.key === fromHash) ? fromHash : "pregled";
        renderCompleted();
      }
    } else if (a.status === "failed") {
      renderFailed();
    } else {
      renderProcessing();
    }
    state.renderedStatus = a.status;
  }

  async function load() {
    clearTimeout(state.pollTimer);
    try {
      const data = await api(`/api/analyses/${ANALYSIS_ID}`);
      state.analysis = data.analysis;
      state.analysis.progress = data.analysis.progress || {};
      state.documents = data.documents || [];
      state.questions = data.questions || [];
      state.archive = data.archive || {};
      state.drafts = data.drafts || [];
      state.pipelineLabels = data.pipeline_labels || {};
      state.ai = data.ai;
      if (!state.team && data.analysis.status === "completed") {
        try {
          state.team = (await api("/api/account/team")).users || [];
        } catch {
          state.team = [];
        }
      }
      render();
      if (state.analysis.status === "queued" || state.analysis.status === "processing") {
        state.pollTimer = setTimeout(load, 4000);
      } else {
        pollQuestions();
        pollExtras();
      }
    } catch (error) {
      els.title.textContent = "Analiza";
      els.crumb.textContent = "Greška";
      els.content.innerHTML = errorBox(error.status === 404 ? "Analiza ne postoji ili nemate pristup." : error.message);
      if (error.status !== 404 && error.status !== 401) state.pollTimer = setTimeout(load, 8000);
    }
  }

  // Brojač proteklog vremena tokom obrade
  setInterval(() => {
    const el = document.getElementById("elapsed");
    if (!el || !state.analysis?.started_at) return;
    const s = Math.max(0, Math.round((Date.now() - new Date(state.analysis.started_at).getTime()) / 1000));
    el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, 1000);

  load();
})();
