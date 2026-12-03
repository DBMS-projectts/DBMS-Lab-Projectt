package com.lims.exception;

import org.junit.jupiter.api.Test;
import org.springframework.http.ProblemDetail;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailSendException;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * SMTP failures must reach the client as one safe 502 message: no SMTP
 * detail, no credentials and no verification code in the response body.
 */
class ApiExceptionHandlerMailTest {
    private final ApiExceptionHandler handler = new ApiExceptionHandler();

    @Test
    void mailSendFailureBecomesA502WithTheSafeDetail() {
        ProblemDetail problem = handler.handleMail(new MailSendException("Could not connect"));

        assertEquals(502, problem.getStatus());
        assertEquals("The verification email could not be sent. Please try again later.",
            problem.getDetail());
    }

    @Test
    void mailAuthenticationFailureBecomesTheSame502() {
        ProblemDetail problem = handler.handleMail(new MailAuthenticationException("Bad credentials"));

        assertEquals(502, problem.getStatus());
        assertEquals("The verification email could not be sent. Please try again later.",
            problem.getDetail());
    }
}
