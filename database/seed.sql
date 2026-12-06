USE lims_db;

-- Reference data only (Phase 5 split): roles, borrowing policies,
-- categories and publishers. This file creates NO login accounts and NO
-- catalogue rows. The sample book, the demo accounts and the demo loan
-- scenarios live in database/demo_data.sql and belong in the separate
-- lims_demo database, never in production data.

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
    UNION ALL SELECT 'e-Books', 'Electronic books and digital book records'
    UNION ALL SELECT 'e-Journals', 'Electronic journals and scholarly article records'
    UNION ALL SELECT 'e-Magazines', 'Electronic magazines and periodicals'
    UNION ALL SELECT 'e-Newspapers', 'Electronic newspapers and news archives'
    UNION ALL SELECT 'e-Thesis', 'University theses and dissertations'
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
