-- ============================================================================
-- Migration 022: Request & Feedback (student/teacher book requests and
-- library issue reports, reviewed by staff).
--
-- Statuses are four DISTINCT values everywhere and are never combined:
--   PENDING           waiting for admin review
--   APPROVED          approved by an admin/librarian
--   REJECTED_BY_ADMIN rejected by an admin/librarian with a public reason
--   AUTO_REJECTED     automatically rejected by server-side moderation
--                     (abusive / violent language); moderation_category is
--                     internal metadata and is never shown to the requester.
--
-- No "USE lims_db" here on purpose: production (Aiven) uses database
-- defaultdb, so run this file against whichever database is selected.
-- Additive only: creates three new tables, touches no existing data.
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
  public_rejection_reason VARCHAR(500) NULL,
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
  public_reason VARCHAR(500) NULL,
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
