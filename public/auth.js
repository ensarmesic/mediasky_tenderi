const logoutBtn = document.getElementById("logoutBtn");

let toastTimer = null;

function ensureToastHost() {
  let host = document.getElementById("appToastHost");
  if (!host) {
    host = document.createElement("div");
    host.id = "appToastHost";
    host.className = "toast-host";
    document.body.appendChild(host);
  }
  return host;
}

window.showToast = function showToast(message, type = "info", timeout = 2200) {
  const host = ensureToastHost();
  host.innerHTML = "";
  const toast = document.createElement("div");
  toast.className = `toast toast--${type}`;
  toast.textContent = String(message || "");
  host.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.add("is-visible");
  });
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(() => {
    toast.classList.remove("is-visible");
    setTimeout(() => {
      if (toast.parentElement === host) {
        host.removeChild(toast);
      }
    }, 180);
  }, Math.max(1200, Number(timeout) || 2200));
};

if (logoutBtn) {
  logoutBtn.addEventListener("click", async () => {
    logoutBtn.disabled = true;
    try {
      await fetch("/api/logout", { method: "POST" });
    } catch {
      // Ignore network errors and still redirect.
    } finally {
      window.location.href = "/login";
    }
  });
}
