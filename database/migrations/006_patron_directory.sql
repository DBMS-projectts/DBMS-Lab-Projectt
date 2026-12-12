-- Migration 006: University-wide patron directory.
-- Adds departments, the student directory (student_records), and the staged
-- import bookkeeping (batches + row errors). Purely additive: no existing
-- table is altered. A directory record is NOT a login account; it links to
-- an existing member only when a librarian creates the link explicitly.

CREATE TABLE departments (
  department_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  department_name VARCHAR(120) NOT NULL,
  department_code VARCHAR(20) NOT NULL UNIQUE,
  description VARCHAR(255),
  status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT chk_department_status CHECK (status IN ('ACTIVE', 'INACTIVE'))
);

CREATE TABLE student_import_batches (
  batch_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  file_name VARCHAR(255) NOT NULL,
  file_type VARCHAR(10) NOT NULL,
  uploaded_by BIGINT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PREVIEW',
  total_rows INT NOT NULL DEFAULT 0,
  valid_rows INT NOT NULL DEFAULT 0,
  imported_rows INT NOT NULL DEFAULT 0,
  skipped_rows INT NOT NULL DEFAULT 0,
  duplicate_rows INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at TIMESTAMP NULL,
  CONSTRAINT fk_batch_user FOREIGN KEY (uploaded_by) REFERENCES users (user_id),
  CONSTRAINT chk_batch_status CHECK (status IN ('PREVIEW', 'IMPORTED', 'DISCARDED')),
  CONSTRAINT chk_batch_type CHECK (file_type IN ('CSV', 'XLS', 'XLSX'))
);

CREATE TABLE student_records (
  student_record_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  student_id VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(150) NOT NULL,
  department_id BIGINT NOT NULL,
  batch VARCHAR(30),
  academic_session VARCHAR(30),
  email VARCHAR(150),
  phone VARCHAR(25),
  admission_year INT,
  enrollment_status VARCHAR(20) NOT NULL DEFAULT 'ENROLLED',
  member_id BIGINT NULL,
  import_batch_id BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_department FOREIGN KEY (department_id) REFERENCES departments (department_id),
  CONSTRAINT fk_student_member FOREIGN KEY (member_id) REFERENCES members (member_id),
  CONSTRAINT fk_student_batch FOREIGN KEY (import_batch_id) REFERENCES student_import_batches (batch_id),
  INDEX idx_student_department (department_id),
  INDEX idx_student_batch (batch),
  INDEX idx_student_session (academic_session),
  INDEX idx_student_name (full_name)
);

CREATE TABLE student_import_errors (
  error_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  batch_id BIGINT NOT NULL,
  file_row INT NOT NULL,
  field_name VARCHAR(60),
  message VARCHAR(500) NOT NULL,
  row_data VARCHAR(1000), -- legacy column; migration 008 removes it after all installs reach this schema
  CONSTRAINT fk_error_batch FOREIGN KEY (batch_id) REFERENCES student_import_batches (batch_id)
);

-- Seed departments known today; departments stay fully dynamic afterwards.
INSERT INTO departments (department_name, department_code, description) VALUES
  ('Law', 'LLB', 'Department of Law'),
  ('Computer Science and Engineering', 'CSE', 'Department of Computer Science and Engineering'),
  ('Electrical and Electronic Engineering', 'EEE', 'Department of Electrical and Electronic Engineering'),
  ('Bachelor of Business Administration', 'BBA', 'Department of Business Administration offering BBA — management, marketing and finance.'),
  ('English Language and Literature', 'ELL', 'Department of English Language and Literature');
