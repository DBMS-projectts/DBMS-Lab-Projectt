# University-Wide Patron & Student Data Management

The patron module extends LIMS from a single library member list to a
university-wide student directory covering every academic department. It
was added in PRs #17–#22 without changing the existing architecture:
same Spring Boot backend, same MySQL database, same vanilla-JS frontend,
same HTTP Basic + role-based security.

## Design decisions

**A directory record is not a login account.** `users.email` and
`users.password_hash` are `NOT NULL`, and `members.user_id` is unique and
mandatory — so a student whose data arrives from an admission list cannot
be stored as a member without inventing credentials for them. The module
therefore keeps its own `student_records` table and connects a record to
a member only when a librarian explicitly links it. Consequences:

- No default passwords are ever created for directory students.
- Linking never creates a user, never sets a password and never assigns
  a role. To give a student library access, the librarian creates the
  member through the existing member flow (setting the password there,
  or using the Patron screen's prefilled *Create member* form) and then
  links the two records.
- The older `POST /api/members/import` endpoint is unchanged: it creates
  login accounts and is a different tool for a different job.

**Departments are data, not code.** Departments live in a `departments`
table (seeded with LAW, CSE, EEE, BBA, ELL) and can be created, renamed
and deactivated at runtime. Nothing in the schema or code hardcodes a
department list, so a new department needs no migration or release.
Departments are never deleted — deactivation preserves history.

**Missing data stays missing.** Fields are stored only when the source
data or the librarian provides them. An absent email remains `NULL`
end-to-end (import, API, UI) instead of being filled with a placeholder.

## Data model

Migration `006_patron_directory.sql` adds:

| Table | Purpose |
|---|---|
| `departments` | Dynamic department registry; `code` is unique; status ACTIVE/INACTIVE |
| `student_records` | The directory; `student_id` unique; FK to departments; nullable `member_id` link; nullable `import_batch_id` provenance |
| `student_import_batches` | One row per uploaded file: PREVIEW → IMPORTED / DISCARDED, with total/valid/imported/skipped/duplicate counts |
| `student_import_errors` | One row per rejected row per problem: file row number, field and validation message; no raw source-row data |

Migration `007_student_import_staging.sql` adds `student_import_rows`,
the staging table a preview writes validated rows to. Confirm moves them
into `student_records`; discard deletes them.

## API (all endpoints require ADMIN or LIBRARIAN)

### Departments — `/api/departments`
- `POST /` create (duplicate code → 409)
- `GET /` list, optional `?q=` name/code search; each row carries a live `studentCount`
- `GET /{id}`, `PUT /{id}`
- `POST /{id}/activate`, `POST /{id}/deactivate`

### Student directory — `/api/students`
- `POST /` create (duplicate student ID → 409, unknown department → 404)
- `GET /` paged list; filters `departmentId`, `batch`, `session`, `q`
  (name or student ID); Spring `Pageable` sorting, e.g. `?sort=fullName,desc`
- `GET /{id}`, `PUT /{id}`
- `POST /{id}/link-member` with `{"memberId": …}`; `DELETE /{id}/link-member`
  (already-linked record or already-linked member → 409)

Enrollment status vocabulary: `ENROLLED` (default), `GRADUATED`,
`DROPPED`, `SUSPENDED`.

### Staged import — `/api/imports/students`
- `POST /preview` — multipart `file`, optional `mapping` (JSON object of
  system field → file column header). Parses and validates the whole
  file, stages valid rows, records every rejection, returns counts, the
  mapping used, unmapped source columns, the first 20 valid rows and up
  to 200 errors. **Imports nothing.**
- `POST /{batchId}/confirm` — inserts the staged rows in a single
  transaction; any failure rolls the whole import back.
- `POST /{batchId}/discard` — drops the staged rows.
- `GET /batches` — import history; `GET /batches/{batchId}` — batch plus
  its full error list; `GET /batches/{batchId}/errors.csv` — the
  downloadable error report.

### Analytics — `/api/dashboard/departments`
Totals (departments, students, linked vs unlinked) plus a per-department
breakdown with enrollment-status mix.

## Import rules

- File types: `.xlsx`, `.xls`, `.csv`; maximum 5 MB and 5,000 data rows.
- Excel is parsed with Apache POI; CSV with an RFC-4180 style parser
  (quoted fields and escaped quotes supported).
- Column mapping is auto-detected from common header names
  (`Student ID`, `Full Name`, `Department`, `Email`, `Mobile`, `Session`,
  …) or supplied explicitly. Required mappings: `studentId`, `fullName`,
  `department`. Source columns that map to nothing are reported back,
  never silently dropped.
- A department cell matches a department **code** (e.g. `LAW`) or an
  exact department **name** (e.g. `Law`).
- Row validation: required fields, student-ID format, duplicate IDs
  inside the file (the error names the first-seen row), IDs already in
  the directory, unknown department, email format, admission year
  1950–2100, enrollment-status vocabulary. Empty rows are counted in the
  batch totals, not treated as errors.
- Rejected-row records store only row number, field and validation message.
  They never store the raw source row, and validation messages do not echo
  student IDs or email addresses. The downloadable error CSV follows the
  same data-minimization rule.
- File contents are never written to application logs.

## Sample data

`docs/sample_students.csv` — 12 fictional students across LAW, CSE and
BBA, including rows with missing optional fields. Safe to import into any
local database.

`docs/sample_students_with_errors.csv` — 6 rows demonstrating the error
report: one valid row plus a duplicate, an unknown department, an
invalid email, a missing name and an invalid admission year.

Both files are synthetic (`@example.edu` addresses, `01000000…` phone
numbers). **Never import real student lists into a shared or public
environment, and never commit real student data to this repository.**

## Frontend

The Patron section of `frontend/index.html` (logic in
`frontend/patron.js`) appears only for ADMIN/LIBRARIAN logins and covers
analytics, department management, the directory with filters and
pagination, linking and member creation, and the staged import with
preview/confirm/discard and history.

## Tests

Service-layer unit tests cover the module's rules: department duplicate
codes and activation, directory guards and filtering, linking conflicts,
analytics assembly, the file parsers, and the import
preview/confirm/discard flow (61 tests in the full suite at the time of
writing; CI runs `mvn verify`).
