-- Shelf/location for physical copies (Add-a-book copy fields).
-- Run on Aiven BEFORE merging/deploying the code that reads it
-- (password: Aiven database password).
ALTER TABLE book_copies
  ADD COLUMN shelf_location VARCHAR(100) NULL;
