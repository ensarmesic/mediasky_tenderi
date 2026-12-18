/* Kalkulator: kalkulacije kolega, samo za gledanje i kopiranje. (dio public/app.js, učitava se prije njega) */

const sharedTendersListEl = document.getElementById("sharedTendersList");

function sharedMoney(value) {
  return `${Number(value || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KM`;
}
function sharedTenderUrl(userId, tenderId) {
  return `/api/shared-tenders/${encodeURIComponent(userId)}/${encodeURIComponent(tenderId)}`;
}
async function loadSharedTenders() {
  if (!sharedTendersListEl) return;
  let items;
  try {
    items = (await window.Tk.api("/api/shared-tenders")).items;
  } catch (error) {
    sharedTendersListEl.textContent = error.message;
    return;
  }
  sharedTendersListEl.innerHTML = items.length ? items.map((t) => `
    <div class="tender-row">
      <div class="tender-meta">
        <strong>${escapeHtml(t.name)}</strong>
        <small>${escapeHtml(t.owner)} · ${t.rows} stavki · ${t.net > 0 ? `${sharedMoney(t.net)} bez PDV-a` : "bez cijena"}${t.updated_at ? ` · ${escapeHtml(window.Tk.formatDate(t.updated_at))}` : ""}</small>
      </div>
      <div class="tender-actions">
        <button type="button" data-shared="view" data-user="${t.user_id}" data-id="${escapeAttr(t.id)}">Pogledaj</button>
        <button type="button" data-shared="copy" data-user="${t.user_id}" data-id="${escapeAttr(t.id)}">Kopiraj</button>
      </div>
    </div>`).join("") : '<p class="shared-tenders-empty">Kolege još nemaju kalkulacija sa stavkama.</p>';
}
function copySharedTender(shared) {
  applyCurrentStateToActiveTender();
  const id = `t-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const state = { ...emptyTenderState(), ...JSON.parse(JSON.stringify(shared.state)) };
  const copy = { id, label: shared.name, updatedAt: new Date().toISOString(), state };
  // Veza s analizom ostaje, pa kopija puni obrasce istog tendera i lota.
  if (shared.analysis_id) copy.analysisId = shared.analysis_id;
  if (shared.lot) copy.lot = shared.lot;
  allTenders.unshift(copy);
  activeTenderId = id;
  applyStateToUI(state);
  renderCategoryList();
  renderTable();
  renderTendersList();
  saveStorageBundle();
  window.showToast?.("Kopija je među vašim tenderima. Izmjene ne utiču na original.", "success", 4000);
}
function viewSharedTender(shared) {
  const dialog = document.createElement("dialog");
  dialog.className = "tk-dialog";
  dialog.style.width = "min(980px, calc(100vw - 32px))";
  const sections = shared.lots.flatMap((lot) => lot.sections.map((s) => ({ ...s, title: lot.lot ? `${lot.label} – ${s.title}` : s.title })));
  const number = (v) => (v === null ? "" : Number(v).toLocaleString("de-DE", { maximumFractionDigits: 3 }));
  const amount = (v) => (v === null ? "" : sharedMoney(v).replace(" KM", ""));
  const vat = Math.round(shared.net * shared.vat_rate) / 100;
  dialog.innerHTML = `<div class="tk-dialog-body">
      <h3 style="font-size:18px;margin:0">${escapeHtml(shared.name)}</h3>
      <p class="tk-small tk-muted" style="margin:0">Kalkulacija: ${escapeHtml(shared.owner)}. Samo za gledanje. Da je mijenjate, kopirajte je kod sebe.</p>
      <div class="shared-tender-scroll"><table class="tk-history-table shared-tender-table">
        <colgroup><col style="width:64px" /><col /><col style="width:64px" /><col style="width:90px" /><col style="width:110px" /><col style="width:125px" /></colgroup>
        <thead><tr><th>R.br.</th><th>Opis</th><th>JM</th><th class="tk-num">Količina</th><th class="tk-num">Cijena</th><th class="tk-num">Iznos</th></tr></thead>
        <tbody>${sections.map((s) => `<tr><td colspan="5"><strong>${escapeHtml(s.title)}</strong></td><td class="tk-num"><strong>${amount(s.net)}</strong></td></tr>${s.rows.map((r) => `<tr><td>${escapeHtml(r.code)}</td><td style="white-space:pre-line">${escapeHtml(r.description)}</td><td>${escapeHtml(r.unit)}</td><td class="tk-num tk-nowrap">${number(r.qty)}</td><td class="tk-num tk-nowrap">${amount(r.unit_price)}</td><td class="tk-num tk-nowrap">${amount(r.amount)}</td></tr>`).join("")}`).join("")}</tbody>
      </table></div>
      <p style="text-align:right;margin:0">Bez PDV-a: <strong>${sharedMoney(shared.net)}</strong> · PDV ${number(shared.vat_rate)}%: ${sharedMoney(vat)} · Ukupno: <strong>${sharedMoney(shared.net + vat)}</strong></p>
    </div>
    <div class="tk-dialog-actions"><button type="button" class="tk-btn" data-close>Zatvori</button><button type="button" class="tk-btn tk-btn-primary" data-copy>Kopiraj kod mene</button></div>`;
  document.body.appendChild(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  dialog.querySelector("[data-copy]").addEventListener("click", () => { dialog.close(); copySharedTender(shared); });
  dialog.showModal();
}
if (sharedTendersListEl) {
  sharedTendersListEl.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-shared]");
    if (!button) return;
    button.disabled = true;
    try {
      const shared = await window.Tk.api(sharedTenderUrl(button.dataset.user, button.dataset.id));
      (button.dataset.shared === "view" ? viewSharedTender : copySharedTender)(shared);
    } catch (error) {
      window.showToast?.(error.message, "error", 4000);
    } finally {
      button.disabled = false;
    }
  });
  loadSharedTenders();
}
