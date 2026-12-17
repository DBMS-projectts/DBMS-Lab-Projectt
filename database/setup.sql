-- ============================================================================
-- LIMS — Library Management System: ONE-FILE DATABASE SETUP
-- ============================================================================
-- Run this ONE file on a MySQL 8 server and the complete lims_db database
-- is created: base schema, seed/demo data, views, stored procedures,
-- triggers and migrations 002-025 (014-016, 018, 020, 023 and 025 are folded into
-- the parts below; 019's BBA full form is already in the seeded
-- departments; 025 report rejection is the final part), in order.
--
-- HOW TO RUN (as root):
--   MySQL Workbench : open this file and Execute
--   Command line    : mysql -u root -p < setup.sql
--
-- FOR A FRESH DATABASE ONLY. Do not run it on an existing lims_db —
-- it is a from-scratch setup, not an upgrade. (To upgrade an existing
-- database, run the individual files in database/migrations/ instead.)
--
-- Migration 001 is NOT included on purpose: the current schema.sql and
-- seed.sql already contain its changes (borrowing_months, the borrowing
-- period check, renewal_count, member-type values). Running 001 on a
-- fresh database would fail with duplicate-column errors. 001 remains in
-- database/migrations/ for databases created from the OLD schema only.
--
-- Demo data (sample book, demo accounts, loan scenarios) is separate:
-- run database/demo_data.sql against a lims_demo database, not this one.
-- After this file: set DB_PASSWORD and LIMS_ADMIN_EMAIL /
-- LIMS_ADMIN_PASSWORD, start the backend (the first ADMIN is created at
-- startup), and log in with that admin. Sample students for all IIUC
-- departments can then be imported from docs/sample-data/.
-- ============================================================================


-- ============================================================================
-- PART 1/21 — database/schema.sql (base schema; creates lims_db)
-- ============================================================================
CREATE DATABASE IF NOT EXISTS lims_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE lims_db;

CREATE TABLE roles (
  role_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  role_name VARCHAR(40) NOT NULL UNIQUE
);

CREATE TABLE users (
  user_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  role_id BIGINT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(25),
  semester VARCHAR(30),
  address VARCHAR(255),
  avatar_data MEDIUMTEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(role_id)
);

CREATE TABLE member_types (
  member_type_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  type_name VARCHAR(50) NOT NULL UNIQUE,
  max_books INT NOT NULL,
  borrowing_days INT NOT NULL,
  borrowing_months INT NOT NULL DEFAULT 0,
  fine_per_day DECIMAL(8,2) NOT NULL DEFAULT 1.00,
  CONSTRAINT chk_member_max_books CHECK (max_books > 0),
  CONSTRAINT chk_member_borrowing_period CHECK (borrowing_days >= 0 AND borrowing_months >= 0 AND (borrowing_days > 0 OR borrowing_months > 0)),
  CONSTRAINT chk_member_fine CHECK (fine_per_day >= 0)
);

CREATE TABLE members (
  member_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL UNIQUE,
  member_type_id BIGINT NOT NULL,
  join_date DATE NOT NULL,
  expiry_date DATE,
  membership_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  CONSTRAINT fk_members_user FOREIGN KEY (user_id) REFERENCES users(user_id),
  CONSTRAINT fk_members_type FOREIGN KEY (member_type_id) REFERENCES member_types(member_type_id),
  CONSTRAINT chk_membership_status CHECK (membership_status IN ('ACTIVE','EXPIRED','SUSPENDED')),
  CONSTRAINT chk_membership_dates CHECK (expiry_date IS NULL OR expiry_date >= join_date)
);

CREATE TABLE publishers (
  publisher_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  publisher_name VARCHAR(150) NOT NULL UNIQUE,
  address VARCHAR(255)
);

CREATE TABLE categories (
  category_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  category_name VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(500)
);

CREATE TABLE authors (
  author_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  author_name VARCHAR(150) NOT NULL,
  country VARCHAR(80)
);

CREATE TABLE books (
  book_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  publisher_id BIGINT,
  category_id BIGINT NOT NULL,
  isbn VARCHAR(20) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  edition VARCHAR(50),
  publication_year INT,
  CONSTRAINT fk_books_publisher FOREIGN KEY (publisher_id) REFERENCES publishers(publisher_id),
  CONSTRAINT fk_books_category FOREIGN KEY (category_id) REFERENCES categories(category_id),
  CONSTRAINT chk_publication_year CHECK (publication_year IS NULL OR publication_year BETWEEN 1400 AND 2100)
);

CREATE TABLE book_authors (
  book_id BIGINT NOT NULL,
  author_id BIGINT NOT NULL,
  PRIMARY KEY (book_id, author_id),
  CONSTRAINT fk_book_authors_book FOREIGN KEY (book_id) REFERENCES books(book_id) ON DELETE CASCADE,
  CONSTRAINT fk_book_authors_author FOREIGN KEY (author_id) REFERENCES authors(author_id) ON DELETE CASCADE
);

CREATE TABLE book_copies (
  copy_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  book_id BIGINT NOT NULL,
  accession_number VARCHAR(50) NOT NULL UNIQUE,
  copy_status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
  condition_status VARCHAR(20) NOT NULL DEFAULT 'GOOD',
  shelf_location VARCHAR(100) NULL,
  CONSTRAINT fk_copies_book FOREIGN KEY (book_id) REFERENCES books(book_id),
  CONSTRAINT chk_copy_status CHECK (copy_status IN ('AVAILABLE','BORROWED','DAMAGED','LOST')),
  CONSTRAINT chk_copy_condition CHECK (condition_status IN ('GOOD','FAIR','DAMAGED'))
);

CREATE TABLE borrowings (
  borrowing_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  member_id BIGINT NOT NULL,
  copy_id BIGINT NOT NULL,
  issued_by BIGINT NOT NULL,
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  return_date DATE,
  renewal_count INT NOT NULL DEFAULT 0,
  borrowing_status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  CONSTRAINT fk_borrowings_member FOREIGN KEY (member_id) REFERENCES members(member_id),
  CONSTRAINT fk_borrowings_copy FOREIGN KEY (copy_id) REFERENCES book_copies(copy_id),
  CONSTRAINT fk_borrowings_issuer FOREIGN KEY (issued_by) REFERENCES users(user_id),
  CONSTRAINT chk_borrowing_dates CHECK (due_date >= issue_date),
  CONSTRAINT chk_return_date CHECK (return_date IS NULL OR return_date >= issue_date),
  CONSTRAINT chk_renewal_count CHECK (renewal_count BETWEEN 0 AND 2),
  CONSTRAINT chk_borrowing_status CHECK (borrowing_status IN ('ACTIVE','RETURNED','OVERDUE'))
);

CREATE TABLE reservations (
  reservation_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  member_id BIGINT NOT NULL,
  book_id BIGINT NOT NULL,
  reservation_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reservation_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  CONSTRAINT fk_reservations_member FOREIGN KEY (member_id) REFERENCES members(member_id),
  CONSTRAINT fk_reservations_book FOREIGN KEY (book_id) REFERENCES books(book_id),
  CONSTRAINT chk_reservation_status CHECK (reservation_status IN ('PENDING','FULFILLED','CANCELLED','EXPIRED'))
);

CREATE TABLE fines (
  fine_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  borrowing_id BIGINT NOT NULL UNIQUE,
  fine_amount DECIMAL(10,2) NOT NULL,
  fine_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID',
  assessed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_fines_borrowing FOREIGN KEY (borrowing_id) REFERENCES borrowings(borrowing_id),
  CONSTRAINT chk_fine_amount CHECK (fine_amount >= 0),
  CONSTRAINT chk_fine_status CHECK (fine_status IN ('UNPAID','PARTIALLY_PAID','PAID','WAIVED'))
);

CREATE TABLE payments (
  payment_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  fine_id BIGINT NOT NULL,
  amount_paid DECIMAL(10,2) NOT NULL,
  payment_date TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  payment_method VARCHAR(30) NOT NULL,
  CONSTRAINT fk_payments_fine FOREIGN KEY (fine_id) REFERENCES fines(fine_id),
  CONSTRAINT chk_payment_amount CHECK (amount_paid > 0)
);

CREATE INDEX idx_books_title ON books(title);
CREATE INDEX idx_borrowings_member ON borrowings(member_id);
CREATE INDEX idx_borrowings_copy_status ON borrowings(copy_id, borrowing_status);
CREATE INDEX idx_reservations_book_status ON reservations(book_id, reservation_status);

-- ============================================================================
-- ============================================================================
-- PART 2/21 — database/seed.sql (reference data only: roles, member types,
-- categories, publishers — no accounts, no catalogue rows)
-- ============================================================================

-- Reference data only (Phase 5 split): roles, borrowing policies,
-- categories and publishers. This file creates NO login accounts and NO
-- catalogue rows. The sample book, the demo accounts and the demo loan
-- scenarios live in database/demo_data.sql and belong in the separate
-- lims_demo database, never in production data.

-- Roles used by authentication and member registration.
INSERT INTO roles (role_name)
SELECT x.role_name
FROM (
    SELECT 'ADMIN' AS role_name
    UNION ALL SELECT 'LIBRARIAN'
    UNION ALL SELECT 'MEMBER'
    UNION ALL SELECT 'STUDENT'
    UNION ALL SELECT 'TEACHER'
    UNION ALL SELECT 'GENERAL'
) x
WHERE NOT EXISTS (
    SELECT 1 FROM roles r WHERE r.role_name = x.role_name
);

-- Borrowing policies. Keep names aligned with member roles where applicable.
INSERT INTO member_types
    (type_name, max_books, borrowing_days, borrowing_months, fine_per_day)
SELECT x.type_name, x.max_books, x.borrowing_days, x.borrowing_months, x.fine_per_day
FROM (
    SELECT 'STUDENT' AS type_name, 4 AS max_books, 15 AS borrowing_days, 0 AS borrowing_months, 1.00 AS fine_per_day
    UNION ALL SELECT 'ADMIN_STAFF', 4, 30, 0, 1.00
    UNION ALL SELECT 'TEACHER', 1, 0, 6, 1.00
    UNION ALL SELECT 'GENERAL', 2, 14, 0, 1.00
) x
WHERE NOT EXISTS (
    SELECT 1 FROM member_types mt WHERE mt.type_name = x.type_name
);

-- Catalogue categories.
INSERT INTO categories (category_name, description)
SELECT x.category_name, x.description
FROM (
    SELECT 'Computer Science' AS category_name, 'Computing, software and information technology' AS description
    UNION ALL SELECT 'Software Engineering', 'Software design, development, testing and maintenance'
    UNION ALL SELECT 'Database Management', 'Database systems, SQL, data modelling and administration'
    UNION ALL SELECT 'Artificial Intelligence', 'Artificial intelligence concepts and applications'
    UNION ALL SELECT 'Machine Learning', 'Machine learning methods and practical applications'
    UNION ALL SELECT 'Web Development', 'Frontend, backend and full-stack web development'
    UNION ALL SELECT 'Networking', 'Computer networks and communication systems'
    UNION ALL SELECT 'Cyber Security', 'Information security, privacy and ethical hacking'
    UNION ALL SELECT 'Mathematics', 'Pure and applied mathematics'
    UNION ALL SELECT 'Physics', 'Classical and modern physics'
    UNION ALL SELECT 'Chemistry', 'General, organic and applied chemistry'
    UNION ALL SELECT 'Literature', 'Fiction, poetry and literary works'
    UNION ALL SELECT 'History', 'World, regional and cultural history'
    UNION ALL SELECT 'Islamic Studies', 'Islamic history, culture and scholarship'
    UNION ALL SELECT 'Business Studies', 'Business, management, finance and economics'
) x
WHERE NOT EXISTS (
    SELECT 1 FROM categories c WHERE c.category_name = x.category_name
);

-- Common academic and technical publishers.
INSERT INTO publishers (publisher_name, address)
SELECT x.publisher_name, NULL
FROM (
    SELECT 'Pearson' AS publisher_name
    UNION ALL SELECT 'McGraw Hill'
    UNION ALL SELECT 'Oxford University Press'
    UNION ALL SELECT 'Cambridge University Press'
    UNION ALL SELECT 'Wiley'
    UNION ALL SELECT 'Springer Nature'
    UNION ALL SELECT 'Packt Publishing'
    UNION ALL SELECT 'O''Reilly Media'
    UNION ALL SELECT 'Prentice Hall'
    UNION ALL SELECT 'CRC Press'
    UNION ALL SELECT 'Cengage'
    UNION ALL SELECT 'MIT Press'
) x
WHERE NOT EXISTS (
    SELECT 1 FROM publishers p WHERE p.publisher_name = x.publisher_name
);


-- ============================================================================
-- PART 3/21 — database/views.sql
-- ============================================================================
USE lims_db;

CREATE OR REPLACE VIEW vw_available_books AS
SELECT b.book_id, b.isbn, b.title, c.category_name,
       COUNT(bc.copy_id) AS total_copies,
       SUM(CASE WHEN bc.copy_status = 'AVAILABLE' AND bc.condition_status <> 'DAMAGED' THEN 1 ELSE 0 END) AS available_copies
FROM books b
JOIN categories c ON c.category_id = b.category_id
LEFT JOIN book_copies bc ON bc.book_id = b.book_id
GROUP BY b.book_id, b.isbn, b.title, c.category_name;

CREATE OR REPLACE VIEW vw_active_borrowings AS
SELECT br.borrowing_id, m.member_id, u.full_name AS member_name,
       b.title, bc.accession_number, br.issue_date, br.due_date,
       CASE WHEN br.due_date < CURRENT_DATE THEN 'OVERDUE' ELSE 'ACTIVE' END AS current_status
FROM borrowings br
JOIN members m ON m.member_id = br.member_id
JOIN users u ON u.user_id = m.user_id
JOIN book_copies bc ON bc.copy_id = br.copy_id
JOIN books b ON b.book_id = bc.book_id
WHERE br.return_date IS NULL;

CREATE OR REPLACE VIEW vw_fine_balances AS
SELECT f.fine_id, f.borrowing_id, f.fine_amount,
       COALESCE(SUM(p.amount_paid),0) AS total_paid,
       f.fine_amount - COALESCE(SUM(p.amount_paid),0) AS balance_due,
       f.fine_status
FROM fines f
LEFT JOIN payments p ON p.fine_id = f.fine_id
GROUP BY f.fine_id, f.borrowing_id, f.fine_amount, f.fine_status;

-- ============================================================================
-- PART 4/21 — database/procedures.sql (stored procedures)
-- ============================================================================

USE lims_db;

DROP PROCEDURE IF EXISTS sp_issue_book;
DROP PROCEDURE IF EXISTS sp_renew_book;
DROP PROCEDURE IF EXISTS sp_return_book;
DROP PROCEDURE IF EXISTS sp_record_fine_payment;

DELIMITER $$

CREATE PROCEDURE sp_issue_book(
  IN p_member_id BIGINT,
  IN p_copy_id BIGINT,
  IN p_issued_by BIGINT
)
BEGIN
  DECLARE v_member_status VARCHAR(20);
  DECLARE v_expiry_date DATE;
  DECLARE v_max_books INT;
  DECLARE v_loan_days INT;
  DECLARE v_loan_months INT;
  DECLARE v_active_count INT;
  DECLARE v_copy_status VARCHAR(20);
  DECLARE v_borrowing_id BIGINT;
  DECLARE v_due_date DATE;
  DECLARE v_unpaid DECIMAL(10,2);
  DECLARE v_overdue_count INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member or book copy not found';
  END;

  START TRANSACTION;

  SELECT m.membership_status, m.expiry_date, mt.max_books, mt.borrowing_days, mt.borrowing_months
    INTO v_member_status, v_expiry_date, v_max_books, v_loan_days, v_loan_months
  FROM members m
  JOIN member_types mt ON mt.member_type_id = m.member_type_id
  WHERE m.member_id = p_member_id
  FOR UPDATE;

  IF v_member_status <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member is not active';
  END IF;

  IF v_expiry_date IS NOT NULL AND v_expiry_date < CURRENT_DATE THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Membership has expired';
  END IF;

  SELECT copy_status INTO v_copy_status
  FROM book_copies
  WHERE copy_id = p_copy_id
  FOR UPDATE;

  IF v_copy_status <> 'AVAILABLE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Book copy is not available';
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM borrowings
  WHERE member_id = p_member_id
    AND borrowing_status IN ('ACTIVE','OVERDUE');

  IF v_active_count >= v_max_books THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has reached the borrowing limit';
  END IF;

  -- A member who owes the library money must settle it before taking
  -- another book (the same rule clearance already enforces).
  SELECT COALESCE(SUM(fb.balance_due), 0) INTO v_unpaid
  FROM vw_fine_balances fb
  JOIN borrowings br ON br.borrowing_id = fb.borrowing_id
  WHERE br.member_id = p_member_id
    AND fb.fine_status IN ('UNPAID','PARTIALLY_PAID');

  IF v_unpaid > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has unpaid fines; issue is blocked until the balance is settled';
  END IF;

  SELECT COUNT(*) INTO v_overdue_count
  FROM borrowings
  WHERE member_id = p_member_id
    AND borrowing_status = 'ACTIVE'
    AND return_date IS NULL
    AND due_date < CURRENT_DATE;

  IF v_overdue_count > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has overdue books; return them before borrowing more';
  END IF;

  IF v_loan_months > 0 THEN
    SET v_due_date = DATE_ADD(CURRENT_DATE, INTERVAL v_loan_months MONTH);
  ELSE
    SET v_due_date = DATE_ADD(CURRENT_DATE, INTERVAL v_loan_days DAY);
  END IF;

  INSERT INTO borrowings(member_id, copy_id, issued_by, issue_date, due_date, borrowing_status)
  VALUES (p_member_id, p_copy_id, p_issued_by, CURRENT_DATE, v_due_date, 'ACTIVE');

  SET v_borrowing_id = LAST_INSERT_ID();

  -- trg_borrowings_after_insert updates the physical copy status.

  COMMIT;
  SELECT v_borrowing_id AS borrowing_id, v_due_date AS due_date;
END$$

CREATE PROCEDURE sp_renew_book(IN p_borrowing_id BIGINT)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_due_date DATE;
  DECLARE v_renewal_count INT;
  DECLARE v_loan_days INT;
  DECLARE v_loan_months INT;
  DECLARE v_new_due_date DATE;
  DECLARE v_member_id BIGINT;
  DECLARE v_book_id BIGINT;
  DECLARE v_waiting INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Borrowing record not found';
  END;

  START TRANSACTION;

  SELECT b.borrowing_status, b.due_date, b.renewal_count, b.member_id,
         mt.borrowing_days, mt.borrowing_months
    INTO v_status, v_due_date, v_renewal_count, v_member_id, v_loan_days, v_loan_months
  FROM borrowings b
  JOIN members m ON m.member_id = b.member_id
  JOIN member_types mt ON mt.member_type_id = m.member_type_id
  WHERE b.borrowing_id = p_borrowing_id
  FOR UPDATE;

  IF v_status <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only active borrowings can be renewed';
  END IF;

  IF v_due_date < CURRENT_DATE THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Overdue books cannot be renewed';
  END IF;

  IF v_renewal_count >= 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Maximum two renewals allowed';
  END IF;

  -- If another member is queued for this book, the current holder cannot
  -- extend the loan past them.
  SELECT bc.book_id INTO v_book_id
  FROM borrowings b
  JOIN book_copies bc ON bc.copy_id = b.copy_id
  WHERE b.borrowing_id = p_borrowing_id;

  SELECT COUNT(*) INTO v_waiting
  FROM reservations
  WHERE book_id = v_book_id
    AND reservation_status = 'PENDING'
    AND member_id <> v_member_id;

  IF v_waiting > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Another member is waiting for this book; renewal is not allowed';
  END IF;

  IF v_loan_months > 0 THEN
    SET v_new_due_date = DATE_ADD(v_due_date, INTERVAL v_loan_months MONTH);
  ELSE
    SET v_new_due_date = DATE_ADD(v_due_date, INTERVAL v_loan_days DAY);
  END IF;

  UPDATE borrowings
  SET due_date = v_new_due_date,
      renewal_count = renewal_count + 1
  WHERE borrowing_id = p_borrowing_id;

  COMMIT;
  SELECT p_borrowing_id AS borrowing_id,
         v_new_due_date AS due_date,
         v_renewal_count + 1 AS renewal_count;
END$$

CREATE PROCEDURE sp_return_book(IN p_borrowing_id BIGINT)
BEGIN
  DECLARE v_status VARCHAR(20);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Borrowing record not found';
  END;

  START TRANSACTION;

  SELECT borrowing_status INTO v_status
  FROM borrowings
  WHERE borrowing_id = p_borrowing_id
  FOR UPDATE;

  IF v_status NOT IN ('ACTIVE','OVERDUE') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Borrowing is not currently active';
  END IF;

  UPDATE borrowings
  SET return_date = CURRENT_DATE,
      borrowing_status = 'RETURNED'
  WHERE borrowing_id = p_borrowing_id;

  -- trg_borrowings_after_update restores copy status and assesses overdue fine.

  COMMIT;
END$$

CREATE PROCEDURE sp_record_fine_payment(
  IN p_fine_id BIGINT,
  IN p_amount DECIMAL(10,2),
  IN p_method VARCHAR(30),
  IN p_received_by BIGINT
)
BEGIN
  DECLARE v_fine_amount DECIMAL(10,2);
  DECLARE v_paid DECIMAL(10,2);
  DECLARE v_remaining DECIMAL(10,2);
  DECLARE v_fine_status VARCHAR(20);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Fine record not found';
  END;

  START TRANSACTION;

  SELECT fine_amount, fine_status
    INTO v_fine_amount, v_fine_status
  FROM fines
  WHERE fine_id = p_fine_id
  FOR UPDATE;

  IF v_fine_status IN ('PAID','WAIVED') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This fine cannot accept further payments';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Payment amount must be greater than zero';
  END IF;

  IF p_method IS NULL OR CHAR_LENGTH(TRIM(p_method)) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Payment method is required';
  END IF;

  IF UPPER(TRIM(p_method)) = 'WAIVER' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Waivers are recorded from the waive action, not as a payment method';
  END IF;

  SELECT COALESCE(SUM(amount_paid),0) INTO v_paid
  FROM payments WHERE fine_id = p_fine_id;

  SET v_remaining = v_fine_amount - v_paid;

  IF p_amount > v_remaining THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Payment amount exceeds the remaining fine';
  END IF;

  INSERT INTO payments(fine_id, amount_paid, payment_method, received_by)
  VALUES (p_fine_id, p_amount, TRIM(p_method), p_received_by);

  SET v_paid = v_paid + p_amount;

  UPDATE fines
  SET fine_status = CASE
    WHEN v_paid >= v_fine_amount THEN 'PAID'
    ELSE 'PARTIALLY_PAID'
  END
  WHERE fine_id = p_fine_id;

  COMMIT;
END$$

DELIMITER ;

-- ============================================================================
-- PART 5/21 — database/triggers.sql
-- ============================================================================
USE lims_db;

-- Make this script safe to re-run during development.
DROP TRIGGER IF EXISTS trg_borrowings_before_insert;
DROP TRIGGER IF EXISTS trg_borrowings_after_insert;
DROP TRIGGER IF EXISTS trg_borrowings_after_update;

DELIMITER $$

CREATE TRIGGER trg_borrowings_before_insert
BEFORE INSERT ON borrowings
FOR EACH ROW
BEGIN
  DECLARE v_copy_status VARCHAR(20);
  DECLARE v_condition_status VARCHAR(20);
  DECLARE v_member_status VARCHAR(20);
  DECLARE v_max_books INT;
  DECLARE v_active_count INT;

  SELECT copy_status, condition_status
    INTO v_copy_status, v_condition_status
  FROM book_copies
  WHERE copy_id = NEW.copy_id;

  IF v_copy_status <> 'AVAILABLE' OR v_condition_status = 'DAMAGED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Book copy is not available for borrowing';
  END IF;

  SELECT m.membership_status, mt.max_books
    INTO v_member_status, v_max_books
  FROM members m
  JOIN member_types mt ON mt.member_type_id = m.member_type_id
  WHERE m.member_id = NEW.member_id;

  IF v_member_status <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member is not active';
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM borrowings
  WHERE member_id = NEW.member_id
    AND borrowing_status IN ('ACTIVE','OVERDUE');

  IF v_active_count >= v_max_books THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Borrowing limit exceeded';
  END IF;
END$$

CREATE TRIGGER trg_borrowings_after_insert
AFTER INSERT ON borrowings
FOR EACH ROW
BEGIN
  UPDATE book_copies
  SET copy_status = 'BORROWED'
  WHERE copy_id = NEW.copy_id;
END$$

CREATE TRIGGER trg_borrowings_after_update
AFTER UPDATE ON borrowings
FOR EACH ROW
BEGIN
  DECLARE v_fine_per_day DECIMAL(8,2);
  DECLARE v_days_overdue INT;

  IF OLD.return_date IS NULL
     AND NEW.return_date IS NOT NULL
     AND NEW.borrowing_status = 'RETURNED' THEN

    UPDATE book_copies
    SET copy_status = CASE
      WHEN condition_status = 'DAMAGED' THEN 'DAMAGED'
      ELSE 'AVAILABLE'
    END
    WHERE copy_id = NEW.copy_id;

    SELECT mt.fine_per_day INTO v_fine_per_day
    FROM members m
    JOIN member_types mt ON mt.member_type_id = m.member_type_id
    WHERE m.member_id = NEW.member_id;

    SET v_days_overdue = GREATEST(DATEDIFF(NEW.return_date, NEW.due_date), 0);

    IF v_days_overdue > 0 THEN
      INSERT INTO fines(borrowing_id, fine_amount, fine_status)
      VALUES (NEW.borrowing_id, v_days_overdue * v_fine_per_day, 'UNPAID');
    END IF;
  END IF;
END$$

DELIMITER ;

-- ============================================================================
-- PART 6/21 — migration 002: completion features
-- ============================================================================
USE lims_db;

-- ============================================================
-- Migration 002: completion features
-- Run AFTER schema.sql, seed.sql, views.sql, procedures.sql,
-- triggers.sql (and after 001 on older databases).
-- ============================================================

-- 1. Book cover images (used by the catalogue UI).
ALTER TABLE books
  ADD COLUMN cover_image_url VARCHAR(500) NULL AFTER publication_year;

-- 1a. Direct cover upload (migration 020): uploaded image bytes + type.
ALTER TABLE books
  ADD COLUMN cover_image_data MEDIUMBLOB NULL AFTER cover_image_url,
  ADD COLUMN cover_image_type VARCHAR(50) NULL AFTER cover_image_data;

-- 1b. E-resource links: read-online and download URLs for e-books,
--     e-journals, e-magazines, e-newspapers and e-thesis entries.
ALTER TABLE books
  ADD COLUMN content_url VARCHAR(500) NULL AFTER cover_image_url,
  ADD COLUMN download_url VARCHAR(500) NULL AFTER content_url;

-- 1c. Electronic-resource catalogue categories.
INSERT INTO categories (category_name, description)
SELECT 'e-Books', 'Electronic books and digital book records'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Books');

INSERT INTO categories (category_name, description)
SELECT 'e-Journals', 'Electronic journals and scholarly article records'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Journals');

INSERT INTO categories (category_name, description)
SELECT 'e-Magazines', 'Electronic magazines and periodicals'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Magazines');

INSERT INTO categories (category_name, description)
SELECT 'e-Newspapers', 'Electronic newspapers and news archives'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Newspapers');

INSERT INTO categories (category_name, description)
SELECT 'e-Thesis', 'University theses and dissertations'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Thesis');

-- 2. Allow NOT_FOR_LOAN copies (reference / restricted copies that are
--    visible in the catalogue but never issued, as in the real library).
ALTER TABLE book_copies DROP CHECK chk_copy_status;
ALTER TABLE book_copies
  ADD CONSTRAINT chk_copy_status
  CHECK (copy_status IN ('AVAILABLE','BORROWED','DAMAGED','LOST','NOT_FOR_LOAN'));

-- 3. Roles aligned with member types so self-registration can assign a
--    meaningful role (seed.sql only created ADMIN, LIBRARIAN, MEMBER).
INSERT INTO roles(role_name)
SELECT 'STUDENT'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE role_name = 'STUDENT');

INSERT INTO roles(role_name)
SELECT 'TEACHER'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE role_name = 'TEACHER');

INSERT INTO roles(role_name)
SELECT 'GENERAL'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE role_name = 'GENERAL');

-- 4. Audit trail for write operations (populated by AuditInterceptor).
CREATE TABLE IF NOT EXISTS audit_logs (
  audit_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  username VARCHAR(150),
  action VARCHAR(10) NOT NULL,
  request_path VARCHAR(255),
  status_code INT,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5. Per-member activity summary (report: member activity).
CREATE OR REPLACE VIEW vw_member_activity AS
SELECT m.member_id,
       u.full_name AS member_name,
       mt.type_name AS member_type,
       (SELECT COUNT(*) FROM borrowings b
         WHERE b.member_id = m.member_id) AS total_borrowings,
       (SELECT COUNT(*) FROM borrowings b
         WHERE b.member_id = m.member_id
           AND b.return_date IS NULL) AS active_borrowings,
       (SELECT COUNT(*) FROM borrowings b
         WHERE b.member_id = m.member_id
           AND b.return_date IS NULL
           AND b.due_date < CURRENT_DATE) AS overdue_borrowings,
       COALESCE((SELECT SUM(f.fine_amount)
                   FROM fines f
                   JOIN borrowings b ON b.borrowing_id = f.borrowing_id
                  WHERE b.member_id = m.member_id), 0) AS total_fines,
       COALESCE((SELECT SUM(fb.balance_due)
                   FROM vw_fine_balances fb
                   JOIN borrowings b ON b.borrowing_id = fb.borrowing_id
                  WHERE b.member_id = m.member_id
                    AND fb.fine_status IN ('UNPAID','PARTIALLY_PAID')), 0) AS unpaid_balance
FROM members m
JOIN users u ON u.user_id = m.user_id
JOIN member_types mt ON mt.member_type_id = m.member_type_id;

-- 6. Most borrowed books (report).
CREATE OR REPLACE VIEW vw_most_borrowed_books AS
SELECT b.book_id, b.title, b.isbn, COUNT(br.borrowing_id) AS borrow_count
FROM books b
JOIN book_copies bc ON bc.book_id = b.book_id
JOIN borrowings br ON br.copy_id = bc.copy_id
GROUP BY b.book_id, b.title, b.isbn;

-- 7. Overdue loans with member contact details (report + follow-up).
CREATE OR REPLACE VIEW vw_overdue_books AS
SELECT br.borrowing_id,
       m.member_id,
       u.full_name AS member_name,
       u.email AS member_email,
       u.phone AS member_phone,
       b.book_id,
       b.title,
       bc.accession_number,
       br.issue_date,
       br.due_date,
       DATEDIFF(CURRENT_DATE, br.due_date) AS days_overdue
FROM borrowings br
JOIN members m ON m.member_id = br.member_id
JOIN users u ON u.user_id = m.user_id
JOIN book_copies bc ON bc.copy_id = br.copy_id
JOIN books b ON b.book_id = bc.book_id
WHERE br.return_date IS NULL
  AND br.due_date < CURRENT_DATE;

-- 8. Accounts: NONE are created here any more. Earlier revisions seeded
--    three demo accounts with published passwords; on a real deployment
--    that is a standing backdoor, so they were removed in Phase 2.
--    Create the first ADMIN at first startup instead, by setting the
--    LIMS_ADMIN_EMAIL and LIMS_ADMIN_PASSWORD environment variables
--    (see AdminBootstrap). Demo accounts live only in the separate demo
--    database (demo data), never in a production migration.

-- ============================================================================
-- PART 7/21 — migration 003: AI assistant tables
-- ============================================================================
USE lims_db;

-- Every question asked to the AI assistant, with the intent it was classified as.
-- Used for (1) the per-user rate limit and (2) an admin report of what users ask.
CREATE TABLE IF NOT EXISTS ai_chat_log (
  log_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL,
  question VARCHAR(500) NOT NULL,
  intent VARCHAR(30) NOT NULL,
  answer TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ai_log_user FOREIGN KEY (user_id) REFERENCES users(user_id),
  CONSTRAINT chk_ai_log_intent CHECK (intent IN
    ('SEARCH_BOOKS','MY_LOANS','MY_FINES','RECOMMEND','RULES','OVERDUE_SUMMARY','OTHER'))
);

CREATE INDEX idx_ai_log_user_time ON ai_chat_log(user_id, created_at);

-- Admin report: which kinds of questions users ask most.
CREATE OR REPLACE VIEW vw_ai_intent_usage AS
SELECT intent, COUNT(*) AS questions, MAX(created_at) AS last_asked
FROM ai_chat_log
GROUP BY intent;

-- ============================================================================
-- PART 8/21 — migration 004: catalogue categories + publishers
-- ============================================================================
USE lims_db;

-- Add catalogue categories without duplicating existing rows.
INSERT INTO categories (category_name, description)
SELECT 'Software Engineering', 'Software design, development, testing and maintenance'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Software Engineering');

INSERT INTO categories (category_name, description)
SELECT 'Database Management', 'Database systems, SQL, data modelling and administration'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Database Management');

INSERT INTO categories (category_name, description)
SELECT 'Artificial Intelligence', 'Artificial intelligence concepts and applications'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Artificial Intelligence');

INSERT INTO categories (category_name, description)
SELECT 'Machine Learning', 'Machine learning methods and practical applications'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Machine Learning');

INSERT INTO categories (category_name, description)
SELECT 'Web Development', 'Frontend, backend and full-stack web development'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Web Development');

INSERT INTO categories (category_name, description)
SELECT 'Networking', 'Computer networks and communication systems'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Networking');

INSERT INTO categories (category_name, description)
SELECT 'Cyber Security', 'Information security, privacy and ethical hacking'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Cyber Security');

INSERT INTO categories (category_name, description)
SELECT 'Physics', 'Classical and modern physics'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Physics');

INSERT INTO categories (category_name, description)
SELECT 'Chemistry', 'General, organic and applied chemistry'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Chemistry');

INSERT INTO categories (category_name, description)
SELECT 'History', 'World, regional and cultural history'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'History');

INSERT INTO categories (category_name, description)
SELECT 'Islamic Studies', 'Islamic history, culture and scholarship'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Islamic Studies');

INSERT INTO categories (category_name, description)
SELECT 'Business Studies', 'Business, management, finance and economics'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'Business Studies');

-- Add commonly used academic and technical publishers without duplicates.
INSERT INTO publishers (publisher_name)
SELECT 'Pearson'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Pearson');

INSERT INTO publishers (publisher_name)
SELECT 'McGraw Hill'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'McGraw Hill');

INSERT INTO publishers (publisher_name)
SELECT 'Oxford University Press'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Oxford University Press');

INSERT INTO publishers (publisher_name)
SELECT 'Cambridge University Press'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Cambridge University Press');

INSERT INTO publishers (publisher_name)
SELECT 'Wiley'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Wiley');

INSERT INTO publishers (publisher_name)
SELECT 'Springer Nature'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Springer Nature');

INSERT INTO publishers (publisher_name)
SELECT 'Packt Publishing'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Packt Publishing');

INSERT INTO publishers (publisher_name)
SELECT 'O''Reilly Media'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'O''Reilly Media');

INSERT INTO publishers (publisher_name)
SELECT 'Prentice Hall'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Prentice Hall');

INSERT INTO publishers (publisher_name)
SELECT 'CRC Press'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'CRC Press');

INSERT INTO publishers (publisher_name)
SELECT 'Cengage'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'Cengage');

INSERT INTO publishers (publisher_name)
SELECT 'MIT Press'
WHERE NOT EXISTS (SELECT 1 FROM publishers WHERE publisher_name = 'MIT Press');

-- ============================================================================
-- PART 9/21 — migration 005: one PENDING reservation per member/book
-- ============================================================================
USE lims_db;

-- One member may hold only ONE pending reservation per book.
--
-- MySQL unique indexes ignore NULL values, so the generated key below only
-- "exists" while a reservation is PENDING; cancelled, fulfilled and expired
-- rows all map to NULL and never collide with each other.
--
-- If this fails with a duplicate-key error while building the index, the
-- table still contains live duplicate PENDING rows: cancel the extras first
-- (keep the oldest reservation_id per member/book), then re-run.

ALTER TABLE reservations
  ADD COLUMN pending_key VARCHAR(45)
    GENERATED ALWAYS AS (
      CASE WHEN reservation_status = 'PENDING'
           THEN CONCAT(member_id, ':', book_id)
           ELSE NULL
      END
    ) STORED,
  ADD UNIQUE KEY uq_reservations_pending (pending_key);

-- ============================================================================
-- PART 10/21 — migration 006: patron directory (departments, student records, import batches)
-- ============================================================================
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

-- ============================================================================
-- PART 11/21 — migration 007: student import staging table
-- ============================================================================
-- Migration 007: persistent staging for two-step student directory import.
-- Run after database/migrations/006_patron_directory.sql.
-- Only valid normalized rows are staged; invalid-row messages never store raw PII.

CREATE TABLE student_import_rows (
  row_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  batch_id BIGINT NOT NULL,
  file_row INT NOT NULL,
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
  CONSTRAINT uq_import_batch_row UNIQUE (batch_id, file_row),
  INDEX idx_import_row_batch (batch_id),
  INDEX idx_import_row_student_id (student_id)
);

-- ============================================================================
-- PART 12/21 — migration 008: drop unused raw-row column from import errors
-- ============================================================================
-- Migration 008: remove raw rejected-row data from student import errors.
-- Error records and downloadable reports retain row number, field and message only.
-- Apply after migration 006 on both existing and fresh databases before deploying the updated backend.

ALTER TABLE student_import_errors DROP COLUMN row_data;

-- ============================================================================
-- PART 13/21 — migration 009: all IIUC departments
-- ============================================================================
INSERT INTO departments (department_name, department_code, status)
SELECT 'Computer & Communication Engineering', 'CCE', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'CCE');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Electronic & Telecommunication Engineering', 'ETE', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'ETE');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Civil Engineering', 'CE', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'CE');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Pharmacy', 'PHARM', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'PHARM');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Economics & Banking', 'EB', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'EB');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Arabic Language & Literature', 'ALL', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'ALL');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Qur''anic Sciences & Islamic Studies', 'QSIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'QSIS');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Da''wah & Islamic Studies', 'DIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'DIS');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Sciences of Hadith & Islamic Studies', 'SHIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'SHIS');
INSERT INTO departments (department_name, department_code, status)
SELECT 'Shariah & Islamic Studies', 'SIS', 'ACTIVE'
WHERE NOT EXISTS (SELECT 1 FROM departments WHERE department_code = 'SIS');
-- Add the remaining IIUC departments to LIMS (run once in MySQL, after migrations 006-008)
-- Existing: BBA, CSE, EEE, ELL, LLB. This adds the other 10 from the IIUC program list.


-- ============================================================================
-- PART 14/21 — migration 010: waiver reason on payments
-- ============================================================================
ALTER TABLE payments
  ADD COLUMN waiver_reason VARCHAR(255) NULL AFTER payment_method;

-- ============================================================================
-- PART 15/21 — migration 011: issue/renew rule enforcement in procedures
-- ============================================================================
DROP PROCEDURE IF EXISTS sp_issue_book;
DROP PROCEDURE IF EXISTS sp_renew_book;

DELIMITER $$

CREATE PROCEDURE sp_issue_book(
  IN p_member_id BIGINT,
  IN p_copy_id BIGINT,
  IN p_issued_by BIGINT
)
BEGIN
  DECLARE v_member_status VARCHAR(20);
  DECLARE v_expiry_date DATE;
  DECLARE v_max_books INT;
  DECLARE v_loan_days INT;
  DECLARE v_loan_months INT;
  DECLARE v_active_count INT;
  DECLARE v_copy_status VARCHAR(20);
  DECLARE v_borrowing_id BIGINT;
  DECLARE v_due_date DATE;
  DECLARE v_unpaid DECIMAL(10,2);
  DECLARE v_overdue_count INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member or book copy not found';
  END;

  START TRANSACTION;

  SELECT m.membership_status, m.expiry_date, mt.max_books, mt.borrowing_days, mt.borrowing_months
    INTO v_member_status, v_expiry_date, v_max_books, v_loan_days, v_loan_months
  FROM members m
  JOIN member_types mt ON mt.member_type_id = m.member_type_id
  WHERE m.member_id = p_member_id
  FOR UPDATE;

  IF v_member_status <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member is not active';
  END IF;

  IF v_expiry_date IS NOT NULL AND v_expiry_date < CURRENT_DATE THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Membership has expired';
  END IF;

  SELECT copy_status INTO v_copy_status
  FROM book_copies
  WHERE copy_id = p_copy_id
  FOR UPDATE;

  IF v_copy_status <> 'AVAILABLE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Book copy is not available';
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM borrowings
  WHERE member_id = p_member_id
    AND borrowing_status IN ('ACTIVE','OVERDUE');

  IF v_active_count >= v_max_books THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has reached the borrowing limit';
  END IF;

  -- A member who owes the library money must settle it before taking
  -- another book (the same rule clearance already enforces).
  SELECT COALESCE(SUM(fb.balance_due), 0) INTO v_unpaid
  FROM vw_fine_balances fb
  JOIN borrowings br ON br.borrowing_id = fb.borrowing_id
  WHERE br.member_id = p_member_id
    AND fb.fine_status IN ('UNPAID','PARTIALLY_PAID');

  IF v_unpaid > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has unpaid fines; issue is blocked until the balance is settled';
  END IF;

  SELECT COUNT(*) INTO v_overdue_count
  FROM borrowings
  WHERE member_id = p_member_id
    AND borrowing_status = 'ACTIVE'
    AND return_date IS NULL
    AND due_date < CURRENT_DATE;

  IF v_overdue_count > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has overdue books; return them before borrowing more';
  END IF;

  IF v_loan_months > 0 THEN
    SET v_due_date = DATE_ADD(CURRENT_DATE, INTERVAL v_loan_months MONTH);
  ELSE
    SET v_due_date = DATE_ADD(CURRENT_DATE, INTERVAL v_loan_days DAY);
  END IF;

  INSERT INTO borrowings(member_id, copy_id, issued_by, issue_date, due_date, borrowing_status)
  VALUES (p_member_id, p_copy_id, p_issued_by, CURRENT_DATE, v_due_date, 'ACTIVE');

  SET v_borrowing_id = LAST_INSERT_ID();

  -- trg_borrowings_after_insert updates the physical copy status.

  COMMIT;
  SELECT v_borrowing_id AS borrowing_id, v_due_date AS due_date;
END$$

CREATE PROCEDURE sp_renew_book(IN p_borrowing_id BIGINT)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_due_date DATE;
  DECLARE v_renewal_count INT;
  DECLARE v_loan_days INT;
  DECLARE v_loan_months INT;
  DECLARE v_new_due_date DATE;
  DECLARE v_member_id BIGINT;
  DECLARE v_book_id BIGINT;
  DECLARE v_waiting INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Borrowing record not found';
  END;

  START TRANSACTION;

  SELECT b.borrowing_status, b.due_date, b.renewal_count, b.member_id,
         mt.borrowing_days, mt.borrowing_months
    INTO v_status, v_due_date, v_renewal_count, v_member_id, v_loan_days, v_loan_months
  FROM borrowings b
  JOIN members m ON m.member_id = b.member_id
  JOIN member_types mt ON mt.member_type_id = m.member_type_id
  WHERE b.borrowing_id = p_borrowing_id
  FOR UPDATE;

  IF v_status <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only active borrowings can be renewed';
  END IF;

  IF v_due_date < CURRENT_DATE THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Overdue books cannot be renewed';
  END IF;

  IF v_renewal_count >= 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Maximum two renewals allowed';
  END IF;

  -- If another member is queued for this book, the current holder cannot
  -- extend the loan past them.
  SELECT bc.book_id INTO v_book_id
  FROM borrowings b
  JOIN book_copies bc ON bc.copy_id = b.copy_id
  WHERE b.borrowing_id = p_borrowing_id;

  SELECT COUNT(*) INTO v_waiting
  FROM reservations
  WHERE book_id = v_book_id
    AND reservation_status = 'PENDING'
    AND member_id <> v_member_id;

  IF v_waiting > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Another member is waiting for this book; renewal is not allowed';
  END IF;

  IF v_loan_months > 0 THEN
    SET v_new_due_date = DATE_ADD(v_due_date, INTERVAL v_loan_months MONTH);
  ELSE
    SET v_new_due_date = DATE_ADD(v_due_date, INTERVAL v_loan_days DAY);
  END IF;

  UPDATE borrowings
  SET due_date = v_new_due_date,
      renewal_count = renewal_count + 1
  WHERE borrowing_id = p_borrowing_id;

  COMMIT;
  SELECT p_borrowing_id AS borrowing_id,
         v_new_due_date AS due_date,
         v_renewal_count + 1 AS renewal_count;
END$$

DELIMITER ;

-- ============================================================================
-- PART 16/21 — migration 012: payments.received_by (fine audit)
-- (sp_record_fine_payment's final version already lives in PART 4.)
-- ============================================================================
ALTER TABLE payments
  ADD COLUMN received_by BIGINT NULL AFTER waiver_reason,
  ADD CONSTRAINT fk_payments_received_by
    FOREIGN KEY (received_by) REFERENCES users(user_id);


-- ============================================================================
-- PART 17/21 — migration 013: email verification codes
-- ============================================================================
CREATE TABLE IF NOT EXISTS email_verifications (
  verification_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  email VARCHAR(255) NOT NULL,
  purpose VARCHAR(20) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  expires_at TIMESTAMP NOT NULL,
  consumed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_ev_purpose CHECK (purpose IN ('REGISTER', 'PASSWORD_RESET')),
  INDEX idx_ev_email_purpose (email, purpose, created_at)
);


-- ============================================================================
-- PART 18/21 — migration 017: reservation queue fairness on issue
-- ============================================================================


DROP PROCEDURE IF EXISTS sp_issue_book;
DROP PROCEDURE IF EXISTS sp_renew_book;

DELIMITER $$

CREATE PROCEDURE sp_issue_book(
  IN p_member_id BIGINT,
  IN p_copy_id BIGINT,
  IN p_issued_by BIGINT
)
BEGIN
  DECLARE v_member_status VARCHAR(20);
  DECLARE v_expiry_date DATE;
  DECLARE v_max_books INT;
  DECLARE v_loan_days INT;
  DECLARE v_loan_months INT;
  DECLARE v_active_count INT;
  DECLARE v_copy_status VARCHAR(20);
  DECLARE v_borrowing_id BIGINT;
  DECLARE v_due_date DATE;
  DECLARE v_unpaid DECIMAL(10,2);
  DECLARE v_overdue_count INT;
  DECLARE v_book_id BIGINT;
  DECLARE v_condition_status VARCHAR(20);
  DECLARE v_available_copies INT;
  DECLARE v_ahead_count INT;
  DECLARE v_own_reservation_id BIGINT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member or book copy not found';
  END;

  START TRANSACTION;

  SELECT m.membership_status, m.expiry_date, mt.max_books, mt.borrowing_days, mt.borrowing_months
    INTO v_member_status, v_expiry_date, v_max_books, v_loan_days, v_loan_months
  FROM members m
  JOIN member_types mt ON mt.member_type_id = m.member_type_id
  WHERE m.member_id = p_member_id
  FOR UPDATE;

  IF v_member_status <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member is not active';
  END IF;

  IF v_expiry_date IS NOT NULL AND v_expiry_date < CURRENT_DATE THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Membership has expired';
  END IF;

  SELECT copy_status, condition_status, book_id
    INTO v_copy_status, v_condition_status, v_book_id
  FROM book_copies
  WHERE copy_id = p_copy_id
  FOR UPDATE;

  IF v_copy_status <> 'AVAILABLE' OR v_condition_status = 'DAMAGED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Book copy is not available';
  END IF;

  -- Reservation queue fairness: renewal already refuses to jump a waiting
  -- member, but issue did not, so a returned copy could be handed to a
  -- walk-in ahead of the queue (and the reserver's own reservation was
  -- never fulfilled). Serialize issues of this book on the book row, then
  -- block only when every available copy is spoken for by members queued
  -- ahead of this one. Stale pending rows (past the 7-day expiry the
  -- nightly sweep applies) do not block.
  SELECT book_id INTO v_book_id FROM books WHERE book_id = v_book_id FOR UPDATE;

  SELECT COUNT(*) INTO v_available_copies
  FROM book_copies
  WHERE book_id = v_book_id
    AND copy_status = 'AVAILABLE'
    AND condition_status <> 'DAMAGED';

  SELECT MIN(reservation_id) INTO v_own_reservation_id
  FROM reservations
  WHERE book_id = v_book_id
    AND member_id = p_member_id
    AND reservation_status = 'PENDING'
    AND reservation_date >= NOW() - INTERVAL 7 DAY;

  SELECT COUNT(*) INTO v_ahead_count
  FROM reservations
  WHERE book_id = v_book_id
    AND member_id <> p_member_id
    AND reservation_status = 'PENDING'
    AND reservation_date >= NOW() - INTERVAL 7 DAY
    AND (v_own_reservation_id IS NULL OR reservation_id < v_own_reservation_id);

  IF v_ahead_count >= v_available_copies THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Another member is waiting for this book; issue is blocked until their reservation is fulfilled or expires';
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM borrowings
  WHERE member_id = p_member_id
    AND borrowing_status IN ('ACTIVE','OVERDUE');

  IF v_active_count >= v_max_books THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has reached the borrowing limit';
  END IF;

  -- A member who owes the library money must settle it before taking
  -- another book (the same rule clearance already enforces).
  SELECT COALESCE(SUM(fb.balance_due), 0) INTO v_unpaid
  FROM vw_fine_balances fb
  JOIN borrowings br ON br.borrowing_id = fb.borrowing_id
  WHERE br.member_id = p_member_id
    AND fb.fine_status IN ('UNPAID','PARTIALLY_PAID');

  IF v_unpaid > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has unpaid fines; issue is blocked until the balance is settled';
  END IF;

  SELECT COUNT(*) INTO v_overdue_count
  FROM borrowings
  WHERE member_id = p_member_id
    AND borrowing_status = 'ACTIVE'
    AND return_date IS NULL
    AND due_date < CURRENT_DATE;

  IF v_overdue_count > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Member has overdue books; return them before borrowing more';
  END IF;

  IF v_loan_months > 0 THEN
    SET v_due_date = DATE_ADD(CURRENT_DATE, INTERVAL v_loan_months MONTH);
  ELSE
    SET v_due_date = DATE_ADD(CURRENT_DATE, INTERVAL v_loan_days DAY);
  END IF;

  INSERT INTO borrowings(member_id, copy_id, issued_by, issue_date, due_date, borrowing_status)
  VALUES (p_member_id, p_copy_id, p_issued_by, CURRENT_DATE, v_due_date, 'ACTIVE');

  SET v_borrowing_id = LAST_INSERT_ID();

  -- Issuing to the reserver fulfils their reservation; leaving it PENDING
  -- would keep blocking other members' renewals and issues.
  IF v_own_reservation_id IS NOT NULL THEN
    UPDATE reservations
    SET reservation_status = 'FULFILLED'
    WHERE reservation_id = v_own_reservation_id
      AND reservation_status = 'PENDING';
  END IF;

  -- trg_borrowings_after_insert updates the physical copy status.

  COMMIT;
  SELECT v_borrowing_id AS borrowing_id, v_due_date AS due_date;
END$$

CREATE PROCEDURE sp_renew_book(IN p_borrowing_id BIGINT)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_due_date DATE;
  DECLARE v_renewal_count INT;
  DECLARE v_loan_days INT;
  DECLARE v_loan_months INT;
  DECLARE v_new_due_date DATE;
  DECLARE v_member_id BIGINT;
  DECLARE v_book_id BIGINT;
  DECLARE v_waiting INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  DECLARE EXIT HANDLER FOR NOT FOUND
  BEGIN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Borrowing record not found';
  END;

  START TRANSACTION;

  SELECT b.borrowing_status, b.due_date, b.renewal_count, b.member_id,
         mt.borrowing_days, mt.borrowing_months
    INTO v_status, v_due_date, v_renewal_count, v_member_id, v_loan_days, v_loan_months
  FROM borrowings b
  JOIN members m ON m.member_id = b.member_id
  JOIN member_types mt ON mt.member_type_id = m.member_type_id
  WHERE b.borrowing_id = p_borrowing_id
  FOR UPDATE;

  IF v_status <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only active borrowings can be renewed';
  END IF;

  IF v_due_date < CURRENT_DATE THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Overdue books cannot be renewed';
  END IF;

  IF v_renewal_count >= 2 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Maximum two renewals allowed';
  END IF;

  -- If another member is queued for this book, the current holder cannot
  -- extend the loan past them.
  SELECT bc.book_id INTO v_book_id
  FROM borrowings b
  JOIN book_copies bc ON bc.copy_id = b.copy_id
  WHERE b.borrowing_id = p_borrowing_id;

  SELECT COUNT(*) INTO v_waiting
  FROM reservations
  WHERE book_id = v_book_id
    AND reservation_status = 'PENDING'
    AND reservation_date >= NOW() - INTERVAL 7 DAY
    AND member_id <> v_member_id;

  IF v_waiting > 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Another member is waiting for this book; renewal is not allowed';
  END IF;

  IF v_loan_months > 0 THEN
    SET v_new_due_date = DATE_ADD(v_due_date, INTERVAL v_loan_months MONTH);
  ELSE
    SET v_new_due_date = DATE_ADD(v_due_date, INTERVAL v_loan_days DAY);
  END IF;

  UPDATE borrowings
  SET due_date = v_new_due_date,
      renewal_count = renewal_count + 1
  WHERE borrowing_id = p_borrowing_id;

  COMMIT;
  SELECT p_borrowing_id AS borrowing_id,
         v_new_due_date AS due_date,
         v_renewal_count + 1 AS renewal_count;
END$$

DELIMITER ;

-- ============================================================================
-- migration 018: student-submitted reports with optional attachment
-- ============================================================================
CREATE TABLE IF NOT EXISTS student_reports (
  report_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL,
  member_id BIGINT NULL,
  subject VARCHAR(200) NOT NULL,
  category VARCHAR(50) NULL,
  body TEXT NULL,
  attachment_filename VARCHAR(255) NULL,
  attachment_content_type VARCHAR(100) NULL,
  attachment_size BIGINT NULL,
  attachment_data MEDIUMBLOB NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'NEW',
  rejection_reason VARCHAR(100) NULL,
  rejection_message VARCHAR(1000) NULL,
  rejected_at TIMESTAMP NULL,
  rejected_by BIGINT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_student_reports_user
    FOREIGN KEY (user_id) REFERENCES users(user_id),
  CONSTRAINT fk_student_reports_member
    FOREIGN KEY (member_id) REFERENCES members(member_id),
  CONSTRAINT fk_student_reports_rejected_by
    FOREIGN KEY (rejected_by) REFERENCES users(user_id),
  CONSTRAINT chk_student_report_status
    CHECK (status IN ('NEW', 'READ', 'RESOLVED', 'REJECTED')),
  CONSTRAINT chk_student_report_category
    CHECK (category IS NULL OR category IN (
      'BORROWING', 'RETURN', 'RESERVATION', 'FINE_PAYMENT',
      'CATALOGUE_ERROR', 'MISSING_UNAVAILABLE_BOOK', 'ERESOURCE_ACCESS',
      'ACCOUNT_PROFILE', 'WEBSITE_BUG', 'FACILITIES_SERVICE',
      'SUGGESTION', 'OTHER')),
  CONSTRAINT chk_student_report_content
    CHECK (body IS NOT NULL OR attachment_data IS NOT NULL),
  INDEX idx_student_reports_user (user_id, created_at),
  INDEX idx_student_reports_status (status, created_at)
);

-- ============================================================================
-- PART 19/21 — migration 021: borrow requests (member asks to borrow an
-- available book; staff approve at the desk, issuing via sp_issue_book)
-- ============================================================================
CREATE TABLE IF NOT EXISTS borrow_requests (
  request_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  member_id BIGINT NOT NULL,
  book_id BIGINT NOT NULL,
  borrowing_id BIGINT NULL,
  request_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TIMESTAMP NULL,
  decided_by BIGINT NULL,
  rejection_reason VARCHAR(40) NULL,
  rejection_message VARCHAR(1000) NULL,
  rejected_at TIMESTAMP NULL,
  rejected_by BIGINT NULL,
  CONSTRAINT fk_borrow_requests_member FOREIGN KEY (member_id) REFERENCES members(member_id),
  CONSTRAINT fk_borrow_requests_book FOREIGN KEY (book_id) REFERENCES books(book_id),
  CONSTRAINT fk_borrow_requests_borrowing FOREIGN KEY (borrowing_id) REFERENCES borrowings(borrowing_id),
  CONSTRAINT fk_borrow_requests_rejected_by FOREIGN KEY (rejected_by) REFERENCES users(user_id),
  CONSTRAINT chk_borrow_request_status CHECK (request_status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  INDEX idx_borrow_requests_member (member_id, request_status),
  INDEX idx_borrow_requests_status (request_status, requested_at)
);

-- ============================================================================
-- PART 20/21 — migration 022: Request & Feedback (book requests + library issue
-- reports; PENDING / APPROVED / REJECTED_BY_ADMIN / AUTO_REJECTED)
-- ============================================================================
CREATE TABLE IF NOT EXISTS library_requests (
  request_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT NOT NULL,
  member_id BIGINT NULL,
  request_type VARCHAR(20) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  issue_category VARCHAR(40) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  public_rejection_reason VARCHAR(1000) NULL,
  rejection_reason VARCHAR(100) NULL,
  rejection_message VARCHAR(1000) NULL,
  moderation_category VARCHAR(40) NULL,
  decided_by BIGINT NULL,
  decided_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_library_requests_user
    FOREIGN KEY (user_id) REFERENCES users(user_id),
  CONSTRAINT fk_library_requests_member
    FOREIGN KEY (member_id) REFERENCES members(member_id),
  CONSTRAINT fk_library_requests_decided_by
    FOREIGN KEY (decided_by) REFERENCES users(user_id),
  CONSTRAINT chk_library_request_type
    CHECK (request_type IN ('BOOK', 'ISSUE')),
  CONSTRAINT chk_library_request_status
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED_BY_ADMIN', 'AUTO_REJECTED')),
  CONSTRAINT chk_library_request_issue_category
    CHECK (issue_category IS NULL OR issue_category IN (
      'BORROWING', 'RETURN', 'RESERVATION', 'FINE_PAYMENT',
      'CATALOGUE_ERROR', 'MISSING_UNAVAILABLE_BOOK', 'ERESOURCE_ACCESS',
      'ACCOUNT_PROFILE', 'WEBSITE_BUG', 'FACILITIES_SERVICE',
      'SUGGESTION', 'OTHER')),
  CONSTRAINT chk_library_request_category_by_type
    CHECK ((request_type = 'ISSUE' AND issue_category IS NOT NULL)
        OR (request_type = 'BOOK' AND issue_category IS NULL)),
  CONSTRAINT chk_library_request_rejection_reason
    CHECK (status NOT IN ('REJECTED_BY_ADMIN', 'AUTO_REJECTED')
        OR public_rejection_reason IS NOT NULL),
  INDEX idx_library_requests_user (user_id, created_at),
  INDEX idx_library_requests_status (status, created_at),
  INDEX idx_library_requests_type_status (request_type, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Book-specific fields, only for request_type = 'BOOK' (one row per request).
CREATE TABLE IF NOT EXISTS library_book_request_details (
  request_id BIGINT PRIMARY KEY,
  author VARCHAR(150) NOT NULL,
  isbn VARCHAR(20) NULL,
  publisher VARCHAR(150) NULL,
  edition VARCHAR(50) NULL,
  category VARCHAR(100) NULL,
  additional_info TEXT NULL,
  CONSTRAINT fk_book_request_details_request
    FOREIGN KEY (request_id) REFERENCES library_requests(request_id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only audit trail: one row per status event (submission, automatic
-- rejection, approval, admin rejection). internal_note is staff-only and is
-- never returned to the requester. changed_by is NULL for system events
-- (automatic rejection). Users cannot modify history through the API.
CREATE TABLE IF NOT EXISTS library_request_history (
  history_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  request_id BIGINT NOT NULL,
  previous_status VARCHAR(20) NULL,
  new_status VARCHAR(20) NOT NULL,
  changed_by BIGINT NULL,
  public_reason VARCHAR(1000) NULL,
  internal_note TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_library_request_history_request
    FOREIGN KEY (request_id) REFERENCES library_requests(request_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_library_request_history_changed_by
    FOREIGN KEY (changed_by) REFERENCES users(user_id),
  CONSTRAINT chk_library_request_history_status
    CHECK (new_status IN ('PENDING', 'APPROVED', 'REJECTED_BY_ADMIN', 'AUTO_REJECTED')
       AND (previous_status IS NULL OR previous_status IN
            ('PENDING', 'APPROVED', 'REJECTED_BY_ADMIN', 'AUTO_REJECTED'))),
  INDEX idx_library_request_history_request (request_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- PART 21/21 — migration 025: report/request rejection reason + message
-- (folded into the student_reports / library_requests definitions above)
-- ============================================================================

-- ============================================================================
-- App database user. The backend has NO committed password default, so
-- set DB_PASSWORD=lims123 (this user's password) before starting it.
-- ============================================================================
CREATE USER IF NOT EXISTS 'lims'@'localhost' IDENTIFIED BY 'lims123';
GRANT ALL PRIVILEGES ON lims_db.* TO 'lims'@'localhost';
FLUSH PRIVILEGES;

-- Setup complete. Verify with:  USE lims_db; SHOW TABLES;
