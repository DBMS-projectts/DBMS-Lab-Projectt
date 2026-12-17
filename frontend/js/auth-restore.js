/* Runs in <head> before first paint: if a session token survived the
   reload, mark the page so CSS hides the guest "Sign in" button until
   auth.js restores the cached user — no guest-header flash. */
(function () {
  try {
    if (window.sessionStorage.getItem("limsAuth")) {
      document.documentElement.dataset.auth = "restoring";
    }
  } catch (_) { /* storage unavailable: guest paint as before */ }
})();
