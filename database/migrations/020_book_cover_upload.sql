-- Migration 020: direct book-cover image upload.
-- Staff can upload a cover image file (JPG/PNG/WebP, max 2 MB) instead of
-- pasting an external URL. Bytes live on the book row because the
-- production host's filesystem is ephemeral; cover_image_url is then set
-- to /api/public/books/{book_id}/cover, which serves the BLOB.
-- Run once on existing databases (Aiven production + local lims_db).
-- Fresh installs get the same columns from database/setup.sql.

ALTER TABLE books
  ADD COLUMN cover_image_data MEDIUMBLOB NULL AFTER cover_image_url,
  ADD COLUMN cover_image_type VARCHAR(50) NULL AFTER cover_image_data;
