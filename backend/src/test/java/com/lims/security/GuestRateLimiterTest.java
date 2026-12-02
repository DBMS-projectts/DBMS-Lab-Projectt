package com.lims.security;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class GuestRateLimiterTest {
    private final GuestRateLimiter limiter = new GuestRateLimiter();

    @Test
    void allowsFiveQuestionsThenThrottlesTheSixth() {
        for (int i = 0; i < 5; i++) {
            limiter.checkAndRecord("203.0.113.7");
        }
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> limiter.checkAndRecord("203.0.113.7"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, ex.getStatusCode());
    }

    @Test
    void addressesAreTrackedIndependently() {
        for (int i = 0; i < 5; i++) {
            limiter.checkAndRecord("203.0.113.7");
        }
        // A different address is unaffected.
        limiter.checkAndRecord("198.51.100.3");
    }

    @Test
    void missingAddressSharesTheUnknownBucket() {
        for (int i = 0; i < 5; i++) {
            limiter.checkAndRecord(null);
        }
        assertThrows(ResponseStatusException.class, () -> limiter.checkAndRecord(null));
    }
}
