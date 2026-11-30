-- Migration 008: remove raw rejected-row data from student import errors.
-- Error records and downloadable reports retain row number, field and message only.
-- Apply after migration 006 on both existing and fresh databases before deploying the updated backend.

ALTER TABLE student_import_errors DROP COLUMN row_data;
