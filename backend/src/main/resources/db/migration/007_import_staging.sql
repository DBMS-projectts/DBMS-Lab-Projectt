-- Migration 007: staging rows for the two-step student import.
-- A preview parses and validates the uploaded file and stores the valid
-- rows here; confirm moves them into student_records in one transaction
-- and clears the staging rows. Discarding a preview just clears them.
-- Nothing reaches student_records without an explicit confirm.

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
  CONSTRAINT fk_import_row_batch FOREIGN KEY (batch_id) REFERENCES student_import_batches (batch_id),
  CONSTRAINT fk_import_row_department FOREIGN KEY (department_id) REFERENCES departments (department_id),
  INDEX idx_import_row_batch (batch_id)
);
