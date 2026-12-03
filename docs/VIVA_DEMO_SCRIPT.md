# Viva Demo Script

A click-by-click walkthrough for presenting LIMS, in the order that tells
the project's story: guests first, then a member, then the staff desk.
Everything runs against the **demo database** (`lims_demo`), so nothing
shown here touches real data.

## Before the viva (10 minutes)

1. Build the demo database (once):
   ```sql
   -- as MySQL root, after database/setup.sql has built lims_db
   CREATE DATABASE IF NOT EXISTS lims_demo;
   ```
   ```powershell
   mysqldump -u root -p lims_db | mysql -u root -p lims_demo
   mysql -u root -p -e "GRANT ALL PRIVILEGES ON lims_demo.* TO 'lims'@'localhost';"
   mysql -u root -p lims_demo < database/demo_data.sql
   ```
2. Start the backend with the demo profile and the database password set
   **in the same PowerShell window**:
   ```powershell
   $env:DB_PASSWORD = "lims123"
   cd backend
   mvn spring-boot:run -Dspring-boot.run.profiles=demo
   ```
   Wait for `Tomcat started on port 8080`. (Set `AI_API_KEY` in the same
   window if you want the AI answers live; without it, the chat honestly
   reports that the AI is unavailable.)
3. Serve `frontend/` on port 5500 (VS Code Live Server) and open
   `index.html`.

Demo accounts (demo database only): admin `admin@iiuc.ac.bd` / `admin123`,
librarian `librarian@iiuc.ac.bd` / `libra123`, student
`student@ugrad.iiuc.ac.bd` / `student123`.

## The walkthrough

**1. Guest browsing (no login).**
Open the page logged out. The catalogue loads from `/api/public/books`.
*Say:* "The catalogue is public — anyone can search the collection.
Borrowing still needs an account." Ask the AI box *"Database er boi
ache?"* — guests get book search and rules only; ask *"Amar fine koto?"*
and it explains that personal data needs a login (5 guest questions per
10 minutes per IP, so the AI cannot be abused for free).

**2. Registration with email verification.**
Click *Create an account*, enter an `@ugrad.iiuc.ac.bd` address, request
a code. In dev console mode the code is printed in the backend log;
enter it with a name and password. *Say:* "The role is never chosen by
the user — it is derived from the verified email domain: the student
subdomain becomes STUDENT, the main `iiuc.ac.bd` domain becomes TEACHER.
ADMIN and LIBRARIAN can never self-register. Codes are stored only as
SHA-256 hashes, expire in 10 minutes, and allow 5 attempts."

**3. Member panel.**
Sign in through the **Student** panel with the demo student. The *My
Library* section shows the seeded scenario: one active loan due in
5 days, one unpaid fine of 5.00, one pending reservation. Reserve
another book from the catalogue and cancel the reservation again.
*Say:* "Every 'my' endpoint resolves the member from the login — a
member cannot read another member's data by changing an ID, and the
security test matrix proves the 403s."

**4. Circulation desk.**
Sign in through the **Administrator** panel as the librarian. In the
Circulation Desk: issue a book by member ID + accession number, renew
it, then return it. *Say:* "Issue, renew and return run inside stored
procedures. The procedure refuses to issue when the member has an
unpaid fine or an overdue book, and refuses a renewal when another
member is waiting for the book — the rules hold even if someone calls
the API directly."

**5. Fines: payment vs waiver.**
Look up the demo student's fines. Record a partial cash payment, then
waive the rest **with a reason**. *Say:* "A waiver is not a payment —
the endpoint rejects WAIVER as a payment method, the waive action locks
the fine row so two staff cannot waive at once, and the record keeps
the reason and who granted it. Reports separate collected money from
waived money."

**6. Reports and audit.**
Open a report (e.g. Fine collection), then download its CSV. As the
admin, scroll to the audit log. *Say:* "Every write is audited with the
user, action, path and status."

**7. Patron module (if time).**
Open the Student Directory: import the sample CSV from
`docs/sample-data/` with a deliberate error file
(`Sample_Students_With_Errors.csv`) and show the preview catching the
bad rows before anything is saved. *Say:* "Real admission lists are
imported only through this UI into the real database; the repository
contains only invented DEMO- students, and `*.real.csv` files are
git-ignored so real data cannot be committed by accident."

## Honest limitations (if asked)

- Email is real SMTP only when `MAIL_HOST` is configured; the demo uses
  the dev console mode.
- Login throttling and guest limits are in-memory (single instance).
- Reports export CSV only; notifications are a staff ready-list, not
  email/SMS.
- The AI assistant classifies intent with an LLM but only ever reads
  data through fixed, read-only queries — it cannot write to the
  database.
