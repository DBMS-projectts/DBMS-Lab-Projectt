-- Select the target database before running (no USE statement, so this
-- also works against a hosted database with a different name).
-- Migration 013: email verification codes for self-registration and
-- password reset (Phase 2).
--
-- Only the SHA-256 hash of the 6-digit code is stored, never the code
-- itself. A code lives 10 minutes, allows at most 5 attempts, and a new
-- request replaces (consumes) the previous unconsumed code. The service
-- additionally refuses to create more than 3 codes per email + purpose
-- per hour.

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
