# Phase 4b - UI restructure (no backend or endpoint changes)

Every API call, payload and feature from Phase 4a is unchanged. Only the
presentation layer moved:

- **Sign-in dialog.** The role-card panel picker and the always-visible login
  wall are gone. The top bar carries a **Sign in** button that opens a native
  `<dialog>` with Student | Teacher | Administrator tabs; the last tab is
  remembered in `localStorage` (`limsPanel`). Create account / Forgot password
  links render only on the Student and Teacher tabs (staff accounts are
  admin-created, so the Administrator tab never offers self-registration).
- **Create account stepper.** Registration is now a 3-step stepper inside the
  dialog (1 IIUC email -> 2 code -> 3 full name + set password). The verify
  request is byte-for-byte the old payload; email and code from steps 1-2 ride
  in hidden fields of the step-3 form. Forgot password keeps its two-step flow
  in the same dialog.
- **Password tools.** Show/hide toggle and a Caps Lock warning on the login
  password. Rejected credentials now show one short line, "Email ba password
  bhul."; wrong-panel and server errors keep their detail.
- **Hero first.** Guests land on the catalogue, not a login wall: the search
  box moved into the hero, the `▤` placeholder icon is removed, the heading is
  capped at ~48px, the redundant eyebrow labels ("SIGN IN", "LIBRARY
  OPERATIONS", section eyebrows) and the duplicated hint text are gone, and
  the auth status line only ever shows real status/errors. Category chips
  (derived from the loaded books) filter the catalogue client-side, and a
  stats line reports the loaded book count (plus available copies when the
  payload carries them).
- **Hash router + role navigation** (new `js/router.js`). Routes:
  `#/catalogue` (everyone); members `#/loans`, `#/reservations`, `#/fines`,
  `#/profile`; staff `#/circulation`, `#/catalogue`, `#/members`, `#/fines`,
  `#/reports`, `#/students`. One view at a time; the top-bar nav is rebuilt per
  role. Defaults after login: members -> `#/loans`, staff -> `#/circulation`.
  The router toggles a `view-off` class while feature modules keep their own
  `hidden` role gates, so the two compose. Existing sections map as:
  dashboard -> circulation home, Add-a-book -> staff catalogue view,
  patron -> `#/members` and `#/students`, circulation desk split into desk /
  fines / reports sub-views, My Library split into loans / reservations /
  fines sub-views, plus a read-only profile view.
- **Book cards.** Availability badge ("Available X of Y") renders when a book
  object carries copy data (`availableCopies`/`totalCopies` or a `copies`
  array); the current catalogue payload has no copy fields, so no badge is
  shown until the API provides them. Member Reserve behaviour is unchanged.
- **Polish.** Toast notifications for success actions (reserve, issue, return,
  renew, fine pay/waive, reservation cancel, book added, register/reset,
  unlink); errors stay inline. The two `window.confirm()` calls (book delete,
  member unlink) now use a styled confirm `<dialog>` (`confirmAction` in
  `js/ui.js`). Catalogue shows skeleton cards while loading; empty states get
  actions ("Kono loan nai" + a Boi khujo link on the loans view, a Clear
  search button on the catalogue). Auth-area links/buttons and nav links have
  >= 44px tap targets; focus-visible styles are unchanged.
- **Tests.** Suite extended to 10 tests: dialog tabs + admin link hiding +
  localStorage tab memory, password toggle + Caps Lock, the register stepper
  against the mocked endpoints, member routing (default `#/loans`, one view
  at a time, staff routes unreachable), staff landing on `#/circulation`, and
  the shortened wrong-password error. `tests/harness.mjs` gained
  `localStorage`/`location` globals plus `openSignIn` / `viewShown` helpers.

# Integration - Phase 4 features ported onto the 4a structure

The 4a zip was refactored from the pre-Phase-4 frontend. The merged Phase 4
features (PR #43) were ported into the module structure instead of being
dropped:

- `catalogue.js`: guests load `/public/books` (signed-in users keep `/books`);
  member Reserve button on cards, emitting `my-library:reload`.
- `ai-chat.js`: guests post to `/ai/public-chat`; the login-first block is gone.
- `auth.js` + `index.html`: Create-account and Forgot-password two-step
  email-code forms (Phase 2 endpoints), shown via `showAuthForm`.
- New `js/my-library.js` (my loans / fines / reservations + cancel) and
  `js/circulation.js` (desk issue/return/renew, fine lookup with cash payment
  and reasoned waiver, reports viewer + CSV via `apiBlob`), wired in `main.js`.
- Tests: the guest test now expects the public catalogue; the staff harness
  routes the circulation refresh endpoints. The other 5 tests are unchanged.

# Phase 4a - frontend refactor (no new features)

## Replaced
`app.js`, `patron.js`, `ai-chat.js`, `style.css` -> `js/*`, `js/patron/*`, `css/*`.
Delete the four old files when you copy this folder over `frontend/`.
All element IDs used by the old code are unchanged.

## Structure
- 3 global-variable scripts -> 15 ES modules; no globals, no `window.loadPatronSection`.
- Minified 30-line stylesheet -> 5 readable files driven by CSS variables.
- AI widget CSS moved out of a runtime `<style>` injection (required by the CSP).

## Fixes
- Bangla / non-Latin-1 passwords no longer crash login (`btoa` -> UTF-8 token).
- Expired/invalid session (401 with a token) now signs the user out with a message.
- Guests see "Sign in to browse the catalogue." instead of "HTTP 401".
- Catalogue shows 24 books at a time with "Show more".
- Department search is debounced (300 ms); submit buttons are disabled while saving.
- Patron section no longer makes an extra `/auth/me` call; it follows the signed-in role.
- Staff-only form options (categories, publishers, authors) load only for staff.

## Accessibility / UX
- Visible keyboard focus, skip link, `prefers-reduced-motion` respected.
- Sortable table headers are real buttons with `aria-sort`; tables have captions,
  `scope="col"`, and scroll horizontally on small screens.
- AI chat: dialog role, `aria-expanded`, live log, Escape closes.
- Smallest text 12px (was 10-11px); all text pairs measured >= 5.1:1 contrast.
- Unstyled buttons (pager, link panel) now use the shared button styles.
- Environment badge is configurable instead of the hard-coded "Local development".

## Security
- Content-Security-Policy meta: self-only scripts/styles, API origin whitelisted.
- Still `textContent` only. (Basic-auth-in-sessionStorage remains until Phase 2 adds tokens.)

## Not changed
Look and feel, copy, API calls, and the role-panel behaviour are the same.
The AI chips/greeting stay in Banglish (product choice).

## Suggested CI job (add to .github/workflows)
```yaml
  frontend:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: frontend } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci || npm install
      - run: npm test
```

# My loans redesign (member view)

The My loans view now follows the supplied page design, wired to the real
APIs instead of sample data:

- **Summary stats** above the table: active loans (with the member-type
  maximum, e.g. "Active loans (max 4)" for students), due within 3 days,
  overdue, and outstanding fines (from `GET /api/fines/my`).
- **Status badges** computed from each loan's due date: "On time",
  "Due in N days" / "Due today", "Overdue by N days". Renewals read "X of 2".
- **Active / History tabs.** Active loans come from `GET /api/borrowings/my`;
  the history tab lists returned loans from `GET /api/members/my-history`
  (normalised from its JDBC column names). A history failure only empties
  the history tab, never the page.
- **Borrowing-rule cards** (limits per member type, renewals, late returns).
  Limits and loan period are filled from the signed-in member's type.
- Dates render as "04 Dec 2026". There is no member Renew button: renewal
  stays a circulation-desk action (`POST /api/borrowings/{id}/renew` is
  staff-only), and the renewals card says so.
