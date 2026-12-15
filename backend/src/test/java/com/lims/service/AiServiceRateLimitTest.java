package com.lims.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The rate limit must count ATTEMPTS, not only successful chats: the log
 * row is written before the provider is called, so a failing provider
 * cannot be retried forever for free.
 */
@ExtendWith(MockitoExtension.class)
class AiServiceRateLimitTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private BookService books;

    private AiService service() {
        // No API key: any provider call fails fast with 503, which is the
        // failure mode these tests exercise.
        return new AiService(jdbc, books, new ObjectMapper(), "", "gemini-3.5-flash",
            new com.lims.security.GuestRateLimiter());
    }

    private void stubUser() {
        when(jdbc.queryForList(anyString(), anyString()))
            .thenReturn(List.of(Map.<String, Object>of("user_id", 9L)));
    }

    @Test
    void failedProviderCallStillRecordsTheAttempt() {
        // A question with no fast-path trigger: book/rules questions are
        // answered from the database with zero provider calls (PR #108),
        // so they can no longer exercise the provider-failure path.
        stubUser();
        when(jdbc.queryForObject(contains("FROM ai_chat_log"), eq(Integer.class), eq(9L)))
            .thenReturn(0);
        when(jdbc.update(any(PreparedStatementCreator.class), any(KeyHolder.class))).thenReturn(1);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service().chat("student@ugrad.iiuc.ac.bd", false, "What is the meaning of life?"));

        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, ex.getStatusCode());
        verify(jdbc).update(any(PreparedStatementCreator.class), any(KeyHolder.class));
    }

    @Test
    void generationConfigPinsThinkingLevelAndHeadroom() {
        // Regression: Gemini 3.x thinking tokens count inside
        // maxOutputTokens; MEDIUM default thinking ate a 256 cap and the
        // rejection suggestion returned empty text in production.
        Map<String, Object> config = AiService.generationConfig(1024, "MINIMAL");
        assertEquals(1024, config.get("maxOutputTokens"));
        assertEquals(Map.of("thinkingLevel", "MINIMAL"), config.get("thinkingConfig"));
    }

    @Test
    void limitReachedRejectsBeforeAnyAttemptIsRecorded() {
        stubUser();
        when(jdbc.queryForObject(contains("FROM ai_chat_log"), eq(Integer.class), eq(9L)))
            .thenReturn(15);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service().chat("student@ugrad.iiuc.ac.bd", false, "What is the meaning of life?"));

        assertEquals(HttpStatus.TOO_MANY_REQUESTS, ex.getStatusCode());
        verify(jdbc, never()).update(any(PreparedStatementCreator.class), any(KeyHolder.class));
    }
}
