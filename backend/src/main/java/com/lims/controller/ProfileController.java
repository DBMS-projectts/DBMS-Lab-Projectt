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
        // Resolve the member exactly like MemberService.myHistory (the
        // My Books history that shows the returned loans), so the
        // profile counts can never disagree with My Books. The earlier
        // findByUserId lookup left total/returned at zero live.
        Member member = members.findByUser(user).orElse(null);
        if (member == null) {
            return new ProfileStatsResponse(0, 0, 0, 0, BigDecimal.ZERO);
        }
        Long memberId = member.getId();
        // One aggregate query over the same borrowings rows My Books
        // lists, instead of five separate cross-region round trips.
        // Reservations = reservations placed + borrow requests placed.
        var row = jdbc.queryForMap("""
            SELECT
              (SELECT COUNT(*) FROM borrowings WHERE member_id = ?) AS total,
              (SELECT COUNT(*) FROM borrowings
                WHERE member_id = ? AND return_date IS NULL) AS current_count,
              (SELECT COUNT(*) FROM borrowings
                WHERE member_id = ? AND return_date IS NOT NULL) AS returned,
              (SELECT COUNT(*) FROM reservations WHERE member_id = ?)
              + (SELECT COUNT(*) FROM borrow_requests WHERE member_id = ?)
                AS reservations
            """, memberId, memberId, memberId, memberId, memberId);
        BigDecimal finesDue;
        try {
            finesDue = jdbc.queryForObject(
                "SELECT COALESCE(SUM(fb.balance_due), 0) FROM vw_fine_balances fb "
                    + "JOIN borrowings b ON b.borrowing_id = fb.borrowing_id "
                    + "WHERE b.member_id = ? AND fb.fine_status IN ('UNPAID', 'PARTIALLY_PAID')",
                BigDecimal.class, memberId);
        } catch (RuntimeException ex) {
            // A fines-view problem must not blank the whole activity
            // summary (the frontend silently keeps old values on error).
            finesDue = BigDecimal.ZERO;
        }
        return new ProfileStatsResponse(
            asLong(row.get("total")), asLong(row.get("current_count")),
            asLong(row.get("returned")), asLong(row.get("reservations")),
            finesDue == null ? BigDecimal.ZERO : finesDue);
    }

    private long asLong(Object value) {
        return value instanceof Number number ? number.longValue() : 0;
    }
}
