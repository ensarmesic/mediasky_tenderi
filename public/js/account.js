/* Stranica Nalog: profil, aktivnost, sigurnost, podsjetnici, izgled i (za administratore) korisnici i stanje sistema. */
(function () {
  "use strict";

  const Tk = window.Tk;
  const { api, ICONS, escapeHtml, formatDate, formatMoney, timeAgo, relativeDays, showToast, confirmDialog, initials } = Tk;
  const $ = (id) => document.getElementById(id);

  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-6.5 0-10-7-10-7a18.6 18.6 0 0 1 5.1-5.9M9.9 5.2A9.7 9.7 0 0 1 12 5c6.5 0 10 7 10 7a18.8 18.8 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="M2 2l20 20"/></svg>';
  const DOTS = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
  const USERS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>';

  const STATUS = {
    queued: ["U redu čekanja", "tk-badge-info"],
    processing: ["Analiza u toku", "tk-badge-info"],
    completed: ["Završeno", "tk-badge-success"],
    failed: ["Greška", "tk-badge-danger"],
  };
  const EFFORT = { low: "niski", medium: "srednji", high: "visoki", xhigh: "vrlo visoki", max: "maksimalni" };
  const MODEL = (id) => String(id || "")
    .replace(/^claude-/, "")
    .replace(/-(\d+)-(\d+)$/, " $1.$2")
    .replace(/-(\d+)$/, " $1")
    .replace(/^./, (c) => c.toUpperCase());

  let me = null;
  let admin = null;

  const plural = (n, one, few, many) => Tk.plural(n, one, few, many);
  const usd = (v) => (Number(v) > 0 ? Tk.formatUsd(v) : "$0,00");

  /* ---------------------------------------------------------------- profil */

  function renderHero() {
    const u = me.user;
    const display = u.name || u.username;
    $("profileAvatar").textContent = initials(display);
    $("profileName").textContent = display;
    const meta = [
      `<span class="tk-badge ${u.is_admin ? "tk-badge-brand" : ""} no-dot">${u.is_admin ? "Administrator" : "Korisnik"}</span>`,
      u.name ? `<span>${ICONS.user}@${escapeHtml(u.username)}</span>` : "",
      u.created_at ? `<span>${ICONS.calendar}Član od ${escapeHtml(formatDate(u.created_at))}</span>` : "",
      u.previous_login_at ? `<span title="${escapeHtml(formatDate(u.previous_login_at, true))}">${ICONS.clock}Prethodna prijava ${escapeHtml(timeAgo(u.previous_login_at))}</span>` : "",
    ];
    $("profileMeta").innerHTML = meta.filter(Boolean).join("");
    $("profileFullName").value = u.name || "";
    $("profileUsername").value = u.username;
    $("securitySub").textContent = u.previous_login_at
      ? `Prethodna prijava: ${formatDate(u.previous_login_at, true)}`
      : "Promjena lozinke";
    $("notifyEmail").value = u.notify_email || "";
    $("notifyEnabled").checked = u.reminders_enabled !== false;
  }

  function stat(icon, tone, label, value, note) {
    return `<div class="tk-card tk-stat"><span class="tk-stat-icon ${tone}">${icon}</span><div><div class="tk-stat-label">${escapeHtml(label)}</div><div class="tk-stat-value">${escapeHtml(String(value))}</div>${note ? `<div class="tk-small tk-muted">${escapeHtml(note)}</div>` : ""}</div></div>`;
  }

  function renderStats() {
    const s = me.stats;
    $("accountStats").innerHTML = [
      stat(ICONS.file, "", "Moje analize", s.analyses_total, s.analyses_in_progress ? `${s.analyses_in_progress} u toku` : `${s.analyses_completed} ${plural(s.analyses_completed, "završena", "završene", "završenih")}`),
      stat(ICONS.sparkle, "is-amber", "AI trošak ovaj mjesec", usd(s.ai_cost_month), `ukupno ${usd(s.ai_cost_total)}`),
      stat(ICONS.chat, "", "Pitanja Claudeu", s.questions_total, "o mojim tenderima"),
      stat(ICONS.calculator, "is-green", "Tenderi u kalkulatoru", s.calculator_tenders, "moje kalkulacije"),
    ].join("");
  }

  function renderRecent() {
    const host = $("recentList");
    if (!me.recent.length) {
      host.innerHTML = `<div class="tk-empty"><span class="tk-empty-icon">${ICONS.sparkle}</span><strong>Još nemate analiza</strong><p>Ubacite tendersku dokumentaciju i Claude će izdvojiti uslove, rokove i stavke.</p><a class="tk-btn tk-btn-primary" href="/analize">${ICONS.upload}<span>Nova analiza</span></a></div>`;
      return;
    }
    host.innerHTML = `<div class="tk-list">${me.recent.map((a) => {
      const [label, cls] = STATUS[a.status] || [a.status, ""];
      const deadline = a.submission_deadline
        ? `Rok ${escapeHtml(formatDate(a.submission_deadline))} · ${escapeHtml(relativeDays(a.submission_deadline))}`
        : `Kreirano ${escapeHtml(timeAgo(a.created_at))}`;
      return `<a class="tk-list-item" href="/analize/${a.id}">
        <span class="tk-stat-icon">${ICONS.file}</span>
        <span class="tk-list-main"><span class="tk-list-title">${escapeHtml(a.title || "Analiza bez naziva")}</span><span class="tk-list-sub">${deadline}</span></span>
        <span class="tk-badge ${cls}">${escapeHtml(label)}</span>
      </a>`;
    }).join("")}</div>`;
  }

  $("profileForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = $("profileFullName").value.trim();
    if (!name) {
      showToast("Upišite ime i prezime.", "error");
      $("profileFullName").focus();
      return;
    }
    const button = event.submitter || event.target.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const data = await api("/api/account/profile", { method: "PUT", json: { name } });
      me.user = { ...me.user, ...data.user };
      renderHero();
      const navName = $("tkUserName");
      if (navName) navName.textContent = me.user.name || me.user.username;
      const navAvatar = $("tkAvatar");
      if (navAvatar) navAvatar.textContent = initials(me.user.name || me.user.username);
      showToast("Lični podaci su sačuvani.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  /* ---------------------------------------------------------------- sigurnost */

  document.querySelectorAll(".tk-password-toggle").forEach((btn) => {
    btn.innerHTML = EYE;
    btn.addEventListener("click", () => {
      const input = $(btn.dataset.toggle);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.innerHTML = show ? EYE_OFF : EYE;
      btn.setAttribute("aria-label", show ? "Sakrij lozinku" : "Prikaži lozinku");
    });
  });

  function passwordScore(value) {
    if (!value) return 0;
    let score = 0;
    if (value.length >= 10) score++;
    if (value.length >= 14) score++;
    if (/[a-zšđčćž]/.test(value) && /[A-ZŠĐČĆŽ]/.test(value)) score++;
    if (/\d/.test(value)) score++;
    if (/[^A-Za-z0-9ŠĐČĆŽšđčćž]/.test(value)) score++;
    return value.length < 8 ? 1 : Math.max(1, Math.min(4, score));
  }

  $("newPassword").addEventListener("input", () => {
    const value = $("newPassword").value;
    const box = $("passwordStrength");
    box.hidden = !value;
    const score = passwordScore(value);
    const labels = ["", "Slaba", "Osrednja", "Dobra", "Jaka"];
    box.dataset.level = String(score);
    box.querySelector(".tk-strength-label").textContent = labels[score];
  });

  $("passwordForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const current = $("currentPassword").value;
    const next = $("newPassword").value;
    const confirm = $("confirmPassword").value;
    if (!current) return showToast("Upišite trenutnu lozinku.", "error");
    if (next.length < 8) return showToast("Nova lozinka mora imati najmanje 8 znakova (preporuka: 12 ili više).", "error");
    if (next !== confirm) return showToast("Nova lozinka i potvrda nisu iste.", "error");
    if (next === current) return showToast("Nova lozinka mora biti drugačija od trenutne.", "error");
    const button = event.target.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await api("/api/change-password", { method: "POST", json: { current_password: current, new_password: next } });
      event.target.reset();
      $("passwordStrength").hidden = true;
      showToast("Lozinka je promijenjena.", "success");
    } catch (error) {
      const messages = { invalid_current_password: "Trenutna lozinka nije tačna.", password_too_short: "Nova lozinka mora imati najmanje 8 znakova." };
      showToast(messages[error.code] || error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  $("logoutBtn").innerHTML = `${ICONS.logout}<span>Odjavi se</span>`;
  $("logoutBtn").addEventListener("click", async () => {
    $("logoutBtn").disabled = true;
    try {
      await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    } finally {
      window.location.href = "/login";
    }
  });
  $("profileAnalysesLink").innerHTML = `${ICONS.sparkle}<span>Moje analize</span>`;

  /* ---------------------------------------------------------------- podsjetnici */

  $("notifyForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = $("notifyEmail").value.trim();
    if (email && !$("notifyEmail").checkValidity()) return showToast("E-mail adresa nije ispravna.", "error");
    const button = event.target.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await api("/api/me/notifications", { method: "PUT", json: { notify_email: email || null, reminders_enabled: $("notifyEnabled").checked } });
      showToast(email || !$("notifyEnabled").checked ? "Podsjetnici su sačuvani." : "Sačuvano. Upišite e-mail da biste primali podsjetnike.", email || !$("notifyEnabled").checked ? "success" : "warn");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  });

  /* ---------------------------------------------------------------- izgled */

  function syncTheme() {
    const dark = document.body.classList.contains("theme-dark");
    document.querySelectorAll('input[name="theme"]').forEach((input) => {
      input.checked = input.value === (dark ? "dark" : "light");
    });
  }
  document.querySelectorAll('input[name="theme"]').forEach((input) => {
    input.addEventListener("change", () => Tk.setTheme(input.value === "dark"));
  });
  document.addEventListener("tk:theme", syncTheme);
  syncTheme();

  /* ---------------------------------------------------------------- administracija */

  function renderAi() {
    const ai = admin.ai;
    $("aiStatus").innerHTML = ai.configured
      ? '<span class="tk-badge tk-badge-success">API ključ podešen</span>'
      : '<span class="tk-badge tk-badge-danger">API ključ nedostaje</span>';
    $("aiBody").innerHTML = `
      ${ai.configured ? "" : `<div class="tk-alert tk-alert-warning" style="margin-bottom:14px">${ICONS.alert}<div>Upišite <code>ANTHROPIC_API_KEY</code> u <code>.env</code> na serveru i restartujte pozadinski radnik. Bez ključa analiza ne radi.</div></div>`}
      <div class="tk-ai-costs">
        <div><div class="tk-stat-label">Trošak ovaj mjesec</div><div class="tk-stat-value">${escapeHtml(usd(ai.cost_month))}</div></div>
        <div><div class="tk-stat-label">Ukupno</div><div class="tk-stat-value">${escapeHtml(usd(ai.cost_total))}</div></div>
      </div>
      ${budgetBlock(ai)}
      <div class="tk-ai-models">
        ${ai.tasks.map((t) => `<div class="tk-ai-model"><span class="tk-ai-task">${escapeHtml(t.label)}</span><span class="tk-ai-name">${escapeHtml(MODEL(t.model))}</span><span class="tk-small tk-muted">${escapeHtml(EFFORT[t.effort] || t.effort)} effort</span></div>`).join("")}
      </div>
      <p class="tk-hint" style="margin:12px 0 0">Trošak je procjena iz stvarne potrošnje tokena i cjenovnika modela. Tačan iznos je u Claude Console. Limit potrošnje postavite u Console → Settings → Limits.</p>`;
    $("aiCard").hidden = false;
  }

  function budgetBlock(ai) {
    if (!(ai.budget > 0)) {
      return '<p class="tk-hint" style="margin:0 0 14px">Mjesečni budžet nije postavljen (ANTHROPIC_MONTHLY_BUDGET_USD u .env).</p>';
    }
    const pct = Math.min(100, Math.round((ai.cost_month / ai.budget) * 100));
    const tone = pct >= 100 ? "is-danger" : pct >= 80 ? "is-warn" : "";
    return `<div class="tk-ai-budget ${tone}">
      <div class="tk-row" style="justify-content:space-between"><span class="tk-stat-label">Mjesečni budžet</span><span class="tk-small"><b>${escapeHtml(usd(ai.cost_month))}</b> od $${escapeHtml(Number(ai.budget).toFixed(2).replace(".", ","))} · ${pct}%</span></div>
      <div class="tk-progress"><span style="width:${pct}%"></span></div>
      ${pct >= 100 ? '<div class="tk-small" style="color:var(--tk-danger);font-weight:700">Budžet je potrošen: novi Claude zahtjevi su blokirani do početka sljedećeg mjeseca ili povećanja budžeta.</div>' : ""}
    </div>`;
  }

  function miniStat(label, value, note, tone = "") {
    return `<div class="tk-mini-stat ${tone}"><div class="tk-stat-label">${escapeHtml(label)}</div><div class="tk-stat-value">${escapeHtml(String(value))}</div>${note ? `<div class="tk-small tk-muted">${escapeHtml(note)}</div>` : ""}</div>`;
  }

  async function renderSystem() {
    const queue = admin.queue;
    let calc = null;
    try {
      calc = await api("/api/admin/dashboard");
    } catch {
      calc = null;
    }
    const queueNote = queue.connection === "sync"
      ? "QUEUE_CONNECTION=sync"
      : queue.pending ? `najstariji čeka ${queue.oldest_pending_minutes ?? 0} min` : "sve obrađeno";
    $("systemStats").innerHTML = [
      miniStat("Tenderi u kalkulatoru", calc ? calc.total_tenders : "—", calc ? `${calc.total_tender_rows} stavki` : ""),
      miniStat("Vrijednost (neto)", calc ? formatMoney(calc.total_net_amount) : "—", "svi korisnici"),
      miniStat("Poslovi na čekanju", queue.pending, queueNote, queue.pending > 0 && (queue.oldest_pending_minutes ?? 0) > 10 ? "is-warn" : ""),
      miniStat("Neuspjeli (24 h)", queue.failed_24h, queue.failed_24h ? "pogledajte storage/logs" : "bez grešaka", queue.failed_24h ? "is-danger" : ""),
    ].join("");
    const rows = calc && Array.isArray(calc.last_updates) ? calc.last_updates : [];
    $("recentUpdatesBody").innerHTML = rows.length
      ? rows.map((r) => `<tr><td>${escapeHtml(r.username || "—")}</td><td>${r.scope === "set" ? "Set tendera" : "Tender"}</td><td>${escapeHtml(formatDate(r.created_at, true))}</td></tr>`).join("")
      : '<tr><td colspan="3" class="tk-muted">Nema zabilježenih izmjena.</td></tr>';
    $("systemCard").hidden = false;
  }

  function renderUsers() {
    const users = admin.users;
    $("usersSub").textContent = `${users.length} od najviše ${admin.max_users} korisnika · ${users.filter((u) => u.is_active).length} aktivnih`;
    $("addUserBtn").innerHTML = `${USERS}<span>Dodaj korisnika</span>`;
    $("addUserBtn").disabled = users.length >= admin.max_users;
    $("addUserBtn").title = users.length >= admin.max_users ? "Dostignut je maksimalan broj korisnika" : "";
    $("usersBody").innerHTML = users.map((u) => {
      const self = u.id === me.user.id;
      return `<tr data-id="${u.id}" class="${u.is_active ? "" : "is-inactive"}">
        <td><div class="tk-user-cell"><span class="tk-avatar">${escapeHtml(initials(u.name || u.username))}</span><span><strong>${escapeHtml(u.name || u.username)}</strong>${self ? ' <span class="tk-badge no-dot">vi</span>' : ""}<span class="tk-small tk-muted" style="display:block">@${escapeHtml(u.username)}</span><span class="tk-small tk-muted" style="display:block">${u.notify_email ? escapeHtml(u.notify_email) + (u.reminders_enabled ? "" : " (podsjetnici isključeni)") : "bez e-maila"}</span></span></div></td>
        <td><select class="tk-role-select" data-act="role" aria-label="Uloga za ${escapeHtml(u.username)}"${self ? " disabled title=\"Svoju ulogu ne možete mijenjati\"" : ""}>
          <option value="0"${u.is_admin ? "" : " selected"}>Korisnik</option><option value="1"${u.is_admin ? " selected" : ""}>Administrator</option></select></td>
        <td>${u.is_active ? '<span class="tk-badge tk-badge-success">Aktivan</span>' : '<span class="tk-badge tk-badge-danger">Neaktivan</span>'}</td>
        <td>${u.last_login_at ? `<span title="${escapeHtml(formatDate(u.last_login_at, true))}">${escapeHtml(timeAgo(u.last_login_at))}</span>` : '<span class="tk-muted">nikad</span>'}</td>
        <td class="tk-num">${u.analyses_total}</td>
        <td class="tk-num">${escapeHtml(usd(u.ai_cost_month))}</td>
        <td class="tk-num"><div class="tk-menu">
          <button type="button" class="tk-icon-btn" data-act="menu" aria-haspopup="true" aria-expanded="false" aria-label="Akcije za ${escapeHtml(u.username)}">${DOTS}</button>
          <div class="tk-menu-list" role="menu" hidden>
            <button type="button" role="menuitem" data-act="rename">Uredi ime i e-mail</button>
            <button type="button" role="menuitem" data-act="password">Postavi novu lozinku</button>
            ${self ? "" : `<button type="button" role="menuitem" data-act="toggle">${u.is_active ? "Deaktiviraj nalog" : "Aktiviraj nalog"}</button>`}
            <button type="button" role="menuitem" data-act="reset" class="is-danger">Obriši podatke kalkulatora</button>
          </div>
        </div></td>
      </tr>`;
    }).join("");
    $("usersCard").hidden = false;
  }

  function closeMenus(except) {
    document.querySelectorAll(".tk-menu-list").forEach((m) => {
      if (m !== except) {
        m.hidden = true;
        m.previousElementSibling?.setAttribute("aria-expanded", "false");
      }
    });
  }
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".tk-menu")) closeMenus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenus();
  });

  /** Mali dijalog s poljima; vraća vrijednosti ili null ako je otkazan. */
  function formDialog({ title, submit, fields, validate }) {
    const dialog = $("userDialog");
    $("userDialogTitle").textContent = title;
    $("userDialogSubmit").textContent = submit;
    $("userDialogBody").innerHTML = fields.map((f) => f.type === "checkbox"
      ? `<label class="tk-switch"><input name="${f.name}" type="checkbox"${f.value ? " checked" : ""} /><span class="tk-switch-track" aria-hidden="true"></span><span>${escapeHtml(f.label)}</span></label>`
      : `<div class="tk-field"><label class="tk-label" for="dlg-${f.name}">${escapeHtml(f.label)}</label><input id="dlg-${f.name}" name="${f.name}" type="${f.type || "text"}" value="${escapeHtml(f.value || "")}" ${f.attrs || ""} />${f.hint ? `<span class="tk-hint">${escapeHtml(f.hint)}</span>` : ""}</div>`).join("")
      + '<p class="account-msg err" id="userDialogError" hidden></p>';
    return new Promise((resolve) => {
      const form = $("userDialogForm");
      const cleanup = (value) => {
        form.removeEventListener("submit", onSubmit);
        dialog.removeEventListener("close", onClose);
        dialog.querySelector("[data-close]").removeEventListener("click", onCancel);
        resolve(value);
      };
      const onSubmit = (event) => {
        event.preventDefault();
        const values = {};
        fields.forEach((f) => {
          const input = form.elements[f.name];
          values[f.name] = f.type === "checkbox" ? input.checked : input.value.trim();
        });
        const error = validate ? validate(values) : null;
        if (error) {
          const box = $("userDialogError");
          box.textContent = error;
          box.hidden = false;
          return;
        }
        dialog.close();
        cleanup(values);
      };
      const onCancel = () => dialog.close();
      const onClose = () => cleanup(null);
      form.addEventListener("submit", onSubmit);
      dialog.addEventListener("close", onClose, { once: true });
      dialog.querySelector("[data-close]").addEventListener("click", onCancel);
      dialog.showModal();
      form.querySelector("input")?.focus();
    });
  }

  const passwordRule = (value) => (value.length < 8 ? "Lozinka mora imati najmanje 8 znakova (preporuka: 12 ili više)." : null);

  const emailRule = (value) => (value && !$("userDialogForm").querySelector('[type="email"]').checkValidity() ? "E-mail adresa nije ispravna." : null);

  $("addUserBtn").addEventListener("click", async () => {
    const values = await formDialog({
      title: "Novi korisnik",
      submit: "Dodaj korisnika",
      fields: [
        { name: "name", label: "Ime i prezime", attrs: 'maxlength="120" autocomplete="off"' },
        { name: "username", label: "Korisničko ime", hint: "3–32 znaka: slova, brojevi, tačka, crtica i donja crta.", attrs: 'maxlength="32" autocomplete="off"' },
        { name: "notify_email", label: "E-mail za podsjetnike (nije obavezno)", type: "email", attrs: 'maxlength="190" autocomplete="off"' },
        { name: "password", label: "Početna lozinka", type: "password", attrs: 'autocomplete="new-password"' },
        { name: "is_admin", label: "Administrator (upravlja korisnicima i firmom)", type: "checkbox" },
      ],
      validate: (v) => (!/^[A-Za-z0-9_.-]{3,32}$/.test(v.username) ? "Korisničko ime: 3–32 znaka (slova, brojevi, ., -, _)." : emailRule(v.notify_email) || passwordRule(v.password)),
    });
    if (!values) return;
    try {
      await api("/api/users", { method: "POST", json: values });
      showToast(`Korisnik ${values.username} je dodan.`, "success");
      await loadAdmin();
    } catch (error) {
      const messages = { username_exists: "Korisničko ime već postoji.", invalid_username_format: "Korisničko ime nije ispravno.", max_users_reached: "Dostignut je maksimalan broj korisnika.", password_too_short: "Lozinka je prekratka.", invalid_email: "E-mail adresa nije ispravna." };
      showToast(messages[error.code] || error.message, "error");
    }
  });

  $("usersBody").addEventListener("change", async (event) => {
    const select = event.target.closest('[data-act="role"]');
    if (!select) return;
    const id = Number(select.closest("tr").dataset.id);
    const user = admin.users.find((u) => u.id === id);
    const isAdmin = select.value === "1";
    select.disabled = true;
    try {
      await api(`/api/account/users/${id}`, { method: "PUT", json: { is_admin: isAdmin } });
      showToast(`${user.name || user.username} je sada ${isAdmin ? "administrator" : "korisnik"}.`, "success");
      await loadAdmin();
    } catch (error) {
      select.value = user.is_admin ? "1" : "0";
      select.disabled = false;
      showToast(error.message, "error");
    }
  });

  $("usersBody").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-act]");
    if (!button) return;
    const row = button.closest("tr");
    const id = Number(row.dataset.id);
    const user = admin.users.find((u) => u.id === id);
    const act = button.dataset.act;

    if (act === "menu") {
      const list = button.nextElementSibling;
      closeMenus(list);
      list.hidden = !list.hidden;
      button.setAttribute("aria-expanded", String(!list.hidden));
      if (!list.hidden) list.querySelector("button")?.focus();
      return;
    }
    closeMenus();

    try {
      if (act === "rename") {
        const v = await formDialog({
          title: `Ime i e-mail korisnika @${user.username}`,
          submit: "Sačuvaj",
          fields: [{ name: "name", label: "Ime i prezime", value: user.name, attrs: 'maxlength="120"' },
            { name: "notify_email", label: "E-mail za podsjetnike", type: "email", value: user.notify_email, attrs: 'maxlength="190" autocomplete="off"', hint: "Na ovu adresu stižu podsjetnici za rokove. Ostavite prazno ako ne treba." }],
          validate: (x) => (user.name && !x.name ? "Upišite ime i prezime." : emailRule(x.notify_email)),
        });
        if (!v) return;
        await api(`/api/account/users/${id}`, { method: "PUT", json: { ...(v.name ? { name: v.name } : {}), notify_email: v.notify_email || null } });
        if (id === me.user.id) $("notifyEmail").value = v.notify_email;
        showToast("Podaci korisnika su sačuvani.", "success");
      } else if (act === "password") {
        const v = await formDialog({
          title: `Nova lozinka za @${user.username}`,
          submit: "Postavi lozinku",
          fields: [{ name: "new_password", label: "Nova lozinka", type: "password", attrs: 'autocomplete="new-password"', hint: "Javite korisniku novu lozinku i neka je promijeni na svom nalogu." }],
          validate: (x) => passwordRule(x.new_password),
        });
        if (!v) return;
        await api("/api/admin/change-user-password", { method: "POST", json: { user_id: id, new_password: v.new_password } });
        showToast("Lozinka je postavljena.", "success");
      } else if (act === "toggle") {
        const activate = !user.is_active;
        if (!activate && !(await confirmDialog({ title: "Deaktivirati nalog?", message: `${user.name || user.username} se više neće moći prijaviti. Podaci ostaju sačuvani i nalog se može ponovo aktivirati.`, confirmLabel: "Deaktiviraj", danger: true }))) return;
        await api("/api/admin/toggle-user-active", { method: "POST", json: { user_id: id, is_active: activate } });
        showToast(activate ? "Nalog je aktiviran." : "Nalog je deaktiviran.", "success");
      } else if (act === "reset") {
        if (!(await confirmDialog({ title: "Obrisati podatke kalkulatora?", message: `Brišu se svi tenderi i historija izmjena u kalkulatoru za ${user.name || user.username}. Analize tendera ostaju. Ovo se ne može poništiti.`, confirmLabel: "Obriši podatke", danger: true }))) return;
        await api("/api/admin/reset-user-data", { method: "POST", json: { user_id: id } });
        showToast("Podaci kalkulatora su obrisani.", "success");
      }
      await loadAdmin();
    } catch (error) {
      const messages = { cannot_deactivate_self: "Ne možete deaktivirati svoj nalog.", cannot_deactivate_last_admin: "Mora ostati barem jedan aktivan administrator.", password_too_short: "Lozinka je prekratka." };
      showToast(messages[error.code] || error.message, "error");
    }
  });

  async function loadAdmin() {
    admin = await api("/api/account/admin");
    renderAi();
    renderUsers();
    await renderSystem();
    await loadBackups().catch(() => {});
  }

  /* ---------------------------------------------------------------- kalendar */

  const CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
  $("calendarShow").innerHTML = `${CAL}<span>Prikaži moj link za kalendar</span>`;

  function renderCalendar(url) {
    $("calendarBody").innerHTML = `
      <div class="tk-copy"><input type="text" readonly value="${escapeHtml(url)}" id="calendarUrl" aria-label="Link za kalendar" /><button type="button" class="tk-btn tk-btn-sm" id="calendarCopy">Kopiraj</button></div>
      <ol class="tk-small tk-cal-steps">
        <li><b>Google kalendar:</b> lijevo "Drugi kalendari" → "+" → "Iz URL-a" → zalijepite link.</li>
        <li><b>Outlook:</b> "Dodaj kalendar" → "Pretplati se s weba" → zalijepite link.</li>
        <li><b>Telefon:</b> kalendar dodan u Google ili Outlook pojavljuje se i na telefonu.</li>
      </ol>
      <p class="tk-small tk-muted" style="margin:0">Link je lični: ko ga ima, vidi vaše rokove. Ako ga podijelite greškom, napravite novi.</p>
      <button type="button" class="tk-btn tk-btn-ghost tk-btn-sm" id="calendarReset" style="align-self:flex-start">${ICONS.refresh}<span>Napravi novi link</span></button>`;
  }

  $("calendarBody").addEventListener("click", async (event) => {
    try {
      if (event.target.closest("#calendarShow")) {
        renderCalendar((await api("/api/account/calendar")).url);
      } else if (event.target.closest("#calendarCopy")) {
        const input = $("calendarUrl");
        input.select();
        try {
          await navigator.clipboard.writeText(input.value);
        } catch {
          document.execCommand("copy");
        }
        showToast("Link je kopiran.", "success");
      } else if (event.target.closest("#calendarReset")) {
        if (!(await confirmDialog({ title: "Napraviti novi link?", message: "Stari link prestaje raditi; kalendar treba ponovo dodati s novim linkom.", confirmLabel: "Novi link" }))) return;
        renderCalendar((await api("/api/account/calendar/reset", { method: "POST" })).url);
        showToast("Napravljen je novi link.", "success");
      }
    } catch (error) {
      showToast(error.message, "error");
    }
  });

  /* ---------------------------------------------------------------- backup */

  $("backupNowBtn").innerHTML = `${ICONS.download}<span>Napravi backup sada</span>`;

  function renderBackups(items) {
    const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
    $("backupList").innerHTML = items.length
      ? `<div class="tk-list">${items.slice(0, 8).map((b) => `<div class="tk-list-item">
          <span class="tk-stat-icon ${b.type === "dokumenti" ? "is-amber" : ""}">${b.type === "dokumenti" ? ICONS.file : ICONS.shield}</span>
          <span class="tk-list-main"><span class="tk-list-title">${b.type === "dokumenti" ? "Baza + dokumenti" : "Baza"} · ${escapeHtml(formatDate(b.created_at, true))}</span><span class="tk-list-sub">${escapeHtml(b.name)} · ${size(b.size)}</span></span>
          <a class="tk-btn tk-btn-sm" href="/api/account/backups/${encodeURIComponent(b.name)}">${ICONS.download}<span>Preuzmi</span></a></div>`).join("")}</div>`
      : '<div class="tk-card-body tk-small tk-muted">Još nema backupa. Prvi nastaje noćas u 02:00 ili odmah dugmetom gore.</div>';
  }

  async function loadBackups() {
    renderBackups((await api("/api/account/backups")).items || []);
    $("backupCard").hidden = false;
  }

  async function createBackup(files, button) {
    button.disabled = true;
    try {
      const data = await api("/api/account/backups", { method: "POST", json: { files } });
      renderBackups(data.items || []);
      showToast(files ? "Backup baze i dokumenata je napravljen." : "Backup baze je napravljen.", "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.disabled = false;
    }
  }
  $("backupNowBtn").addEventListener("click", (e) => createBackup(false, e.currentTarget));
  $("backupFilesBtn").addEventListener("click", (e) => createBackup(true, e.currentTarget));

  /* ---------------------------------------------------------------- start */

  (async function init() {
    try {
      me = await api("/api/account");
    } catch (error) {
      $("accountStats").innerHTML = `<div class="tk-alert tk-alert-danger" style="grid-column:1/-1">${ICONS.alert}<div>${escapeHtml(error.message)}</div></div>`;
      return;
    }
    renderHero();
    renderStats();
    renderRecent();
    if (me.user.is_admin) {
      try {
        await loadAdmin();
      } catch (error) {
        showToast(error.message, "error");
      }
    }
  })();
})();
