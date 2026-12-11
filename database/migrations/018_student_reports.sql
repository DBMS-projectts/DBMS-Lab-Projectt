-- Migration 018: student-submitted reports (complaints/requests) with an
-- optional file attachment, read by staff in the admin inbox.
-- Run once on existing databases (Aiven production + local lims_db).
-- Fresh installs get the same table from database/setup.sql.
-- Note: if migration 017 (reservation queue) has not run yet, order
-- between 017 and 018 does not matter; they touch different tables.

CREATE TABLE IF NOT EXISTS student_reports (
  report_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL,
  member_id BIGINT NULL,
  subject VARCHAR(200) NOT NULL,
  body TEXT NULL,
  attachment_filename VARCHAR(255) NULL,
  attachment_content_type VARCHAR(100) NULL,
  attachment_size BIGINT NULL,
  attachment_data MEDIUMBLOB NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'NEW',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_reports_user
    FOREIGN KEY (user_id) REFERENCES users(user_id),
  CONSTRAINT fk_student_reports_member
    FOREIGN KEY (member_id) REFERENCES members(member_id),
  CONSTRAINT chk_student_report_status
    CHECK (status IN ('NEW', 'READ', 'RESOLVED')),
  CONSTRAINT chk_student_report_content
    CHECK (body IS NOT NULL OR attachment_data IS NOT NULL),
  INDEX idx_student_reports_user (user_id, created_at),
  INDEX idx_student_reports_status (status, created_at)
);
