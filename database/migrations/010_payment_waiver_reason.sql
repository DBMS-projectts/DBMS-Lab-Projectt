-- Migration 010: store the reason for a fine waiver.
-- The waive endpoint already accepted a reason in its request body, but the
-- value was silently dropped: FineService never received it and the payments
-- table had nowhere to keep it. Waivers are payment rows (method WAIVER), so
-- the reason belongs on that row. NULL for ordinary payments and for waivers
-- recorded without a reason.
ALTER TABLE payments
  ADD COLUMN waiver_reason VARCHAR(255) NULL AFTER payment_method;
