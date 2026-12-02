package com.lims.scheduler;

import com.lims.service.ReservationExpiryService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Daily job that expires stale PENDING reservations (older than 7 days),
 * so expiry no longer depends on a staff member calling the endpoint.
 * Runs at 02:15 Asia/Dhaka time.
 */
@Component
public class ReservationExpiryScheduler {
    private static final Logger log = LoggerFactory.getLogger(ReservationExpiryScheduler.class);

    private final ReservationExpiryService expiryService;

    public ReservationExpiryScheduler(ReservationExpiryService expiryService) {
        this.expiryService = expiryService;
    }

    @Scheduled(cron = "0 15 2 * * *", zone = "Asia/Dhaka")
    public void expireStaleReservations() {
        int expired = expiryService.expireOldReservations();
        if (expired > 0) {
            log.info("Expired {} stale pending reservation(s)", expired);
        }
    }
}
