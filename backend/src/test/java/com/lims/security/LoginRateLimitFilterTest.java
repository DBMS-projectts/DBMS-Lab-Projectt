package com.lims.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.http.HttpServletResponse;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class LoginRateLimitFilterTest {
    private final LoginAttemptService attempts = new LoginAttemptService();
    private final LoginRateLimitFilter filter = new LoginRateLimitFilter(attempts);

    private static MockHttpServletRequest basicRequest(String email) {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/auth/me");
        String token = Base64.getEncoder()
            .encodeToString((email + ":secret").getBytes(StandardCharsets.UTF_8));
        request.addHeader("Authorization", "Basic " + token);
        return request;
    }

    @Test
    void blockedAccountGets429WithoutReachingTheChain() throws Exception {
        for (int i = 0; i < 5; i++) {
            attempts.recordFailure("a@iiuc.ac.bd");
        }
        FilterChain chain = mock(FilterChain.class);
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(basicRequest("a@iiuc.ac.bd"), response, chain);

        assertEquals(429, response.getStatus());
        verify(chain, never()).doFilter(any(), any());
    }

    @Test
    void unauthorizedResponseRecordsAFailure() throws Exception {
        FilterChain chain = mock(FilterChain.class);
        doAnswer(invocation -> {
            ((HttpServletResponse) invocation.getArgument(1)).setStatus(401);
            return null;
        }).when(chain).doFilter(any(), any());

        filter.doFilter(basicRequest("b@iiuc.ac.bd"), new MockHttpServletResponse(), chain);
        for (int i = 0; i < 4; i++) {
            attempts.recordFailure("b@iiuc.ac.bd");
        }

        assertTrue(attempts.isBlocked("b@iiuc.ac.bd"));
    }

    @Test
    void successfulResponseClearsFailures() throws Exception {
        for (int i = 0; i < 4; i++) {
            attempts.recordFailure("c@iiuc.ac.bd");
        }
        FilterChain chain = mock(FilterChain.class);
        doAnswer(invocation -> {
            ((HttpServletResponse) invocation.getArgument(1)).setStatus(200);
            return null;
        }).when(chain).doFilter(any(), any());

        filter.doFilter(basicRequest("c@iiuc.ac.bd"), new MockHttpServletResponse(), chain);
        for (int i = 0; i < 4; i++) {
            attempts.recordFailure("c@iiuc.ac.bd");
        }

        assertFalse(attempts.isBlocked("c@iiuc.ac.bd"));
    }

    @Test
    void requestsWithoutBasicAuthPassThrough() throws Exception {
        FilterChain chain = mock(FilterChain.class);
        MockHttpServletResponse response = new MockHttpServletResponse();

        filter.doFilter(new MockHttpServletRequest("GET", "/api/books"), response, chain);

        verify(chain).doFilter(any(), any());
    }
}
