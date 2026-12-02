package com.lims.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.lims.security.GuestRateLimiter;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * Guest chat is throttled by IP BEFORE any provider call: with the AI
 * unconfigured (every provider call fails 503), the sixth question from
 * one address must be a 429 from the limiter, not another provider hit.
 */
@ExtendWith(MockitoExtension.class)
class AiServicePublicChatTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private BookService books;

    @Test
    void guestQuestionsAreCountedBeforeTheProviderCall() {
        AiService service = new AiService(jdbc, books, new ObjectMapper(), "",
            "gemini-3.5-flash", new GuestRateLimiter());

        for (int i = 0; i < 5; i++) {
            ResponseStatusException ex = assertThrows(ResponseStatusException.class,
                () -> service.publicChat("database book ache?", "203.0.113.7"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        }

        ResponseStatusException sixth = assertThrows(ResponseStatusException.class,
            () -> service.publicChat("database book ache?", "203.0.113.7"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, sixth.getStatusCode());
    }
}
