package com.lims.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Expires PENDING reservations older than seven days. Used by the staff
 * endpoint (POST /api/reservations/expire) and by the daily scheduled job,
 * so both paths run exactly the same update.
 */
@Service
public class ReservationExpiryService {
    private final JdbcTemplate jdbc;

    public ReservationExpiryService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public int expireOldReservations() {
        return jdbc.update("""
            UPDATE reservations SET reservation_status = 'EXPIRED'
            WHERE reservation_status = 'PENDING'
              AND reservation_date < NOW() - INTERVAL 7 DAY
            """);
    }
}
