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
