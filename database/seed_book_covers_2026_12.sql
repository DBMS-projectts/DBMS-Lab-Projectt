-- Book covers for catalogue items that had none (generated 2026-12-12).
-- Source: Open Library covers, matched by ISBN where possible, otherwise by
-- verified title match. Every URL was checked live (HTTP 200 image).
-- Safe/idempotent: only fills empty cover_image_url, keyed by ISBN.
-- Run once on Aiven + local:  mysql ... defaultdb < database/seed_book_covers_2026_12.sql
-- Coverage: 96 new covers; catalogue goes 1012/1222 -> 1108/1222 with real covers.
-- Remaining books without a real cover show the generated title placeholder in the UI.

-- Introduction to Computer Science
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/12571508-M.jpg' WHERE isbn = '9780000000001' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Practical Computer Science
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9864007-M.jpg' WHERE isbn = 'KOHA-0001' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Introduction To Computer Science
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/12571508-M.jpg' WHERE isbn = 'KOHA-0003' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Applied Mathematics For Business, Economics & the Social Science
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9935503-M.jpg' WHERE isbn = 'KOHA-0007' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Fundamental Of Computer Algorithm
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8652116-M.jpg' WHERE isbn = 'KOHA-0008' AND (cover_image_url IS NULL OR cover_image_url = '');
-- A Dictionary of Computer
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/15398969-M.jpg' WHERE isbn = 'KOHA-0011' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Virus Protection
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/14357309-M.jpg' WHERE isbn = 'KOHA-0012' AND (cover_image_url IS NULL OR cover_image_url = '');
-- PC SECRETS
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/7165972-M.jpg' WHERE isbn = '9782736121433' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Modern Control Engineering
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/89501-M.jpg' WHERE isbn = '9780132613897' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Encyclopedia Of Networking
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/4948424-M.jpg' WHERE isbn = 'KOHA-0018' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Geometry & Computer Graphics In C++
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/90035-M.jpg' WHERE isbn = 'KOHA-0019' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Complete Guide To Linux
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/554494-M.jpg' WHERE isbn = 'KOHA-0101' AND (cover_image_url IS NULL OR cover_image_url = '');
-- The Art Of Computer Programming: Seminumerical Algorithm
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/12627266-M.jpg' WHERE isbn = 'KOHA-0102' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Software Engineering Concept
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/4189428-M.jpg' WHERE isbn = 'KOHA-0103' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Spreadsheet Analysis For Engineers & Scientists
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1242068-M.jpg' WHERE isbn = 'KOHA-0104' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer In Chemistry
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1135016-M.jpg' WHERE isbn = 'KOHA-0109' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Teach Yourself C:Millennium 2000
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/410099-M.jpg' WHERE isbn = 'KOHA-0110' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Organization & Architecture
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/82725-M.jpg' WHERE isbn = 'KOHA-0112' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Java 2 Programming For Dummies
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1440930-M.jpg' WHERE isbn = 'KOHA-0114' AND (cover_image_url IS NULL OR cover_image_url = '');
-- The Architecture Of Computer Hardware & Software
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/11590189-M.jpg' WHERE isbn = 'KOHA-0116' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Engineering Mathematics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/634364-M.jpg' WHERE isbn = '9780333448861' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Introduction To Computers
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/7884827-M.jpg' WHERE isbn = '9780028028965' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Advanced Engineering Mathematics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1596095-M.jpg' WHERE isbn = '9780471333289' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Engineering Mathematics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/634364-M.jpg' WHERE isbn = 'KOHA-0128' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Engineering Graphics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/10409984-M.jpg' WHERE isbn = 'KOHA-0131' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Practical Software Engineering : a case study approach
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1153452-M.jpg' WHERE isbn = 'KOHA-0133' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Organization
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/62648-M.jpg' WHERE isbn = '9780070256866' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Television Engineering
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/5028355-M.jpg' WHERE isbn = '9780592059457' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Applied Mathematics: For Business, Economics, Life Science & the Social Science
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9935503-M.jpg' WHERE isbn = 'KOHA-0139' AND (cover_image_url IS NULL OR cover_image_url = '');
-- College Mathematics: for Business, Economices, Life Science & Social Science
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1105331-M.jpg' WHERE isbn = 'KOHA-0140' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Advanced Engineering Mathematics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8575561-M.jpg' WHERE isbn = 'KOHA-0141' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Science
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1572574-M.jpg' WHERE isbn = 'KOHA-0142' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Software Engineering : A Practitioner's Approach
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8762902-M.jpg' WHERE isbn = '9780077227807' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Advanced Engineering Mathematics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1596095-M.jpg' WHERE isbn = 'KOHA-0144' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Advanced Engineering Mathematics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8575561-M.jpg' WHERE isbn = 'KOHA-0145' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Microsoft Word: Word For Windows
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1090478-M.jpg' WHERE isbn = 'KOHA-0146' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Programming With Fortran 77
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/1075941-M.jpg' WHERE isbn = '9780074518595' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Digital Fundamentals
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/7317953-M.jpg' WHERE isbn = '9780132286770' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Microsoft Word 6.0 For Windows
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/7160609-M.jpg' WHERE isbn = '9780538648479' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Logic Design
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/4365342-M.jpg' WHERE isbn = 'KOHA-0156' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Mathematical Methods
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/11516048-M.jpg' WHERE isbn = 'KOHA-0159' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Linear Programming & Theory of Games
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/10571143-M.jpg' WHERE isbn = 'KOHA-0160' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Microprocessor & Microcomputer Based System Design
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/4089491-M.jpg' WHERE isbn = 'KOHA-0162' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Mastering Windows NT Server
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/533934-M.jpg' WHERE isbn = 'KOHA-0166' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Complex Variables & Application
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/3913903-M.jpg' WHERE isbn = 'KOHA-0170' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Digital Technology Principles & Practice
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/7979746-M.jpg' WHERE isbn = 'KOHA-0171' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Fundamental Of Algorithm
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9020912-M.jpg' WHERE isbn = 'KOHA-0173' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Discrete Mathematical Structures
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/83244-M.jpg' WHERE isbn = '9780131230460' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Operating Systems: Design & Implementation
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/2997130-M.jpg' WHERE isbn = 'KOHA-0175' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Linear Algebra: Theory & Problems
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/15077732-M.jpg' WHERE isbn = 'KOHA-0177' AND (cover_image_url IS NULL OR cover_image_url = '');
-- FoxPro 2.5 For Windows
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/3947013-M.jpg' WHERE isbn = 'KOHA-0178' AND (cover_image_url IS NULL OR cover_image_url = '');
-- IBM PC Assembly Language & Programming
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/82343-M.jpg' WHERE isbn = '9780134490670' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Operating System Concept
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/302591-M.jpg' WHERE isbn = 'KOHA-0188' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Database System Concept
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/54871-M.jpg' WHERE isbn = 'KOHA-0189' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Database System Concept
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/54870-M.jpg' WHERE isbn = 'KOHA-0190' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Power Point: Teach Yourself
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/2316425-M.jpg' WHERE isbn = 'KOHA-0195' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Electricity & Magnetism
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/53267-M.jpg' WHERE isbn = 'KOHA-0199' AND (cover_image_url IS NULL OR cover_image_url = '');
-- The Art Of Computer Programming: Fundamental Algorithm
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/12627266-M.jpg' WHERE isbn = 'KOHA-0022' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Fundamental Of Software Engineering
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/92131-M.jpg' WHERE isbn = 'KOHA-0023' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Microsoft FoxPro
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/3327999-M.jpg' WHERE isbn = 'KOHA-0031' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Electricity and Magnetism With Electronics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/7105621-M.jpg' WHERE isbn = 'KOHA-0033' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Microsoft 2000
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/4710612-M.jpg' WHERE isbn = 'KOHA-0035' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Numerical Mathematics
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/2613373-M.jpg' WHERE isbn = 'KOHA-0036' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Pure Maths
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/909897-M.jpg' WHERE isbn = '9780177511561' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Linear Algebra
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/89590-M.jpg' WHERE isbn = 'KOHA-0043' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Win32API
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/4650372-M.jpg' WHERE isbn = 'KOHA-0048' AND (cover_image_url IS NULL OR cover_image_url = '');
-- HTML
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/61408-M.jpg' WHERE isbn = '9780072230420' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Organization
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/62648-M.jpg' WHERE isbn = 'KOHA-0051' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Digital Logic & Computer Design
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/6622129-M.jpg' WHERE isbn = 'KOHA-0053' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Network
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9378629-M.jpg' WHERE isbn = 'KOHA-0055' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Windows 95 System Programming Secrets
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8735048-M.jpg' WHERE isbn = '9789577172556' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Dictionary Of Computer
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8010693-M.jpg' WHERE isbn = 'KOHA-0060' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Network
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9378629-M.jpg' WHERE isbn = 'KOHA-0061' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Word 97
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/4972443-M.jpg' WHERE isbn = '9780028035833' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Brownlie's Principles of Public International Law
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/7850034-M.jpg' WHERE isbn = '9780198737445' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Peripherals
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/12918666-M.jpg' WHERE isbn = 'KOHA-0065' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Dictionary of Electrical Engineering
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8637992-M.jpg' WHERE isbn = '9780408004503' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Photoshop 4 For Windows 95
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/521128-M.jpg' WHERE isbn = 'KOHA-0077' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Vision, Graphics & Image Processing: Recent Advances
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/3232153-M.jpg' WHERE isbn = 'KOHA-0088' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Heat Engineering
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/5392427-M.jpg' WHERE isbn = 'KOHA-0090' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Networks: DCA 3303
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9378629-M.jpg' WHERE isbn = 'KOHA-0091' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Graphic's Programming
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/6635699-M.jpg' WHERE isbn = 'KOHA-0093' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer & Information Systems
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/3977714-M.jpg' WHERE isbn = 'KOHA-0098' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Advanced Computer Architecture
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/12800386-M.jpg' WHERE isbn = 'KOHA-0099' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Computer Systems: A Programmer's Perspective
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8511531-M.jpg' WHERE isbn = 'NEW-0002' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Structure and Interpretation of Computer Programs
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/15421529-M.jpg' WHERE isbn = '9780262510462' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Designing Data-Intensive Applications
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8434671-M.jpg' WHERE isbn = '9783960090755' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Artificial Intelligence: A Modern Approach
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/13271556-M.jpg' WHERE isbn = '9781072943785' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Deep Learning
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8086288-M.jpg' WHERE isbn = '9780262337373' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Natural Language Processing with Transformers
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/14559602-M.jpg' WHERE isbn = '9781098103217' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Python Crash Course
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8245395-M.jpg' WHERE isbn = '9781593277406' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Fluent Python
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/8743408-M.jpg' WHERE isbn = '9781491946244' AND (cover_image_url IS NULL OR cover_image_url = '');
-- The Go Programming Language
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/isbn/9789332569713-M.jpg' WHERE isbn = '9789332569713' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Scientific Reports
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/5655288-M.jpg' WHERE isbn = 'ERES-J002' AND (cover_image_url IS NULL OR cover_image_url = '');
-- The Pharmaceutical Journal
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/11048204-M.jpg' WHERE isbn = '0031-6873' AND (cover_image_url IS NULL OR cover_image_url = '');
-- Down To Earth
UPDATE books SET cover_image_url = 'https://covers.openlibrary.org/b/id/9075529-M.jpg' WHERE isbn = '0971-8079' AND (cover_image_url IS NULL OR cover_image_url = '');
