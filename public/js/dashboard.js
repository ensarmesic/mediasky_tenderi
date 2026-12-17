(function () {
  "use strict";
  const { api, ICONS, escapeHtml, formatDate, relativeDays, timeAgo, dateTile, aiNotice } = window.Tk;

  document.getElementById("newAnalysisLink").innerHTML = `${ICONS.sparkle}<span>Nova analiza</span>`;
  document.getElementById("heroLink").innerHTML = `${ICONS.upload}<span>Ubaci dokumente</span>`;
  document.getElementById("calcLink").innerHTML = `${ICONS.calculator}<span>Otvori kalkulator</span>`;

  const now = new Date();
  const days = ["nedjelja", "ponedjeljak", "utorak", "srijeda", "četvrtak", "petak", "subota"];
  document.getElementById("greetingDate").textContent = `${days[now.getDay()]}, ${formatDate(now.toISOString())}`;
  const hour = now.getHours();
  const salutation = hour < 11 ? "Dobro jutro" : hour < 18 ? "Dobar dan" : "Dobro veče";
  window.Tk.me().then((user) => {
    document.getElementById("greeting").textContent = `${salutation}, ${(user.name || user.username).split(" ")[0]}`;
  }).catch(() => {});

  const STATUS = {
    queued: ["U redu čekanja", "tk-badge-info is-pulsing"],
    processing: ["Analiza u toku", "tk-badge-info is-pulsing"],
    completed: ["Završeno", "tk-badge-success"],
    failed: ["Greška", "tk-badge-danger"],
  };

  function statusBadge(status) {
    const [label, cls] = STATUS[status] || [status, ""];
    return `<span class="tk-badge ${cls}">${escapeHtml(label)}</span>`;
  }

  function stat(icon, tone, label, value, note = "") {
    const sub = note ? `<div class="tk-small tk-muted">${escapeHtml(note)}</div>` : "";
    return `<div class="tk-card tk-stat"><span class="tk-stat-icon ${tone}">${ICONS[icon]}</span><div><div class="tk-stat-label">${escapeHtml(label)}</div><div class="tk-stat-value">${escapeHtml(value)}</div>${sub}</div></div>`;
  }

  function empty(icon, title, text) {
    return `<li class="tk-empty"><span class="tk-empty-icon">${ICONS[icon]}</span><strong>${escapeHtml(title)}</strong><span>${escapeHtml(text)}</span></li>`;
  }

  function checklistLabel(item) {
    if (!item.requirements_total) return "";
    return `${item.requirements_done}/${item.requirements_total} uslova ispunjeno`;
  }

  async function load() {
    let data;
    try {
      data = await api("/api/overview");
    } catch (error) {
      document.getElementById("stats").innerHTML = `<div class="tk-alert tk-alert-danger" style="grid-column:1/-1">${ICONS.alert}<div>${escapeHtml(error.message)}</div></div>`;
      return;
    }

    const stalled = data.recent.some((a) => a.queue_stalled);
    document.getElementById("aiNotice").innerHTML = aiNotice(data.ai, stalled);

    document.getElementById("stats").innerHTML = [
      stat("file", "", "Analizirani tenderi", data.counts.completed, data.counts.in_progress ? `${data.counts.in_progress} u toku` : "sve analize završene"),
      stat("calendar", data.counts.upcoming_deadlines ? "is-amber" : "is-green", "Otvoreni rokovi", data.counts.upcoming_deadlines, data.counts.upcoming_deadlines ? "rokovi za ponude" : "nema otvorenih rokova"),
      stat("sparkle", "is-amber", "AI trošak ovaj mjesec", data.ai_cost_month > 0 ? window.Tk.formatUsd(data.ai_cost_month) : "$0,00",
        data.ai_budget > 0 ? `${Math.min(100, Math.round((data.ai_cost_month / data.ai_budget) * 100))}% budžeta od $${Number(data.ai_budget).toFixed(0)}` : "procjena iz potrošnje tokena"),
      stat("calculator", "is-green", "Tenderi u kalkulatoru", data.calculator.tenders, data.calculator.rows ? `${data.calculator.rows} stavki` : ""),
    ].join("");

    const upcoming = document.getElementById("upcomingList");
    upcoming.innerHTML = data.upcoming.length
      ? data.upcoming.map((a) => {
        const daysLeft = window.Tk.daysUntil(a.submission_deadline);
        const badge = daysLeft <= 3 ? "tk-badge-danger" : daysLeft <= 7 ? "tk-badge-warning" : "tk-badge-brand";
        const sub = [a.contracting_authority, checklistLabel(a)].filter(Boolean).join(" · ");
        return `<li><a class="tk-list-item" href="/analize/${a.id}">
          ${dateTile(a.submission_deadline)}
          <div class="tk-list-main"><div class="tk-list-title">${escapeHtml(a.title)}</div><div class="tk-list-sub">${escapeHtml(sub || "Ugovorni organ nije naveden")}</div></div>
          <span class="tk-badge ${badge} no-dot">${escapeHtml(relativeDays(a.submission_deadline))}</span>
        </a></li>`;
      }).join("")
      : empty("calendar", "Nema otvorenih rokova", "Rokovi iz analiziranih tendera pojavit će se ovdje.");

    const recent = document.getElementById("recentList");
    recent.innerHTML = data.recent.length
      ? data.recent.map((a) => {
        const sub = [a.contracting_authority || a.procurement_number, timeAgo(a.created_at)].filter(Boolean).join(" · ");
        return `<li><a class="tk-list-item" href="/analize/${a.id}">
          <span class="tk-stat-icon">${ICONS.file}</span>
          <div class="tk-list-main"><div class="tk-list-title">${escapeHtml(a.title)}</div><div class="tk-list-sub">${escapeHtml(sub)}</div></div>
          ${a.status === "completed" && a.offer_check ? window.Tk.offerBadge(a.offer_check) : statusBadge(a.status)}
        </a></li>`;
      }).join("")
      : empty("sparkle", "Još nema analiza", "Ubacite prvu tendersku dokumentaciju i Claude će je analizirati.");

    loadTasks();
    loadCompetitors();

    const pipe = data.pipeline;
    if (pipe) {
      const order = ["preparing", "submitted", "won", "lost", "skipped"];
      const tones = { preparing: "tk-badge-info", submitted: "tk-badge-brand", won: "tk-badge-success", lost: "tk-badge-danger", skipped: "" };
      document.getElementById("pipelineBody").innerHTML = `
        <div class="tk-grid tk-grid-3" style="margin-bottom:14px">
          <div><div class="tk-stat-label">Uspješnost</div><div class="tk-stat-value">${pipe.win_rate === null ? "—" : `${pipe.win_rate}%`}</div><div class="tk-small tk-muted">dobijeno od odlučenih</div></div>
          <div><div class="tk-stat-label">Vrijednost dobijenih</div><div class="tk-stat-value" style="font-size:19px">${window.Tk.formatMoney(pipe.won_value)}</div></div>
          <div><div class="tk-stat-label">Vrijednost predatih ponuda</div><div class="tk-stat-value" style="font-size:19px">${window.Tk.formatMoney(pipe.submitted_value)}</div></div>
        </div>
        <div class="tk-row">${order.map((k) => `<a class="tk-badge ${tones[k]} no-dot" href="/analize?status=${k}" style="text-decoration:none">${escapeHtml(pipe.labels[k])}: ${pipe.counts[k]}</a>`).join("")}</div>`;
    }

    const docs = data.documents_attention || [];
    document.getElementById("docsAttentionCard").hidden = docs.length === 0;
    document.getElementById("docsAttention").innerHTML = docs.map((d) => {
      const expired = d.status === "expired";
      return `<li><a class="tk-list-item" href="/firma#dokumenti">
        <span class="tk-stat-icon ${expired ? "is-red" : "is-amber"}">${ICONS.clock}</span>
        <div class="tk-list-main"><div class="tk-list-title">${escapeHtml(d.title)}</div><div class="tk-list-sub">${expired ? "Istekao" : "Ističe"} ${escapeHtml(formatDate(d.usable_until))} (${escapeHtml(relativeDays(d.usable_until))})</div></div>
      </a></li>`;
    }).join("");

    if (data.counts.in_progress > 0) {
      setTimeout(load, 8000);
    }
  }

  load();

  /** Moja zaduženja iz checkliste svih tendera, po roku. */
  async function loadTasks() {
    let tasks = [];
    try {
      tasks = (await api("/api/account/tasks")).tasks || [];
    } catch {
      return;
    }
    const card = document.getElementById("tasksCard");
    card.hidden = tasks.length === 0;
    document.getElementById("tasksList").innerHTML = tasks.slice(0, 8).map((t) => {
      const days = t.due ? window.Tk.daysUntil(t.due) : null;
      const badge = t.due
        ? `<span class="tk-badge ${days < 0 ? "tk-badge-danger" : days <= 2 ? "tk-badge-warning" : ""} no-dot">${days < 0 ? "kasni" : escapeHtml(relativeDays(t.due))}</span>`
        : "";
      const tab = t.section === "required_documents" ? "dokumenti" : t.section === "requirements" ? "uslovi" : "pregled";
      return `<li><a class="tk-list-item" href="/analize/${t.analysis_id}#${tab}">
        <span class="tk-stat-icon">${ICONS.check}</span>
        <div class="tk-list-main"><div class="tk-list-title">${escapeHtml(t.title)}</div><div class="tk-list-sub">${escapeHtml(t.tender)}${t.due ? ` · do ${escapeHtml(formatDate(t.due))}` : ""}</div></div>
        ${badge}</a></li>`;
    }).join("") + (tasks.length > 8 ? `<li class="tk-list-item tk-small tk-muted">i još ${tasks.length - 8}…</li>` : "");
  }

  /** Konkurenti iz zapisnika o otvaranju ponuda. */
  async function loadCompetitors() {
    let data;
    try {
      data = await api("/api/competitors");
    } catch {
      return;
    }
    const card = document.getElementById("competitorsCard");
    card.hidden = !data.competitors.length;
    if (!data.competitors.length) return;
    const pct = (v) => (v === null ? "—" : `${v > 0 ? "+" : ""}${String(v.toFixed(1)).replace(".", ",")} %`);
    document.getElementById("competitorsSub").textContent = `${data.tenders} ${window.Tk.plural(data.tenders, "zapisnik", "zapisnika", "zapisnika")} · vi ste imali najnižu cijenu ${data.our.lowest} od ${data.our.lots} puta`;
    document.getElementById("competitorsBody").innerHTML = data.competitors.slice(0, 8).map((c) => `<tr>
      <td><strong>${escapeHtml(c.name)}</strong>${c.last ? `<div class="tk-small tk-muted">posljednji put ${escapeHtml(formatDate(c.last))}</div>` : ""}</td>
      <td class="tk-num">${c.tenders}</td>
      <td class="tk-num">${c.lowest}</td>
      <td class="tk-num ${c.avg_vs_ours_pct !== null && c.avg_vs_ours_pct < 0 ? "tk-bad" : "tk-good"}" title="${c.avg_vs_ours_pct !== null && c.avg_vs_ours_pct < 0 ? "U prosjeku jeftiniji od vas" : "U prosjeku skuplji od vas"}">${pct(c.avg_vs_ours_pct)}</td>
    </tr>`).join("");
  }
})();
