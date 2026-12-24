/* MediaSky Tenderi: zajednička navigacija, tema, poruke i pomoćne funkcije. */
(function () {
  "use strict";

  const APP_NAME = "MediaSky Tenderi";
  const THEME_KEY = "tender_dark_theme";

  // Staging traka sa servera: stranica počinje tačno ispod nje (vidi --tk-top u app-shell.css).
  (function fitStagingBanner() {
    const banner = document.querySelector('body > div[style*="z-index:999999"]');
    if (!banner) return;
    const fit = () => document.body.style.setProperty("--tk-top", banner.offsetHeight + "px");
    fit();
    window.addEventListener("resize", fit);
  })();

  // Logo je ugrađen u skriptu (data URI): pojavljuje se zajedno s navigacijom, bez posebnog preuzimanja slike
  // na svakoj stranici. Izvor: public/assets/logo.png i logo-dark.png (395×112 px).
  const LOGO_LIGHT = "data:image/png;base64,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";
  const LOGO_DARK = "data:image/png;base64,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";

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
    help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.2 9.2a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.3-2.8 4M12 17.5h.01"/></svg>',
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
    { key: "guide", href: "/uputstvo", label: "Uputstvo", icon: "help" },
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
      // Poruke samog Laravela (bez polja error) za 429 i 5xx su na engleskom, pa se prikazuje naša.
      const message = !data.error && (response.status === 429 || response.status >= 500) ? fallback : data.message || fallback;
      throw new ApiError(message, response.status, data.error || "error");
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
        <img class="tk-nav-logo tk-logo-light" src="${LOGO_LIGHT}" width="106" height="30" alt="" /><img class="tk-nav-logo tk-logo-dark" src="${LOGO_DARK}" width="106" height="30" alt="" />
        <span class="tk-nav-app">${escapeHtml(APP_NAME)}</span>
      </a>
      <nav class="tk-nav-links">
        ${NAV_LINKS.map((l) => `<a class="tk-nav-link${l.key === page ? " is-active" : ""}" href="${l.href}" title="${l.label}"${l.key === page ? ' aria-current="page"' : ""}>${ICONS[l.icon]}<span>${l.label}</span></a>`).join("")}
      </nav>
      <div class="tk-nav-actions">
        <button type="button" class="tk-icon-btn" id="tkThemeBtn"></button>
        <div class="tk-user-chip">
          <span class="tk-avatar" id="tkAvatar">·</span>
          <span class="tk-user-meta"><span class="tk-user-name" id="tkUserName">&nbsp;</span><span class="tk-user-role" id="tkUserRole">&nbsp;</span></span>
        </div>
        <button type="button" class="tk-icon-btn" id="tkLogoutBtn" title="Odjava" aria-label="Odjava">${ICONS.logout}</button>
      </div>`;

    // Na telefonu stavke ne stanu sve odjednom, pa se aktivna dovede u vidljivi dio.
    const links = host.querySelector(".tk-nav-links");
    const active = links.querySelector(".is-active");
    if (active) links.scrollLeft += active.getBoundingClientRect().right - links.getBoundingClientRect().right;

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
