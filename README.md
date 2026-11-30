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

1. For a fresh database, run the SQL scripts in this order: `schema.sql`, `seed.sql`, `views.sql`, `procedures.sql`, `triggers.sql`, `database/migrations/002_completion_features.sql`, `database/migrations/003_ai_assistant.sql`, `database/migrations/004_catalog_categories_publishers.sql`, then `database/migrations/005_reservation_pending_unique.sql`, `database/migrations/006_patron_directory.sql`, then `database/migrations/007_student_import_staging.sql`. Migration `001` is only for databases created from the older schema; do not run it on a fresh schema unless its own instructions say it is required.
   - `seed.sql` is repeatable and inserts reference/sample catalogue data only; it does not create users or contain placeholder passwords.
   - Migration `002` creates the coursework demo accounts listed in `docs/PROJECT_STATUS.md`. Change their passwords before any real use.
2. The local defaults in `backend/src/main/resources/application.properties` use `lims` / `lims123` for the dedicated local MySQL account. Create that account as described in `docs/PROJECT_STATUS.md`. Set `DB_URL`, `DB_USERNAME` and `DB_PASSWORD` only if you need to override those local defaults; never commit real credentials.
3. From `backend/`, run `mvn clean verify` to verify the backend, then `mvn spring-boot:run` to start it.
4. Serve `frontend/` with a local static server on port 5500 and log in with a demo account (see the status doc).

See [Project Status and API guide](docs/PROJECT_STATUS.md) for the full endpoint list, demo accounts and limitations.

## Security notice

The backend requires login for every endpoint except public registration,
and restricts write operations to ADMIN and LIBRARIAN accounts. Passwords
are stored as BCrypt hashes. Demo accounts with well-known passwords are
created by migration 002 for coursework purposes — change or remove them
before any real use, and never use real personal data in sample records.
