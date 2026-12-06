-- Migration 015: profile page fields on users — semester (free text, e.g.
-- "3rd semester · Spring 2026") and the profile photo as a data URL.
ALTER TABLE users ADD COLUMN semester VARCHAR(30) NULL AFTER phone;
ALTER TABLE users ADD COLUMN avatar_data MEDIUMTEXT NULL AFTER semester;
