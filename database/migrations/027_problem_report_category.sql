-- Migration 027: optional category on the single Problem Report flow
-- (student_reports). The duplicate Request & Feedback "Report a Library
-- Issue" form is removed in the UI; older library_requests ISSUE rows
-- are untouched and stay visible for history.
--
-- Run this on Aiven (password: Aiven database password) BEFORE merging /
-- deploying the backend that selects this column, otherwise problem
-- report list queries fail. Safe on Aiven defaultdb (no USE statement;
-- select the target database when running it). Existing rows keep NULL
-- (shown as "General").

ALTER TABLE student_reports
  ADD COLUMN category VARCHAR(50) NULL AFTER subject,
  ADD CONSTRAINT chk_student_report_category
    CHECK (category IS NULL OR category IN (
      'BORROWING', 'RETURN', 'RESERVATION', 'FINE_PAYMENT',
      'CATALOGUE_ERROR', 'MISSING_UNAVAILABLE_BOOK', 'ERESOURCE_ACCESS',
      'ACCOUNT_PROFILE', 'WEBSITE_BUG', 'FACILITIES_SERVICE',
      'SUGGESTION', 'OTHER'));
