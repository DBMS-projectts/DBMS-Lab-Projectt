package com.lims.controller;

import com.lims.dto.ProfileStatsResponse;
import com.lims.entity.Member;
import com.lims.entity.User;
import com.lims.repository.MemberRepository;
import com.lims.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;

/** Profile-page extras that do not belong to the auth flows: the member's
    library activity summary (borrowed / still held / returned /
    reservations / fines due). */
@RestController
@RequestMapping("/api/auth")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class ProfileController {
    private final JdbcTemplate jdbc;
    private final UserRepository users;
    private final MemberRepository members;

    public ProfileController(JdbcTemplate jdbc, UserRepository users, MemberRepository members) {
        this.jdbc = jdbc;
        this.users = users;
        this.members = members;
    }

    @GetMapping("/profile/stats")
    @Transactional(readOnly = true)
    public ProfileStatsResponse profileStats(Authentication authentication) {
        User user = users.findByEmail(authentication.getName())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Current user not found"));
        Member member = members.findByUserId(user.getId()).orElse(null);
        if (member == null) {
            return new ProfileStatsResponse(0, 0, 0, 0, BigDecimal.ZERO);
        }
        Long memberId = member.getId();
        long total = count("SELECT COUNT(*) FROM borrowings WHERE member_id = ?", memberId);
        long current = count(
            "SELECT COUNT(*) FROM borrowings WHERE member_id = ? AND return_date IS NULL", memberId);
        long returned = count(
            "SELECT COUNT(*) FROM borrowings WHERE member_id = ? AND return_date IS NOT NULL", memberId);
        // Reservations placed plus borrow requests placed: both are the
        // member's "waiting for a book" activity shown on the profile.
        long reservations = count("SELECT COUNT(*) FROM reservations WHERE member_id = ?", memberId)
            + count("SELECT COUNT(*) FROM borrow_requests WHERE member_id = ?", memberId);
        BigDecimal finesDue = jdbc.queryForObject(
            "SELECT COALESCE(SUM(fb.balance_due), 0) FROM vw_fine_balances fb "
                + "JOIN borrowings b ON b.borrowing_id = fb.borrowing_id "
                + "WHERE b.member_id = ? AND fb.fine_status IN ('UNPAID', 'PARTIALLY_PAID')",
            BigDecimal.class, memberId);
        return new ProfileStatsResponse(total, current, returned, reservations,
            finesDue == null ? BigDecimal.ZERO : finesDue);
    }

    private long count(String sql, Long memberId) {
        Long value = jdbc.queryForObject(sql, Long.class, memberId);
        return value == null ? 0 : value;
    }
}
