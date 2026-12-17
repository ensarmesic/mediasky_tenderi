/* Kartica "Otvaranje ponuda" na stranici analize: zapisnik o otvaranju, ponuđači, cijene i naše mjesto. */
(function () {
  "use strict";

  const Tk = window.Tk;
  const { api, ICONS, escapeHtml, formatDate, formatMoney, timeAgo, showToast, confirmDialog, plural } = Tk;

  const state = { panel: null, id: null, analysis: null, timer: null, bound: false };

  const pct = (v) => (v === null || v === undefined ? "" : `${v > 0 ? "+" : ""}${String(v.toFixed(1)).replace(".", ",")} %`);

  function render() {
    const a = state.analysis;
    const status = a.opening_status;
    const record = a.opening_record;
    const busy = status === "queued" || status === "processing";
    const docs = a.opening_documents || [];

    const upload = `<section class="tk-card tk-card-body tk-stack tk-no-print" style="gap:12px">
      <div class="tk-card-title">${record ? "Novi zapisnik" : "Zapisnik o otvaranju ponuda"}</div>
      <p class="tk-small" style="margin:0">Nakon otvaranja ponuda ubacite zapisnik (PDF ili Word). Claude izvuče ponuđače i cijene, a aplikacija pokaže na kojem ste mjestu i koliko ste bili iznad ili ispod najniže ponude. Iz svih zapisnika gradi se pregled konkurencije na stranici Pregled.</p>
      <label class="tk-dropzone" style="padding:20px"><input type="file" data-opening-file accept=".pdf,.docx,.xlsx,application/pdf" /><strong>Odaberite zapisnik o otvaranju ponuda</strong><span class="tk-muted tk-small">Jedan dokument · okvirno $0,02–0,05</span></label>
      ${status === "failed" ? `<div class="tk-alert tk-alert-danger">${ICONS.alert}<div>${escapeHtml(a.opening_error || "Zapisnik nije pročitan.")}</div></div>` : ""}
    </section>`;

    if (busy) {
      state.panel.innerHTML = `<section class="tk-card"><div class="tk-processing" style="padding:40px 20px">
        <div class="tk-processing-orb">${ICONS.claude}</div>
        <div><h2 style="font-size:19px">Claude čita zapisnik o otvaranju</h2><p class="tk-muted" style="margin-top:6px">Obično traje do jedne minute.</p></div>
      </div></section>`;
      return;
    }
    if (!record) {
      state.panel.innerHTML = upload;
      return;
    }

    const lots = record.lots || [];
    const summary = lots.map((lot) => {
      const label = lot.lot ? `Lot ${escapeHtml(lot.lot)}: ` : "";
      if (lot.our_rank === null) return `<li>${label}vaša ponuda nije prepoznata u zapisniku (${lot.count} ${plural(lot.count, "ponuđač", "ponuđača", "ponuđača")}).</li>`;
      if (lot.our_rank === 1) return `<li>${label}<b class="tk-good">imali ste najnižu cijenu</b> od ${lot.count} ${plural(lot.count, "ponuđača", "ponuđača", "ponuđača")}.</li>`;
      return `<li>${label}bili ste <b>${lot.our_rank}.</b> od ${lot.count}, <b>${escapeHtml(formatMoney(lot.our_diff))}</b> (${escapeHtml(pct(lot.our_diff_pct))}) iznad najniže ponude.</li>`;
    }).join("");

    const tables = lots.map((lot) => `<section class="tk-card">
      <div class="tk-card-head"><div class="tk-card-title">${lot.lot ? `Lot ${escapeHtml(lot.lot)}` : "Ponude"}</div><span class="tk-small tk-muted">${lot.count} ${plural(lot.count, "ponuđač", "ponuđača", "ponuđača")}</span></div>
      <div class="tk-table-wrap"><table class="tk-table tk-opening-table">
        <thead><tr><th class="tk-num">#</th><th>Ponuđač</th><th class="tk-num">Bez PDV-a</th><th class="tk-num">S popustom</th><th class="tk-num">S PDV-om</th><th class="tk-num">Razlika do najniže</th></tr></thead>
        <tbody>${lot.bidders.map((b) => `<tr class="${b.ours ? "is-ours" : ""}${b.rank === 1 ? " is-first" : ""}">
          <td class="tk-num tk-strong">${b.rank ?? "—"}</td>
          <td><strong>${escapeHtml(b.name)}</strong>${b.ours ? ' <span class="tk-badge tk-badge-brand no-dot">Vi</span>' : ""}${b.id_number ? `<div class="tk-small tk-muted">ID ${escapeHtml(b.id_number)}</div>` : ""}${b.note ? `<div class="tk-small" style="color:var(--tk-warning)">${escapeHtml(b.note)}</div>` : ""}</td>
          <td class="tk-num">${b.price_net !== null ? escapeHtml(formatMoney(b.price_net)) : "—"}</td>
          <td class="tk-num">${b.price_after_discount !== null ? escapeHtml(formatMoney(b.price_after_discount)) : b.discount ? escapeHtml(b.discount) : "—"}</td>
          <td class="tk-num">${b.price_gross !== null ? escapeHtml(formatMoney(b.price_gross)) : "—"}</td>
          <td class="tk-num">${b.rank === 1 ? '<span class="tk-badge tk-badge-success no-dot">najniža</span>' : b.diff_to_lowest !== null ? `${escapeHtml(formatMoney(b.diff_to_lowest))}<div class="tk-small tk-muted">${escapeHtml(pct(b.diff_pct))}</div>` : "—"}</td>
        </tr>`).join("")}</tbody>
      </table></div>
    </section>`).join("");

    state.panel.innerHTML = `<div class="tk-split">
      <div class="tk-stack" style="gap:20px;min-width:0">${tables || '<div class="tk-card tk-card-body tk-muted">U zapisniku nisu pronađene ponude.</div>'}</div>
      <aside class="tk-stack" style="gap:20px">
        <section class="tk-card tk-card-body tk-stack" style="gap:10px">
          <div class="tk-card-title">Rezultat otvaranja</div>
          ${summary ? `<ul class="tk-opening-summary">${summary}</ul>` : ""}
          <div class="tk-small tk-muted">${record.opening_date ? `Otvaranje ${escapeHtml(formatDate(record.opening_date))} · ` : ""}pročitano ${escapeHtml(timeAgo(record.read_at))}</div>
          ${docs.map((d) => `<a class="tk-small" href="/api/analyses/${state.id}/documents/${d.id}">${ICONS.file} ${escapeHtml(d.name)}</a>`).join("")}
          ${record.notes ? `<div class="tk-small tk-muted">${escapeHtml(record.notes)}</div>` : ""}
          <p class="tk-small tk-muted" style="margin:0">Mjesto se računa po cijeni bez PDV-a (s popustom ako postoji). Konačni ishod zavisi i od ocjene ponuda i kriterija za dodjelu.</p>
          <button type="button" class="tk-btn tk-btn-ghost tk-btn-sm tk-btn-danger tk-no-print" data-opening-delete style="align-self:flex-start">${ICONS.trash}<span>Ukloni zapisnik</span></button>
        </section>
        ${upload}
      </aside>
    </div>`;
  }

  async function refresh() {
    clearTimeout(state.timer);
    try {
      const data = await api(`/api/analyses/${state.id}`);
      ["opening_record", "opening_status", "opening_error", "opening_documents"].forEach((k) => { state.analysis[k] = data.analysis[k]; });
      render();
    } catch {
      /* pokušaj ponovo */
    }
    if (["queued", "processing"].includes(state.analysis.opening_status)) {
      state.timer = setTimeout(refresh, 3000);
    } else if (state.analysis.opening_status === "completed" && state.wasBusy) {
      showToast("Zapisnik je pročitan.", "success");
    }
    state.wasBusy = ["queued", "processing"].includes(state.analysis.opening_status);
  }

  function bind() {
    if (state.bound) return;
    state.bound = true;
    state.panel.addEventListener("change", async (event) => {
      const input = event.target.closest("[data-opening-file]");
      if (!input || !input.files.length) return;
      const data = new FormData();
      data.append("files[]", input.files[0]);
      try {
        const response = await fetch(`/api/analyses/${state.id}/opening`, { method: "POST", body: data, credentials: "same-origin", headers: { Accept: "application/json" } });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.message || "Zapisnik nije poslan.");
        state.analysis.opening_status = "queued";
        state.wasBusy = true;
        render();
        refresh();
      } catch (error) {
        showToast(error.message, "error");
        input.value = "";
      }
    });
    state.panel.addEventListener("click", async (event) => {
      if (!event.target.closest("[data-opening-delete]")) return;
      if (!(await confirmDialog({ title: "Ukloniti zapisnik?", message: "Briše se zapisnik i izvučene cijene ovog tendera.", confirmLabel: "Ukloni", danger: true }))) return;
      try {
        await api(`/api/analyses/${state.id}/opening`, { method: "DELETE" });
        Object.assign(state.analysis, { opening_record: null, opening_status: null, opening_error: null, opening_documents: [] });
        render();
      } catch (error) {
        showToast(error.message, "error");
      }
    });
  }

  window.TkOpening = {
    mount(panel, id, analysis) {
      state.panel = panel;
      state.id = id;
      state.analysis = analysis;
      state.bound = false;
      bind();
      render();
      if (["queued", "processing"].includes(analysis.opening_status)) {
        state.wasBusy = true;
        refresh();
      }
    },
  };
})();
