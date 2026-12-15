-- Migration 024: borrow-request rejection reason, final message and date.
-- Run this on Aiven (password: Aiven's) BEFORE merging/deploying the
-- backend that selects these columns, otherwise the borrow-request
-- list queries fail. Safe on Aiven defaultdb (no USE statement; select
-- the target database when running it). Existing rows keep NULLs.
ALTER TABLE borrow_requests
  ADD COLUMN rejection_reason VARCHAR(40) NULL AFTER decided_by,
  ADD COLUMN rejection_message VARCHAR(1000) NULL AFTER rejection_reason,
  ADD COLUMN rejected_at TIMESTAMP NULL AFTER rejection_message,
  ADD COLUMN rejected_by BIGINT NULL AFTER rejected_at,
  ADD CONSTRAINT fk_borrow_requests_rejected_by
    FOREIGN KEY (rejected_by) REFERENCES users(user_id);
