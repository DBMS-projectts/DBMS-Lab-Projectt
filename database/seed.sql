USE lims_db;

-- Repeatable sample/reference data.
-- This file intentionally does NOT create login accounts or store password
-- placeholders. Migration 002 creates the documented coursework demo users.

-- Roles used by authentication and member registration.
INSERT INTO roles (role_name)
SELECT x.role_name
FROM (
    SELECT 'ADMIN' AS role_name
    UNION ALL SELECT 'LIBRARIAN'
    UNION ALL SELECT 'MEMBER'
    UNION ALL SELECT 'STUDENT'
    UNION ALL SELECT 'TEACHER'
    UNION ALL SELECT 'GENERAL'
) x
WHERE NOT EXISTS (
    SELECT 1 FROM roles r WHERE r.role_name = x.role_name
);

-- Borrowing policies. Keep names aligned with member roles where applicable.
INSERT INTO member_types
    (type_name, max_books, borrowing_days, borrowing_months, fine_per_day)
SELECT x.type_name, x.max_books, x.borrowing_days, x.borrowing_months, x.fine_per_day
FROM (
    SELECT 'STUDENT' AS type_name, 4 AS max_books, 15 AS borrowing_days, 0 AS borrowing_months, 1.00 AS fine_per_day
    UNION ALL SELECT 'ADMIN_STAFF', 4, 30, 0, 1.00
    UNION ALL SELECT 'TEACHER', 1, 0, 6, 1.00
    UNION ALL SELECT 'GENERAL', 2, 14, 0, 1.00
) x
WHERE NOT EXISTS (
    SELECT 1 FROM member_types mt WHERE mt.type_name = x.type_name
);

-- Catalogue categories.
INSERT INTO categories (category_name, description)
SELECT x.category_name, x.description
FROM (
    SELECT 'Computer Science' AS category_name, 'Computing, software and information technology' AS description
    UNION ALL SELECT 'Software Engineering', 'Software design, development, testing and maintenance'
    UNION ALL SELECT 'Database Management', 'Database systems, SQL, data modelling and administration'
    UNION ALL SELECT 'Artificial Intelligence', 'Artificial intelligence concepts and applications'
    UNION ALL SELECT 'Machine Learning', 'Machine learning methods and practical applications'
    UNION ALL SELECT 'Web Development', 'Frontend, backend and full-stack web development'
    UNION ALL SELECT 'Networking', 'Computer networks and communication systems'
    UNION ALL SELECT 'Cyber Security', 'Information security, privacy and ethical hacking'
    UNION ALL SELECT 'Mathematics', 'Pure and applied mathematics'
    UNION ALL SELECT 'Physics', 'Classical and modern physics'
    UNION ALL SELECT 'Chemistry', 'General, organic and applied chemistry'
    UNION ALL SELECT 'Literature', 'Fiction, poetry and literary works'
    UNION ALL SELECT 'History', 'World, regional and cultural history'
    UNION ALL SELECT 'Islamic Studies', 'Islamic history, culture and scholarship'
    UNION ALL SELECT 'Business Studies', 'Business, management, finance and economics'
) x
WHERE NOT EXISTS (
    SELECT 1 FROM categories c WHERE c.category_name = x.category_name
);

-- Common academic and technical publishers.
INSERT INTO publishers (publisher_name, address)
SELECT x.publisher_name, NULL
FROM (
    SELECT 'Pearson' AS publisher_name
    UNION ALL SELECT 'McGraw Hill'
    UNION ALL SELECT 'Oxford University Press'
    UNION ALL SELECT 'Cambridge University Press'
    UNION ALL SELECT 'Wiley'
    UNION ALL SELECT 'Springer Nature'
    UNION ALL SELECT 'Packt Publishing'
    UNION ALL SELECT 'O''Reilly Media'
    UNION ALL SELECT 'Prentice Hall'
    UNION ALL SELECT 'CRC Press'
    UNION ALL SELECT 'Cengage'
    UNION ALL SELECT 'MIT Press'
) x
WHERE NOT EXISTS (
    SELECT 1 FROM publishers p WHERE p.publisher_name = x.publisher_name
);

-- One harmless sample author and book make a fresh catalogue demonstrable.
INSERT INTO authors (author_name, country)
SELECT 'Sample Author', 'Bangladesh'
WHERE NOT EXISTS (
    SELECT 1 FROM authors WHERE author_name = 'Sample Author'
      AND country = 'Bangladesh'
);

INSERT INTO books
    (publisher_id, category_id, isbn, title, edition, publication_year)
SELECT p.publisher_id, c.category_id, '9780000000001',
       'Introduction to Computer Science', '1st', 2024
FROM publishers p
JOIN categories c ON c.category_name = 'Computer Science'
WHERE p.publisher_name = 'Pearson'
  AND NOT EXISTS (
      SELECT 1 FROM books b WHERE b.isbn = '9780000000001'
  );

INSERT INTO book_authors (book_id, author_id)
SELECT b.book_id, a.author_id
FROM books b
JOIN authors a
  ON a.author_name = 'Sample Author' AND a.country = 'Bangladesh'
WHERE b.isbn = '9780000000001'
  AND NOT EXISTS (
      SELECT 1 FROM book_authors ba
      WHERE ba.book_id = b.book_id AND ba.author_id = a.author_id
  );

INSERT INTO book_copies
    (book_id, accession_number, copy_status, condition_status)
SELECT b.book_id, x.accession_number, 'AVAILABLE', 'GOOD'
FROM books b
JOIN (
    SELECT 'ACC-0001' AS accession_number
    UNION ALL SELECT 'ACC-0002'
) x
WHERE b.isbn = '9780000000001'
  AND NOT EXISTS (
      SELECT 1 FROM book_copies bc
      WHERE bc.accession_number = x.accession_number
  );
