(function () {
  "use strict";
  const { api, ICONS, escapeHtml, formatDate, formatBytes, relativeDays, showToast, confirmDialog } = window.Tk;

  const GROUPS = [
    ["Osnovni podaci", ["name", "short_name", "address", "postal_code", "city", "id_number", "vat_number", "in_vat_system", "registration", "activity"]],
    ["Kontakt", ["phone", "fax", "email", "website", "contact_name", "contact_phone", "contact_email"]],
    ["Ovlašteno lice (potpisuje izjave)", ["director_name", "director_title", "director_id_card", "director_id_issued_by"]],
    ["Banka i ostalo", ["bank_name", "bank_account", "employees_count", "default_payment_days"]],
  ];
  const WIDE = new Set(["name", "registration", "activity"]);
  const STATUS = {
    valid: ["Važeći", "tk-badge-success"],
    expiring: ["Uskoro ističe", "tk-badge-warning"],
    expired: ["Istekao", "tk-badge-danger"],
    unknown: ["Bez roka", ""],
  };

  // Podaci su zajednički za cijelu firmu: mijenja ih administrator, ostali ih samo gledaju.
  const state = { canEdit: false, profile: {}, fields: {}, documents: [], types: [], references: [], contractTypes: {} };
  const panels = {
    profil: document.getElementById("panel-profil"),
    dokumenti: document.getElementById("panel-dokumenti"),
    reference: document.getElementById("panel-reference"),
  };

  /* ---------- Tabovi ---------- */

  function selectTab(key) {
    if (!panels[key]) key = "profil";
    document.querySelectorAll(".tk-tab").forEach((t) => {
      t.classList.toggle("is-active", t.dataset.tab === key);
      t.setAttribute("aria-selected", String(t.dataset.tab === key));
    });
    Object.entries(panels).forEach(([k, p]) => { p.hidden = k !== key; });
    history.replaceState(null, "", `#${key}`);
  }
  document.querySelector(".tk-tabs").addEventListener("click", (e) => {
    const tab = e.target.closest("[data-tab]");
    if (tab) selectTab(tab.dataset.tab);
  });

  /* ---------- Podaci firme ---------- */

  function renderProfile(missing) {
    const input = (key) => {
      const value = state.profile[key];
      const label = escapeHtml(state.fields[key] || key);
      if (key === "in_vat_system") {
        return `<div class="tk-field"><span class="tk-label">PDV</span><label class="tk-check" style="height:40px"><input type="checkbox" name="${key}"${value ? " checked" : ""} /> <span>${label}</span></label></div>`;
      }
      const type = key.includes("email") ? "email" : ["employees_count", "default_payment_days"].includes(key) ? "number" : "text";
      return `<div class="tk-field${WIDE.has(key) ? " tk-span-2" : ""}"><label class="tk-label" for="f-${key}">${label}</label><input id="f-${key}" name="${key}" type="${type}" value="${escapeHtml(value ?? "")}"${type === "number" ? ' min="0"' : ""} /></div>`;
    };
    const keys = Object.keys(state.fields).filter((k) => k !== "in_vat_system");
    const filled = keys.filter((k) => String(state.profile[k] ?? "").trim() !== "").length;
    const percent = keys.length ? Math.round((filled / keys.length) * 100) : 0;
    panels.profil.innerHTML = `
      ${state.canEdit ? "" : `<div class="tk-alert" style="margin-bottom:16px">${ICONS.info}<div><strong>Podatke firme uređuje administrator</strong>Isti podaci važe za sve korisnike i koriste se u svim obrascima. Ako nešto nije tačno, javite administratoru.</div></div>`}
      ${missing.length ? `<div class="tk-alert tk-alert-warning" style="margin-bottom:16px">${ICONS.alert}<div><strong>Za obrasce nedostaje još:</strong>${missing.map((k) => escapeHtml(state.fields[k] || k)).join(", ")}</div></div>` : ""}
      <form class="tk-card" id="profileForm">
        <fieldset class="tk-card-body tk-form-grid tk-plain-fieldset"${state.canEdit ? "" : " disabled"}>
          ${GROUPS.map(([title, keys]) => `<div class="tk-fieldset-title">${escapeHtml(title)}</div>${keys.map(input).join("")}`).join("")}
        </fieldset>
        ${state.canEdit ? `<div class="tk-dialog-actions tk-sticky-actions">
          <div class="tk-fill-status" title="Popunjena polja podataka firme">
            <div class="tk-progress" style="width:120px"><span style="width:${percent}%"></span></div>
            <span class="tk-small"><strong>${filled}/${keys.length}</strong> polja popunjeno</span>
          </div>
          <span class="tk-small tk-muted tk-fill-note">Podaci se koriste u svim obrascima (izjave, obrazac za ponudu, obrazac za cijenu).</span>
          <button type="submit" class="tk-btn tk-btn-primary">Sačuvaj podatke</button>
        </div>` : ""}
      </form>`;
  }

  panels.profil.addEventListener("submit", async (e) => {
    if (e.target.id !== "profileForm") return;
    e.preventDefault();
    const form = e.target;
    const data = {};
    Object.keys(state.fields).forEach((key) => {
      const el = form.elements[key];
      if (!el) return;
      data[key] = key === "in_vat_system" ? el.checked : el.value.trim();
    });
    ["employees_count", "default_payment_days"].forEach((k) => { if (data[k] === "") data[k] = null; });
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      const res = await api("/api/company/profile", { method: "PUT", json: data });
      state.profile = res.profile;
      renderProfile(res.missing);
      showToast("Podaci firme su sačuvani.", "success");
    } catch (error) {
      showToast(error.message, "error", 4000);
      button.disabled = false;
    }
  });

  /* ---------- Dokumenti ---------- */

  function renderDocuments() {
    document.getElementById("docCount").textContent = state.documents.length;
    const attention = state.documents.filter((d) => d.status === "expired" || d.status === "expiring").length;
    const rows = state.documents.map((d) => {
      const [label, cls] = STATUS[d.status] || STATUS.unknown;
      const until = d.usable_until
        ? `<div class="tk-strong">${escapeHtml(formatDate(d.usable_until))}</div><div class="tk-small tk-muted">${escapeHtml(relativeDays(d.usable_until))}${d.three_month_rule ? " · 3 mj. od izdavanja" : ""}</div>`
        : '<span class="tk-muted">—</span>';
      return `<tr>
        <td><div class="tk-strong">${escapeHtml(d.title)}</div><div class="tk-small tk-muted">${escapeHtml(d.type_label)}</div>${d.notes ? `<div class="tk-small" style="margin-top:2px">${escapeHtml(d.notes)}</div>` : ""}</td>
        <td class="tk-nowrap">${d.issued_at ? escapeHtml(formatDate(d.issued_at)) : '<span class="tk-muted">—</span>'}</td>
        <td class="tk-nowrap">${until}</td>
        <td><span class="tk-badge ${cls}">${label}</span></td>
        <td class="tk-nowrap">${d.has_file ? `<a class="tk-btn tk-btn-sm" href="/api/company/documents/${d.id}/file">${ICONS.download}<span>${escapeHtml(formatBytes(d.size))}</span></a>` : '<span class="tk-small tk-muted">bez fajla</span>'}</td>
        <td class="tk-num tk-nowrap">${state.canEdit ? `<button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" data-edit-doc="${d.id}">Uredi</button><button type="button" class="tk-icon-btn" data-delete-doc="${d.id}" aria-label="Obriši">${ICONS.trash}</button>` : ""}</td>
      </tr>`;
    }).join("");
    panels.dokumenti.innerHTML = `
      ${attention ? `<div class="tk-alert tk-alert-warning" style="margin-bottom:16px">${ICONS.clock}<div><strong>${attention} ${window.Tk.plural(attention, "dokument treba", "dokumenta trebaju", "dokumenata treba")} obnoviti</strong>Uvjerenja iz čl. 45 ZJN koja dostavlja izabrani ponuđač ne smiju biti starija od tri mjeseca od dana dostavljanja ponude (čl. 72 st. (3) ZJN).</div></div>` : ""}
      <section class="tk-card">
        <div class="tk-card-head"><div><div class="tk-card-title">Arhiva dokumenata</div><div class="tk-card-sub">Uvjerenja, certifikati, izvod iz registra, potvrde o referencama</div></div>
          ${state.canEdit ? `<button type="button" class="tk-btn tk-btn-primary" data-new-doc>${ICONS.upload}<span>Dodaj dokument</span></button>` : '<span class="tk-small tk-muted">Uređuje administrator</span>'}</div>
        ${state.documents.length ? `<div class="tk-table-wrap"><table class="tk-table"><thead><tr><th>Dokument</th><th>Izdat</th><th>Može se koristiti do</th><th>Status</th><th>Fajl</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
          : `<div class="tk-empty"><span class="tk-empty-icon">${ICONS.file}</span><strong>Arhiva je prazna</strong><span>${state.canEdit ? "Dodajte uvjerenja i certifikate" : "Administrator dodaje uvjerenja i certifikate"}: aplikacija će pratiti rokove i upariti ih s uslovima iz tendera.</span></div>`}
      </section>`;
  }

  function documentDialog(doc) {
    const dialog = document.createElement("dialog");
    dialog.className = "tk-dialog tk-dialog-wide";
    dialog.innerHTML = `<form method="dialog" id="docForm">
      <div class="tk-dialog-body">
        <h3 style="font-size:18px">${doc ? "Uredi dokument" : "Novi dokument"}</h3>
        <div class="tk-form-grid">
          <div class="tk-field tk-span-2"><label class="tk-label" for="d-type">Vrsta dokumenta</label><select id="d-type" name="type">${state.types.map((t) => `<option value="${t.key}"${doc?.type === t.key ? " selected" : ""}>${escapeHtml(t.label)}</option>`).join("")}</select></div>
          <div class="tk-field tk-span-2"><label class="tk-label" for="d-title">Naziv</label><input id="d-title" name="title" type="text" required maxlength="255" value="${escapeHtml(doc?.title || "")}" placeholder="Npr. Uvjerenje Porezne uprave FBiH" /></div>
          <div class="tk-field"><label class="tk-label" for="d-issued">Datum izdavanja</label><input id="d-issued" name="issued_at" type="date" value="${escapeHtml(doc?.issued_at || "")}" /></div>
          <div class="tk-field"><label class="tk-label" for="d-valid">Važi do (ako je naveden)</label><input id="d-valid" name="valid_until" type="date" value="${escapeHtml(doc?.valid_until || "")}" /></div>
          <div class="tk-field tk-span-2"><label class="tk-label" for="d-file">Fajl (PDF, slika, Word ili Excel, do 20 MB)</label><input id="d-file" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" />${doc?.original_name ? `<span class="tk-hint">Trenutno: ${escapeHtml(doc.original_name)} (novi fajl ga zamjenjuje)</span>` : ""}</div>
          <div class="tk-field tk-span-2"><label class="tk-label" for="d-notes">Napomena</label><textarea id="d-notes" name="notes" rows="2" maxlength="2000">${escapeHtml(doc?.notes || "")}</textarea></div>
        </div>
        <p class="tk-hint" id="ruleHint"></p>
      </div>
      <div class="tk-dialog-actions"><button type="button" class="tk-btn" data-cancel>Odustani</button><button type="submit" class="tk-btn tk-btn-primary">Sačuvaj</button></div>
    </form>`;
    document.body.appendChild(dialog);
    const form = dialog.querySelector("form");
    const hint = dialog.querySelector("#ruleHint");
    const updateHint = () => {
      const type = state.types.find((t) => t.key === form.elements.type.value);
      hint.textContent = type?.three_month_rule ? "Za ovo uvjerenje rok upotrebe računa se kao tri mjeseca od datuma izdavanja (čl. 72 st. (3) ZJN)." : "";
    };
    form.elements.type.addEventListener("change", () => {
      updateHint();
      if (!form.elements.title.value.trim()) form.elements.title.value = form.elements.type.selectedOptions[0].textContent;
    });
    updateHint();
    dialog.querySelector("[data-cancel]").addEventListener("click", () => { dialog.close(); dialog.remove(); });
    dialog.addEventListener("close", () => dialog.remove());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      if (!form.elements.file.files.length) fd.delete("file");
      const btn = form.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        await api(doc ? `/api/company/documents/${doc.id}` : "/api/company/documents", { method: "POST", body: fd });
        dialog.close();
        showToast("Dokument je sačuvan.", "success");
        await loadDocuments();
      } catch (error) {
        showToast(error.message, "error", 4000);
        btn.disabled = false;
      }
    });
    dialog.showModal();
    form.elements.title.focus();
  }

  panels.dokumenti.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new-doc]")) documentDialog(null);
    const edit = e.target.closest("[data-edit-doc]");
    if (edit) documentDialog(state.documents.find((d) => d.id === Number(edit.dataset.editDoc)));
    const del = e.target.closest("[data-delete-doc]");
    if (del) {
      const doc = state.documents.find((d) => d.id === Number(del.dataset.deleteDoc));
      if (!(await confirmDialog({ title: "Obrisati dokument?", message: `„${doc.title}” i njegov fajl bit će trajno obrisani.`, confirmLabel: "Obriši", danger: true }))) return;
      try {
        await api(`/api/company/documents/${doc.id}`, { method: "DELETE" });
        await loadDocuments();
      } catch (error) {
        showToast(error.message, "error");
      }
    }
  });

  /* ---------- Reference ---------- */

  const money = (v) => window.Tk.formatMoney(v || 0);

  function renderReferences() {
    document.getElementById("refCount").textContent = state.references.length;
    const now = new Date();
    const since = (years) => new Date(now.getFullYear() - years, now.getMonth(), now.getDate());
    const total = (type, years) => state.references
      .filter((r) => r.contract_type === type && r.completed_at && new Date(r.completed_at) >= since(years))
      .reduce((sum, r) => sum + Number(r.value || 0), 0);
    const rows = state.references.map((r) => `<tr>
      <td><div class="tk-strong">${escapeHtml(r.subject)}</div><div class="tk-small tk-muted">${escapeHtml([r.client, r.location].filter(Boolean).join(" · "))}</div></td>
      <td>${escapeHtml(r.contract_type_label)}</td>
      <td class="tk-num tk-strong">${money(r.value)}<div class="tk-small tk-muted">${r.value_includes_vat ? "sa PDV-om" : "bez PDV-a"}</div></td>
      <td class="tk-nowrap">${r.completed_at ? escapeHtml(formatDate(r.completed_at)) : '<span class="tk-muted">u toku</span>'}</td>
      <td>${r.has_confirmation ? `<span class="tk-badge tk-badge-success no-dot">${escapeHtml(r.document_title || "Potvrda")}</span>` : '<span class="tk-badge tk-badge-warning no-dot">Nema potvrde</span>'}</td>
      <td class="tk-num tk-nowrap">${state.canEdit ? `<button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" data-edit-ref="${r.id}">Uredi</button><button type="button" class="tk-icon-btn" data-delete-ref="${r.id}" aria-label="Obriši">${ICONS.trash}</button>` : ""}</td>
    </tr>`).join("");
    panels.reference.innerHTML = `
      <div class="tk-grid tk-grid-3" style="margin-bottom:16px">
        <div class="tk-card tk-stat"><span class="tk-stat-icon">${ICONS.building}</span><div><div class="tk-stat-label">Radovi, zadnjih 5 godina</div><div class="tk-stat-value" style="font-size:19px">${money(total("works", 5))}</div></div></div>
        <div class="tk-card tk-stat"><span class="tk-stat-icon is-green">${ICONS.file}</span><div><div class="tk-stat-label">Robe, zadnje 3 godine</div><div class="tk-stat-value" style="font-size:19px">${money(total("goods", 3))}</div></div></div>
        <div class="tk-card tk-stat"><span class="tk-stat-icon is-amber">${ICONS.user}</span><div><div class="tk-stat-label">Usluge, zadnje 3 godine</div><div class="tk-stat-value" style="font-size:19px">${money(total("services", 3))}</div></div></div>
      </div>
      <section class="tk-card">
        <div class="tk-card-head"><div><div class="tk-card-title">Izvršeni ugovori</div><div class="tk-card-sub">Reference se mogu tražiti za radove do 5, a za robe i usluge do 3 godine unazad (čl. 49 do 51 ZJN)</div></div>
          ${state.canEdit ? `<button type="button" class="tk-btn tk-btn-primary" data-new-ref>${ICONS.note}<span>Dodaj referencu</span></button>` : '<span class="tk-small tk-muted">Uređuje administrator</span>'}</div>
        ${state.references.length ? `<div class="tk-table-wrap"><table class="tk-table"><thead><tr><th>Predmet i naručilac</th><th>Vrsta</th><th class="tk-num">Vrijednost</th><th>Završeno</th><th>Potvrda</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
          : `<div class="tk-empty"><span class="tk-empty-icon">${ICONS.list}</span><strong>Još nema referenci</strong><span>${state.canEdit ? "Unesite izvršene ugovore" : "Administrator unosi izvršene ugovore"}: Claude ih koristi u procjeni da li ispunjavate uslove tendera.</span></div>`}
      </section>`;
  }

  function referenceDialog(ref) {
    const dialog = document.createElement("dialog");
    dialog.className = "tk-dialog tk-dialog-wide";
    const docOptions = state.documents.filter((d) => d.type === "reference" || d.id === ref?.document_id);
    dialog.innerHTML = `<form method="dialog">
      <div class="tk-dialog-body">
        <h3 style="font-size:18px">${ref ? "Uredi referencu" : "Nova referenca"}</h3>
        <div class="tk-form-grid">
          <div class="tk-field tk-span-2"><label class="tk-label" for="r-subject">Predmet ugovora</label><input id="r-subject" name="subject" type="text" required maxlength="500" value="${escapeHtml(ref?.subject || "")}" /></div>
          <div class="tk-field"><label class="tk-label" for="r-client">Naručilac (ugovorni organ)</label><input id="r-client" name="client" type="text" required maxlength="255" value="${escapeHtml(ref?.client || "")}" /></div>
          <div class="tk-field"><label class="tk-label" for="r-type">Vrsta ugovora</label><select id="r-type" name="contract_type">${Object.entries(state.contractTypes).map(([k, v]) => `<option value="${k}"${(ref?.contract_type || "works") === k ? " selected" : ""}>${escapeHtml(v)}</option>`).join("")}</select></div>
          <div class="tk-field"><label class="tk-label" for="r-value">Vrijednost (KM)</label><input id="r-value" name="value" type="number" min="0" step="0.01" required value="${escapeHtml(ref?.value ?? "")}" /></div>
          <div class="tk-field"><span class="tk-label">PDV</span><label class="tk-check" style="height:40px"><input type="checkbox" name="value_includes_vat"${ref?.value_includes_vat ? " checked" : ""} /> <span>Vrijednost uključuje PDV</span></label></div>
          <div class="tk-field"><label class="tk-label" for="r-start">Početak</label><input id="r-start" name="started_at" type="date" value="${escapeHtml(ref?.started_at || "")}" /></div>
          <div class="tk-field"><label class="tk-label" for="r-end">Završetak</label><input id="r-end" name="completed_at" type="date" value="${escapeHtml(ref?.completed_at || "")}" /></div>
          <div class="tk-field tk-span-2"><label class="tk-label" for="r-location">Mjesto izvršenja</label><input id="r-location" name="location" type="text" maxlength="255" value="${escapeHtml(ref?.location || "")}" /></div>
          <div class="tk-field tk-span-2"><label class="tk-label" for="r-doc">Potvrda o uredno izvršenom ugovoru (iz arhive)</label><select id="r-doc" name="document_id"><option value="">Nema potvrde u arhivi</option>${docOptions.map((d) => `<option value="${d.id}"${ref?.document_id === d.id ? " selected" : ""}>${escapeHtml(d.title)}</option>`).join("")}</select><span class="tk-hint">Potvrdu prvo dodajte u Dokumente kao vrstu „Potvrda o uredno izvršenom ugovoru”.</span></div>
          <div class="tk-field tk-span-2"><label class="tk-label" for="r-desc">Opis radova</label><textarea id="r-desc" name="description" rows="2" maxlength="5000">${escapeHtml(ref?.description || "")}</textarea></div>
        </div>
      </div>
      <div class="tk-dialog-actions"><button type="button" class="tk-btn" data-cancel>Odustani</button><button type="submit" class="tk-btn tk-btn-primary">Sačuvaj</button></div>
    </form>`;
    document.body.appendChild(dialog);
    const form = dialog.querySelector("form");
    dialog.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = form.elements;
      const data = {
        subject: f.subject.value.trim(), client: f.client.value.trim(), contract_type: f.contract_type.value,
        value: f.value.value === "" ? null : Number(f.value.value), value_includes_vat: f.value_includes_vat.checked,
        started_at: f.started_at.value || null, completed_at: f.completed_at.value || null,
        location: f.location.value.trim() || null, description: f.description.value.trim() || null,
        document_id: f.document_id.value ? Number(f.document_id.value) : null,
      };
      try {
        await api(ref ? `/api/company/references/${ref.id}` : "/api/company/references", { method: ref ? "PUT" : "POST", json: data });
        dialog.close();
        showToast("Referenca je sačuvana.", "success");
        await loadReferences();
      } catch (error) {
        showToast(error.message, "error", 4000);
      }
    });
    dialog.showModal();
    f_focus(form);
  }
  const f_focus = (form) => form.elements.subject.focus();

  panels.reference.addEventListener("click", async (e) => {
    if (e.target.closest("[data-new-ref]")) referenceDialog(null);
    const edit = e.target.closest("[data-edit-ref]");
    if (edit) referenceDialog(state.references.find((r) => r.id === Number(edit.dataset.editRef)));
    const del = e.target.closest("[data-delete-ref]");
    if (del) {
      const ref = state.references.find((r) => r.id === Number(del.dataset.deleteRef));
      if (!(await confirmDialog({ title: "Obrisati referencu?", message: `„${ref.subject}” bit će obrisana.`, confirmLabel: "Obriši", danger: true }))) return;
      try {
        await api(`/api/company/references/${ref.id}`, { method: "DELETE" });
        await loadReferences();
      } catch (error) {
        showToast(error.message, "error");
      }
    }
  });

  /* ---------- Učitavanje ---------- */

  async function loadProfile() {
    const data = await api("/api/company/profile");
    state.profile = data.profile;
    state.fields = data.fields;
    renderProfile(data.missing);
  }
  async function loadDocuments() {
    const data = await api("/api/company/documents");
    state.documents = data.items;
    state.types = data.types;
    renderDocuments();
  }
  async function loadReferences() {
    const data = await api("/api/company/references");
    state.references = data.items;
    state.contractTypes = data.contract_types;
    renderReferences();
  }

  window.Tk.me()
    .then((user) => { state.canEdit = Boolean(user.is_admin); })
    .then(() => Promise.all([loadProfile(), loadDocuments(), loadReferences()]))
    .catch((error) => showToast(error.message, "error", 5000));
  selectTab(window.location.hash.slice(1));
  window.addEventListener("hashchange", () => selectTab(window.location.hash.slice(1)));
})();
