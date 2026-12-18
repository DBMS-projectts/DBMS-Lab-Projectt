/* Hash router + role-based navigation. Exactly one view is visible at a time.
   The router only toggles the "view-off" class; each feature module keeps its
   own role gate (the `hidden` attribute), so the two compose: an element is on
   screen only when its module allows it AND the route selects it. */
import { on } from "./events.js";
import { state, isStaff } from "./state.js";
import { hasToken } from "./api.js?v=20261218-refreshswr";
import { $, el, setText } from "./ui.js";

const MEMBER_ROUTES = ["catalogue", "eresources", "loans", "reservations", "fines", "report", "requests", "profile"];
const STAFF_ROUTES = ["circulation", "catalogue", "eresources", "members", "fines", "reports", "studentreports", "requests", "students", "profile"];

const NAV = {
  guest: [["catalogue", "Catalogue"], ["eresources", "e-Resources"]],
  member: [["catalogue", "Catalogue"], ["eresources", "e-Resources"], ["loans", "My Books"], ["reservations", "Reservations"], ["fines", "Fines"], ["report", "Problem Report"], ["requests", "Book Requests"], ["profile", "Profile"]],
  staff: [["circulation", "Circulation"], ["catalogue", "Catalogue"], ["eresources", "e-Resources"], ["members", "Members"], ["fines", "Fines"], ["reports", "Problem Reports"], ["requests", "Book Request Management"], ["students", "Students"]]
};

/* Every element the router can switch, grouped or single. The member sections
   live inside #my-library and the desk sections inside #circulation; the
   wrappers are switched together with their active child. */
const ALL_VIEWS = [
  "view-catalogue", "view-not-found", "dashboard",
  "my-library", "view-loans", "view-reservations", "view-fines-member", "view-student-report", "view-library-requests",
  "view-profile",
  "circulation", "view-desk", "view-desk-fines", "view-reports", "view-student-reports", "view-request-management",
  "patron"
];

function routeViews(route) {
  switch (route) {
    case "catalogue": return ["view-catalogue"];
    case "eresources": return ["view-catalogue"];
    case "loans": return ["my-library", "view-loans"];
    case "reservations": return ["my-library", "view-reservations"];
    case "fines": return isStaff()
      ? ["circulation", "view-desk-fines"]
      : ["my-library", "view-fines-member"];
    case "profile": return ["view-profile"];
    case "circulation": return ["dashboard", "circulation", "view-desk"];
    case "reports": case "studentreports": return ["circulation", "view-student-reports", "view-reports"];
    case "report": return ["my-library", "view-student-report"];
    case "requests": return isStaff()
      ? ["circulation", "view-request-management"]
      : ["my-library", "view-library-requests"];
    case "members": case "students": return ["patron"];
    default: return ["view-not-found"];
  }
}

function allowedRoutes() {
  /* Refresh with a saved session: auth (/auth/me) is still loading, so
     state.me is null for a moment. Keep the hash route (e.g.
     #/circulation) instead of flashing the guest homepage, then
     bouncing back once auth resolves. Backend still enforces roles. */
  if (!state.me && hasToken()) return [...STAFF_ROUTES, ...MEMBER_ROUTES];
  if (!state.me) return ["catalogue", "eresources"];
  return isStaff() ? STAFF_ROUTES : MEMBER_ROUTES;
}

function defaultRoute() {
  if (!state.me && hasToken() && currentRoute()) return currentRoute();
  if (!state.me) return "catalogue";
  return isStaff() ? "circulation" : "loans";
}

export function currentRoute() {
  const match = window.location.hash.match(/^#\/([a-z]+)/);
  return match ? match[1] : "";
}

/* Every route name the app knows, across roles. A hash outside this set
   is a typo/dead link and gets the not-found view; a known route the
   current role may not open still falls back to that role's home. */
const KNOWN_ROUTES = [...new Set([...MEMBER_ROUTES, ...STAFF_ROUTES])];

let lastGuestGateAt = 0;

export function applyRoute() {
  let route = currentRoute();
  /* Guest deep link to a member/staff page (e.g. #/loans) used to
     silently land on the catalogue home with no explanation. Send
     them to the catalogue AND open Sign in, so the gate is clear. */
  if (route && KNOWN_ROUTES.includes(route)
      && !state.me && !hasToken()
      && route !== "catalogue" && route !== "eresources") {
    const now = Date.now();
    if (now - lastGuestGateAt > 1000) {
      lastGuestGateAt = now;
      setTimeout(() => $("sign-in-button")?.click(), 0);
    }
    if (window.location.hash !== "#/catalogue") {
      window.location.hash = "#/catalogue";
    }
    route = "catalogue";
  }
  if (route && !KNOWN_ROUTES.includes(route)) route = "not-found";
  else if (!allowedRoutes().includes(route)) route = defaultRoute();
  const on = new Set(routeViews(route));
  ALL_VIEWS.forEach(id => {
    const node = $(id);
    if (node) node.classList.toggle("view-off", !on.has(id));
  });
  document.querySelectorAll("#app-nav a").forEach(link => {
    const active = link.dataset.route === route || (route === "studentreports" && link.dataset.route === "reports");
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  return route;
}

function buildNav() {
  const nav = $("app-nav");
  nav.replaceChildren();
  const kind = !state.me ? "guest" : isStaff() ? "staff" : "member";
  NAV[kind].forEach(([route, label]) => {
    const link = el("a", null, label);
    link.href = "#/" + route;
    link.dataset.route = route;
    if (route !== "eresources") { nav.append(link); return; }
    /* e-Resources is a dropdown, like the central library menu: the main
       link opens the e-resources view, the submenu jumps straight to one
       of the five types. */
    const wrap = el("span", "nav-dropdown");
    const menu = el("span", "nav-submenu");
    ["e-Books", "e-Journals", "e-Magazines", "e-Newspapers", "e-Thesis"].forEach(type => {
      const item = el("a", null, type);
      item.href = "#/eresources/" + type;
      menu.append(item);
    });
    wrap.append(link, menu);
    nav.append(wrap);
  });
}

function fillProfile() {
  if (!state.me) return;
  setText($("profile-name"), state.me.fullName || "");
  setText($("profile-email"), state.me.email || "");
  setText($("profile-role"), state.me.role || "");
  /* Admin/staff may have no member record — hide the member ID line
     instead of showing "Library member ID —". */
  const memberLine = $("profile-member-line");
  const hasMemberId = state.me.memberId != null;
  if (memberLine) memberLine.hidden = !hasMemberId;
  setText($("profile-member"), hasMemberId ? String(state.me.memberId) : "");
}

export function initRouter() {
  buildNav();
  applyRoute();
  window.addEventListener("hashchange", applyRoute);
  on("auth:changed", () => {
    buildNav();
    fillProfile();
    /* Land signed-in users on their home route: a fresh login usually sits
       on the guest catalogue (or no route), and a route outside the role's
       set is never kept. auth:changed fires only on login/logout/expiry, so
       this never bounces a user who navigated deliberately. On sign-out,
       fall back to the guest catalogue. */
    const route = currentRoute();
    if (route && !KNOWN_ROUTES.includes(route)) {
      /* Unknown hash: keep the not-found view across auth changes. */
    } else if (state.me) {
      if (route === "" || route === "catalogue" || !allowedRoutes().includes(route)) {
        window.location.hash = "#/" + defaultRoute();
      }
    } else if (route && route !== "catalogue" && route !== "eresources") {
      window.location.hash = "#/catalogue";
    }
    applyRoute();
  });
}
