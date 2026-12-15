-- Select the target database before running (no USE statement, so this
-- also works against a hosted database with a different name).
-- Migration 011: enforce membership expiry, unpaid-fine and overdue
-- blocks in sp_issue_book, and block renewal when another member is
-- waiting for the book in sp_renew_book.
--
-- Before this migration the issue procedure checked only the membership
-- status, the copy status and the borrowing limit: a member with unpaid
-- fines, overdue books or an expired membership could keep borrowing,
-- and a holder could renew past another member's pending reservation.
-- The new checks mirror rules the application already enforces elsewhere
-- (clearance blocks on loans/fines; reservation creation checks expiry).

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
