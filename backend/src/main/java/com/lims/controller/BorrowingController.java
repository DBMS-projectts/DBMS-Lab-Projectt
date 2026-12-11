package com.lims.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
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

    public BorrowingController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record IssueRequest(
        @NotNull @Positive Long memberId,
        @NotNull @Positive Long copyId
    ) {}

    /* Active-loan rows in the camelCase shape the frontend renders
       (circulation desk and member panel). vw_active_borrowings alone
       cannot provide this: its columns are snake_case and it has no
       renewal_count or book_id. */
    private static final String ACTIVE_LOANS_SQL = """
        SELECT br.borrowing_id AS id, br.member_id AS memberId,
               u.full_name AS memberName, bc.book_id AS bookId,
               b.title AS bookTitle, bc.accession_number AS accessionNumber,
               br.issue_date AS issueDate, br.due_date AS dueDate,
               br.renewal_count AS renewalCount,
               CASE WHEN br.due_date < CURRENT_DATE THEN 'OVERDUE' ELSE 'ACTIVE' END AS status
        FROM borrowings br
        JOIN members m ON m.member_id = br.member_id
        JOIN users u ON u.user_id = m.user_id
        JOIN book_copies bc ON bc.copy_id = br.copy_id
        JOIN books b ON b.book_id = bc.book_id
        WHERE br.return_date IS NULL
        """;

    /** The signed-in member's own active loans (the member panel). */
    @GetMapping("/my")
    public List<Map<String, Object>> getMyBorrowings(Authentication authentication) {
        return jdbc.queryForList(
            ACTIVE_LOANS_SQL + " AND br.member_id = ? ORDER BY br.due_date",
            currentMemberId(authentication));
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

    @PostMapping("/issue")
    public Map<String, Object> issueBook(@Valid @RequestBody IssueRequest request,
                                         Authentication authentication) {
        Long authenticatedStaffId = jdbc.queryForObject(
            "SELECT user_id FROM users WHERE email = ?", Long.class, authentication.getName());
        if (authenticatedStaffId == null) {
            throw new org.springframework.web.server.ResponseStatusException(
                org.springframework.http.HttpStatus.UNAUTHORIZED, "Authenticated staff account not found");
        }
        return jdbc.queryForMap("CALL sp_issue_book(?, ?, ?)",
            request.memberId(), request.copyId(), authenticatedStaffId);
    }

    @PostMapping("/{id}/renew")
    public Map<String, Object> renewBook(@PathVariable @Positive Long id) {
        return jdbc.queryForMap("CALL sp_renew_book(?)", id);
    }

    @PostMapping("/{id}/return")
    public Map<String, Object> returnBook(@PathVariable @Positive Long id) {
        jdbc.update("CALL sp_return_book(?)", id);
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
