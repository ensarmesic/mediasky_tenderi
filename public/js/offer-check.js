/* Kartica "Provjera ponude" na stranici analize: upload skenirane ponude, praćenje obrade i izvještaj. */
(function () {
  "use strict";

  const Tk = window.Tk;
  const { api, ICONS, escapeHtml, formatDate, formatBytes, timeAgo, showToast, confirmDialog, plural } = Tk;

  const SCAN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>';
  const PEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';

  const VERDICT = {
    ready: { label: "Ponuda je spremna za predaju", tone: "is-ready", icon: ICONS.checkCircle, sub: "Nisu pronađeni problemi zbog kojih bi ponuda mogla biti odbačena." },
    issues: { label: "Ima stvari koje treba provjeriti", tone: "is-issues", icon: ICONS.alert, sub: "Nema kritičnih problema, ali pregledajte stavke ispod prije predaje." },
    critical: { label: "Ponuda još nije spremna", tone: "is-critical", icon: ICONS.alert, sub: "Pronađeni su problemi zbog kojih ponuda može biti odbačena." },
  };
  const SEVERITY = {
    critical: ["Kritično", "tk-badge-danger"],
    major: ["Važno", "tk-badge-warning"],
    minor: ["Preporuka", "tk-badge-info"],
  };
  const CATEGORY = {
    numbering: "Numeracija", paraf: "Parafi", missing_document: "Nedostaje dokument", signature: "Potpis", stamp: "Pečat",
    certification: "Ovjera", form: "Obrazac", consistency: "Dosljednost", validity: "Važenje", guarantee: "Garancija",
    order: "Redoslijed", binding: "Uvezivanje", legibility: "Čitljivost", other: "Ostalo",
  };
  const DOC_STATUS = {
    ok: ["U redu", "tk-badge-success"],
    missing: ["Nedostaje", "tk-badge-danger"],
    problem: ["Problem", "tk-badge-warning"],
    unclear: ["Nejasno", "tk-badge-info"],
  };
  const MARK = {
    yes: '<span class="tk-oc-mark is-yes" title="Da">✓</span>',
    no: '<span class="tk-oc-mark is-no" title="Ne">✕</span>',
    unclear: '<span class="tk-oc-mark is-unclear" title="Nije jasno vidljivo">?</span>',
    not_required: '<span class="tk-oc-mark is-na" title="Ne traži se">—</span>',
  };

  const state = { analysisId: null, panel: null, checks: [], current: null, selectedId: null, pollTimer: null, uploading: false, showUpload: false, pageFilter: "all" };

  const doneKey = (checkId) => `tk_offercheck_done_${checkId}`;
  const loadDone = (checkId) => {
    try {
      return new Set(JSON.parse(localStorage.getItem(doneKey(checkId)) || "[]"));
    } catch {
      return new Set();
    }
  };
  const saveDone = (checkId, set) => {
    try {
      localStorage.setItem(doneKey(checkId), JSON.stringify([...set]));
    } catch {
      /* ignore */
    }
  };

  /* ---------------------------------------------------------------- upload */

  function uploadCard(hasChecks) {
    return `<section class="tk-card tk-oc-upload tk-no-print">
      <div class="tk-card-head">
        <div><div class="tk-card-title">${hasChecks ? "Nova provjera" : "Provjera sklopljene ponude"}</div>
        <div class="tk-card-sub">Kada je ponuda sklopljena, numerisana, parafirana, potpisana i pečatirana: skenirajte je cijelu i ubacite ovdje</div></div>
        ${hasChecks ? '<button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" data-oc="cancel-upload">Odustani</button>' : ""}
      </div>
      <form class="tk-card-body tk-stack" id="ocForm" style="gap:16px" novalidate>
        <label class="tk-dropzone" id="ocDrop">
          <input type="file" id="ocFiles" multiple accept=".pdf,application/pdf" />
          <span class="tk-dropzone-icon">${SCAN}</span>
          <strong>Prevucite skeniranu ponudu ovdje ili kliknite za odabir</strong>
          <span class="tk-muted tk-small">PDF · do 10 dokumenata redom kojim idu u ponudu · najviše 100 MB po dokumentu i 600 stranica ukupno</span>
        </label>
        <div class="tk-file-list" id="ocFileList" hidden></div>
        <div class="tk-row" id="ocRow" hidden style="align-items:flex-end">
          <div class="tk-field" style="flex:1 1 320px">
            <label class="tk-label" for="ocNote">Napomena za provjeru (nije obavezno)</label>
            <input type="text" id="ocNote" maxlength="255" placeholder="npr. Ponuda za Lot 2; original bez kopije" />
          </div>
          <button type="button" class="tk-btn" data-oc="clear">Očisti</button>
          <button type="submit" class="tk-btn tk-btn-primary" id="ocSubmit">${ICONS.sparkle}<span>Pokreni provjeru</span></button>
        </div>
        <div class="tk-oc-progress" id="ocProgress" hidden><div class="tk-progress"><span style="width:0%"></span></div><span class="tk-small tk-muted" id="ocProgressText">Slanje…</span></div>
        <div class="tk-alert tk-alert-danger" id="ocError" role="alert" hidden></div>
        <div class="tk-steps">
          <div class="tk-step"><b>1</b><div><strong>Skenirajte u boji</strong>Pečati su često plavi; 200–300 dpi je dovoljno.</div></div>
          <div class="tk-step"><b>2</b><div><strong>Cijela ponuda, redom</strong>Od naslovne do zadnje stranice, uključujući prazne poleđine ako su numerisane.</div></div>
          <div class="tk-step"><b>3</b><div><strong>Šta se provjerava</strong>Numeracija, parafi, potpisi, pečati, ovjere, kompletnost dokumenata, garancija i dosljednost podataka.</div></div>
        </div>
        <p class="tk-small tk-muted" style="margin:0">Okvirni trošak: oko $0,50 za 100 skeniranih stranica. Provjera traje nekoliko minuta; možete napustiti stranicu.</p>
      </form>
    </section>`;
  }

  function bindUpload() {
    const form = document.getElementById("ocForm");
    if (!form) return;
    const input = document.getElementById("ocFiles");
    const drop = document.getElementById("ocDrop");
    let files = [];

    const renderFiles = () => {
      const list = document.getElementById("ocFileList");
      list.hidden = files.length === 0;
      document.getElementById("ocRow").hidden = files.length === 0;
      const total = files.reduce((acc, f) => acc + f.size, 0);
      list.innerHTML = files.map((f, i) => `<div class="tk-file"><span class="tk-file-icon">PDF</span><span class="tk-file-name">${i + 1}. ${escapeHtml(f.name)}</span><span class="tk-file-size">${escapeHtml(formatBytes(f.size))}</span><button type="button" class="tk-icon-btn" data-oc="remove-file" data-index="${i}" aria-label="Ukloni ${escapeHtml(f.name)}">${ICONS.trash}</button></div>`).join("")
        + (files.length > 1 ? `<div class="tk-small tk-muted" style="padding:4px 2px">Ukupno ${escapeHtml(formatBytes(total))} · dokumenti se provjeravaju redom kojim su navedeni</div>` : "");
    };
    const addFiles = (incoming) => {
      const error = document.getElementById("ocError");
      error.hidden = true;
      const rejected = [];
      [...incoming].forEach((f) => {
        if (!/\.pdf$/i.test(f.name)) rejected.push(`„${f.name}” nije PDF`);
        else if (f.size > 100 * 1024 * 1024) rejected.push(`„${f.name}” je veći od 100 MB`);
        else if (!files.some((x) => x.name === f.name && x.size === f.size)) files.push(f);
      });
      if (files.length > 10) {
        files = files.slice(0, 10);
        rejected.push("najviše 10 dokumenata");
      }
      if (rejected.length) {
        error.textContent = `Nije dodano: ${rejected.join(", ")}.`;
        error.hidden = false;
      }
      renderFiles();
    };

    input.addEventListener("change", () => {
      addFiles(input.files);
      input.value = "";
    });
    ["dragenter", "dragover"].forEach((type) => drop.addEventListener(type, (e) => {
      e.preventDefault();
      drop.classList.add("is-dragover");
    }));
    ["dragleave", "drop"].forEach((type) => drop.addEventListener(type, () => drop.classList.remove("is-dragover")));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      addFiles(e.dataTransfer.files);
    });
    form.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-oc]");
      if (!btn) return;
      if (btn.dataset.oc === "remove-file") {
        files.splice(Number(btn.dataset.index), 1);
        renderFiles();
      } else if (btn.dataset.oc === "clear") {
        files = [];
        renderFiles();
      }
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!files.length || state.uploading) return;
      const data = new FormData();
      files.forEach((f) => data.append("files[]", f));
      data.append("note", document.getElementById("ocNote").value.trim());

      const submit = document.getElementById("ocSubmit");
      const progress = document.getElementById("ocProgress");
      const bar = progress.querySelector(".tk-progress span");
      const text = document.getElementById("ocProgressText");
      const error = document.getElementById("ocError");
      state.uploading = true;
      submit.disabled = true;
      progress.hidden = false;
      error.hidden = true;

      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/analyses/${state.analysisId}/offer-checks`);
      xhr.setRequestHeader("Accept", "application/json");
      xhr.upload.addEventListener("progress", (ev) => {
        if (!ev.lengthComputable) return;
        const pct = Math.round((ev.loaded / ev.total) * 100);
        bar.style.width = `${pct}%`;
        text.textContent = pct < 100 ? `Slanje skenova… ${pct}% (${formatBytes(ev.loaded)} od ${formatBytes(ev.total)})` : "Skenovi poslani, pokrećem provjeru…";
      });
      xhr.addEventListener("load", () => {
        state.uploading = false;
        let body = {};
        try {
          body = JSON.parse(xhr.responseText || "{}");
        } catch {
          body = {};
        }
        if (xhr.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          submit.disabled = false;
          progress.hidden = true;
          error.textContent = body.message || (xhr.status === 413 ? "Skenovi su preveliki za server. Skenirajte s manjom rezolucijom ili podijelite PDF." : "Slanje nije uspjelo. Pokušajte ponovo.");
          error.hidden = false;
          return;
        }
        showToast("Skenovi su primljeni. Claude pregleda ponudu.", "success");
        state.showUpload = false;
        state.selectedId = body.check.id;
        load();
      });
      xhr.addEventListener("error", () => {
        state.uploading = false;
        submit.disabled = false;
        progress.hidden = true;
        error.textContent = "Nema veze sa serverom. Provjerite mrežu i pokušajte ponovo.";
        error.hidden = false;
      });
      xhr.send(data);
    });
  }

  /* ---------------------------------------------------------------- obrada */

  function processingCard(check) {
    const pages = check.files.reduce((acc, f) => acc + (f.page_count || 0), 0);
    const started = check.started_at ? Math.max(0, Math.round((Date.now() - new Date(check.started_at).getTime()) / 1000)) : 0;
    return `<section class="tk-card"><div class="tk-processing">
      <div class="tk-processing-orb">${ICONS.claude}</div>
      <div>
        <h2 style="font-size:20px">${check.status === "processing" ? "Claude pregleda skeniranu ponudu" : "Provjera čeka na red"}</h2>
        <p class="tk-muted" style="margin-top:6px;max-width:560px">${pages ? `${pages} ${plural(pages, "stranica", "stranice", "stranica")} · ` : ""}Pregleda se svaka stranica: broj, paraf, potpis i pečat, pa kompletnost dokumenata i podaci u obrascima. Obično traje 2 do 8 minuta.</p>
      </div>
      <div class="tk-processing-steps">
        <div class="tk-processing-step is-done">${ICONS.checkCircle}<span>Skenovi primljeni (${check.files.length} ${plural(check.files.length, "dokument", "dokumenta", "dokumenata")})</span></div>
        <div class="tk-processing-step ${check.status === "processing" ? "is-active" : ""}">${check.status === "processing" ? '<span class="tk-spinner"></span>' : ICONS.clock}<span>Pregled stranicu po stranicu</span></div>
        <div class="tk-processing-step">${ICONS.clock}<span>Poređenje sa zahtjevima iz tenderske dokumentacije</span></div>
        <div class="tk-processing-step">${ICONS.clock}<span>Izvještaj s listom ispravki</span></div>
      </div>
      ${started ? `<div class="tk-small tk-muted">Proteklo vrijeme: <span data-oc-elapsed="${escapeHtml(check.started_at)}">${Math.floor(started / 60)}:${String(started % 60).padStart(2, "0")}</span></div>` : ""}
    </div></section>`;
  }

  function failedCard(check) {
    return `<div class="tk-alert tk-alert-danger">${ICONS.alert}<div><strong>Provjera nije uspjela</strong>${escapeHtml(check.error_message || "Došlo je do greške.")}</div></div>
      <div class="tk-row" style="margin-top:12px">
        <button type="button" class="tk-btn tk-btn-primary" data-oc="retry" data-id="${check.id}">${ICONS.refresh}<span>Pokušaj ponovo</span></button>
        <button type="button" class="tk-btn" data-oc="new">Nova provjera</button>
        <button type="button" class="tk-btn tk-btn-danger" data-oc="delete" data-id="${check.id}">${ICONS.trash}<span>Obriši</span></button>
      </div>`;
  }

  /* ---------------------------------------------------------------- izvještaj */

  function report(check) {
    const r = check.result;
    const v = VERDICT[r.verdict] || VERDICT.issues;
    const c = r.counts || {};
    const done = loadDone(check.id);
    const open = r.issues.filter((_, i) => !done.has(i)).length;

    const files = check.files.map((f) => `<a class="tk-oc-file" href="/api/analyses/${state.analysisId}/offer-checks/${check.id}/files/${f.id}" target="_blank" rel="noopener">${ICONS.file}<span>${escapeHtml(f.name)}</span>${f.page_count ? `<span class="tk-muted">· ${f.page_count} str.</span>` : ""}</a>`).join("");

    return `<div id="ocReport">
      <div class="tk-print-only"><h2 style="margin:0 0 4px">Provjera ponude: ${escapeHtml(document.getElementById("titleEdit")?.textContent || "")}</h2><p style="margin:0 0 12px">Izvještaj od ${escapeHtml(formatDate(check.completed_at, true))}</p></div>
      <section class="tk-oc-verdict ${v.tone}">
        <span class="tk-oc-verdict-icon">${v.icon}</span>
        <div class="tk-oc-verdict-text">
          <h2>${escapeHtml(v.label)}</h2>
          <p>${escapeHtml(r.summary || v.sub)}</p>
          <div class="tk-oc-counts">
            <span class="tk-badge tk-badge-danger no-dot">${c.critical || 0} ${plural(c.critical || 0, "kritičan", "kritična", "kritičnih")}</span>
            <span class="tk-badge tk-badge-warning no-dot">${c.major || 0} ${plural(c.major || 0, "važan", "važna", "važnih")}</span>
            <span class="tk-badge tk-badge-info no-dot">${c.minor || 0} ${plural(c.minor || 0, "preporuka", "preporuke", "preporuka")}</span>
            <span class="tk-badge no-dot">${r.pages_total} ${plural(r.pages_total, "stranica pregledana", "stranice pregledane", "stranica pregledano")}</span>
          </div>
        </div>
        <div class="tk-oc-verdict-actions tk-no-print">
          <button type="button" class="tk-btn" data-oc="print">${ICONS.print}<span>Ispiši izvještaj</span></button>
          <button type="button" class="tk-btn tk-btn-primary" data-oc="new">${SCAN}<span>Nova provjera</span></button>
        </div>
      </section>

      <div class="tk-oc-grid">
        <div class="tk-stack" style="gap:20px;min-width:0">
          <section class="tk-card">
            <div class="tk-card-head"><div><div class="tk-card-title">Šta treba ispraviti</div><div class="tk-card-sub">${r.issues.length ? `${open} od ${r.issues.length} otvoreno · označite stavku kad je riješena` : "Nema pronađenih problema"}</div></div></div>
            ${r.issues.length ? `<div class="tk-oc-issues">${r.issues.map((issue, i) => issueRow(issue, i, done.has(i))).join("")}</div>` : `<div class="tk-empty"><span class="tk-empty-icon">${ICONS.checkCircle}</span><strong>Sve je u redu</strong><p>Claude nije pronašao probleme. Konačnu kontrolu ipak uradite na papiru.</p></div>`}
          </section>

          <section class="tk-card">
            <div class="tk-card-head"><div><div class="tk-card-title">Dokumenti u ponudi</div><div class="tk-card-sub">Uz ponudu, prema tenderskoj dokumentaciji</div></div></div>
            ${documentsTable(r.documents)}
          </section>

          ${r.consistency.length ? `<section class="tk-card">
            <div class="tk-card-head"><div class="tk-card-title">Dosljednost podataka</div></div>
            <ul class="tk-oc-consistency">${r.consistency.map((x) => `<li class="is-${escapeHtml(x.status)}"><span class="tk-oc-cicon">${x.status === "ok" ? ICONS.checkCircle : ICONS.alert}</span><div><strong>${escapeHtml(x.check)}</strong>${x.detail ? `<span>${escapeHtml(x.detail)}</span>` : ""}</div></li>`).join("")}</ul>
          </section>` : ""}
        </div>

        <div class="tk-stack" style="gap:20px;min-width:0">
          ${numberingCard(r)}
          <section class="tk-card tk-card-body tk-stack" style="gap:10px">
            <div class="tk-card-title">O provjeri</div>
            <div class="tk-oc-files">${files}</div>
            ${check.note ? `<div class="tk-small"><span class="tk-muted">Napomena:</span> ${escapeHtml(check.note)}</div>` : ""}
            <div class="tk-small"><span class="tk-muted">Provjerio:</span> <b>${escapeHtml(check.user || "—")}</b> · ${escapeHtml(formatDate(check.completed_at, true))}</div>
            <div class="tk-small"><span class="tk-muted">Model:</span> <b>${escapeHtml(check.model || "—")}</b> · AI trošak ${escapeHtml(Tk.formatUsd(check.cost_usd))}</div>
            <p class="tk-small tk-muted" style="margin:4px 0 0">Claude vidi da li na stranici postoji broj, paraf, potpis ili pečat, ali ne može potvrditi da je potpis pravi niti da pripada ovlaštenom licu. Slab paraf olovkom na lošem skenu može promaći, zato konačnu kontrolu uradite na papiru.</p>
          </section>
          ${historyCard()}
        </div>
      </div>
    </div>`;
  }

  function issueRow(issue, index, isDone) {
    const [label, cls] = SEVERITY[issue.severity] || SEVERITY.minor;
    return `<div class="tk-oc-issue is-${escapeHtml(issue.severity)}${isDone ? " is-done" : ""}">
      <label class="tk-oc-check tk-no-print" title="Označi kao riješeno"><input type="checkbox" data-oc-done="${index}"${isDone ? " checked" : ""} /></label>
      <div class="tk-oc-issue-body">
        <div class="tk-oc-issue-head">
          <span class="tk-badge ${cls} no-dot">${label}</span>
          <span class="tk-oc-cat">${escapeHtml(CATEGORY[issue.category] || issue.category)}</span>
          ${issue.pages ? `<span class="tk-oc-pages">${ICONS.file}${escapeHtml(issue.pages)}</span>` : ""}
        </div>
        <strong class="tk-oc-issue-title">${escapeHtml(issue.title)}</strong>
        ${issue.detail ? `<p>${escapeHtml(issue.detail)}</p>` : ""}
        ${issue.fix ? `<p class="tk-oc-fix">${PEN}<span><b>Uradite:</b> ${escapeHtml(issue.fix)}</span></p>` : ""}
        ${issue.legal_basis ? `<span class="tk-legal">${escapeHtml(issue.legal_basis)}</span>` : ""}
      </div>
    </div>`;
  }

  function documentsTable(docs) {
    if (!docs.length) return '<div class="tk-card-body tk-muted tk-small">Analiza tendera nema spisak dokumenata za ponudu.</div>';
    return `<div class="tk-table-wrap"><table class="tk-table tk-oc-docs">
      <thead><tr><th>Dokument</th><th>Status</th><th>Stranice</th><th class="tk-center" title="Potpis">Potpis</th><th class="tk-center" title="Pečat">Pečat</th><th class="tk-center" title="Ovjera">Ovjera</th></tr></thead>
      <tbody>${docs.map((d) => {
        const [label, cls] = DOC_STATUS[d.status] || DOC_STATUS.unclear;
        const sub = [d.issue_date ? `izdato ${formatDate(d.issue_date)}` : "", d.note].filter(Boolean).join(" · ");
        return `<tr class="is-${escapeHtml(d.status)}"><td><strong>${escapeHtml(d.name)}</strong>${sub ? `<div class="tk-small tk-muted">${escapeHtml(sub)}</div>` : ""}</td>
          <td><span class="tk-badge ${cls}">${label}</span></td>
          <td class="tk-small tk-nowrap">${escapeHtml(d.pages || "—")}</td>
          <td class="tk-center">${MARK[d.signed] || ""}</td><td class="tk-center">${MARK[d.stamped] || ""}</td><td class="tk-center">${MARK[d.certified] || ""}</td></tr>`;
      }).join("")}</tbody></table></div>`;
  }

  function pageState(p, rules) {
    const missingNumber = !String(p.number || "").trim();
    if ((rules.paraf_required && p.paraf === "no") || (missingNumber && !p.blank)) return "bad";
    if (p.paraf === "unclear" || (missingNumber && p.blank)) return "warn";
    return "ok";
  }

  function numberingCard(r) {
    const rules = r.rules || {};
    const n = r.numbering || {};
    const multi = new Set(r.pages.map((p) => p.file)).size > 1;
    const yesNo = (v) => (v ? '<b class="tk-oc-yes">Da</b>' : '<span class="tk-muted">Ne navodi</span>');
    const filter = state.pageFilter;
    const shown = r.pages.filter((p) => filter === "all" || pageState(p, rules) !== "ok");
    const tiles = shown.map((p) => {
      const st = pageState(p, rules);
      const title = [
        `${multi ? `Dok. ${p.file}, ` : ""}PDF str. ${p.page}${p.number ? ` · upisani broj ${p.number}` : " · bez broja"}`,
        `Paraf: ${{ yes: "da", no: "ne", unclear: "nejasno" }[p.paraf]}`,
        `Potpis: ${{ yes: "da", no: "ne", unclear: "nejasno" }[p.signature]}`,
        `Pečat: ${{ yes: "da", no: "ne", unclear: "nejasno" }[p.stamp]}`,
        p.document,
        p.note,
      ].filter(Boolean).join("\n");
      return `<button type="button" class="tk-oc-page is-${st}" title="${escapeHtml(title)}" data-oc-page="${p.file}-${p.page}">
        <span class="tk-oc-page-no">${multi ? `${p.file}·` : ""}${p.page}</span>
        <span class="tk-oc-page-num">${p.number ? escapeHtml(p.number) : "—"}</span>
        <span class="tk-oc-page-marks">${p.paraf === "yes" ? "P" : p.paraf === "unclear" ? "P?" : ""}${p.signature === "yes" ? " ✍" : ""}${p.stamp === "yes" ? " ◉" : ""}</span>
      </button>`;
    }).join("");
    const problems = r.pages.filter((p) => pageState(p, rules) !== "ok").length;

    return `<section class="tk-card">
      <div class="tk-card-head"><div><div class="tk-card-title">Numeracija i parafi</div><div class="tk-card-sub">${r.pages_total} ${plural(r.pages_total, "stranica", "stranice", "stranica")} · ${problems ? `${problems} za provjeru` : "sve stranice u redu"}</div></div></div>
      <div class="tk-card-body tk-stack" style="gap:14px">
        <div class="tk-oc-rules">
          <div><span class="tk-muted">TD traži numeraciju</span>${yesNo(rules.numbering_required)}</div>
          <div><span class="tk-muted">TD traži parafe</span>${yesNo(rules.paraf_required)}</div>
          ${rules.binding ? `<div><span class="tk-muted">Uvezivanje</span><b>${escapeHtml(rules.binding)}</b></div>` : ""}
          ${rules.copies ? `<div><span class="tk-muted">Primjerci</span><b>${escapeHtml(rules.copies)}</b></div>` : ""}
          <div><span class="tk-muted">Brojevi</span><b>${n.first != null ? `${n.first} – ${n.last}` : "nisu pronađeni"}</b></div>
          ${r.declared_total_pages ? `<div><span class="tk-muted">Ponuda navodi</span><b>${escapeHtml(r.declared_total_pages)} str.</b></div>` : ""}
        </div>
        ${rules.source ? `<div class="tk-small tk-muted">Izvor: ${escapeHtml(rules.source)}</div>` : ""}
        <div class="tk-row tk-no-print" style="justify-content:space-between;align-items:center">
          <div class="tk-oc-legend"><span><i class="is-ok"></i>u redu</span><span><i class="is-warn"></i>nejasno</span><span><i class="is-bad"></i>nedostaje broj ili paraf</span></div>
          <select data-oc="page-filter" aria-label="Prikaz stranica" style="width:auto;height:32px;font-size:13px">
            <option value="all"${filter === "all" ? " selected" : ""}>Sve stranice</option>
            <option value="problems"${filter === "problems" ? " selected" : ""}>Samo za provjeru</option>
          </select>
        </div>
        ${shown.length ? `<div class="tk-oc-pages-grid">${tiles}</div>` : '<div class="tk-small tk-muted">Nema stranica za provjeru.</div>'}
        <div class="tk-small tk-muted">Pločica: redni broj u PDF-u gore, upisani broj ispod; P = paraf, ✍ = potpis, ◉ = pečat. Kliknite pločicu za detalje.</div>
        <div class="tk-oc-page-detail" id="ocPageDetail" hidden></div>
      </div>
    </section>`;
  }

  function historyCard() {
    if (state.checks.length < 2) return "";
    return `<section class="tk-card tk-no-print">
      <div class="tk-card-head"><div class="tk-card-title">Ranije provjere</div></div>
      <div class="tk-list">${state.checks.map((c) => {
        const v = c.status === "completed" ? (VERDICT[c.verdict] || VERDICT.issues) : null;
        const badge = v
          ? `<span class="tk-badge ${c.verdict === "ready" ? "tk-badge-success" : c.verdict === "critical" ? "tk-badge-danger" : "tk-badge-warning"}">${c.verdict === "ready" ? "Spremno" : c.verdict === "critical" ? `${c.counts?.critical || 0} kritičnih` : "Za provjeru"}</span>`
          : `<span class="tk-badge ${c.status === "failed" ? "tk-badge-danger" : "tk-badge-info"}">${c.status === "failed" ? "Greška" : "U toku"}</span>`;
        return `<button type="button" class="tk-list-item tk-oc-hist${c.id === state.selectedId ? " is-current" : ""}" data-oc="select" data-id="${c.id}">
          <span class="tk-list-main"><span class="tk-list-title">${escapeHtml(formatDate(c.created_at, true))}</span><span class="tk-list-sub">${escapeHtml([c.user, c.pages_total ? `${c.pages_total} str.` : "", c.note].filter(Boolean).join(" · "))}</span></span>
          ${badge}
        </button>`;
      }).join("")}</div>
      <div class="tk-card-body" style="padding-top:0"><button type="button" class="tk-btn tk-btn-ghost tk-btn-sm tk-btn-danger" data-oc="delete" data-id="${state.selectedId}">${ICONS.trash}<span>Obriši prikazanu provjeru</span></button></div>
    </section>`;
  }

  /* ---------------------------------------------------------------- render i učitavanje */

  function render() {
    const panel = state.panel;
    if (!panel) return;
    const current = state.current;
    if (!state.checks.length || state.showUpload) {
      panel.innerHTML = uploadCard(state.checks.length > 0);
      bindUpload();
      return;
    }
    if (!current) {
      panel.innerHTML = '<div class="tk-card tk-card-body"><div class="tk-skeleton" style="height:180px"></div></div>';
      return;
    }
    if (current.status === "queued" || current.status === "processing") {
      panel.innerHTML = processingCard(current);
    } else if (current.status === "failed") {
      panel.innerHTML = failedCard(current) + (state.checks.length > 1 ? `<div style="margin-top:20px;max-width:520px">${historyCard()}</div>` : "");
    } else {
      panel.innerHTML = report(current);
    }
  }

  async function load() {
    clearTimeout(state.pollTimer);
    try {
      const data = await api(`/api/analyses/${state.analysisId}/offer-checks`);
      state.checks = data.checks || [];
      if (!state.checks.length) {
        state.current = null;
        render();
        updateTabCount();
        return;
      }
      if (!state.checks.some((c) => c.id === state.selectedId)) state.selectedId = state.checks[0].id;
      const detail = await api(`/api/analyses/${state.analysisId}/offer-checks/${state.selectedId}`);
      state.current = detail.check;
      render();
      updateTabCount();
      if (["queued", "processing"].includes(state.current.status)) {
        state.pollTimer = setTimeout(load, 4000);
      }
    } catch (error) {
      if (state.panel) state.panel.innerHTML = `<div class="tk-alert tk-alert-danger">${ICONS.alert}<div>${escapeHtml(error.message)}</div></div>`;
      if (error.status !== 401 && error.status !== 404) state.pollTimer = setTimeout(load, 10000);
    }
  }

  function updateTabCount() {
    const latest = state.checks[0];
    document.dispatchEvent(new CustomEvent("tk:offercheck", {
      detail: latest ? {
        id: latest.id,
        status: latest.status,
        verdict: latest.verdict,
        critical: latest.counts?.critical || 0,
        major: latest.counts?.major || 0,
        completed_at: latest.completed_at,
      } : null,
    }));
    const tab = document.getElementById("tab-provjera");
    if (!tab) return;
    tab.querySelector(".tk-oc-tabdot")?.remove();
    const c = state.checks[0];
    if (!c) return;
    const tone = c.status !== "completed" ? (c.status === "failed" ? "is-critical" : "is-busy") : c.verdict === "ready" ? "is-ready" : c.verdict === "critical" ? "is-critical" : "is-issues";
    tab.insertAdjacentHTML("beforeend", `<span class="tk-oc-tabdot ${tone}" aria-hidden="true"></span>`);
  }

  function bindPanel(panel) {
    panel.addEventListener("click", async (event) => {
      const tile = event.target.closest("[data-oc-page]");
      if (tile && state.current?.result) {
        const [file, page] = tile.dataset.ocPage.split("-").map(Number);
        const p = state.current.result.pages.find((x) => x.file === file && x.page === page);
        const box = document.getElementById("ocPageDetail");
        if (!p || !box) return;
        const yn = (v) => ({ yes: "✓ da", no: "✕ ne", unclear: "? nejasno" }[v] || v);
        box.hidden = false;
        box.innerHTML = `<strong>${state.current.result.pages.some((x) => x.file !== 1) ? `Dokument ${p.file}, ` : ""}PDF str. ${p.page}</strong> · upisani broj: <b>${escapeHtml(p.number || "nema")}</b>${p.blank ? " · prazna stranica" : ""}<br>
          Paraf: ${yn(p.paraf)} · Potpis: ${yn(p.signature)} · Pečat: ${yn(p.stamp)}${p.document ? `<br>Dokument: ${escapeHtml(p.document)}` : ""}${p.note ? `<br><span class="tk-oc-note">${escapeHtml(p.note)}</span>` : ""}`;
        panel.querySelectorAll(".tk-oc-page.is-selected").forEach((t) => t.classList.remove("is-selected"));
        tile.classList.add("is-selected");
        return;
      }
      const btn = event.target.closest("[data-oc]");
      if (!btn) return;
      const id = Number(btn.dataset.id);
      try {
        if (btn.dataset.oc === "new") {
          state.showUpload = true;
          render();
          document.getElementById("ocDrop")?.scrollIntoView({ behavior: "smooth", block: "center" });
        } else if (btn.dataset.oc === "cancel-upload") {
          state.showUpload = false;
          render();
        } else if (btn.dataset.oc === "select") {
          state.selectedId = id;
          await load();
        } else if (btn.dataset.oc === "print") {
          document.body.classList.add("tk-print-offer");
          window.print();
        } else if (btn.dataset.oc === "retry") {
          btn.disabled = true;
          await api(`/api/analyses/${state.analysisId}/offer-checks/${id}/retry`, { method: "POST" });
          await load();
        } else if (btn.dataset.oc === "delete") {
          if (!(await confirmDialog({ title: "Obrisati provjeru?", message: "Briše se izvještaj i skenirani PDF-ovi ove provjere. Ovo se ne može poništiti.", confirmLabel: "Obriši", danger: true }))) return;
          await api(`/api/analyses/${state.analysisId}/offer-checks/${id}`, { method: "DELETE" });
          state.selectedId = null;
          showToast("Provjera je obrisana.", "success");
          await load();
        }
      } catch (error) {
        btn.disabled = false;
        showToast(error.message, "error");
      }
    });

    panel.addEventListener("change", (event) => {
      const filter = event.target.closest('[data-oc="page-filter"]');
      if (filter) {
        state.pageFilter = filter.value;
        render();
        return;
      }
      const box = event.target.closest("[data-oc-done]");
      if (!box || !state.current) return;
      const done = loadDone(state.current.id);
      const index = Number(box.dataset.ocDone);
      if (box.checked) done.add(index);
      else done.delete(index);
      saveDone(state.current.id, done);
      box.closest(".tk-oc-issue").classList.toggle("is-done", box.checked);
      const sub = box.closest(".tk-card").querySelector(".tk-card-sub");
      const total = state.current.result.issues.length;
      if (sub) sub.textContent = `${total - done.size} od ${total} otvoreno · označite stavku kad je riješena`;
    });
  }

  window.addEventListener("afterprint", () => document.body.classList.remove("tk-print-offer"));

  setInterval(() => {
    document.querySelectorAll("[data-oc-elapsed]").forEach((el) => {
      const s = Math.max(0, Math.round((Date.now() - new Date(el.dataset.ocElapsed).getTime()) / 1000));
      el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    });
  }, 1000);

  window.TkOfferCheck = {
    /** Poziva stranica analize kad iscrta kartice završene analize. */
    mount(panel, analysisId) {
      state.panel = panel;
      state.analysisId = analysisId;
      bindPanel(panel);
      load();
    },
  };
})();
