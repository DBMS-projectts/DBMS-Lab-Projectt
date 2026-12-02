package com.lims.integration;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Stored-procedure rules against a REAL MySQL database - the layer the
 * mock-based suite cannot prove (Phase 6). The unit suite skips this
 * class; run it where a scratch database exists:
 *
 *   1. Build a scratch DB from database/setup.sql (name it lims_it).
 *   2. LIMS_IT_DB_URL=jdbc:mysql://localhost:3306/lims_it \
 *      LIMS_IT_DB_USER=root LIMS_IT_DB_PASSWORD=... \
 *      mvn -f backend/pom.xml -Dtest=StoredProcedureIntegrationTest test
 *
 * Fixtures use IT- prefixed accession numbers and it-* emails, and are
 * deleted again in @AfterAll, so the class is safe against a coursework
 * database too (but a scratch database is the intended target).
 */
@EnabledIfEnvironmentVariable(named = "LIMS_IT_DB_URL", matches = ".+")
class StoredProcedureIntegrationTest {
    private static Connection db;
    private static long staffId;
    private static long memberA;
    private static long memberB;
    private static long bookId;
    private static long copy1;
    private static long copy2;

    @BeforeAll
    static void setUp() throws Exception {
        db = DriverManager.getConnection(
            System.getenv("LIMS_IT_DB_URL"),
            System.getenv().getOrDefault("LIMS_IT_DB_USER", "root"),
            System.getenv().getOrDefault("LIMS_IT_DB_PASSWORD", ""));
        staffId = insertUser("IT Librarian", "it-staff@lims.local", "LIBRARIAN");
        long userA = insertUser("IT Member A", "it-a@lims.local", "STUDENT");
        long userB = insertUser("IT Member B", "it-b@lims.local", "STUDENT");
        memberA = insertMember(userA);
        memberB = insertMember(userB);
        bookId = insertBook();
        copy1 = insertCopy("IT-ACC-001");
        copy2 = insertCopy("IT-ACC-002");
    }

    @AfterAll
    static void tearDown() throws Exception {
        if (db == null) return;
        try (Statement st = db.createStatement()) {
            st.execute("DELETE FROM fines WHERE borrowing_id IN (SELECT borrowing_id FROM borrowings WHERE member_id IN (" + memberA + "," + memberB + "))");
            st.execute("DELETE FROM reservations WHERE member_id IN (" + memberA + "," + memberB + ")");
            st.execute("DELETE FROM borrowings WHERE member_id IN (" + memberA + "," + memberB + ")");
            st.execute("DELETE FROM book_copies WHERE book_id = " + bookId);
            st.execute("DELETE FROM books WHERE book_id = " + bookId);
            st.execute("DELETE FROM members WHERE member_id IN (" + memberA + "," + memberB + ")");
            st.execute("DELETE FROM users WHERE email LIKE 'it-%@lims.local'");
        }
        db.close();
    }

    @Test
    void issueHappyPathSetsDueDateFromMemberType() throws Exception {
        try (var call = db.prepareCall("CALL sp_issue_book(?, ?, ?)")) {
            call.setLong(1, memberA);
            call.setLong(2, copy1);
            call.setLong(3, staffId);
            try (ResultSet rs = call.executeQuery()) {
                assertTrue(rs.next());
                // STUDENT: 15 borrowing days from today.
                assertEquals(15, daysBetweenTodayAnd(rs.getDate("due_date")));
            }
        }
        assertEquals("BORROWED", copyStatus(copy1));
    }

    @Test
    void issueIsBlockedByAnUnpaidFine() throws Exception {
        // Member B returns a loan late so a real fine exists, then tries
        // to borrow again: the procedure must refuse (migration 011 rule).
        long borrowing = issueDirectly(memberB, copy2, 40, 25);
        returnDirectly(borrowing, 20);
        insertFine(borrowing, "5.00");

        long copy3 = insertCopy("IT-ACC-003");
        SQLException ex = assertThrows(SQLException.class, () -> {
            try (var call = db.prepareCall("CALL sp_issue_book(?, ?, ?)")) {
                call.setLong(1, memberB);
                call.setLong(2, copy3);
                call.setLong(3, staffId);
                call.executeQuery();
            }
        });
        assertTrue(ex.getMessage().toLowerCase().contains("unpaid"),
            "expected an unpaid-fine refusal, got: " + ex.getMessage());
        try (Statement st = db.createStatement()) {
            st.execute("DELETE FROM book_copies WHERE copy_id = " + copy3);
        }
    }

    @Test
    void renewIsBlockedWhenAnotherMemberReservedTheBook() throws Exception {
        // Member A holds copy1 (issued in the happy-path test is not
        // guaranteed order-independent, so issue a fresh loan here).
        long copy4 = insertCopy("IT-ACC-004");
        long borrowing = issueDirectly(memberA, copy4, 2, -13); // due in 13 days
        // fix the loan to look current: issue 2 days ago, due in 13 days
        try (Statement st = db.createStatement()) {
            st.execute("INSERT INTO reservations (member_id, book_id, reservation_status) VALUES ("
                + memberB + ", " + bookId + ", 'PENDING')");
        }
        SQLException ex = assertThrows(SQLException.class, () -> {
            try (var call = db.prepareCall("CALL sp_renew_book(?)")) {
                call.setLong(1, borrowing);
                call.executeQuery();
            }
        });
        assertTrue(ex.getMessage().toLowerCase().contains("reserv"),
            "expected a reserved refusal, got: " + ex.getMessage());
        try (Statement st = db.createStatement()) {
            st.execute("DELETE FROM book_copies WHERE copy_id = " + copy4);
        }
    }

    @Test
    void paymentProcedureRejectsWaiverAsAMethod() throws Exception {
        long borrowing = issueDirectly(memberA, copy2, 40, 25);
        returnDirectly(borrowing, 20);
        long fineId = insertFine(borrowing, "5.00");
        SQLException ex = assertThrows(SQLException.class, () -> {
            try (var call = db.prepareCall("CALL sp_record_fine_payment(?, ?, ?, ?)")) {
                call.setLong(1, fineId);
                call.setBigDecimal(2, new java.math.BigDecimal("5.00"));
                call.setString(3, "WAIVER");
                call.setLong(4, staffId);
                call.execute();
            }
        });
        assertTrue(ex.getMessage().toLowerCase().contains("waiver"),
            "expected a waiver refusal, got: " + ex.getMessage());
    }

    // ---- fixture helpers ---------------------------------------------------
    private static long insertUser(String name, String email, String role) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "INSERT INTO users (role_id, full_name, email, password_hash) SELECT role_id, ?, ?, 'x' FROM roles WHERE role_name = ?",
            Statement.RETURN_GENERATED_KEYS)) {
            ps.setString(1, name);
            ps.setString(2, email);
            ps.setString(3, role);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                keys.next();
                return keys.getLong(1);
            }
        }
    }

    private static long insertMember(long userId) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "INSERT INTO members (user_id, member_type_id, join_date) SELECT ?, member_type_id, CURRENT_DATE FROM member_types WHERE type_name = 'STUDENT'",
            Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, userId);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                keys.next();
                return keys.getLong(1);
            }
        }
    }

    private static long insertBook() throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "INSERT INTO books (isbn, title, category_id) SELECT 'IT-ISBN-1', 'IT Book', category_id FROM categories LIMIT 1",
            Statement.RETURN_GENERATED_KEYS)) {
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                keys.next();
                return keys.getLong(1);
            }
        }
    }

    private static long insertCopy(String accession) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "INSERT INTO book_copies (book_id, accession_number, copy_status, condition_status) VALUES (?, ?, 'AVAILABLE', 'GOOD')",
            Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, bookId);
            ps.setString(2, accession);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                keys.next();
                return keys.getLong(1);
            }
        }
    }

    /** A loan written directly (bypasses the procedure's own checks). */
    private static long issueDirectly(long memberId, long copyId, int issuedDaysAgo, int dueDaysAgo) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "INSERT INTO borrowings (member_id, copy_id, issued_by, issue_date, due_date, borrowing_status) "
                + "VALUES (?, ?, ?, CURDATE() - INTERVAL ? DAY, CURDATE() - INTERVAL ? DAY, 'ACTIVE')",
            Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, memberId);
            ps.setLong(2, copyId);
            ps.setLong(3, staffId);
            ps.setInt(4, issuedDaysAgo);
            ps.setInt(5, dueDaysAgo);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                keys.next();
                return keys.getLong(1);
            }
        }
    }

    private static void returnDirectly(long borrowingId, int returnedDaysAgo) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "UPDATE borrowings SET return_date = CURDATE() - INTERVAL ? DAY, borrowing_status = 'RETURNED' WHERE borrowing_id = ?")) {
            ps.setInt(1, returnedDaysAgo);
            ps.setLong(2, borrowingId);
            ps.executeUpdate();
        }
    }

    private static long insertFine(long borrowingId, String amount) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "INSERT INTO fines (borrowing_id, fine_amount, fine_status) VALUES (?, ?, 'UNPAID')",
            Statement.RETURN_GENERATED_KEYS)) {
            ps.setLong(1, borrowingId);
            ps.setBigDecimal(2, new java.math.BigDecimal(amount));
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                keys.next();
                return keys.getLong(1);
            }
        }
    }

    private static String copyStatus(long copyId) throws SQLException {
        try (PreparedStatement ps = db.prepareStatement(
            "SELECT copy_status FROM book_copies WHERE copy_id = ?")) {
            ps.setLong(1, copyId);
            try (ResultSet rs = ps.executeQuery()) {
                rs.next();
                return rs.getString(1);
            }
        }
    }

    private static long daysBetweenTodayAnd(java.sql.Date date) {
        return java.time.temporal.ChronoUnit.DAYS.between(
            java.time.LocalDate.now(), date.toLocalDate());
    }
}
