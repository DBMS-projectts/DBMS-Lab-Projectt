package com.lims.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpServletResponseWrapper;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * Runs before the security chain and throttles HTTP Basic logins: when an
 * account is blocked by the LoginAttemptService the request is answered
 * 429 without ever checking the password; otherwise the response status
 * decides whether the attempt is recorded as a failure (401) or clears
 * the record (success). Only the username is read from the header - the
 * password is never decoded beyond the split, stored, or logged.
 */
@Component
@Order(-101)
public class LoginRateLimitFilter extends OncePerRequestFilter {
    private final LoginAttemptService attempts;

    public LoginRateLimitFilter(LoginAttemptService attempts) {
        this.attempts = attempts;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                    FilterChain chain) throws ServletException, IOException {
        String email = basicUsername(request.getHeader("Authorization"));
        if (email == null) {
            chain.doFilter(request, response);
            return;
        }
        if (attempts.isBlocked(email)) {
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.getWriter().write(
                "{\"detail\":\"Too many failed login attempts. Please try again later.\"}");
            return;
        }
        StatusCapture wrapper = new StatusCapture(response);
        chain.doFilter(request, wrapper);
        int status = wrapper.capturedStatus;
        if (status == HttpStatus.UNAUTHORIZED.value()) {
            attempts.recordFailure(email);
        } else if (status >= 200 && status < 300) {
            attempts.recordSuccess(email);
        }
    }

    /** Extracts the username from an "Authorization: Basic ..." header. */
    static String basicUsername(String authorization) {
        if (authorization == null || !authorization.regionMatches(true, 0, "Basic ", 0, 6)) {
            return null;
        }
        try {
            String decoded = new String(
                Base64.getDecoder().decode(authorization.substring(6).trim()), StandardCharsets.UTF_8);
            int colon = decoded.indexOf(':');
            String username = colon >= 0 ? decoded.substring(0, colon) : decoded;
            return username.isBlank() ? null : username.trim().toLowerCase();
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    /** Remembers the status the rest of the chain settles on. */
    private static final class StatusCapture extends HttpServletResponseWrapper {
        private int capturedStatus = HttpStatus.OK.value();

        StatusCapture(HttpServletResponse response) {
            super(response);
        }

        @Override
        public void setStatus(int status) {
            capturedStatus = status;
            super.setStatus(status);
        }

        @Override
        public void sendError(int status) throws IOException {
            capturedStatus = status;
            super.sendError(status);
        }

        @Override
        public void sendError(int status, String message) throws IOException {
            capturedStatus = status;
            super.sendError(status, message);
        }
    }
}
