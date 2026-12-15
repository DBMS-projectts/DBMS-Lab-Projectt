-- 026: e-resource portal links are access links, not downloads.
-- Journal/database subscriptions (e.g. IIUC-J009 Cambridge University
-- Press — Journals) stored the publisher landing page in download_url
-- as well as content_url, so "Download full text" opened a portal and
-- downloaded nothing. Clear download_url where it merely repeats the
-- access link; real file URLs (PDF/EPUB/...) are untouched. Safe to
-- run before or after the matching code deploy; idempotent.
UPDATE books
SET download_url = NULL
WHERE download_url IS NOT NULL
  AND content_url IS NOT NULL
  AND LOWER(TRIM(TRAILING '/' FROM TRIM(download_url)))
      = LOWER(TRIM(TRAILING '/' FROM TRIM(content_url)));
