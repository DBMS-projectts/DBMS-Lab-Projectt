package com.lims.exception;

import jakarta.validation.ConstraintViolationException;
import org.junit.jupiter.api.Test;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.mock.http.MockHttpInputMessage;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Malformed client input is a readable 400, never an empty 401/500. */
class QaExceptionHandlerTest {
    private final ApiExceptionHandler handler = new ApiExceptionHandler();

    @Test
    void nonNumericParameterIs400() {
        ProblemDetail problem = handler.handleMalformedInput(
            new MethodArgumentTypeMismatchException("abc", Long.class, "categoryId",
                null, new NumberFormatException("abc")));
        assertEquals(400, problem.getStatus());
        assertTrue(problem.getDetail().contains("categoryId"));
    }

    @Test
    void missingParameterIs400() {
        ProblemDetail problem = handler.handleMalformedInput(
            new MissingServletRequestParameterException("memberId", "Long"));
        assertEquals(400, problem.getStatus());
        assertTrue(problem.getDetail().contains("memberId"));
    }

    @Test
    void unreadableBodyIs400() {
        ProblemDetail problem = handler.handleMalformedInput(
            new HttpMessageNotReadableException("bad json", new MockHttpInputMessage(new byte[0])));
        assertEquals(400, problem.getStatus());
    }

    @Test
    void constraintViolationIs400() {
        ProblemDetail problem = handler.handleMalformedInput(
            new ConstraintViolationException(Set.of()));
        assertEquals(400, problem.getStatus());
    }
}
