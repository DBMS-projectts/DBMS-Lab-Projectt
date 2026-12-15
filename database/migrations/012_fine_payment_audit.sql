-- Select the target database before running (no USE statement, so this
-- also works against a hosted database with a different name).
-- Migration 012: fine money-movement audit and safety.
--
-- 1. payments.received_by records WHICH staff member took a payment or
--    granted a waiver (payments were anonymous before this).
-- 2. sp_record_fine_payment gains the received_by parameter and rejects
--    the WAIVER method: a waiver is not money received, and letting it
--    through the payment path bypassed the waiver reason and staff
--    record that the waive action captures.
-- (The matching row-lock fix lives in FineService.waiveFine, which now
-- locks the fine row exactly like this procedure already did, so a pay
-- and a waive can no longer settle the same fine twice.)

ALTER TABLE payments
  ADD COLUMN received_by BIGINT NULL AFTER waiver_reason,
  ADD CONSTRAINT fk_payments_received_by
    FOREIGN KEY (received_by) REFERENCES users(user_id);

DROP PROCEDURE IF EXISTS sp_record_fine_payment;

DELIMITER $$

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
