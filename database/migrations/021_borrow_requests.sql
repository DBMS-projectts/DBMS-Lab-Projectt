-- Borrow requests: a member asks to borrow an AVAILABLE book; staff approve
-- at the desk, which issues a copy through sp_issue_book. Unavailable books
-- keep using reservations. Run on Aiven (password: Aiven's) before merging.
CREATE TABLE IF NOT EXISTS borrow_requests (
  request_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  member_id BIGINT NOT NULL,
  book_id BIGINT NOT NULL,
  borrowing_id BIGINT NULL,
  request_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  requested_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decided_at TIMESTAMP NULL,
  decided_by BIGINT NULL,
  CONSTRAINT fk_borrow_requests_member FOREIGN KEY (member_id) REFERENCES members(member_id),
  CONSTRAINT fk_borrow_requests_book FOREIGN KEY (book_id) REFERENCES books(book_id),
  CONSTRAINT fk_borrow_requests_borrowing FOREIGN KEY (borrowing_id) REFERENCES borrowings(borrowing_id),
  CONSTRAINT chk_borrow_request_status CHECK (request_status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  INDEX idx_borrow_requests_member (member_id, request_status),
  INDEX idx_borrow_requests_status (request_status, requested_at)
);
