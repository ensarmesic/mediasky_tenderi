const currentUsernameEl = document.getElementById("currentUsername");
const passwordForm = document.getElementById("passwordForm");
const passwordMsg = document.getElementById("passwordMsg");

const usersCard = document.getElementById("usersCard");
const dashboardCard = document.getElementById("dashboardCard");
const userForm = document.getElementById("userForm");
const userMsg = document.getElementById("userMsg");
const usersBody = document.getElementById("usersBody");
const maxUsersValueEl = document.getElementById("maxUsersValue");
const statUsersTotal = document.getElementById("statUsersTotal");
const statUsersActive = document.getElementById("statUsersActive");
const statTenders = document.getElementById("statTenders");
const statTenderRows = document.getElementById("statTenderRows");
const statNetTotal = document.getElementById("statNetTotal");
const recentUpdatesBody = document.getElementById("recentUpdatesBody");
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;
let currentMe = null;

function setMsg(el, text, ok = false) {
  if (!el) return;
  el.hidden = false;
  el.textContent = text;
  el.classList.toggle("ok", ok);
  el.classList.toggle("err", !ok);
  if (typeof window.showToast === "function") {
    window.showToast(text, ok ? "success" : "warn", ok ? 2400 : 2800);
  }
}

function clearMsg(el) {
  if (!el) return;
  el.hidden = true;
  el.textContent = "";
  el.classList.remove("ok", "err");
}

function formatDate(value) {
  if (!value) return "-";
  const text = String(value);
  const d = new Date(text.includes("T") ? text : text.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("bs-BA");
}

function formatBam(value) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const fixed = abs.toFixed(2);
  const parts = fixed.split(".");
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const decPart = parts[1] || "00";
  return `${sign}${intPart},${decPart} KM`;
}

function formatHistoryScope(value) {
  if (value === "app_state") return "Tender";
  return String(value || "-");
}

async function fetchMe() {
  const response = await fetch("/api/me");
  if (!response.ok) throw new Error("auth");
  return response.json();
}

async function loadUsers() {
  const response = await fetch("/api/users");
  if (!response.ok) return;
  const data = await response.json();
  if (maxUsersValueEl && typeof data.max_users === "number") {
    maxUsersValueEl.textContent = String(data.max_users);
  }
  if (!usersBody) return;
  usersBody.innerHTML = "";
  (data.items || []).forEach((item) => {
    const tr = document.createElement("tr");
    const tdUser = document.createElement("td");
    tdUser.textContent = String(item.username || "");
    const tdRole = document.createElement("td");
    tdRole.textContent = item.is_admin ? "Admin" : "Korisnik";
    const tdStatus = document.createElement("td");
    tdStatus.innerHTML = `<span class="user-status${item.is_active ? " is-active" : " is-inactive"}">${item.is_active ? "Aktivan" : "Neaktivan"}</span>`;
    const tdCreated = document.createElement("td");
    tdCreated.textContent = formatDate(item.created_at);
    const tdAction = document.createElement("td");
    tdAction.className = "user-pass-cell";
    const tdAdminActions = document.createElement("td");
    tdAdminActions.className = "user-admin-actions-cell";
    const actionWrap = document.createElement("div");
    actionWrap.className = "user-pass-wrap";

    const passwordInput = document.createElement("input");
    passwordInput.className = "user-pass-input";
    passwordInput.type = "password";
    passwordInput.minLength = 4;
    passwordInput.placeholder = "Nova lozinka";

    const saveBtn = document.createElement("button");
    saveBtn.className = "user-pass-btn";
    saveBtn.type = "button";
    saveBtn.textContent = "Promijeni";
    saveBtn.addEventListener("click", async () => {
      clearMsg(userMsg);
      const newPassword = passwordInput.value;
      if (newPassword.length < 4) {
        setMsg(userMsg, "Nova lozinka mora imati najmanje 4 znaka.");
        return;
      }
      const res = await fetch("/api/admin/change-user-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: item.id,
          new_password: newPassword,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.error === "user_not_found") {
          setMsg(userMsg, "Korisnik nije pronadjen.");
        } else if (err.error === "password_too_short") {
          setMsg(userMsg, "Nova lozinka mora imati najmanje 4 znaka.");
        } else {
          setMsg(userMsg, "Promjena lozinke nije uspjela.");
        }
        return;
      }
      passwordInput.value = "";
      setMsg(userMsg, `Lozinka promijenjena za korisnika: ${item.username}.`, true);
    });

    const adminActionsWrap = document.createElement("div");
    adminActionsWrap.className = "user-admin-actions-wrap";

    const toggleBtn = document.createElement("button");
    toggleBtn.className = "user-admin-btn";
    toggleBtn.type = "button";
    toggleBtn.textContent = item.is_active ? "Deaktiviraj" : "Aktiviraj";
    toggleBtn.addEventListener("click", async () => {
      clearMsg(userMsg);
      const nextActive = !item.is_active;
      const question = nextActive
        ? `Aktivirati korisnika "${item.username}"?`
        : `Deaktivirati korisnika "${item.username}"?`;
      if (!window.confirm(question)) return;
      const res = await fetch("/api/admin/toggle-user-active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: item.id,
          is_active: nextActive,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.error === "cannot_deactivate_self") {
          setMsg(userMsg, "Ne mozes deaktivirati svoj korisnicki nalog.");
        } else if (err.error === "cannot_deactivate_last_admin") {
          setMsg(userMsg, "Mora ostati barem jedan aktivan admin.");
        } else {
          setMsg(userMsg, "Promjena statusa korisnika nije uspjela.");
        }
        return;
      }
      setMsg(userMsg, `Status korisnika "${item.username}" je promijenjen.`, true);
      await loadUsers();
      await loadDashboard();
    });

    const resetBtn = document.createElement("button");
    resetBtn.className = "user-admin-btn user-admin-btn--danger";
    resetBtn.type = "button";
    resetBtn.textContent = "Reset podataka";
    resetBtn.addEventListener("click", async () => {
      clearMsg(userMsg);
      if (!window.confirm(`Obrisati sve podatke za korisnika "${item.username}"?`)) return;
      const res = await fetch("/api/admin/reset-user-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: item.id }),
      });
      if (!res.ok) {
        setMsg(userMsg, "Reset korisnickih podataka nije uspio.");
        return;
      }
      setMsg(userMsg, `Podaci korisnika "${item.username}" su obrisani.`, true);
      await loadDashboard();
    });

    adminActionsWrap.appendChild(toggleBtn);
    adminActionsWrap.appendChild(resetBtn);

    actionWrap.appendChild(passwordInput);
    actionWrap.appendChild(saveBtn);
    tdAction.appendChild(actionWrap);
    tdAdminActions.appendChild(adminActionsWrap);
    tr.appendChild(tdUser);
    tr.appendChild(tdRole);
    tr.appendChild(tdStatus);
    tr.appendChild(tdCreated);
    tr.appendChild(tdAction);
    tr.appendChild(tdAdminActions);
    usersBody.appendChild(tr);
  });
}

async function loadDashboard() {
  if (!dashboardCard) return;
  const response = await fetch("/api/admin/dashboard");
  if (!response.ok) return;
  const data = await response.json();
  if (statUsersTotal) statUsersTotal.textContent = String(data.users_total ?? 0);
  if (statUsersActive) statUsersActive.textContent = String(data.users_active ?? 0);
  if (statTenders) statTenders.textContent = String(data.total_tenders ?? 0);
  if (statTenderRows) statTenderRows.textContent = String(data.total_tender_rows ?? 0);
  if (statNetTotal) statNetTotal.textContent = formatBam(data.total_net_amount ?? 0);
  if (!recentUpdatesBody) return;
  recentUpdatesBody.innerHTML = "";
  const items = Array.isArray(data.last_updates) ? data.last_updates : [];
  if (items.length === 0) {
    const tr = document.createElement("tr");
    tr.innerHTML = "<td colspan=\"3\">Nema zabiljezenih izmjena.</td>";
    recentUpdatesBody.appendChild(tr);
    return;
  }
  items.forEach((item) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${String(item.username || "-")}</td>
      <td>${formatHistoryScope(item.scope)}</td>
      <td>${formatDate(item.created_at)}</td>
    `;
    recentUpdatesBody.appendChild(tr);
  });
}

if (passwordForm) {
  passwordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMsg(passwordMsg);
    const currentPassword = document.getElementById("currentPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    if (newPassword !== confirmPassword) {
      setMsg(passwordMsg, "Nova lozinka i potvrda nisu iste.");
      return;
    }

    const response = await fetch("/api/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
    if (!response.ok) {
      setMsg(passwordMsg, "Nije uspjelo. Provjeri trenutnu lozinku.");
      return;
    }
    passwordForm.reset();
    setMsg(passwordMsg, "Lozinka uspjesno promijenjena.", true);
  });
}

if (userForm) {
  userForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMsg(userMsg);
    const username = document.getElementById("newUsername").value.trim();
    const password = document.getElementById("newUserPassword").value;
    const isAdmin = document.getElementById("newUserAdmin").checked;
    if (!USERNAME_RE.test(username)) {
      setMsg(userMsg, "Korisnicko ime: 3-32 znaka (slova, brojevi, ., -, _).");
      return;
    }
    if (password.length < 4) {
      setMsg(userMsg, "Lozinka mora imati najmanje 4 znaka.");
      return;
    }
    const response = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, is_admin: isAdmin }),
    });
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      if (err.error === "username_exists") {
        setMsg(userMsg, "Korisnicko ime vec postoji.");
      } else if (err.error === "invalid_username" || err.error === "invalid_username_format") {
        setMsg(userMsg, "Korisnicko ime: 3-32 znaka (slova, brojevi, ., -, _).");
      } else if (err.error === "password_too_short") {
        setMsg(userMsg, "Lozinka mora imati najmanje 4 znaka.");
      } else if (err.error === "max_users_reached") {
        setMsg(userMsg, `Dostignut je maksimalan broj korisnika (${err.max_users || 10}).`);
      } else {
        setMsg(userMsg, "Dodavanje korisnika nije uspjelo.");
      }
      return;
    }
    userForm.reset();
    setMsg(userMsg, "Korisnik je dodat.", true);
    await loadUsers();
    await loadDashboard();
  });
}

async function bootstrapAccount() {
  try {
    currentMe = await fetchMe();
    if (currentUsernameEl) currentUsernameEl.textContent = currentMe.username || "-";
    if (currentMe.is_admin && usersCard) {
      usersCard.hidden = false;
      if (dashboardCard) dashboardCard.hidden = false;
      await loadUsers();
      await loadDashboard();
    }
  } catch {
    window.location.href = "/login";
  }
}

bootstrapAccount();

// Podsjetnici e-mailom
const notifyForm = document.getElementById("notifyForm");
if (notifyForm) {
  const emailInput = document.getElementById("notifyEmail");
  const enabledInput = document.getElementById("notifyEnabled");
  fetch("/api/me/notifications", { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data) return;
      emailInput.value = data.notify_email || "";
      enabledInput.checked = !!data.reminders_enabled;
    })
    .catch(() => {});
  notifyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const response = await fetch("/api/me/notifications", {
      method: "PUT",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ notify_email: emailInput.value.trim() || null, reminders_enabled: enabledInput.checked }),
    }).catch(() => null);
    const data = response ? await response.json().catch(() => ({})) : {};
    if (response && response.ok) {
      window.showToast?.("Podešavanja obavještenja su sačuvana.", "success");
    } else {
      window.showToast?.(data.message || "Čuvanje nije uspjelo.", "warn", 3500);
    }
  });
}
