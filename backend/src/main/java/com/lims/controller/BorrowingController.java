package com.lims.controller;

import com.lims.service.PublicCatalogCache;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/borrowings")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class BorrowingController {
    private final JdbcTemplate jdbc;
    private final PublicCatalogCache publicCache;

    public BorrowingController(JdbcTemplate jdbc, PublicCatalogCache publicCache) {
        this.jdbc = jdbc;
        this.publicCache = publicCache;
    }

    public record IssueRequest(
        @NotNull @Positive Long memberId,
        @NotNull @Positive Long copyId
    ) {}

    public record IssueLookupRequest(
        @NotBlank String memberLookup,
        @NotBlank String bookLookup
    ) {}

    /* Active-loan rows in the camelCase shape the frontend renders
       (circulation desk and member panel). vw_active_borrowings alone
       cannot provide this: its columns are snake_case and it has no
       renewal_count or book_id. */
    private static final String ACTIVE_LOANS_SQL = """
        SELECT br.borrowing_id AS id, br.member_id AS memberId,
               u.full_name AS memberName, u.email AS memberEmail,
               COALESCE(sr.student_id,
                   CASE WHEN UPPER(SUBSTRING_INDEX(u.email, '@', 1)) REGEXP '^[A-Z]{1,3}[0-9]{6}$'
                        THEN UPPER(SUBSTRING_INDEX(u.email, '@', 1)) END) AS studentId,
               COALESCE(d.department_code,
                   CASE WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'ET%' THEN 'EEE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'EB%' THEN 'EB'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'CE%' THEN 'CE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'C%' THEN 'CSE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'E%' THEN 'EEE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'T%' THEN 'ETE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'B%' THEN 'BBA'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'L%' THEN 'LLB'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'P%' THEN 'PHARM'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'N%' THEN 'ELL'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'Q%' THEN 'QSIS'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'D%' THEN 'DIS' END) AS departmentCode,
               d.department_name AS departmentName, sr.batch AS batch,
               mt.type_name AS memberType, m.membership_status AS membershipStatus,
               bc.book_id AS bookId,
               b.title AS bookTitle, bc.accession_number AS accessionNumber,
               bc.copy_status AS copyStatus, bc.condition_status AS conditionStatus,
               iu.full_name AS issuedByName,
               br.issue_date AS issueDate, br.due_date AS dueDate, br.return_date AS returnDate,
               DATEDIFF(br.due_date, br.issue_date) AS loanDays,
               DATEDIFF(br.due_date, CURRENT_DATE) AS daysRemaining,
               br.renewal_count AS renewalCount,
               GREATEST(DATEDIFF(CURRENT_DATE, br.due_date), 0) AS overdueDays,
               GREATEST(DATEDIFF(CURRENT_DATE, br.due_date), 0) * mt.fine_per_day
                   AS accruingFine,
               CASE WHEN br.due_date < CURRENT_DATE THEN 'OVERDUE' ELSE 'ACTIVE' END AS status
        FROM borrowings br
        JOIN members m ON m.member_id = br.member_id
        JOIN member_types mt ON mt.member_type_id = m.member_type_id
        JOIN users u ON u.user_id = m.user_id
        JOIN book_copies bc ON bc.copy_id = br.copy_id
        JOIN books b ON b.book_id = bc.book_id
        JOIN users iu ON iu.user_id = br.issued_by
        LEFT JOIN student_records sr ON sr.student_record_id = (
            SELECT MIN(sr2.student_record_id) FROM student_records sr2
            WHERE sr2.member_id = br.member_id
               OR LOWER(sr2.email) = LOWER(u.email))
        LEFT JOIN departments d ON d.department_id = sr.department_id
        WHERE br.return_date IS NULL
        """;

    /** The signed-in member's own active loans (the member panel). */
    @GetMapping("/my")
    public List<Map<String, Object>> getMyBorrowings(Authentication authentication) {
        return jdbc.queryForList(
            ACTIVE_LOANS_SQL + " AND br.member_id = ? ORDER BY br.due_date",
            currentMemberId(authentication));
    }

    /** Member self-renewal (student/teacher/general, max 2 via sp_renew_book).
        Own loan only: another member's loan is a 404, never renewed. */
    @PostMapping("/my/{id}/renew")
    public Map<String, Object> renewMyBook(@PathVariable @Positive Long id,
                                           Authentication authentication) {
        Long memberId = currentMemberId(authentication);
        List<Long> own = jdbc.query(
            "SELECT borrowing_id FROM borrowings WHERE borrowing_id = ? AND member_id = ?",
            (rs, rowNum) -> rs.getLong("borrowing_id"), id, memberId);
        if (own.isEmpty()) {
            throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.NOT_FOUND, "Borrowing record not found");
        }
        return jdbc.queryForMap("CALL sp_renew_book(?)", id);
    }

    private Long currentMemberId(Authentication authentication) {
        List<Long> ids = jdbc.query(
            "SELECT member_id FROM members m JOIN users u ON u.user_id = m.user_id WHERE u.email = ?",
            (rs, rowNum) -> rs.getLong("member_id"), authentication.getName());
        if (ids.isEmpty()) {
            throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.FORBIDDEN, "This account has no library membership");
        }
        return ids.get(0);
    }

    /** Every active loan (staff circulation desk). */
    @GetMapping
    public List<Map<String, Object>> getActiveBorrowings() {
        return jdbc.queryForList(ACTIVE_LOANS_SQL + " ORDER BY br.due_date");
    }

    /* Recently returned loans for the desk's Returned section, with the
       fine the return trigger assessed (if any) and its balance, so staff
       can record payment or waive it right there. Returned loans cannot be
       renewed: sp_renew_book only accepts ACTIVE borrowings. */
    @GetMapping("/returned")
    public List<Map<String, Object>> getReturnedBorrowings() {
        return jdbc.queryForList("""
            SELECT br.borrowing_id AS id, br.member_id AS memberId,
                   u.full_name AS memberName, u.email AS memberEmail,
                   COALESCE(sr.student_id,
                   CASE WHEN UPPER(SUBSTRING_INDEX(u.email, '@', 1)) REGEXP '^[A-Z]{1,3}[0-9]{6}$'
                        THEN UPPER(SUBSTRING_INDEX(u.email, '@', 1)) END) AS studentId,
               COALESCE(d.department_code,
                   CASE WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'ET%' THEN 'EEE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'EB%' THEN 'EB'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'CE%' THEN 'CE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'C%' THEN 'CSE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'E%' THEN 'EEE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'T%' THEN 'ETE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'B%' THEN 'BBA'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'L%' THEN 'LLB'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'P%' THEN 'PHARM'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'N%' THEN 'ELL'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'Q%' THEN 'QSIS'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'D%' THEN 'DIS' END) AS departmentCode,
                   d.department_name AS departmentName, sr.batch AS batch,
                   mt.type_name AS memberType, m.membership_status AS membershipStatus,
                   bc.book_id AS bookId,
                   b.title AS bookTitle, bc.accession_number AS accessionNumber,
                   bc.copy_status AS copyStatus, bc.condition_status AS conditionStatus,
                   iu.full_name AS issuedByName,
                   br.issue_date AS issueDate, br.due_date AS dueDate,
                   br.return_date AS returnDate,
                   DATEDIFF(br.return_date, br.issue_date) AS loanDays,
                   GREATEST(DATEDIFF(br.return_date, br.due_date), 0) AS overdueDays,
                   br.renewal_count AS renewalCount,
                   f.fine_id AS fineId, f.fine_amount AS fineAmount,
                   f.fine_status AS fineStatus,
                   COALESCE(p.total_paid, 0) AS finePaid,
                   CASE WHEN f.fine_id IS NULL THEN 0
                        ELSE f.fine_amount - COALESCE(p.total_paid, 0) END AS fineBalance
            FROM borrowings br
            JOIN members m ON m.member_id = br.member_id
            JOIN member_types mt ON mt.member_type_id = m.member_type_id
            JOIN users u ON u.user_id = m.user_id
            JOIN book_copies bc ON bc.copy_id = br.copy_id
            JOIN books b ON b.book_id = bc.book_id
            JOIN users iu ON iu.user_id = br.issued_by
            LEFT JOIN student_records sr ON sr.student_record_id = (
                SELECT MIN(sr2.student_record_id) FROM student_records sr2
                WHERE sr2.member_id = br.member_id
                   OR LOWER(sr2.email) = LOWER(u.email))
            LEFT JOIN departments d ON d.department_id = sr.department_id
            LEFT JOIN fines f ON f.borrowing_id = br.borrowing_id
            LEFT JOIN (SELECT fine_id, SUM(amount_paid) AS total_paid
                       FROM payments GROUP BY fine_id) p ON p.fine_id = f.fine_id
            WHERE br.return_date IS NOT NULL
            ORDER BY br.return_date DESC, br.borrowing_id DESC
            LIMIT 50
            """);
    }

    @PostMapping("/issue")
    public Map<String, Object> issueBook(@Valid @RequestBody IssueRequest request,
                                         Authentication authentication) {
        Long authenticatedStaffId = jdbc.queryForObject(
            "SELECT user_id FROM users WHERE email = ?", Long.class, authentication.getName());
        if (authenticatedStaffId == null) {
            throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.UNAUTHORIZED, "Authenticated staff account not found");
        }
        Map<String, Object> issued = jdbc.queryForMap("CALL sp_issue_book(?, ?, ?)",
            request.memberId(), request.copyId(), authenticatedStaffId);
        /* Copy flipped to BORROWED: cached public detail/search
           availability must not keep promising it. */
        publicCache.invalidate();
        return issued;
    }


    /* Desk issue by human identifiers (Rakib 2026-12-13): staff type a
       student ID (full C251010 or fragment 251010), internal member ID,
       email or name, plus an accession number OR ISBN. Ambiguous
       fragments/names are rejected with the candidates named, never
       guessed. ISBN picks the first AVAILABLE copy. */
    @PostMapping("/issue-by-lookup")
    public Map<String, Object> issueByLookup(@Valid @RequestBody IssueLookupRequest request,
                                             Authentication authentication) {
        Long staffId = jdbc.queryForObject(
            "SELECT user_id FROM users WHERE email = ?", Long.class, authentication.getName());
        if (staffId == null) throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.UNAUTHORIZED, "Authenticated staff account not found");
        String memberLookup = request.memberLookup().trim();
        if (memberLookup.matches("(?i)[A-Z]{1,3}[\\s-]?[0-9]{4,}"))
            memberLookup = memberLookup.replaceAll("[\\s-]", "").toUpperCase();
        Long memberId = resolveMember(memberLookup);
        Long copyId = resolveCopy(request.bookLookup().trim());
        /* Idempotent issue: if this member already has this book on loan
           (e.g. Issue clicked twice, or approve loop retry), return the
           existing loan as success instead of failing in sp_issue_book. */
        List<Map<String, Object>> existing = jdbc.queryForList("""
            SELECT bo.borrowing_id, bo.due_date FROM borrowings bo
            JOIN book_copies bc ON bc.copy_id = bo.copy_id
            WHERE bo.member_id = ? AND bo.return_date IS NULL
              AND bc.book_id = (SELECT book_id FROM book_copies WHERE copy_id = ?)
            ORDER BY bo.borrowing_id LIMIT 1
            """, memberId, copyId);
        if (!existing.isEmpty()) {
            Map<String, Object> result = new LinkedHashMap<>(existing.get(0));
            result.put("alreadyIssued", true);
            result.put("message", "Already issued to this member");
            return result;
        }
        Map<String, Object> issued = jdbc.queryForMap(
            "CALL sp_issue_book(?, ?, ?)", memberId, copyId, staffId);
        publicCache.invalidate();
        return issued;
    }

    private Long resolveMember(String lookup) {
        String base = "SELECT DISTINCT m.member_id AS memberId, u.full_name AS name, "
            + "COALESCE(sr.student_id, CASE WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) "
            + "REGEXP '^[A-Z]{1,3}[0-9]{6}$' THEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) END) "
            + "AS studentId FROM members m JOIN users u ON u.user_id = m.user_id "
            + "LEFT JOIN student_records sr ON sr.member_id = m.member_id "
            + "OR LOWER(sr.email) = LOWER(u.email) WHERE ";
        List<Map<String, Object>> rows;
        if (lookup.contains("@")) {
            rows = jdbc.queryForList(base + "LOWER(u.email) = LOWER(?)", lookup);
        } else if (lookup.matches("(?i)[A-Z]{1,3}[0-9]{4,}")) {
            rows = jdbc.queryForList(base + "(UPPER(sr.student_id) = UPPER(?) OR UPPER(SUBSTRING_INDEX(u.email,'@',1)) = UPPER(?))", lookup, lookup);
        } else if (lookup.matches("[0-9]+")) {
            rows = jdbc.queryForList(base + "(sr.student_id LIKE CONCAT('%', ?) OR SUBSTRING_INDEX(u.email,'@',1) LIKE CONCAT('%', ?))", lookup, lookup);
            if (rows.isEmpty()) rows = jdbc.queryForList(base + "m.member_id = ?", Long.parseLong(lookup));
        } else {
            rows = jdbc.queryForList(base + "LOWER(u.full_name) = LOWER(?)", lookup);
            if (rows.isEmpty()) rows = jdbc.queryForList(base + "LOWER(u.full_name) LIKE LOWER(CONCAT('%', ?, '%'))", lookup);
        }
        if (rows.isEmpty()) throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.NOT_FOUND,
            "No member found for '" + lookup + "'. Check the student ID, member ID, email or name; "
            + "the student must have a linked library membership.");
        if (rows.size() > 1) throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.CONFLICT,
            "'" + lookup + "' matches " + rows.size() + " members (" + rows.stream()
                .map(r -> r.get("name") + " " + (r.get("studentId") == null ? "" : r.get("studentId")))
                .collect(java.util.stream.Collectors.joining(", "))
            + "). Type the full student ID or email.");
        return ((Number) rows.get(0).get("memberId")).longValue();
    }

    private Long resolveCopy(String lookup) {
        List<Map<String, Object>> byAccession = jdbc.queryForList(
            "SELECT copy_id AS copyId, copy_status AS status FROM book_copies "
            + "WHERE UPPER(accession_number) = UPPER(?)", lookup);
        if (!byAccession.isEmpty()) return ((Number) byAccession.get(0).get("copyId")).longValue();
        String isbn = lookup.replaceAll("[- ]", "");
        List<Map<String, Object>> books = jdbc.queryForList(
            "SELECT book_id AS bookId, title FROM books WHERE REPLACE(REPLACE(isbn,'-',''),' ','') = ?", isbn);
        if (books.isEmpty()) throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.NOT_FOUND,
            "No copy or book found for '" + lookup + "'. Check the accession number or ISBN.");
        List<Map<String, Object>> available = jdbc.queryForList(
            "SELECT bc.copy_id AS copyId FROM book_copies bc JOIN books b ON b.book_id = bc.book_id "
            + "WHERE REPLACE(REPLACE(b.isbn,'-',''),' ','') = ? "
            + "AND bc.copy_status = 'AVAILABLE' AND bc.condition_status <> 'DAMAGED' "
            + "ORDER BY bc.copy_id LIMIT 1", isbn);
        if (available.isEmpty()) throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.CONFLICT,
            "No available copy of '" + books.get(0).get("title") + "' (ISBN " + lookup
            + ") right now. Reserve it instead.");
        return ((Number) available.get(0).get("copyId")).longValue();
    }

    @PostMapping("/{id}/renew")
    public Map<String, Object> renewBook(@PathVariable @Positive Long id) {
        return jdbc.queryForMap("CALL sp_renew_book(?)", id);
    }

    @PostMapping("/{id}/return")
    public Map<String, Object> returnBook(@PathVariable @Positive Long id) {
        jdbc.update("CALL sp_return_book(?)", id);
        /* Copy is AVAILABLE again: drop cached public availability. */
        publicCache.invalidate();
        /* The overdue trigger assesses any late fine during the return, so
           report it back: the desk toast must not claim "no fine" when a
           fine was just created. */
        List<Map<String, Object>> fines = jdbc.queryForList(
            "SELECT fine_id, fine_amount FROM fines WHERE borrowing_id = ? ORDER BY fine_id DESC LIMIT 1", id);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("message", "Book returned successfully");
        result.put("fineId", fines.isEmpty() ? null : fines.get(0).get("fine_id"));
        result.put("fineAmount", fines.isEmpty() ? BigDecimal.ZERO : fines.get(0).get("fine_amount"));
        return result;
    }
}
