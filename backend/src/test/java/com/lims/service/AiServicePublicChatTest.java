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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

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
                () -> service.publicChat("hello, who are you?", "203.0.113.7"));
            assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        }

        ResponseStatusException sixth = assertThrows(ResponseStatusException.class,
            () -> service.publicChat("hello, who are you?", "203.0.113.7"));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, sixth.getStatusCode());
    }

    /**
     * Personal questions from a guest get an instant login prompt in the
     * question's own language - with the provider unconfigured, any model
     * call would fail 503, so a normal reply proves no call was made.
     */
    @Test
    void guestPersonalQuestionsGetLoginPromptWithoutProviderCall() {
        AiService service = new AiService(jdbc, books, new ObjectMapper(), "",
            "gemini-3.5-flash", new GuestRateLimiter());

        var english = service.publicChat("What is my fine balance?", "203.0.113.8");
        assertEquals("MY_FINES", english.get("intent"));
        assertTrue(english.get("answer").toString().contains("log in"));
        assertFalse(english.get("answer").toString().contains("login korun"));

        var banglish = service.publicChat("amar fine koto ache?", "203.0.113.9");
        assertEquals("MY_FINES", banglish.get("intent"));
        assertTrue(banglish.get("answer").toString().contains("login korte hobe"));
    }

    /**
     * Common book-search questions take the fast path: answered from the
     * catalogue with no provider call (provider unconfigured here, so any
     * model call would fail 503) and never the generic fallback.
     */
    @Test
    void guestBookSearchUsesFastPathWithoutProviderCall() {
        AiService service = new AiService(jdbc, books, new ObjectMapper(), "",
            "gemini-3.5-flash", new GuestRateLimiter());
        org.mockito.Mockito.when(books.findAll(
                org.mockito.ArgumentMatchers.eq("database"),
                org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.isNull(),
                org.mockito.ArgumentMatchers.isNull(), org.mockito.ArgumentMatchers.isNull(),
                org.mockito.ArgumentMatchers.eq(false)))
            .thenReturn(java.util.List.of(new com.lims.dto.BookResponse(
                1L, "978", "Database System Concepts", null, 2019, 1L, "CSE", 1L, "McGraw",
                java.util.List.of(new com.lims.dto.BookResponse.AuthorSummary(1L, "Silberschatz")),
                null, 3, 2, null, null)));

        var result = service.publicChat("Do you have books on databases?", "203.0.113.11");
        assertEquals("SEARCH_BOOKS", result.get("intent"));
        assertTrue(result.get("answer").toString().contains("Database System Concepts"));
        assertTrue(result.get("answer").toString().contains("2 available"));
    }

    /**
     * A rules question phrased with "my" is not personal data: it must reach
     * the classifier (here unconfigured, so 503), not the login prompt.
     */
    @Test
    void guestRulesQuestionWithMyIsNotTreatedAsPersonal() {
        AiService service = new AiService(jdbc, books, new ObjectMapper(), "",
            "gemini-3.5-flash", new GuestRateLimiter());

        org.mockito.Mockito.when(jdbc.queryForList(org.mockito.ArgumentMatchers.anyString()))
            .thenReturn(java.util.List.of());
        var result = service.publicChat("What is my borrowing limit?", "203.0.113.10");
        assertEquals("RULES", result.get("intent"));
        assertFalse(result.get("answer").toString().contains("log in"));
    }
}
