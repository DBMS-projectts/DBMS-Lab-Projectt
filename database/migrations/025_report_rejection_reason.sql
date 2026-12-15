-- Migration 025: student problem-report rejection + Request & Feedback
-- rejection reason/message split.
--
-- Run this on Aiven (password: Aiven database password) BEFORE merging /
-- deploying the backend that selects these columns, otherwise report and
-- request list queries fail. Safe on Aiven defaultdb (no USE statement;
-- select the target database when running it). Existing rows keep NULLs,
-- except already-rejected library requests are backfilled below.

ALTER TABLE student_reports
  ADD COLUMN rejection_reason VARCHAR(100) NULL AFTER status,
  ADD COLUMN rejection_message VARCHAR(1000) NULL AFTER rejection_reason,
  ADD COLUMN rejected_at TIMESTAMP NULL AFTER rejection_message,
  ADD COLUMN rejected_by BIGINT NULL AFTER rejected_at,
  ADD CONSTRAINT fk_student_reports_rejected_by
    FOREIGN KEY (rejected_by) REFERENCES users(user_id),
  DROP CHECK chk_student_report_status,
  ADD CONSTRAINT chk_student_report_status
    CHECK (status IN ('NEW', 'READ', 'RESOLVED', 'REJECTED'));

ALTER TABLE library_requests
  ADD COLUMN rejection_reason VARCHAR(100) NULL AFTER public_rejection_reason,
  ADD COLUMN rejection_message VARCHAR(1000) NULL AFTER rejection_reason,
  MODIFY COLUMN public_rejection_reason VARCHAR(1000) NULL;

ALTER TABLE library_request_history
  MODIFY COLUMN public_reason VARCHAR(1000) NULL;

-- Backfill rows rejected before the reason/message split: the old public
-- reason becomes the final message; auto-rejections get the guidelines
-- label so the student view can show reason + message separately.
UPDATE library_requests
SET rejection_message = public_rejection_reason,
    rejection_reason = CASE
      WHEN status = 'AUTO_REJECTED' THEN 'Community Guidelines'
      ELSE rejection_reason
    END
WHERE status IN ('REJECTED_BY_ADMIN', 'AUTO_REJECTED')
  AND rejection_message IS NULL;
