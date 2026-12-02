# Project Status

The backend and database cover the core CSE-2424 DBMS Lab workflows:
catalogue, members, circulation, reservations, fines, dashboard, reports,
role-based login and the university patron directory. The browser frontend
is only partially complete; see the verification notes below. Do not treat
the project as end-to-end complete until the local database, API and UI
regression checks have passed.

## Implemented in repository

- MySQL schema for roles, users, member types, members, publishers,
  categories, authors, books, book authors, copies, borrowings,
  reservations, fines and payments.
- Seed data plus SQL views, stored procedures and triggers.
- Migration `001` (borrowing rules + renewals) and migration `002`
  (cover images, `NOT_FOR_LOAN` copies, member roles, audit log,
  reporting views).
- Migration `003` (AI chat log + intent-usage view), migration `004`
  (catalogue categories/publishers expansion) and migration `005`
  (pending-reservation unique key).
- Migration `006` (patron directory: departments, student records,
  import batches and import errors), migration `007` (import
  staging rows) and migration `008` (remove raw rejected-row data from
  import errors).
- University patron module: dynamic department management, student
  directory with filters and pagination, staged Excel/CSV import
  (preview → confirm, row-level error reports), explicit member
  linking and department analytics — see `docs/PATRON_MODULE.md`.
- Spring Boot 3 / Java 17 Maven backend:
  - JPA book CRUD with title/ISBN search, multi-field filters
    (author, ISBN, category, publisher, availability) and a paged
    advanced-search endpoint.
  - Author CRUD, including the books of an author.
  - Book copy inventory: register copies, find by accession number,
    update copy status and condition.
  - Member management: create/list/update/deactivate members, borrowing
    history, CSV bulk import from admission data, and library clearance.
  - Borrowing issue/renew/return endpoints backed by stored procedures.
  - Reservation create/list/cancel plus queue positions, fulfilment,
    automatic expiry and a ready-for-pickup list.
  - Fine balances, payments (stored procedure), full/partial waivers,
    payment history and per-member fine totals.
  - Dashboard statistics and report endpoints with CSV export.
  - Audit log of every write request (admin endpoint to read it).
- Authentication and role-based authorization (Spring Security, HTTP
  Basic, BCrypt password hashes, stateless sessions).
- Centralized API error responses (ProblemDetail).
- Frontend: login/logout, dashboard stat cards, catalogue search,
  add-book form (with authors and cover image) and delete action.
- GitHub Actions workflow to run Maven verification for backend changes.

## API endpoints

### Authentication

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | /api/auth/register | Public | Register a STUDENT, TEACHER, GENERAL or MEMBER; staff roles cannot be self-assigned |
| GET | /api/auth/me | Logged in | Current user profile (incl. membership) |
| PUT | /api/auth/profile | Logged in | Update own name and phone |
| POST | /api/auth/change-password | Logged in | Change own password |

### Books, authors, categories, publishers, copies

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | /api/books | Logged in | List books (supports `?search=`) |
| GET | /api/books?author=&isbn=&categoryId=&publisherId=&availableOnly= | Logged in | Filtered catalogue |
| GET | /api/books/search?page=&size=&sort= | Logged in | Advanced search with pagination |
| GET | /api/books/{id} | Logged in | Book details (authors + cover image) |
| POST | /api/books | ADMIN, LIBRARIAN | Add a book |
| PUT | /api/books/{id} | ADMIN, LIBRARIAN | Update a book |
| DELETE | /api/books/{id} | ADMIN, LIBRARIAN | Delete if no dependent records |
| GET | /api/authors | Logged in | List authors (`?search=` supported) |
| GET | /api/authors/{id} | Logged in | Author details |
| GET | /api/authors/{id}/books | Logged in | Books written by the author |
| POST / PUT / DELETE | /api/authors[/{id}] | ADMIN, LIBRARIAN | Manage authors |
| GET | /api/categories | Logged in | List categories |
| GET | /api/publishers | Logged in | List publishers |
| GET | /api/copies?bookId= | Logged in | List copies, optionally per book |
| GET | /api/copies/{id} | Logged in | Copy details |
| GET | /api/copies/by-accession/{accessionNumber} | Logged in | Find a copy by barcode/accession |
| POST | /api/copies | ADMIN, LIBRARIAN | Register a copy |
| PUT | /api/copies/{id}/status | ADMIN, LIBRARIAN | Set AVAILABLE / DAMAGED / LOST / NOT_FOR_LOAN |
| PUT | /api/copies/{id}/condition | ADMIN, LIBRARIAN | Set GOOD / FAIR / DAMAGED |

### Members

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | /api/members | ADMIN, LIBRARIAN | Create a user + membership |
| GET | /api/members | ADMIN, LIBRARIAN | List members with active-loan counts |
| GET | /api/members/{id} | ADMIN, LIBRARIAN | Member details |
| PUT | /api/members/{id} | ADMIN, LIBRARIAN | Change type, expiry date, status |
| DELETE | /api/members/{id} | ADMIN, LIBRARIAN | Deactivate (suspend + disable login) |
| GET | /api/members/{id}/history | ADMIN, LIBRARIAN | Full borrowing history with fines |
| GET | /api/members/my-history | Logged in | Own borrowing history |
| POST | /api/members/import | ADMIN, LIBRARIAN | CSV bulk import (admission data) |
| POST | /api/members/{id}/clearance | ADMIN, LIBRARIAN | Grant library clearance |

CSV import expects a header row `full_name,email,phone,member_type` with an
optional `join_date` (YYYY-MM-DD) column. Imported accounts receive the
default password `lims12345`, which members must change after first login
(via `POST /api/auth/change-password`). Duplicate emails and unknown member
types are skipped and reported in the response.

Clearance follows the real library rule confirmed in the field interview:
it is granted only when the member has no book on loan and no unpaid fine
balance; the membership then becomes EXPIRED and the login is deactivated.

### Circulation, reservations, fines

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | /api/borrowings | ADMIN, LIBRARIAN | Active borrowing list |
| POST | /api/borrowings/issue | ADMIN, LIBRARIAN | Issue a copy (stored procedure) |
| POST | /api/borrowings/{id}/renew | ADMIN, LIBRARIAN | Renew a loan (max 2 renewals) |
| POST | /api/borrowings/{id}/return | ADMIN, LIBRARIAN | Return a book |
| GET | /api/reservations | ADMIN, LIBRARIAN | List all reservations |
| POST | /api/reservations | Logged in | Create a reservation |
| POST | /api/reservations/{id}/cancel | Logged in | Cancel a pending reservation |
| GET | /api/reservations/queue/{bookId} | ADMIN, LIBRARIAN | Waiting queue with positions |
| POST | /api/reservations/{id}/fulfill | ADMIN, LIBRARIAN | Mark a reservation fulfilled |
| POST | /api/reservations/expire | ADMIN, LIBRARIAN | Expire pending requests older than 7 days |
| GET | /api/reservations/ready | ADMIN, LIBRARIAN | Pending reservations whose book is available |
| GET | /api/fines | ADMIN, LIBRARIAN | All fine balances |
| POST | /api/fines/{id}/payments | ADMIN, LIBRARIAN | Record a fine payment (stored procedure) |
| POST | /api/fines/{id}/waive | ADMIN, LIBRARIAN | Waive a fine fully or partly |
| GET | /api/fines/{id}/payments | ADMIN, LIBRARIAN | Payment history of a fine |
| GET | /api/fines/member/{memberId} | ADMIN, LIBRARIAN | A member's fines and total outstanding |

Fine waivers are recorded as payment rows with method `WAIVER`, so balances
remain auditable. A fine settled with waiver help ends in status `WAIVED`;
a partially waived fine stays `PARTIALLY_PAID`.

### Dashboard, reports, admin

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | /api/dashboard/stats | ADMIN, LIBRARIAN | Library totals and outstanding amounts |
| GET | /api/reports/inventory | ADMIN, LIBRARIAN | Copies per book with availability |
| GET | /api/reports/borrowing-history | ADMIN, LIBRARIAN | All loans, newest first |
| GET | /api/reports/overdue | ADMIN, LIBRARIAN | Overdue loans with member contact |
| GET | /api/reports/member-activity | ADMIN, LIBRARIAN | Per-member totals and unpaid balance |
| GET | /api/reports/fine-collection | ADMIN, LIBRARIAN | Every payment, newest first |
| GET | /api/reports/fine-collection/summary | ADMIN, LIBRARIAN | Collections grouped by payment method |
| GET | /api/reports/most-borrowed | ADMIN, LIBRARIAN | Top 20 most borrowed books |
| GET | /api/reports/reservations | ADMIN, LIBRARIAN | Reservation list |
| GET | /api/reports/{name}/export | ADMIN, LIBRARIAN | CSV download for a report |
| GET | /api/admin/audit-logs | ADMIN | Last 200 write operations |

`{name}` for CSV export is one of: `inventory`, `overdue`,
`member-activity`, `fine-collection`, `most-borrowed`, `reservations`,
`borrowing-history`.

## Authentication model

- Login is the account email + password, sent as HTTP Basic credentials.
- Passwords are stored only as BCrypt hashes (`users.password_hash`).
- The account role becomes a Spring Security authority `ROLE_<role>`:
  `ADMIN`, `LIBRARIAN`, `MEMBER`, `STUDENT`, `TEACHER`, `GENERAL`.
- A deactivated account (`users.is_active = 0`) cannot log in.
- Catalogue reads require login. Global member, borrowing, fine and reservation
  data are restricted to `ADMIN` or `LIBRARIAN`; members can create and cancel
  only their own reservations. Reservation fulfilment/expiry and circulation
  desk operations require staff. Public registration cannot assign staff roles.
  The audit log requires `ADMIN`.
- Sessions are stateless; the demo frontend stores the Basic token in
  `sessionStorage` only.

## First admin and demo accounts

No accounts with published passwords ship in the migrations any more
(the Phase 2 change removed the demo accounts from migration `002`).
To create the **first ADMIN**, set the environment variables
`LIMS_ADMIN_EMAIL` and `LIMS_ADMIN_PASSWORD` before the first backend
start; the account is created at startup only when no ADMIN exists yet,
and the variables can be unset afterwards.

Demo accounts for the viva live only in the demo database: run
`database/setup.sql` against `lims_demo`, then `database/demo_data.sql`,
and start the backend with the `demo` profile. The demo accounts are
`admin@lims.local` / `admin123`, `librarian@lims.local` / `libra123` and
`student@ugrad.iiuc.ac.bd` / `student123` - coursework-only credentials
that must never exist in `lims_db`. `seed.sql` creates no login accounts
at all, only reference data (Phase 5 split).

## Local setup

1. Install MySQL 8 and Java 17.
2. **Easiest — one file:** execute `database/setup.sql` (as root). It runs
   everything below in the right order, creates the `lims` app user from
   step 3, and has been verified end-to-end on a clean MySQL 8 database.
   Then skip to step 4. Otherwise, in MySQL Workbench, execute these
   files **in this order**:
   - `database/schema.sql`
   - `database/seed.sql`
   - `database/views.sql`
   - `database/procedures.sql`
   - `database/triggers.sql`
   - `database/migrations/001_borrowing_rules_and_renewals.sql`
     (existing databases created from the older schema only — a fresh
     `schema.sql` already contains these changes)
   - `database/migrations/002_completion_features.sql`
     (required: the backend validates the `books.cover_image_url` column,
     the audit table and the new views at startup)
   - `database/migrations/003_ai_assistant.sql` (required for the AI chat log
     table and intent-usage view; check existing objects before re-running)
   - `database/migrations/004_catalog_categories_publishers.sql`
     (catalogue expansion: categories and publishers)
   - `database/migrations/005_reservation_pending_unique.sql`
     (required: unique key blocking duplicate PENDING reservations - the
     database-level guarantee behind the code check from PR #5)
   - `database/migrations/006_patron_directory.sql`
     (patron module tables: departments, student records, import
     batches/errors, plus the five seeded departments)
   - `database/migrations/007_student_import_staging.sql`
     (staging table for the two-step student import)
   - `database/migrations/008_remove_import_error_raw_data.sql`
     (drops the unused raw-row column from import errors; apply to existing
     databases after backing up the database)
3. Create the app's own MySQL user (once, connected as root in Workbench).
   The backend's local defaults use exactly this user, so **no environment
   variables or terminal setup are needed** to run the project locally:
   `CREATE USER 'lims'@'localhost' IDENTIFIED BY 'lims123';`
   `GRANT ALL PRIVILEGES ON lims_db.* TO 'lims'@'localhost';`
   `FLUSH PRIVILEGES;`
   (`DB_URL` / `DB_USERNAME` / `DB_PASSWORD` environment variables still
   override these defaults wherever real credentials are used.)
4. Run the backend: open the project in IntelliJ IDEA and run
   `LibraryManagementApplication`, or from the `backend/` folder run
   `mvn spring-boot:run`. The API listens on port 8080.
5. Serve the `frontend/` folder on port 5500 (for example with VS Code
   Live Server) and open `index.html`. Log in with the bootstrap admin
   (or a registered account) to load the catalogue and dashboard.

## Important limitations / verification

- GitHub Actions is configured to compile and verify the backend on every
  push to `main`; inspect its run status before treating the build as
  passed.
- `database/setup.sql` has been executed end-to-end on a clean MySQL 8.0
  database (21 tables, 7 views, 4 stored procedures, 3 triggers and 15
  departments verified). A full backend run against a from-scratch
  database is still to be done. Migration 003 must not be blindly
  re-run on a database where its index or view already exists.
- The legacy `POST /api/members/import` endpoint creates member accounts
  from CSV and is separate from the university student-directory importer.
  The Patron importer at `POST /api/imports/students/preview` supports
  `.csv`, `.xls` and `.xlsx` staging, preview, confirmation and error reports.
  Test both flows independently; neither should be assumed safe for a
  production student-data migration without a reviewed backup and consent.
- Report export is **CSV only**. The file opens in Excel, but no formatted
  spreadsheet or PDF report is generated.
- Reservation "notify when available" is the ready-for-pickup list
  (`GET /api/reservations/ready`) that staff work from — the system does
  not send email or SMS notifications.
- Overdue state is computed in the views (`vw_active_borrowings`,
  `vw_overdue_books`) from `due_date`; the stored
  `borrowings.borrowing_status` stays `ACTIVE` until the book is returned
  (the return trigger then assesses the fine).
- The frontend covers login, catalogue search/book administration and the
  Patron section (departments, student directory, member linking and staged
  student import). Member management beyond Patron linking, circulation,
  reservation, fine/payment and report workflows remain API-only; validate
  them with Postman or a dedicated UI before claiming full browser coverage.
- Catalogue administration controls are hidden in the browser unless
  `/api/auth/me` confirms ADMIN or LIBRARIAN. This is a usability/security
  layer only: backend endpoint authorization remains the actual access
  control and must be tested directly.
- Do not use real personal data in sample records.
