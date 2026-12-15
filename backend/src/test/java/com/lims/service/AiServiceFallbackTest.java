package com.lims.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lims.security.GuestRateLimiter;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Production 2026-12-16: gemini-3.5-flash returned 503 high-demand and
 * same-model retries took >60s before the template fallback. A transient
 * primary failure must switch once to the fallback model instead.
 */
class AiServiceFallbackTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final List<String> calledModels = new ArrayList<>();
    private final List<Boolean> fastFlags = new ArrayList<>();

    private JsonNode answer(String text) throws Exception {
        return mapper.readTree("{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\""
            + text + "\"}]}}]}");
    }

    private AiService service(AiService.ModelCaller caller) {
        return new AiService(null, null, mapper, "test-key",
            "gemini-3.5-flash", "gemini-3.5-flash-lite",
            new GuestRateLimiter(), (model, body, fast) -> {
                calledModels.add(model);
                fastFlags.add(fast);
                return caller.call(model, body, fast);
            });
    }

    @Test
    void primary503FallsBackToFlashLiteOnce() throws Exception {
        AiService service = service((model, body, fast) -> {
            if (model.equals("gemini-3.5-flash")) {
                throw new HttpServerErrorException(HttpStatus.SERVICE_UNAVAILABLE);
            }
            try {
                return answer("Dear student, this book is unavailable right now.");
            } catch (Exception ex) {
                throw new IllegalStateException(ex);
            }
        });

        Optional<String> result = service.suggestRejectionMessage(
            "admin@iiuc.ac.bd", "Reason: Book unavailable. Book: Test");

        assertTrue(result.isPresent());
        assertEquals(List.of("gemini-3.5-flash", "gemini-3.5-flash-lite"), calledModels);
        // Suggestion calls use the fast (10s/attempt) client, bounding
        // primary + fallback to about 20s.
        assertEquals(List.of(true, true), fastFlags);
    }

    @Test
    void primaryTimeoutFallsBackToFlashLite() {
        AiService service = service((model, body, fast) -> {
            if (model.equals("gemini-3.5-flash")) {
                throw new ResourceAccessException("Request cancelled");
            }
            try {
                return answer("Fallback message.");
            } catch (Exception ex) {
                throw new IllegalStateException(ex);
            }
        });

        Optional<String> result = service.suggestRejectionMessage(
            "admin@iiuc.ac.bd", "Reason: Overdue book.");

        assertEquals(Optional.of("Fallback message."), result);
        assertEquals(2, calledModels.size());
    }

    @Test
    void bothModelsFailingKeepsTemplateFallback() {
        AiService service = service((model, body, fast) -> {
            throw new HttpServerErrorException(HttpStatus.SERVICE_UNAVAILABLE);
        });

        Optional<String> result = service.suggestRejectionMessage(
            "admin@iiuc.ac.bd", "Reason: Book unavailable.");

        // Empty = caller keeps its editable template; rejection never blocks.
        assertTrue(result.isEmpty());
        assertEquals(List.of("gemini-3.5-flash", "gemini-3.5-flash-lite"), calledModels);
    }

    @Test
    void nonTransientErrorDoesNotTryFallback() {
        AiService service = service((model, body, fast) -> {
            throw new HttpClientErrorException(HttpStatus.BAD_REQUEST);
        });

        Optional<String> result = service.suggestRejectionMessage(
            "admin@iiuc.ac.bd", "Reason: Book unavailable.");

        assertTrue(result.isEmpty());
        assertEquals(List.of("gemini-3.5-flash"), calledModels);
    }
}
