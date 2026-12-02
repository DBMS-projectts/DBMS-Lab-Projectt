# Library Information Management System (LIMS)

A university DBMS project built with MySQL 8, Java 17, Spring Boot, and a responsive HTML/CSS/JavaScript frontend.

## Modules

- Book catalogue: search, create, update and delete APIs, with author and
  category/publisher/availability filters plus paged advanced search
- Authors, categories and publishers: lookup and management APIs
- Book copies: inventory by accession number, copy status and condition
- Members: registration, CSV bulk import from admission data, borrowing
  history and library clearance
- University patrons: dynamic departments, a university-wide student
  directory, staged Excel/CSV import with preview and error reports,
  member linking and department analytics (see `docs/PATRON_MODULE.md`)
- Borrowing: issue, renewal and return through transactional stored procedures
- Reservations: create, list, cancel, queue positions, fulfilment, expiry
  and a ready-for-pickup list
- Fines and payments: balance view, payment procedure, full/partial waivers
- Dashboard and reports: library statistics, report endpoints and CSV export
- Authentication: email/password login with BCrypt hashes and role-based
  authorization (ADMIN, LIBRARIAN, MEMBER, STUDENT, TEACHER, GENERAL)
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
   triggers and migrations 002-013 in order — and creates the `lims` app
   user. Nothing else is needed; skip to step 2.
   - To run the scripts manually instead, use this order: `schema.sql`,
     `seed.sql`, `views.sql`, `procedures.sql`, `triggers.sql`, then
     migrations `002`, `003`, `004`, `005`, `006`, `007`, `008`
     (`database/migrations/008_remove_import_error_raw_data.sql`), `009`
     (`database/migrations/009_add_all_iiuc_departments.sql`) and `010`
     (`database/migrations/010_payment_waiver_reason.sql`), then `011`
     (`database/migrations/011_issue_renew_rule_enforcement.sql`), then `012`
     (`database/migrations/012_fine_payment_audit.sql`), then `013`
     (`database/migrations/013_email_verifications.sql`).
   - Migration `001` is only for databases created from the older schema;
     do not run it on a fresh schema (its changes are already included).
   - `seed.sql` is repeatable and inserts reference/sample catalogue data
     only; it does not create users or contain placeholder passwords.
   - No migration creates login accounts. The first ADMIN is created at
     backend startup from the `LIMS_ADMIN_EMAIL` / `LIMS_ADMIN_PASSWORD`
     environment variables (see `docs/PROJECT_STATUS.md`).
2. Set the `DB_PASSWORD` environment variable before starting the backend: the committed configuration has no password default (for local development, use the password of the `lims` MySQL account created by `database/setup.sql`). `DB_URL` and `DB_USERNAME` keep local defaults and can also be overridden; never commit real credentials.
3. From `backend/`, run `mvn clean verify` to verify the backend, then `mvn spring-boot:run` to start it.
4. Serve `frontend/` with a local static server on port 5500 and log in with the bootstrap admin (see the status doc).

For the viva demo, use a separate database: run the same `setup.sql`
against `lims_demo`, then run `database/demo_data.sql` (sample book, demo
accounts, and loan/fine/reservation scenarios dated relative to today),
and start the backend with `--spring.profiles.active=demo`. Real student
data is never committed - files named `*.real.csv` / `*.real.xlsx` and
anything under `data/private/` are git-ignored; import real lists only
through the UI into `lims_db`.

See [Project Status and API guide](docs/PROJECT_STATUS.md) for the full endpoint list, first-admin setup and limitations.

## Security notice

The backend requires login for every endpoint except the email-code
registration and password-reset endpoints,
and restricts write operations to ADMIN and LIBRARIAN accounts. Passwords
are stored as BCrypt hashes. No demo accounts with well-known passwords
ship in the migrations; the first admin is created from environment
variables at startup, and demo accounts exist only in the separate demo
database. Never use real personal data in sample records.
