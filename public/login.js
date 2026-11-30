const loginForm = document.getElementById("loginForm");
const loginError = document.getElementById("loginError");
const submitBtn = document.getElementById("loginSubmitBtn");
const logoImg = document.getElementById("loginLogo");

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

    if (loginError) {
      loginError.hidden = true;
      loginError.textContent = "Pogresno korisnicko ime ili lozinka.";
    }
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Prijava...";
    }

    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        if (err.error === "account_inactive") {
          showLoginError("Ovaj korisnicki nalog je deaktiviran.");
        } else if (err.error === "too_many_attempts") {
          showLoginError("Previse pokusaja prijave. Pokusajte ponovo za minutu.");
        } else {
          showLoginError("Pogresno korisnicko ime ili lozinka.");
        }
        return;
      }

      window.location.href = "/index.html";
    } catch {
      showLoginError("Greska veze. Pokusajte ponovo.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Prijavi se";
      }
    }
  });
}
