-- Migration 008: remove raw rejected-row data from student import errors.
-- Error records and downloadable reports retain row number, field and message only.
-- Apply after migration 006 on existing databases; fresh installs already omit row_data.

ALTER TABLE student_import_errors DROP COLUMN row_data;
