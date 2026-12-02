# Sample data — all IIUC departments

> **Demo IDs:** every student ID in these files carries a `DEMO-` prefix
> (and demo emails start with `demo-`), so importing this set can never
> collide with a real IIUC student ID or email. These files are for
> demonstrating the import flow only — do not auto-load them into a
> production database.


Synthetic (demo) data for the Patron / Student Directory. **These are not
real students** — names are invented. The only real dataset in this project
is the Department of Law field data (kept locally, never committed).

## Contents

- `Sample_Students_All_Departments.csv` — 1,050 sample students:
  75 per department x 14 departments, spread over four intakes
  (Autumn-2023, Spring-2024, Autumn-2025, Spring-2026), in the staged
  student-import format (`student_id, full_name, department, email,
  phone, admission_year, session, enrollment_status`).
- `Sample_Students_<CODE>.csv` — the same rows, one file per department.
- `admission/Admission_<CODE>.csv` — the same students in the IIUC
  admission-list format (49 columns, mirroring the real Law admission
  list), one file per department.

Student IDs follow the IIUC structure
`[Department Prefix][YY][Semester 1=Spring / 3=Autumn][Roll]`, with male
rolls from 001 and female rolls from 201 (e.g. `C253001`, `ET241201`).
Emails follow `<id>@ugrad.iiuc.ac.bd`.

## How to use

1. Run `database/migrations/009_add_all_iiuc_departments.sql` once so the
   10 departments beyond the original five (BBA, CSE, EEE, ELL, LLB)
   exist: CCE, ETE, CE, PHARM, EB, ALL, QSIS, DIS, SHIS, SIS.
2. In the app (staff login), open Patron -> Import and upload
   `Sample_Students_All_Departments.csv` (or one department file).
   Preview first — the import validates every row before confirming.

Per department: 75 students (40 male / 35 female), matching the size of
the real Law Autumn-2026 dataset (75 patrons).

## Updates (2026-12-03)

- All demo emails now use the `demo.local` domain (`<id lowercase>@demo.local`),
  so demo data never touches a real IIUC mailbox. `demo.local` is accepted as a
  student domain only under the `demo` Spring profile.
- A few rows per department carry non-ENROLLED statuses (GRADUATED, SUSPENDED)
  so status filters have something to show.
- `Sample_Students_With_Errors.csv` holds six designed rows (one valid, plus
  duplicate ID, unknown department, invalid email, missing name and invalid
  year) for demonstrating the import error report.
- The Arabic Language & Literature file is `Sample_Students_Arabic.csv`
  (department code ALL).
