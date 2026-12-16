/* MediaSky Tenderi: zajednička navigacija, tema, poruke i pomoćne funkcije. */
(function () {
  "use strict";

  const APP_NAME = "MediaSky Tenderi";
  const THEME_KEY = "tender_dark_theme";

  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>',
    calculator: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M8 6.5h8"/><path d="M8 11h.01M12 11h.01M16 11h.01M8 14.5h.01M12 14.5h.01M16 14.5h.01M8 18h.01M12 18h.01M16 18h.01"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="17" rx="2.5"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
    arrowRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2.5" width="16" height="19" rx="1.5"/><path d="M9 21.5v-4h6v4M8 6.5h.01M12 6.5h.01M16 6.5h.01M8 10.5h.01M12 10.5h.01M16 10.5h.01M8 14.5h.01M12 14.5h.01M16 14.5h.01"/></svg>',
    hash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    claude: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5c.5 0 .9.4 1 .9l.7 5.1 4.2-3a1 1 0 0 1 1.4 1.4l-3 4.2 5.1.7a1 1 0 0 1 0 2l-5.1.7 3 4.2a1 1 0 0 1-1.4 1.4l-4.2-3-.7 5.1a1 1 0 0 1-2 0l-.7-5.1-4.2 3a1 1 0 0 1-1.4-1.4l3-4.2-5.1-.7a1 1 0 0 1 0-2l5.1-.7-3-4.2a1 1 0 0 1 1.4-1.4l4.2 3 .7-5.1c.1-.5.5-.9 1-.9z"/></svg>',
  };

  const NAV_LINKS = [
    { key: "dashboard", href: "/dashboard", label: "Pregled", icon: "home" },
    { key: "analyses", href: "/analize", label: "Analiza tendera", icon: "sparkle" },
    { key: "calculator", href: "/kalkulator", label: "Kalkulator", icon: "calculator" },
    { key: "company", href: "/firma", label: "Firma", icon: "building" },
    { key: "account", href: "/nalog", label: "Nalog", icon: "user" },
  ];

  /* ---------- Pomoćne funkcije ---------- */

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  const MONTHS_SHORT = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

  function parseDate(value) {
    if (!value) return null;
    const text = String(value);
    const d = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00`) : new Date(text);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function formatDate(value, withTime = false) {
    const d = parseDate(value);
    if (!d) return "";
    const pad = (n) => String(n).padStart(2, "0");
    const date = `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}.`;
    return withTime ? `${date} u ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
  }

  function daysUntil(value) {
    const d = parseDate(value);
    if (!d) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(d);
    target.setHours(0, 0, 0, 0);
    return Math.round((target - today) / 86400000);
  }

  function relativeDays(value) {
    const days = daysUntil(value);
    if (days === null) return "";
    if (days === 0) return "danas";
    if (days === 1) return "sutra";
    if (days === -1) return "jučer";
    if (days > 1) return `za ${days} ${plural(days, "dan", "dana", "dana")}`;
    return `prije ${-days} ${plural(-days, "dan", "dana", "dana")}`;
  }

  function timeAgo(value) {
    const d = parseDate(value);
    if (!d) return "";
    const seconds = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
    if (seconds < 60) return "upravo";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `prije ${minutes} min`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `prije ${hours} h`;
    return formatDate(value);
  }

  function plural(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
    return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  }

  /** 12500.5 -> "12.500,5" (bez oslanjanja na jezičke podatke browsera). */
  function formatNumber(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value ?? "");
    const [int, dec] = Math.abs(n).toFixed(3).replace(/0+$/, "").replace(/\.$/, "").split(".");
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `${n < 0 ? "-" : ""}${grouped}${dec ? `,${dec}` : ""}`;
  }

  /** 12500.5 -> "12.500,50 KM" */
  function formatMoney(value, suffix = " KM") {
    const n = Number(value);
    if (!Number.isFinite(n)) return "";
    const [int, dec] = Math.abs(n).toFixed(2).split(".");
    return `${n < 0 ? "-" : ""}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}${suffix}`;
  }

  /** Procijenjeni AI trošak u dolarima: "≈ $1,51" (ispod centa: "< $0,01"). */
  function formatUsd(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return "$0,00";
    if (n < 0.01) return "< $0,01";
    return "≈ $" + n.toFixed(2).replace(".", ",");
  }

  /** Oznaka posljednje provjere skenirane ponude (null = nije provjeravana). */
  function offerBadge(check) {
    if (!check) return "";
    if (check.status === "queued" || check.status === "processing") {
      return '<span class="tk-badge tk-badge-info is-pulsing" title="Claude pregleda skeniranu ponudu">Provjera ponude u toku</span>';
    }
    if (check.status === "failed") {
      return '<span class="tk-badge tk-badge-danger no-dot" title="Provjera ponude nije uspjela">Provjera nije uspjela</span>';
    }
    if (check.verdict === "ready") {
      return '<span class="tk-badge tk-badge-success no-dot" title="Posljednja provjera skenirane ponude">✓ Ponuda spremna</span>';
    }
    if (check.verdict === "critical") {
      return `<span class="tk-badge tk-badge-danger no-dot" title="Posljednja provjera skenirane ponude">Ponuda: ${check.critical} ${plural(check.critical, "kritičan problem", "kritična problema", "kritičnih problema")}</span>`;
    }
    return '<span class="tk-badge tk-badge-warning no-dot" title="Posljednja provjera skenirane ponude">Ponuda: za provjeru</span>';
  }

  function dateTile(value) {
    const d = parseDate(value);
    if (!d) return '<div class="tk-date-tile"><b>?</b><small>datum</small></div>';
    const days = daysUntil(value);
    const cls = days !== null && days <= 3 ? " is-urgent" : days !== null && days <= 7 ? " is-soon" : "";
    return `<div class="tk-date-tile${cls}"><b>${d.getDate()}</b><small>${MONTHS_SHORT[d.getMonth()]}</small></div>`;
  }

  /** Siguran prikaz jednostavnog markdowna (podebljano, liste, naslovi, paragrafi). */
  function renderMarkdown(text) {
    const inline = (s) => escapeHtml(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
    const lines = String(text ?? "").replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let list = null;
    let paragraph = [];
    const flushParagraph = () => {
      if (paragraph.length) out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
      paragraph = [];
    };
    const flushList = () => {
      if (list) out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join("")}</${list.tag}>`);
      list = null;
    };
    lines.forEach((raw) => {
      const line = raw.trimEnd();
      const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
      const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
      const heading = line.match(/^\s*#{1,4}\s+(.*)$/);
      if (bullet || ordered) {
        flushParagraph();
        const tag = bullet ? "ul" : "ol";
        if (!list || list.tag !== tag) {
          flushList();
          list = { tag, items: [] };
        }
        list.items.push((bullet || ordered)[1]);
      } else if (heading) {
        flushParagraph();
        flushList();
        out.push(`<h4>${inline(heading[1])}</h4>`);
      } else if (!line.trim()) {
        flushParagraph();
        flushList();
      } else {
        flushList();
        paragraph.push(line);
      }
    });
    flushParagraph();
    flushList();
    return out.join("");
  }

  /* ---------- API ---------- */

  class ApiError extends Error {
    constructor(message, status, code) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }

  async function api(url, options = {}) {
    const init = { method: "GET", credentials: "same-origin", ...options, headers: { Accept: "application/json", ...(options.headers || {}) } };
    if (options.json !== undefined) {
      init.body = JSON.stringify(options.json);
      init.headers["Content-Type"] = "application/json";
      delete init.json;
    }
    let response;
    try {
      response = await fetch(url, init);
    } catch {
      throw new ApiError("Nema veze sa serverom. Provjerite mrežu i pokušajte ponovo.", 0, "network");
    }
    if (response.status === 401) {
      window.location.href = "/login";
      throw new ApiError("Sesija je istekla.", 401, "unauthorized");
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const fallback = response.status === 413 ? "Dokumenti su preveliki za slanje." : response.status === 429 ? "Previše zahtjeva. Sačekajte trenutak." : "Došlo je do greške. Pokušajte ponovo.";
      throw new ApiError(data.message || fallback, response.status, data.error || "error");
    }
    return data;
  }

  /* ---------- Toast ---------- */

  function toastHost() {
    let host = document.getElementById("tkToastHost");
    if (!host) {
      host = document.createElement("div");
      host.id = "tkToastHost";
      host.className = "tk-toast-host";
      host.setAttribute("role", "status");
      host.setAttribute("aria-live", "polite");
      document.body.appendChild(host);
    }
    return host;
  }

  function showToast(message, type = "info", timeout = 2600) {
    const host = toastHost();
    while (host.children.length >= 3) host.firstElementChild.remove();
    const toast = document.createElement("div");
    toast.className = `tk-toast tk-toast--${type}`;
    toast.textContent = String(message || "");
    host.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("is-visible"));
    setTimeout(() => {
      toast.classList.remove("is-visible");
      setTimeout(() => toast.remove(), 220);
    }, Math.max(1500, Number(timeout) || 2600));
  }

  /* ---------- Potvrda (dijalog umjesto window.confirm) ---------- */

  function confirmDialog({ title, message, confirmLabel = "Potvrdi", danger = false }) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "tk-dialog";
      dialog.innerHTML = `
        <div class="tk-dialog-body">
          <h3 style="font-size:18px">${escapeHtml(title)}</h3>
          <p class="tk-muted">${escapeHtml(message)}</p>
        </div>
        <div class="tk-dialog-actions">
          <button type="button" class="tk-btn" data-act="cancel">Odustani</button>
          <button type="button" class="tk-btn ${danger ? "tk-btn-danger" : "tk-btn-primary"}" data-act="ok">${escapeHtml(confirmLabel)}</button>
        </div>`;
      document.body.appendChild(dialog);
      const finish = (value) => {
        dialog.close();
        dialog.remove();
        resolve(value);
      };
      dialog.addEventListener("click", (event) => {
        const act = event.target.closest("[data-act]")?.dataset.act;
        if (act) finish(act === "ok");
        else if (event.target === dialog) finish(false);
      });
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        finish(false);
      });
      dialog.showModal();
      dialog.querySelector('[data-act="ok"]').focus();
    });
  }

  /* ---------- Tema ---------- */

  function applyTheme(dark) {
    document.body.classList.toggle("theme-dark", dark);
    const btn = document.getElementById("tkThemeBtn");
    if (btn) {
      btn.innerHTML = dark ? ICONS.sun : ICONS.moon;
      btn.setAttribute("aria-label", dark ? "Svijetla tema" : "Tamna tema");
      btn.title = dark ? "Svijetla tema" : "Tamna tema";
    }
  }

  /** Mijenja i pamti temu (koristi i stranica Nalog). */
  function setTheme(dark) {
    try {
      localStorage.setItem(THEME_KEY, dark ? "1" : "0");
    } catch {
      /* ignore */
    }
    applyTheme(dark);
    document.dispatchEvent(new CustomEvent("tk:theme", { detail: { dark } }));
  }

  function storedTheme() {
    try {
      return localStorage.getItem(THEME_KEY) === "1";
    } catch {
      return false;
    }
  }

  /* ---------- Navigacija ---------- */

  function renderNav() {
    const host = document.getElementById("tkNav");
    if (!host) return;
    const page = document.body.dataset.page || "";
    host.className = "tk-nav";
    host.setAttribute("aria-label", "Glavna navigacija");
    host.innerHTML = `
      <a class="tk-nav-brand" href="/dashboard" aria-label="${escapeHtml(APP_NAME)} – početna">
        <img class="tk-nav-logo tk-logo-light" src="/assets/logo.png" alt="" /><img class="tk-nav-logo tk-logo-dark" src="/assets/logo-dark.png" alt="" />
        <span class="tk-nav-app">${escapeHtml(APP_NAME)}</span>
      </a>
      <nav class="tk-nav-links">
        ${NAV_LINKS.map((l) => `<a class="tk-nav-link${l.key === page ? " is-active" : ""}" href="${l.href}"${l.key === page ? ' aria-current="page"' : ""}>${ICONS[l.icon]}<span>${l.label}</span></a>`).join("")}
      </nav>
      <div class="tk-nav-actions">
        <button type="button" class="tk-icon-btn" id="tkThemeBtn"></button>
        <div class="tk-user-chip">
          <span class="tk-avatar" id="tkAvatar">·</span>
          <span class="tk-user-meta"><span class="tk-user-name" id="tkUserName">&nbsp;</span><span class="tk-user-role" id="tkUserRole">&nbsp;</span></span>
        </div>
        <button type="button" class="tk-icon-btn" id="tkLogoutBtn" title="Odjava" aria-label="Odjava">${ICONS.logout}</button>
      </div>`;

    applyTheme(storedTheme());
    document.getElementById("tkThemeBtn").addEventListener("click", () => {
      setTheme(!document.body.classList.contains("theme-dark"));
    });

    document.getElementById("tkLogoutBtn").addEventListener("click", async (event) => {
      event.currentTarget.disabled = true;
      try {
        await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
      } finally {
        window.location.href = "/login";
      }
    });
  }

  let mePromise = null;
  function me() {
    if (!mePromise) {
      mePromise = fetch("/api/me", { credentials: "same-origin" })
        .then((r) => r.json())
        .then((data) => {
          if (!data.authenticated) {
            window.location.href = "/login";
            throw new Error("unauthorized");
          }
          return data;
        });
    }
    return mePromise;
  }

  /** Inicijali za avatar: "Amar Hodžić" -> "AH", "admin" -> "AD". */
  function initials(value) {
    const parts = String(value || "?").trim().split(/\s+/).filter(Boolean);
    const text = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] || "?").slice(0, 2);
    return text.toUpperCase();
  }

  function fillUser() {
    me()
      .then((user) => {
        const name = document.getElementById("tkUserName");
        const role = document.getElementById("tkUserRole");
        const avatar = document.getElementById("tkAvatar");
        if (name) name.textContent = user.name || user.username || "";
        if (role) role.textContent = user.is_admin ? "Administrator" : "Korisnik";
        if (avatar) avatar.textContent = initials(user.name || user.username);
      })
      .catch(() => {});
  }

  /** Upozorenje ako Claude nije podešen ili pozadinski radnik ne radi. */
  function aiNotice(ai, stalled = false) {
    if (stalled) {
      return `<div class="tk-alert tk-alert-warning">${ICONS.clock}<div><strong>Analiza čeka u redu</strong>Pozadinski radnik vjerovatno nije pokrenut. Na serveru pokrenite <code>php artisan queue:work --timeout=1800</code>.</div></div>`;
    }
    if (ai && ai.credentials === "missing") {
      return `<div class="tk-alert tk-alert-warning">${ICONS.alert}<div><strong>Claude još nije povezan</strong>Upišite Anthropic API ključ u <code>.env</code> (<code>ANTHROPIC_API_KEY=...</code>) i ponovo pokrenite aplikaciju. Bez ključa analize neće raditi.</div></div>`;
    }
    return "";
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderNav();
    fillUser();
  });

  window.Tk = {
    APP_NAME,
    ICONS,
    api,
    ApiError,
    me,
    escapeHtml,
    formatDate,
    formatBytes,
    formatNumber,
    formatMoney,
    formatUsd,
    offerBadge,
    daysUntil,
    relativeDays,
    timeAgo,
    plural,
    dateTile,
    renderMarkdown,
    showToast,
    confirmDialog,
    aiNotice,
    setTheme,
    initials,
  };
  window.showToast = showToast;
})();
