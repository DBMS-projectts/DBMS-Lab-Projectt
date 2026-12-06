-- Migration 014: e-resource links on books.
-- content_url  = read-online / visit link (e-book reader page, journal
--                homepage, newspaper site, thesis portal).
-- download_url = direct file link where one legitimately exists
--                (e.g. public-domain e-books); NULL otherwise.
-- Also reflected in database/setup.sql (Migration 002 section, step 1b).
ALTER TABLE books
  ADD COLUMN content_url VARCHAR(500) NULL AFTER cover_image_url,
  ADD COLUMN download_url VARCHAR(500) NULL AFTER content_url;
