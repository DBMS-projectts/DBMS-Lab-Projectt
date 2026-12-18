/* Runs in <head> before first paint: if a persistent login token
   exists, mark the page so CSS hides the guest "Sign in" button until
   auth.js restores the cached user — no guest-header flash. Legacy
   sessionStorage sessions are migrated to localStorage here too. */
(function () {
  try {
    for (const key of ["limsAuth", "limsMe"]) {
      if (!window.localStorage.getItem(key)) {
        const legacy = window.sessionStorage.getItem(key);
        if (legacy) {
          window.localStorage.setItem(key, legacy);
          window.sessionStorage.removeItem(key);
        }
      }
    }
    if (window.localStorage.getItem("limsAuth")) {
      document.documentElement.dataset.auth = "restoring";
    }
  } catch (_) { /* storage unavailable: guest paint as before */ }
})();
