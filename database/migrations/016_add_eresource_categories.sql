-- Select the target database before running (no USE statement, so this
-- also works against a hosted database with a different name).
-- Migration 016: e-resource catalogue categories.
-- Safe to apply to existing installations; fresh installs also receive
-- these rows from database/seed.sql.
INSERT INTO categories (category_name, description)
SELECT 'e-Books', 'Electronic books and digital book records'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Books');

INSERT INTO categories (category_name, description)
SELECT 'e-Journals', 'Electronic journals and scholarly article records'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Journals');

INSERT INTO categories (category_name, description)
SELECT 'e-Magazines', 'Electronic magazines and periodicals'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Magazines');

INSERT INTO categories (category_name, description)
SELECT 'e-Newspapers', 'Electronic newspapers and news archives'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Newspapers');

INSERT INTO categories (category_name, description)
SELECT 'e-Thesis', 'University theses and dissertations'
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE category_name = 'e-Thesis');
