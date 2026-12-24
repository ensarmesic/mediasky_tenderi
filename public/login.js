const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const submitBtn = document.getElementById("loginSubmitBtn");
const logoImg = document.getElementById("loginLogo");

// Staging traka sa servera: stranica počinje tačno ispod nje (vidi --tk-top u app-shell.css).
(function fitStagingBanner() {
  const banner = document.querySelector('body > div[style*="z-index:999999"]');
  if (!banner) return;
  const fit = () => document.body.style.setProperty("--tk-top", banner.offsetHeight + "px");
  fit();
  window.addEventListener("resize", fit);
})();

if (logoImg) {
  logoImg.addEventListener("error", () => {
    logoImg.style.display = "none";
  });
}

function showLoginError(message) {
  if (!loginError) return;
  loginError.textContent = message;
  loginError.hidden = false;
}

if (loginForm) {
  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement)) return;

    const formData = new FormData(event.target);
    const username = String(formData.get("username") || "").trim();
    const password = String(formData.get("password") || "");

    if (loginError) loginError.hidden = true;
    if (!username || !password) {
      showLoginError("Unesite korisničko ime i lozinku.");
      return;
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Prijava…";
    }

    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ username, password }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        if (err.error === "account_inactive") {
          showLoginError("Ovaj korisnički nalog je deaktiviran.");
        } else if (response.status === 429) {
          showLoginError("Previše pokušaja prijave. Pokušajte ponovo za minutu.");
        } else {
          showLoginError("Pogrešno korisničko ime ili lozinka.");
        }
        return;
      }

      window.location.href = "/dashboard";
    } catch {
      showLoginError("Greška veze. Pokušajte ponovo.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Prijavi se";
      }
    }
  });
}
