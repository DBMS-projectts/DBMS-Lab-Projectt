package com.lims.controller;

import com.lims.service.FineService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/fines")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class FineController {
    private final JdbcTemplate jdbc;
    private final FineService fineService;

    public FineController(JdbcTemplate jdbc, FineService fineService) {
        this.jdbc = jdbc;
        this.fineService = fineService;
    }

    public record PaymentRequest(
        @NotNull @DecimalMin("0.01") @Digits(integer = 8, fraction = 2) BigDecimal amount,
        @NotBlank @Size(max = 30) String method
    ) {}

    public record WaiveRequest(
        @DecimalMin("0.01") @Digits(integer = 8, fraction = 2) BigDecimal amount,
        @Size(max = 255) String reason
    ) {}

    /** The signed-in member's own fine balances, with book titles. */
    @GetMapping("/my")
    public List<Map<String, Object>> getMyFines(Authentication authentication) {
        List<Long> ids = jdbc.query(
            "SELECT member_id FROM members m JOIN users u ON u.user_id = m.user_id WHERE u.email = ?",
            (rs, rowNum) -> rs.getLong("member_id"), authentication.getName());
        if (ids.isEmpty()) {
            throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.FORBIDDEN, "This account has no library membership");
        }
        return jdbc.queryForList("""
            SELECT fb.fine_id, b.title, fb.fine_amount, fb.total_paid, fb.balance_due, fb.fine_status,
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
                   d.department_name AS departmentName,
                   COALESCE(u.semester, sr.academic_session, sr.batch) AS semester,
                   sr.batch AS batch,
                   br.issue_date AS issueDate, br.due_date AS dueDate,
                   br.return_date AS returnDate,
                   GREATEST(DATEDIFF(COALESCE(br.return_date, CURDATE()), br.due_date), 0) AS lateDays,
                   mt.fine_per_day AS finePerDay
            FROM vw_fine_balances fb
            JOIN borrowings br ON br.borrowing_id = fb.borrowing_id
            JOIN members m ON m.member_id = br.member_id
            JOIN member_types mt ON mt.member_type_id = m.member_type_id
            JOIN users u ON u.user_id = m.user_id
            JOIN book_copies bc ON bc.copy_id = br.copy_id
            JOIN books b ON b.book_id = bc.book_id
            LEFT JOIN student_records sr ON sr.student_record_id = (
                SELECT MIN(sr2.student_record_id) FROM student_records sr2
                WHERE sr2.member_id = br.member_id
                   OR LOWER(sr2.email) = LOWER(u.email))
            LEFT JOIN departments d ON d.department_id = sr.department_id
            WHERE br.member_id = ?
            ORDER BY fb.fine_id DESC
            """, ids.get(0));
    }

    /**
     * Staff-only list of every fine, enriched with the member and book so
     * the Member fines page can show all fines at once. The original
     * vw_fine_balances columns are kept; member/book fields are additive.
     * Optional search matches student ID, member ID, email or full name.
     * SecurityConfig restricts GET /api/fines to staff roles.
     */
    @GetMapping
    public List<Map<String, Object>> getFineBalances(
            @RequestParam(required = false) String search) {
        String term = search == null ? "" : search.trim();
        // ESCAPE '!' matches the BookRepository convention; backslash
        // escaping through Java + MySQL string parsing is fragile.
        String pattern = "%" + term.replace("!", "!!")
            .replace("%", "!%").replace("_", "!_") + "%";
        return jdbc.queryForList("""
            SELECT fb.fine_id, fb.borrowing_id, fb.fine_amount, fb.total_paid,
                   fb.balance_due, fb.fine_status,
                   m.member_id AS memberId,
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
                   d.department_name AS departmentName,
                   COALESCE(u.semester, sr.academic_session, sr.batch) AS semester,
                   sr.batch AS batch,
                   b.title AS title, bc.accession_number AS accessionNumber,
                   br.issue_date AS issueDate, br.due_date AS dueDate,
                   br.return_date AS returnDate,
                   GREATEST(DATEDIFF(COALESCE(br.return_date, CURDATE()), br.due_date), 0) AS lateDays,
                   mt.fine_per_day AS finePerDay
            FROM vw_fine_balances fb
            JOIN borrowings br ON br.borrowing_id = fb.borrowing_id
            JOIN members m ON m.member_id = br.member_id
            JOIN member_types mt ON mt.member_type_id = m.member_type_id
            JOIN users u ON u.user_id = m.user_id
            JOIN book_copies bc ON bc.copy_id = br.copy_id
            JOIN books b ON b.book_id = bc.book_id
            LEFT JOIN student_records sr ON sr.student_record_id = (
                SELECT MIN(sr2.student_record_id) FROM student_records sr2
                WHERE sr2.member_id = br.member_id
                   OR LOWER(sr2.email) = LOWER(u.email))
            LEFT JOIN departments d ON d.department_id = sr.department_id
            WHERE (? = ''
                   OR CAST(m.member_id AS CHAR) = ?
                   OR LOWER(u.full_name) LIKE LOWER(?) ESCAPE '!'
                   OR LOWER(u.email) LIKE LOWER(?) ESCAPE '!'
                   OR LOWER(COALESCE(sr.student_id, '')) LIKE LOWER(?) ESCAPE '!'
                   OR LOWER(SUBSTRING_INDEX(u.email, '@', 1)) LIKE LOWER(?) ESCAPE '!')
            ORDER BY fb.fine_id DESC
            """, term, term, pattern, pattern, pattern, pattern);
    }

    @PostMapping("/{id}/payments")
    public Map<String, Object> recordPayment(@PathVariable @Positive Long id, @Valid @RequestBody PaymentRequest request,
                                             Authentication authentication) {
        if (request.amount() == null || request.method() == null || request.method().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Amount and payment method are required");
        }
        if ("WAIVER".equalsIgnoreCase(request.method().trim())) {
            // A waiver is not money received; it has its own endpoint so the
            // reason and the staff member are recorded with it.
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Waivers are recorded from the waive action, not as a payment method");
        }
        jdbc.update("CALL sp_record_fine_payment(?, ?, ?, ?)",
            id, request.amount(), request.method(), currentUserId(authentication));
        Map<String, Object> balance = jdbc.queryForMap(
            "SELECT fine_status, balance_due FROM vw_fine_balances WHERE fine_id = ?", id);
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("message", "Payment recorded");
        result.put("fineId", id);
        result.put("status", balance.get("fine_status"));
        result.put("balanceDue", balance.get("balance_due"));
        return result;
    }

    @PostMapping("/{id}/waive")
    public Map<String, Object> waiveFine(@PathVariable @Positive Long id, @Valid @RequestBody(required = false) WaiveRequest request,
                                         Authentication authentication) {
        BigDecimal amount = request == null ? null : request.amount();
        String reason = request == null ? null : request.reason();
        return fineService.waiveFine(id, amount, reason, currentUserId(authentication));
    }

    /** The staff member recording this money movement, for the audit trail. */
    private Long currentUserId(Authentication authentication) {
        if (authentication == null || authentication.getName() == null) {
            return null;
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT user_id FROM users WHERE email = ?", authentication.getName());
        if (rows.isEmpty()) {
            return null;
        }
        Object id = rows.get(0).get("user_id");
        return id == null ? null : ((Number) id).longValue();
    }

    @GetMapping("/{id}/payments")
    public List<Map<String, Object>> getPayments(@PathVariable @Positive Long id) {
        return fineService.payments(id);
    }

    @GetMapping("/member/{memberId}")
    public Map<String, Object> getMemberFines(@PathVariable @Positive Long memberId) {
        return fineService.finesForMember(memberId);
    }
}
