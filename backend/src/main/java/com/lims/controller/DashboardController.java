package com.lims.controller;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/dashboard")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class DashboardController {
    private final JdbcTemplate jdbc;

    public DashboardController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/stats")
    public Map<String, Object> getStats() {
        // One aggregate query = one database round trip. This endpoint used to
        // run 13 sequential COUNT/SUM queries; with the backend and database
        // in different regions each round trip cost hundreds of milliseconds,
        // so the dashboard cards took seconds to appear.
        // Borrowed/available are derived from active loans, not copy_status
        // alone: imported copies can carry a stale BORROWED status with no
        // loan row, which made "Borrowed copies" disagree with "Active loans".
        Map<String, Object> row = jdbc.queryForMap("""
            SELECT
              (SELECT COUNT(*) FROM books) AS totalBooks,
              (SELECT COUNT(*) FROM book_copies) AS totalCopies,
              (SELECT COUNT(*) FROM book_copies bc
                WHERE bc.copy_status = 'AVAILABLE'
                  AND bc.condition_status <> 'DAMAGED'
                  AND NOT EXISTS (SELECT 1 FROM borrowings br
                                  WHERE br.copy_id = bc.copy_id
                                    AND br.return_date IS NULL)) AS availableCopies,
              (SELECT COUNT(DISTINCT copy_id) FROM borrowings
                WHERE return_date IS NULL) AS borrowedCopies,
              (SELECT COUNT(*) FROM members) AS totalMembers,
              (SELECT COUNT(*) FROM student_records) AS studentRecords,
              (SELECT COUNT(*) FROM members
                WHERE membership_status = 'ACTIVE') AS activeMembers,
              (SELECT COUNT(*) FROM borrowings
                WHERE return_date IS NULL) AS activeBorrowings,
              (SELECT COUNT(*) FROM borrowings
                WHERE return_date IS NULL
                  AND due_date < CURRENT_DATE) AS overdueBorrowings,
              (SELECT COUNT(*) FROM reservations
                WHERE reservation_status = 'PENDING') AS pendingReservations,
              (SELECT COALESCE(SUM(amount_paid), 0) FROM payments
                WHERE payment_method <> 'WAIVER') AS totalFineCollected,
              (SELECT COALESCE(SUM(amount_paid), 0) FROM payments
                WHERE payment_method = 'WAIVER') AS totalFineWaived,
              (SELECT COALESCE(SUM(balance_due), 0) FROM vw_fine_balances
                WHERE fine_status IN ('UNPAID','PARTIALLY_PAID'))
                AS totalFineOutstanding
            """);
        // Preserve the exact key order the frontend/tests expect, and
        // normalise any driver-specific key casing.
        Map<String, Object> stats = new LinkedHashMap<>();
        for (String key : new String[] {
                "totalBooks", "totalCopies", "availableCopies", "borrowedCopies",
                "totalMembers", "studentRecords", "activeMembers",
                "activeBorrowings", "overdueBorrowings", "pendingReservations",
                "totalFineCollected", "totalFineWaived", "totalFineOutstanding"}) {
            Object value = row.get(key);
            if (value == null) {
                for (Map.Entry<String, Object> entry : row.entrySet()) {
                    if (entry.getKey().equalsIgnoreCase(key)) {
                        value = entry.getValue();
                        break;
                    }
                }
            }
            stats.put(key, value == null ? 0 : value);
        }
        return stats;
    }
}
