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
