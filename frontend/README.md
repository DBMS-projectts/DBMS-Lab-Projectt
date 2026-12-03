# LIMS frontend

Static, framework-free frontend: HTML + CSS + native ES modules. No build step.

## Run

ES modules need http (not `file://`). The backend allows the origins
`http://localhost:5500` and `http://127.0.0.1:5500`, so serve on port 5500:

```bash
cd frontend
npm run serve            # python3 -m http.server 5500
# or VS Code "Live Server" (port 5500)
```

Open http://127.0.0.1:5500 with the backend running on port 8080.

## Configure

Default API: `http://localhost:8080/api`. To change it, add a classic script
**before** `js/main.js` in `index.html`:

```html
<script>window.LIMS_API_BASE = "https://lims.example.edu/api"; window.LIMS_ENV_LABEL = "Staging";</script>
```

Then add that origin to `connect-src` in the Content-Security-Policy `<meta>` in
`index.html`. An empty `LIMS_ENV_LABEL` hides the badge in the top bar. Note: the
CSP blocks the script that Live Server injects for auto-reload; reload manually
or remove the `<meta>` locally while developing.

## Layout

```
index.html
css/   tokens.css  base.css  layout.css  components.css  ai-chat.css
js/
  main.js          wires modules together (no page imports another page)
  config.js        API base, environment label, constants
  api.js           fetch wrapper, UTF-8 Basic token, session storage, ApiError
  events.js        tiny pub/sub  (auth:changed, auth:expired, catalogue:reload, patron:*)
  state.js         who is signed in (isStaff(), isSignedIn())
  ui.js            DOM helpers (el, textRow, fillSelect, withBusy, debounce ...)
  auth.js          role panels, login/logout, session restore/expiry
  catalogue.js     search, cards, "Show more", staff delete
  book-admin.js    staff "Add a book" form + author picker
  dashboard.js     staff statistics
  ai-chat.js       floating assistant
  patron/          analytics, departments, students, linking, import, index
tests/             jsdom smoke tests (one scenario per file)
```

Rules: data is written with `textContent` (never `innerHTML`); colours/sizes come
from `css/tokens.css`; a new page = one module exporting `init…()` and `refresh…()`,
registered in `main.js`.

## Test

```bash
npm install
npm test
```

Runs real modules against `index.html` in jsdom with a mocked API: guest view,
staff session (UTF-8 login, safe rendering, paging, sorting, debounce, logout),
role-panel mismatch, wrong password, session restore and expiry.
