-- Migration 023: optional home address on the profile page.
-- Run this BEFORE deploying a backend that maps users.address:
-- Hibernate runs with ddl-auto=validate, so the backend will not start
-- while the column is missing. Safe on Aiven defaultdb (no USE statement;
-- select the target database when running it).
ALTER TABLE users ADD COLUMN address VARCHAR(255) NULL AFTER semester;
