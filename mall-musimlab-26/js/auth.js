/*************************************************
 * MusimLab — Auth (Google Sign-In + sesi server)
 *
 * Cara kerja (v2):
 * 1. User klik butang Google Sign-In
 * 2. Google beri ID token (JWT)
 * 3. Token dihantar ke API (action "login")
 * 4. SERVER sahkan token dengan Google + semak email admin
 * 5. Server pulangkan sessionToken → disimpan, redirect admin
 * 6. Setiap simpan/padam bawa sessionToken; server tolak
 *    kalau sesi tamat/tidak sah → auto balik ke login
 *************************************************/

const Auth = (() => {

  /*************************************************
   * SESSION MANAGEMENT
   *************************************************/
  function saveSession(s) {
    localStorage.setItem(CONFIG.SESSION_KEY, JSON.stringify({
      email: s.email,
      name: s.name,
      picture: s.picture,
      sessionToken: s.sessionToken,
      loginAt: Date.now(),
      expiresAt: Number(s.expiresAt) || 0
    }));
  }

  function getSession() {
    try {
      const raw = localStorage.getItem(CONFIG.SESSION_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      // Sesi format lama (tiada sessionToken) atau tamat → buang
      if (!session.sessionToken || !session.expiresAt || Date.now() > session.expiresAt) {
        clearSession();
        return null;
      }
      return session;
    } catch (e) {
      clearSession();
      return null;
    }
  }

  function clearSession() {
    localStorage.removeItem(CONFIG.SESSION_KEY);
  }

  function isLoggedIn() {
    return !!getSession();
  }

  function getSessionToken() {
    const s = getSession();
    return s ? s.sessionToken : "";
  }

  /*************************************************
   * LOGIN PAGE — Init Google Button
   *************************************************/
  function initLoginPage() {
    if (isLoggedIn()) {
      window.location.href = CONFIG.ADMIN_URL;
      return;
    }

    if (typeof google === "undefined") {
      setTimeout(initLoginPage, 100);
      return;
    }

    google.accounts.id.initialize({
      client_id: CONFIG.GOOGLE_CLIENT_ID,
      callback: handleCredentialResponse,
      auto_select: false,
      cancel_on_tap_outside: true
    });

    google.accounts.id.renderButton(
      document.getElementById("googleSignInButton"),
      {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "pill",
        logo_alignment: "left",
        width: 320
      }
    );

    // Tunjuk mesej kalau datang sebab sesi tamat
    const reason = sessionStorage.getItem("musimlab_logout_reason");
    if (reason) {
      sessionStorage.removeItem("musimlab_logout_reason");
      showError(escapeHtml(reason));
    }
  }

  /*************************************************
   * HANDLE GOOGLE RESPONSE → sahkan di server
   *************************************************/
  async function handleCredentialResponse(response) {
    const errorEl = document.getElementById("errorMessage");
    const loadingEl = document.getElementById("loadingState");
    const btnWrapper = document.getElementById("googleSignInButton");

    errorEl.style.display = "none";
    btnWrapper.style.display = "none";
    loadingEl.style.display = "block";

    try {
      const res = await fetch(CONFIG.API_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "login", data: { idToken: response.credential } })
      });
      const result = await res.json();

      if (result && result.success && result.data && result.data.sessionToken) {
        saveSession(result.data);
        window.location.href = CONFIG.ADMIN_URL;
        return;
      }
      throw new Error((result && result.message) || "Login gagal.");
    } catch (e) {
      loadingEl.style.display = "none";
      btnWrapper.style.display = "flex";
      showError("❌ " + escapeHtml(e.message || "Login gagal. Cuba lagi."));
    }
  }

  function showError(msg) {
    const errorEl = document.getElementById("errorMessage");
    errorEl.innerHTML = msg;
    errorEl.style.display = "block";
  }

  function escapeHtml(v) {
    return String(v || "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }

  /*************************************************
   * ADMIN PAGE — Guard
   *************************************************/
  function guardAdminPage() {
    if (!isLoggedIn()) {
      window.location.href = CONFIG.LOGIN_URL;
      return false;
    }
    return true;
  }

  /** Dipanggil bila server kata sesi tak sah. */
  function handleUnauthorized(message) {
    clearSession();
    sessionStorage.setItem("musimlab_logout_reason", message || "Sesi tamat. Sila login semula.");
    window.location.href = CONFIG.LOGIN_URL;
  }

  /*************************************************
   * LOGOUT — batalkan sesi di server juga
   *************************************************/
  async function logout() {
    if (!confirm("Logout dari MusimLab Admin?")) return;

    const token = getSessionToken();
    clearSession();
    try {
      if (token) {
        await fetch(CONFIG.API_URL, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "logout", sessionToken: token })
        });
      }
    } catch (e) { /* abaikan — sesi tempatan dah dibuang */ }

    if (typeof google !== "undefined" && google.accounts) {
      google.accounts.id.disableAutoSelect();
    }
    window.location.href = CONFIG.LOGIN_URL;
  }

  /*************************************************
   * GET USER INFO
   *************************************************/
  function getUser() {
    const session = getSession();
    if (!session) return null;
    return { email: session.email, name: session.name, picture: session.picture };
  }

  /*************************************************
   * AUTO INIT
   *************************************************/
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoInit);
  } else {
    autoInit();
  }

  function autoInit() {
    const path = window.location.pathname;
    if (path.endsWith("/mall-musimlab-26/") ||
        path.endsWith("/mall-musimlab-26/index.html")) {
      initLoginPage();
    }
  }

  return {
    isLoggedIn,
    getUser,
    getSessionToken,
    handleUnauthorized,
    logout,
    guardAdminPage,
    clearSession
  };

})();
