package com.lims.controller;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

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

    /** The signed-in member's own active loans (the member panel). */
    @GetMapping("/my")
    public List<Map<String, Object>> getMyBorrowings(Authentication authentication) {
        return jdbc.queryForList(
            "SELECT * FROM vw_active_borrowings WHERE member_id = ? ORDER BY due_date",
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

    @GetMapping
    public List<Map<String, Object>> getActiveBorrowings() {
        return jdbc.queryForList("SELECT * FROM vw_active_borrowings ORDER BY due_date");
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
    public Map<String, String> returnBook(@PathVariable @Positive Long id) {
        jdbc.update("CALL sp_return_book(?)", id);
        return Map.of("message", "Book returned successfully");
    }
}
