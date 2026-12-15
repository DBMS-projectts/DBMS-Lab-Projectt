# Library Information Management System (LIMS)

A university DBMS project built with MySQL 8, Java 17, Spring Boot, and a responsive HTML/CSS/JavaScript frontend.

## Modules

- Book catalogue: search, create, update and delete APIs, with author and
  category/publisher/availability filters plus paged advanced search
- E-resources: separate e-Books, e-Journals, e-Magazines, e-Newspapers and e-Thesis catalogue categories; `contentUrl` should point to a stable record/DOI landing page, while optional `downloadUrl` may point to an authorized full-text file
- Authors, categories and publishers: lookup and management APIs
- Book copies: inventory by accession number, copy status and condition
- Members: registration, CSV bulk import from admission data, borrowing
  history and library clearance
- University patrons: dynamic departments, a university-wide student
  directory, staged Excel/CSV import with preview and error reports,
  member linking and department analytics (see `docs/PATRON_MODULE.md`)
- Borrowing: issue, renewal and return through transactional stored procedures
- Borrow requests: members request an available book from the catalogue;
  staff approve at the circulation desk (issuing through the Issue form)
  or reject, with the request tracked in the member panel
- Student reports: students submit a report (text or PDF/DOC/DOCX/TXT
  attachment); staff triage it as Not solved / Read / Solved in the
  single Reports inbox
- Request & Feedback: students and teachers request a new book or report
  a library issue and track it as Waiting for admin review / Approved /
  Rejected by Admin (with the admin's reason) / Automatically Rejected
  (abuse moderation); staff decide from Request Management with a full
  append-only history
- Reservations: create, list, cancel, queue positions, fulfilment, expiry
  and a ready-for-pickup list
- Fines and payments: balance view, payment procedure, full/partial waivers
- Dashboard and reports: library statistics, report endpoints and CSV export
- Authentication: email/password login with BCrypt hashes and role-based
  authorization (ADMIN, LIBRARIAN, MEMBER, STUDENT, TEACHER, GENERAL),
  email-code self-registration for university domains (students
  `@ugrad.iiuc.ac.bd`, teachers/staff `@iiuc.ac.bd`), code-based password
  reset, and a login throttle (5 failed attempts lock an account for
  10 minutes)
- Public catalogue and guest AI: anyone can browse/search the collection
  and ask the assistant about books and rules without an account
  (strict per-IP limit); members get a personal panel (loans, fines,
  reservations) and staff get a circulation desk in the frontend
- Audit log of all write operations
- AI library assistant: chat box that finds books, shows a member's own loans and fines,
  recommends books and explains library rules (`POST /api/ai/chat`; Gemini
  `gemini-3.5-flash`, needs the `AI_API_KEY` environment variable)

## Technology

- MySQL 8
- Java 17 and Spring Boot 3 (Maven)
- HTML, CSS and JavaScript
- Postman and MySQL Workbench
- GitHub Actions for backend verification

## Quick start

1. For a fresh database, run **`database/setup.sql`** (as root, in MySQL
   Workbench or with `mysql -u root -p < database/setup.sql`). It builds the
   complete `lims_db` in one file — schema, seed, views, stored procedures,
   triggers and migrations 002-025 in order — and creates the `lims` app
   user. Nothing else is needed; skip to step 2.
   - To run the scripts manually instead, use this order: `schema.sql`,
     `seed.sql`, `views.sql`, `procedures.sql`, `triggers.sql`, then
     migrations `002`, `003`, `004`, `005`, `006`, `007`, `008`
     (`database/migrations/008_remove_import_error_raw_data.sql`), `009`
     (`database/migrations/009_add_all_iiuc_departments.sql`) and `010`
     (`database/migrations/010_payment_waiver_reason.sql`), then `011`
     (`database/migrations/011_issue_renew_rule_enforcement.sql`), then `012`
     (`database/migrations/012_fine_payment_audit.sql`), then `013`
     (`database/migrations/013_email_verifications.sql`), `014`
     (`database/migrations/014_add_book_resource_links.sql`), `015`
     (`database/migrations/015_add_user_profile_fields.sql`), `016`
     (`database/migrations/016_add_eresource_categories.sql`), `017`
     (`database/migrations/017_reservation_queue_on_issue.sql`), `018`
     (`database/migrations/018_student_reports.sql`), `019`
     (`database/migrations/019_bba_full_form.sql`), `020`
     (`database/migrations/020_book_cover_upload.sql`), `021`
     (`database/migrations/021_borrow_requests.sql`) and `022`
     (`database/migrations/022_library_requests.sql`).
   - Migration files contain no `USE` statement (the 2026-12-15 cleanup
     removed the hard-coded `USE lims_db;` from `001`-`005`, `011`-`013`,
     `016` and `017`), so select the target database first, e.g.
     `mysql -u root -p lims_db < database/migrations/022_library_requests.sql`.
     This also lets a migration run against a differently named hosted
     database.
   - Migration `001` is only for databases created from the older schema;
     do not run it on a fresh schema (its changes are already included).
   - `seed.sql` is repeatable and inserts reference data only (roles,
     member types, categories, publishers); it creates no users, no
     catalogue rows and contains no placeholder passwords. The sample
     book and demo scenarios live in `database/demo_data.sql` (demo
     database only).
   - No migration creates login accounts. The first ADMIN is created at
     backend startup from the `LIMS_ADMIN_EMAIL` / `LIMS_ADMIN_PASSWORD`
     environment variables (see `docs/PROJECT_STATUS.md`).
2. Set the `DB_PASSWORD` environment variable before starting the backend: the committed configuration has no password default (for local development, use the password of the `lims` MySQL account created by `database/setup.sql`). `DB_URL` and `DB_USERNAME` keep local defaults and can also be overridden; never commit real credentials.
3. From `backend/`, run `mvn clean verify` to verify the backend, then `mvn spring-boot:run` to start it.
4. Serve `frontend/` with a local static server on port 5500 and log in with the bootstrap admin (see the status doc).

For the viva demo, use a separate database (see
`docs/VIVA_DEMO_SCRIPT.md` for the full walkthrough): build `lims_db`
with `setup.sql` as above, copy it to `lims_demo`
(`mysqldump -u root -p lims_db | mysql -u root -p lims_demo` after
`CREATE DATABASE lims_demo;`), grant the app user access
(`GRANT ALL PRIVILEGES ON lims_demo.* TO 'lims'@'localhost';`), run
`database/demo_data.sql` against `lims_demo` (sample book, demo
accounts, and loan/fine/reservation scenarios dated relative to today),
and start the backend with `--spring.profiles.active=demo`. Real student
data is never committed - files named `*.real.csv` / `*.real.xlsx` and
anything under `data/private/` are git-ignored; import real lists only
through the UI into `lims_db`.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `DB_URL` | local `lims_db` URL | JDBC URL (use an SSL URL outside local development) |
| `DB_USERNAME` | `lims` | Database user |
| `DB_PASSWORD` | *(none - required)* | Database password; no committed default since Phase 1 |
| `AI_API_KEY` | *(empty)* | Gemini key for the AI assistant; without it the chat answers 503 |
| `AI_MODEL` | `gemini-3.5-flash` | Primary AI model name |
| `AI_FALLBACK_MODEL` | `gemini-3.5-flash-lite` | Fallback model tried once when the primary returns 503/429, times out, or answers empty |
| `MAIL_HOST` | *(empty)* | SMTP host; empty means dev console mode (codes printed to the server log) |
| `MAIL_PORT` | `587` | SMTP port |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | *(empty)* | SMTP credentials |
| `MAIL_FROM` | `no-reply@lims.local` | Sender address for verification codes |
| `RESEND_API_KEY` | *(empty)* | Resend HTTP API key for verification-code email (preferred where outbound SMTP is blocked); placeholder only, never commit a real key |
| `BREVO_API_KEY` | *(empty)* | Brevo HTTP API key, used when `RESEND_API_KEY` is unset |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5500,http://127.0.0.1:5500` | Comma-separated browser origins allowed to call the API (set to the deployed frontend origin in production) |
| `LIMS_ADMIN_EMAIL` / `LIMS_ADMIN_PASSWORD` | *(empty)* | First-admin bootstrap at startup (unset after use) |
| `DEMO_DB_URL` | local `lims_demo` URL | Database URL for the `demo` profile |
| `SHOW_SQL` | `false` | Hibernate SQL logging |

## Testing

`mvn -f backend/pom.xml verify` runs the unit and web-layer suite
(70+ tests, including the security matrix in `SecurityMatrixTest`).
The stored-procedure integration tests
(`StoredProcedureIntegrationTest`) run against a real MySQL database
and are skipped unless `LIMS_IT_DB_URL` points at a scratch database
built from `setup.sql`; see the class header for the exact command.

See [Project Status and API guide](docs/PROJECT_STATUS.md) for the full endpoint list, first-admin setup and limitations.

## Security notice

The backend requires login for every endpoint except the public
catalogue (`/api/public/**`), the guest AI chat, and the email-code
registration and password-reset endpoints,
and restricts write operations to ADMIN and LIBRARIAN accounts. Passwords
are stored as BCrypt hashes. No demo accounts with well-known passwords
ship in the migrations; the first admin is created from environment
variables at startup, and demo accounts exist only in the separate demo
database. Never use real personal data in sample records.
