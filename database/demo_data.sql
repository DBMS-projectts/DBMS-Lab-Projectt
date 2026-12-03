-- ============================================================================
-- DEMO DATA — for the lims_demo database ONLY.
--
-- Run AFTER database/setup.sql, against lims_demo:
--     mysql -u root -p lims_demo < database/demo_data.sql
-- then start the backend with the demo profile:
--     --spring.profiles.active=demo
--
-- Everything here is invented coursework material: the sample book, three
-- demo accounts with published passwords, and loan/fine/reservation
-- scenarios whose dates are computed from CURDATE(), so the demo always
-- shows one active loan, one returned-with-fine loan and one pending
-- reservation no matter when it is run. NEVER run this file against a
-- production database.
-- ============================================================================

-- ---- Demo accounts (coursework only; passwords are BCrypt hashes) --------
INSERT INTO users(role_id, full_name, email, password_hash, phone)
SELECT r.role_id, 'Demo Administrator', 'admin@iiuc.ac.bd',
       '$2b$12$KNwcO4CC2qDp0X7NePpPEeW5/qB9vgv.DTXyePPQQ2X2jN4yFrRQ2', '01000000001'
FROM roles r
WHERE r.role_name = 'ADMIN'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.email = 'admin@iiuc.ac.bd');

INSERT INTO users(role_id, full_name, email, password_hash, phone)
SELECT r.role_id, 'Demo Librarian', 'librarian@iiuc.ac.bd',
       '$2b$12$pGrixFD6Q9DYlxX3Pw.P0uTyNX2.2H7tkBMETIDgKPFSNqEM.1zfK', '01000000002'
FROM roles r
WHERE r.role_name = 'LIBRARIAN'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.email = 'librarian@iiuc.ac.bd');

INSERT INTO users(role_id, full_name, email, password_hash, phone)
SELECT r.role_id, 'Demo Student', 'student@ugrad.iiuc.ac.bd',
       '$2b$12$MH.dT2CP7AtOd4wVjfvrwO8/v85dga8XraIHlMDQarNCNN4QOONYe', '01000000003'
FROM roles r
WHERE r.role_name = 'STUDENT'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.email = 'student@ugrad.iiuc.ac.bd');

INSERT INTO members(user_id, member_type_id, join_date)
SELECT u.user_id, mt.member_type_id, CURRENT_DATE
FROM users u, member_types mt
WHERE u.email = 'student@ugrad.iiuc.ac.bd'
  AND mt.type_name = 'STUDENT'
  AND NOT EXISTS (SELECT 1 FROM members m WHERE m.user_id = u.user_id);

-- ---- Sample book (moved out of seed.sql in the Phase 5 split) ------------
INSERT INTO authors (author_name, country)
SELECT 'Sample Author', 'Bangladesh'
WHERE NOT EXISTS (
    SELECT 1 FROM authors WHERE author_name = 'Sample Author'
      AND country = 'Bangladesh'
);

INSERT INTO books
    (publisher_id, category_id, isbn, title, edition, publication_year)
SELECT p.publisher_id, c.category_id, '9780000000001',
       'Introduction to Computer Science', '1st', 2024
FROM publishers p
JOIN categories c ON c.category_name = 'Computer Science'
WHERE p.publisher_name = 'Pearson'
  AND NOT EXISTS (
      SELECT 1 FROM books b WHERE b.isbn = '9780000000001'
  );

INSERT INTO book_authors (book_id, author_id)
SELECT b.book_id, a.author_id
FROM books b
JOIN authors a
  ON a.author_name = 'Sample Author' AND a.country = 'Bangladesh'
WHERE b.isbn = '9780000000001'
  AND NOT EXISTS (
      SELECT 1 FROM book_authors ba
      WHERE ba.book_id = b.book_id AND ba.author_id = a.author_id
  );

INSERT INTO book_copies
    (book_id, accession_number, copy_status, condition_status)
SELECT b.book_id, x.accession_number, 'AVAILABLE', 'GOOD'
FROM books b
JOIN (
    SELECT 'ACC-0001' AS accession_number
    UNION ALL SELECT 'ACC-0002'
) x
WHERE b.isbn = '9780000000001'
  AND NOT EXISTS (
      SELECT 1 FROM book_copies bc
      WHERE bc.accession_number = x.accession_number
  );

-- ---- Scenarios -------------------------------------------------------------
-- Borrowings have triggers that update book_copies, so the copy/member/
-- issuer ids are read into variables FIRST: an INSERT INTO borrowings
-- whose SELECT reads book_copies would fail with MySQL error 1442
-- (the trigger's table is already used by the statement).
SET @member_id := (SELECT m.member_id FROM members m
                   JOIN users u ON u.user_id = m.user_id
                   WHERE u.email = 'student@ugrad.iiuc.ac.bd');
SET @issuer_id := (SELECT user_id FROM users WHERE email = 'librarian@iiuc.ac.bd');
SET @book_id   := (SELECT book_id FROM books WHERE isbn = '9780000000001');
SET @copy1_id  := (SELECT copy_id FROM book_copies WHERE accession_number = 'ACC-0001');
SET @copy2_id  := (SELECT copy_id FROM book_copies WHERE accession_number = 'ACC-0002');

-- Scenario 1: one ACTIVE loan, due in 5 days (the after-insert trigger
-- marks the copy ON_LOAN).
INSERT INTO borrowings (member_id, copy_id, issued_by, issue_date, due_date, borrowing_status)
SELECT @member_id, @copy1_id, @issuer_id,
       CURDATE() - INTERVAL 10 DAY, CURDATE() + INTERVAL 5 DAY, 'ACTIVE'
WHERE @member_id IS NOT NULL AND @copy1_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM borrowings br
                  WHERE br.copy_id = @copy1_id AND br.return_date IS NULL);

-- Scenario 2: one RETURNED loan, 5 days late, with an unpaid fine.
INSERT INTO borrowings (member_id, copy_id, issued_by, issue_date, due_date, return_date, borrowing_status)
SELECT @member_id, @copy2_id, @issuer_id,
       CURDATE() - INTERVAL 40 DAY, CURDATE() - INTERVAL 25 DAY,
       CURDATE() - INTERVAL 20 DAY, 'RETURNED'
WHERE @member_id IS NOT NULL AND @copy2_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM borrowings br
                  WHERE br.copy_id = @copy2_id
                    AND br.issue_date = CURDATE() - INTERVAL 40 DAY);

INSERT INTO fines (borrowing_id, fine_amount, fine_status)
SELECT br.borrowing_id, 5.00, 'UNPAID'
FROM borrowings br
WHERE br.copy_id = @copy2_id AND br.issue_date = CURDATE() - INTERVAL 40 DAY
  AND NOT EXISTS (SELECT 1 FROM fines f WHERE f.borrowing_id = br.borrowing_id);

-- The returned copy must be available again (the return trigger fires on
-- UPDATE, not on this direct INSERT, so set it explicitly).
UPDATE book_copies SET copy_status = 'AVAILABLE'
WHERE copy_id = @copy2_id
  AND EXISTS (SELECT 1 FROM borrowings br
              WHERE br.copy_id = @copy2_id AND br.return_date IS NOT NULL);

-- Scenario 3: one PENDING reservation from yesterday.
INSERT INTO reservations (member_id, book_id, reservation_date, reservation_status)
SELECT @member_id, @book_id, NOW() - INTERVAL 1 DAY, 'PENDING'
WHERE @member_id IS NOT NULL AND @book_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM reservations r
                  WHERE r.member_id = @member_id AND r.book_id = @book_id
                    AND r.reservation_status = 'PENDING');
