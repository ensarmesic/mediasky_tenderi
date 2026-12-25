(function () {
  "use strict";
  const { api, ICONS, escapeHtml, formatDate, formatBytes, relativeDays, timeAgo, aiNotice, showToast } = window.Tk;

  const MAX_FILES = 20;
  const MAX_FILE_BYTES = 50 * 1024 * 1024;
  const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
  const ALLOWED = ["pdf", "docx", "xlsx", "txt", "csv"];

  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("fileInput");
  const fileList = document.getElementById("fileList");
  const uploadRow = document.getElementById("uploadRow");
  const uploadForm = document.getElementById("uploadForm");
  const uploadError = document.getElementById("uploadError");
  const submitBtn = document.getElementById("submitBtn");
  const titleInput = document.getElementById("analysisTitle");
  const searchInput = document.getElementById("searchInput");
  const statusFilter = document.getElementById("statusFilter");
  const pipelineFilter = document.getElementById("pipelineFilter");
  const PIPELINE = {
    preparing: ["U pripremi", "tk-badge-info"],
    submitted: ["Ponuda predata", "tk-badge-brand"],
    won: ["Dobijeno", "tk-badge-success"],
    lost: ["Nije dobijeno", "tk-badge-danger"],
    skipped: ["Ne učestvujemo", ""],
  };
  const VERDICT = { go: ["Učestvovati", "tk-badge-success"], conditional: ["Uslovno", "tk-badge-warning"], no_go: ["Ne učestvovati", "tk-badge-danger"] };
  const initialPipeline = new URLSearchParams(window.location.search).get("status");
  if (initialPipeline && PIPELINE[initialPipeline]) pipelineFilter.value = initialPipeline;
  const body = document.getElementById("analysesBody");

  document.getElementById("dropIcon").innerHTML = ICONS.upload;
  document.getElementById("searchIcon").outerHTML = ICONS.search;
  submitBtn.innerHTML = `${ICONS.sparkle}<span>Analiziraj dokumentaciju</span>`;

  let files = [];
  let analyses = [];
  let pollTimer = null;
  let uploading = false;

  const extension = (name) => (String(name).split(".").pop() || "").toLowerCase();

  /* ---------- Odabir dokumenata ---------- */

  function showError(message) {
    uploadError.innerHTML = `${ICONS.alert}<div>${escapeHtml(message)}</div>`;
    uploadError.hidden = !message;
  }

  function addFiles(list) {
    showError("");
    const problems = [];
    Array.from(list).forEach((file) => {
      const ext = extension(file.name);
      if (ext === "doc" || ext === "xls") {
        problems.push(`„${file.name}” je u starom Office formatu. Sačuvajte ga kao .docx, .xlsx ili PDF.`);
      } else if (!ALLOWED.includes(ext)) {
        problems.push(`„${file.name}” nije podržan format.`);
      } else if (file.size > MAX_FILE_BYTES) {
        problems.push(`„${file.name}” je veći od 50 MB.`);
      } else if (files.some((f) => f.name === file.name && f.size === file.size)) {
        // isti dokument je već dodan
      } else if (files.length >= MAX_FILES) {
        problems.push(`Najviše ${MAX_FILES} dokumenata po analizi.`);
      } else {
        files.push(file);
      }
    });
    if (problems.length) showError([...new Set(problems)].join(" "));
    renderFiles();
  }

  function renderFiles() {
    fileList.hidden = files.length === 0;
    uploadRow.hidden = files.length === 0;
    const total = files.reduce((sum, f) => sum + f.size, 0);
    fileList.innerHTML = files.map((file, index) => {
      const ext = extension(file.name);
      return `<div class="tk-file">
        <span class="tk-file-icon is-${ext}">${escapeHtml(ext)}</span>
        <span class="tk-file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</span>
        <span class="tk-file-size">${formatBytes(file.size)}</span>
        <button type="button" class="tk-icon-btn" data-remove="${index}" aria-label="Ukloni ${escapeHtml(file.name)}">${ICONS.trash}</button>
      </div>`;
    }).join("") + (files.length ? `<div class="tk-small tk-muted">${files.length} ${window.Tk.plural(files.length, "dokument", "dokumenta", "dokumenata")} · ${formatBytes(total)}</div>` : "");
    const word = files.some((f) => extension(f.name) === "docx") && !files.some((f) => extension(f.name) === "pdf");
    if (word) fileList.insertAdjacentHTML("beforeend", `<div class="tk-alert" data-word-hint>${ICONS.info || ICONS.alert}<div class="tk-small">Word dokument se normalno analizira, ali se prilozi popunjavaju samo na PDF-u. Zato dodajte i PDF istog dokumenta (u Wordu: <b>Datoteka → Sačuvaj kao → PDF</b>). Aplikacija ih prepozna kao jedan dokument i analizira ga samo jednom. PDF možete dodati i kasnije, na kartici Obrasci za ponudu.</div></div>`);
    submitBtn.disabled = uploading || files.length === 0 || total > MAX_TOTAL_BYTES;
    if (total > MAX_TOTAL_BYTES) showError("Ukupna veličina dokumenata je veća od 150 MB.");
  }

  fileInput.addEventListener("change", () => {
    addFiles(fileInput.files);
    fileInput.value = "";
  });

  fileList.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-remove]");
    if (!btn) return;
    files.splice(Number(btn.dataset.remove), 1);
    showError("");
    renderFiles();
  });

  document.getElementById("clearFilesBtn").addEventListener("click", () => {
    files = [];
    titleInput.value = "";
    showError("");
    renderFiles();
  });

  ["dragenter", "dragover"].forEach((type) => dropzone.addEventListener(type, (event) => {
    event.preventDefault();
    dropzone.classList.add("is-dragover");
  }));
  ["dragleave", "dragend", "drop"].forEach((type) => dropzone.addEventListener(type, () => dropzone.classList.remove("is-dragover")));
  dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    if (event.dataTransfer?.files?.length) addFiles(event.dataTransfer.files);
  });

  /* ---------- Slanje ---------- */

  function uploadWithProgress(formData) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/analyses");
      xhr.setRequestHeader("Accept", "application/json");
      xhr.upload.addEventListener("progress", (event) => {
        if (!event.lengthComputable) return;
        const percent = Math.round((event.loaded / event.total) * 100);
        submitBtn.innerHTML = `<span class="tk-spinner"></span><span>${percent < 100 ? `Slanje ${percent}%` : "Priprema analize…"}</span>`;
      });
      xhr.addEventListener("load", () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || "{}");
        } catch {
          data = {};
        }
        if (xhr.status === 401) {
          window.location.href = "/login";
          return;
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else if (xhr.status === 413) reject(new Error("Dokumenti su preveliki za server. Smanjite veličinu ili broj dokumenata."));
        else if (xhr.status === 429) reject(new Error("Previše analiza u kratkom roku. Sačekajte minutu."));
        else reject(new Error(data.message || "Slanje dokumenata nije uspjelo. Pokušajte ponovo."));
      });
      xhr.addEventListener("error", () => reject(new Error("Nema veze sa serverom. Pokušajte ponovo.")));
      xhr.send(formData);
    });
  }

  uploadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!files.length || uploading) return;
    uploading = true;
    showError("");
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="tk-spinner"></span><span>Slanje…</span>';

    const formData = new FormData();
    files.forEach((file) => formData.append("files[]", file, file.name));
    if (titleInput.value.trim()) formData.append("title", titleInput.value.trim());

    try {
      const data = await uploadWithProgress(formData);
      showToast("Dokumenti su poslani. Analiza je pokrenuta.", "success");
      window.location.href = `/analize/${data.id}`;
    } catch (error) {
      showError(error.message);
      uploading = false;
      submitBtn.innerHTML = `${ICONS.sparkle}<span>Analiziraj dokumentaciju</span>`;
      renderFiles();
    }
  });

  /* ---------- Lista analiza ---------- */

  const STATUS = {
    queued: ["U redu čekanja", "tk-badge-info is-pulsing"],
    processing: ["Analiza u toku", "tk-badge-info is-pulsing"],
    completed: ["Završeno", "tk-badge-success"],
    failed: ["Greška", "tk-badge-danger"],
  };

  function matches(a) {
    const q = searchInput.value.trim().toLowerCase();
    const status = statusFilter.value;
    if (status === "active" && !["queued", "processing"].includes(a.status)) return false;
    if (status && status !== "active" && a.status !== status) return false;
    if (pipelineFilter.value && (a.status !== "completed" || a.pipeline_status !== pipelineFilter.value)) return false;
    if (!q) return true;
    return [a.title, a.contracting_authority, a.procurement_number, a.owner].join(" ").toLowerCase().includes(q);
  }

  function renderList() {
    const items = analyses.filter(matches);
    if (!analyses.length) {
      body.innerHTML = `<tr><td colspan="5"><div class="tk-empty"><span class="tk-empty-icon">${ICONS.sparkle}</span><strong>Još nema analiza</strong><span>Ubacite dokumentaciju iznad i Claude će izdvojiti sve uslove za ponudu.</span></div></td></tr>`;
      return;
    }
    if (!items.length) {
      body.innerHTML = '<tr><td colspan="5" class="tk-muted" style="text-align:center;padding:28px">Nijedna analiza ne odgovara pretrazi.</td></tr>';
      return;
    }
    body.innerHTML = items.map((a) => {
      const [label, cls] = STATUS[a.status] || [a.status, ""];
      const sub = [a.contracting_authority, a.procurement_number, a.owner ? `autor: ${a.owner}` : ""].filter(Boolean).join(" · ");
      const percent = a.requirements_total ? Math.round((a.requirements_done / a.requirements_total) * 100) : 0;
      const days = a.submission_deadline ? window.Tk.daysUntil(a.submission_deadline) : null;
      const deadlineTone = days === null ? "" : days < 0 ? " is-past" : days <= 3 ? " is-urgent" : days <= 7 ? " is-soon" : "";
      const deadline = a.submission_deadline
        ? `<div class="tk-deadline${deadlineTone}"><div class="tk-strong">${escapeHtml(formatDate(a.submission_deadline))}</div><div class="tk-small">${escapeHtml(days !== null && days < 0 ? "rok je istekao" : relativeDays(a.submission_deadline))}</div></div>`
        : '<span class="tk-muted">—</span>';
      const checklist = a.status === "completed" && a.requirements_total
        ? `<div class="tk-mini-progress"><div class="tk-progress"><span style="width:${percent}%"></span></div><span class="tk-small tk-muted">${a.requirements_done}/${a.requirements_total}</span></div>`
        : '<span class="tk-muted">—</span>';
      return `<tr class="is-link" data-href="/analize/${a.id}" tabindex="0">
        <td><a href="/analize/${a.id}" class="tk-strong" style="color:var(--tk-text)">${escapeHtml(a.title)}</a><div class="tk-small tk-muted">${escapeHtml(sub || `${a.documents_count} ${window.Tk.plural(a.documents_count, "dokument", "dokumenta", "dokumenata")}`)}</div></td>
        <td class="tk-nowrap">${deadline}</td>
        <td>${checklist}</td>
        <td><span class="tk-badge ${cls}">${escapeHtml(label)}</span>${a.status === "completed" && PIPELINE[a.pipeline_status] && a.pipeline_status !== "preparing" ? `<div style="margin-top:4px"><span class="tk-badge ${PIPELINE[a.pipeline_status][1]} no-dot">${PIPELINE[a.pipeline_status][0]}</span></div>` : ""}${a.verdict && VERDICT[a.verdict] ? `<div style="margin-top:4px"><span class="tk-badge ${VERDICT[a.verdict][1]} no-dot" title="Claude procjena">${VERDICT[a.verdict][0]}</span></div>` : ""}${a.offer_check ? `<div style="margin-top:4px">${window.Tk.offerBadge(a.offer_check)}</div>` : ""}${a.high_risks ? `<div style="margin-top:4px"><span class="tk-badge tk-badge-danger no-dot tk-nowrap" title="Rizici visoke težine iz analize">${ICONS.alert}${a.high_risks} ${window.Tk.plural(a.high_risks, "visok rizik", "visoka rizika", "visokih rizika")}</span></div>` : ""}</td>
        <td class="tk-num tk-muted tk-small">${escapeHtml(timeAgo(a.created_at))}</td>
      </tr>`;
    }).join("");
  }

  body.addEventListener("click", (event) => {
    if (event.target.closest("a")) return;
    const row = event.target.closest("tr[data-href]");
    if (row) window.location.href = row.dataset.href;
  });
  body.addEventListener("keydown", (event) => {
    const row = event.target.closest("tr[data-href]");
    if (row && event.key === "Enter") window.location.href = row.dataset.href;
  });

  searchInput.addEventListener("input", () => renderList());
  statusFilter.addEventListener("change", () => renderList());
  pipelineFilter.addEventListener("change", () => renderList());

  async function load() {
    clearTimeout(pollTimer);
    try {
      const data = await api("/api/analyses");
      analyses = data.items || [];
      document.getElementById("aiNotice").innerHTML = aiNotice(data.ai, analyses.some((a) => a.queue_stalled));
      renderList();
      if (analyses.some((a) => a.status === "queued" || a.status === "processing")) {
        pollTimer = setTimeout(load, 6000);
      }
    } catch (error) {
      body.innerHTML = `<tr><td colspan="5"><div class="tk-alert tk-alert-danger">${ICONS.alert}<div>${escapeHtml(error.message)}</div></div></td></tr>`;
    }
  }


  renderFiles();
  load();
})();
