/* LIMS theme picker: applies the saved theme before first paint
   (loaded in <head>, no defer), persists the choice, and on a first
   visit follows the device colour scheme. */
(function () {
  var KEY = "lims-theme";
  var THEMES = ["emerald", "dark", "midnight", "sepia", "purple", "ocean"];
  var META = { emerald: "#087f5b", dark: "#0e1713", midnight: "#0a1122",
               sepia: "#92400e", purple: "#211740", ocean: "#05262c" };
  var LABELS = { emerald: "Emerald", dark: "Dark", midnight: "Midnight",
                 sepia: "Sepia Library", purple: "Royal Purple", ocean: "Ocean Teal" };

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
    var current = document.getElementById("theme-current");
    if (current) current.textContent = LABELS[name];
    var options = document.querySelectorAll(".theme-option[data-theme-value]");
    Array.prototype.forEach.call(options, function (option) {
      var active = option.getAttribute("data-theme-value") === name;
      option.classList.toggle("is-active", active);
      option.setAttribute("aria-selected", active ? "true" : "false");
    });
  }

  apply(initial(), false);

  document.addEventListener("DOMContentLoaded", function () {
    apply(document.documentElement.getAttribute("data-theme"), false);
    var picker = document.getElementById("theme-picker");
    var button = document.getElementById("theme-picker-button");
    var menu = document.getElementById("theme-menu");
    var options = menu ? Array.prototype.slice.call(menu.querySelectorAll(".theme-option")) : [];
    function isOpen() { return menu && !menu.hidden; }
    function setOpen(open, focusActive) {
      if (!button || !menu) return;
      menu.hidden = !open;
      button.setAttribute("aria-expanded", open ? "true" : "false");
      picker.classList.toggle("is-open", open);
      if (open && focusActive) {
        var active = menu.querySelector(".theme-option.is-active") || options[0];
        if (active) active.focus();
      }
    }
    function choose(option) {
      if (!option) return;
      apply(option.getAttribute("data-theme-value"), true);
      setOpen(false, false);
      if (button) button.focus();
    }
    if (button && menu) {
      button.addEventListener("click", function () { setOpen(!isOpen(), false); });
      button.addEventListener("keydown", function (event) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); setOpen(true, true);
        } else if (event.key === "Escape" && isOpen()) {
          event.preventDefault(); setOpen(false, false);
        }
      });
      options.forEach(function (option, index) {
        option.addEventListener("click", function () { choose(option); });
        option.addEventListener("keydown", function (event) {
          var next = null;
          if (event.key === "ArrowDown") next = options[(index + 1) % options.length];
          else if (event.key === "ArrowUp") next = options[(index - 1 + options.length) % options.length];
          else if (event.key === "Home") next = options[0];
          else if (event.key === "End") next = options[options.length - 1];
          else if (event.key === "Escape") { event.preventDefault(); setOpen(false, false); button.focus(); return; }
          else if (event.key === "Tab") { setOpen(false, false); return; }
          if (next) { event.preventDefault(); next.focus(); }
        });
      });
      document.addEventListener("pointerdown", function (event) {
        if (isOpen() && picker && !picker.contains(event.target)) setOpen(false, false);
      });
    }
    requestAnimationFrame(function () {
      document.documentElement.classList.add("theme-ready");
    });
  });
})();
