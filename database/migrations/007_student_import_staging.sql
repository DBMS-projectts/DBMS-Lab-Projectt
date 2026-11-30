-- Migration 007: persistent staging for two-step student directory import.
-- Run after database/migrations/006_patron_directory.sql.
-- Only valid normalized rows are staged; invalid-row messages never store raw PII.

CREATE TABLE student_import_rows (
  row_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  batch_id BIGINT NOT NULL,
  row_number INT NOT NULL,
  student_id VARCHAR(30) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  department_id BIGINT NOT NULL,
  batch VARCHAR(30),
  academic_session VARCHAR(30),
  email VARCHAR(150),
  phone VARCHAR(25),
  admission_year INT,
  enrollment_status VARCHAR(20) NOT NULL DEFAULT 'ENROLLED',
  CONSTRAINT fk_import_row_batch FOREIGN KEY (batch_id)
    REFERENCES student_import_batches (batch_id) ON DELETE CASCADE,
  CONSTRAINT fk_import_row_department FOREIGN KEY (department_id)
    REFERENCES departments (department_id),
  CONSTRAINT uq_import_batch_row UNIQUE (batch_id, row_number),
  INDEX idx_import_row_batch (batch_id),
  INDEX idx_import_row_student_id (student_id)
);
