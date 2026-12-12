/* LIMS theme picker: applies the saved theme before first paint
   (loaded in <head>, no defer), persists the choice, and on a first
   visit follows the device colour scheme. */
(function () {
  var KEY = "lims-theme";
  var THEMES = ["emerald", "dark", "midnight", "sepia", "purple", "ocean"];
  var META = { emerald: "#087f5b", dark: "#0e1713", midnight: "#0a1122",
               sepia: "#92400e", purple: "#211740", ocean: "#05262c" };

  function saved() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function initial() {
    var s = saved();
    if (THEMES.indexOf(s) !== -1) return s;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark" : "emerald";
  }
  function apply(name, persist) {
    if (THEMES.indexOf(name) === -1) name = "emerald";
    document.documentElement.setAttribute("data-theme", name);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", META[name]);
    if (persist) { try { localStorage.setItem(KEY, name); } catch (e) {} }
    var select = document.getElementById("theme-select");
    if (select && select.value !== name) select.value = name;
  }

  apply(initial(), false);

  document.addEventListener("DOMContentLoaded", function () {
    apply(document.documentElement.getAttribute("data-theme"), false);
    var select = document.getElementById("theme-select");
    if (select) select.addEventListener("change", function () { apply(select.value, true); });
    requestAnimationFrame(function () {
      document.documentElement.classList.add("theme-ready");
    });
  });
})();
