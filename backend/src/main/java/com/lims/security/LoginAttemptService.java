package com.lims.security;

import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-memory failed-login tracker: after MAX_FAILURES failed attempts for
 * one account inside the window, further attempts are refused until the
 * oldest failure ages out. A successful login clears the record. This is
 * brute-force throttling for a single-instance deployment; it is not a
 * substitute for account lockout policies in a multi-instance setup.
 */
@Service
public class LoginAttemptService {
    static final int MAX_FAILURES = 5;
    static final Duration WINDOW = Duration.ofMinutes(10);

    private final Map<String, Deque<Instant>> failures = new ConcurrentHashMap<>();

    public synchronized boolean isBlocked(String email) {
        Deque<Instant> deque = failures.get(normalize(email));
        if (deque == null) {
            return false;
        }
        prune(deque, Instant.now());
        return deque.size() >= MAX_FAILURES;
    }

    public synchronized void recordFailure(String email) {
        Deque<Instant> deque = failures.computeIfAbsent(normalize(email), key -> new ArrayDeque<>());
        Instant now = Instant.now();
        prune(deque, now);
        deque.addLast(now);
    }

    public synchronized void recordSuccess(String email) {
        failures.remove(normalize(email));
    }

    private static void prune(Deque<Instant> deque, Instant now) {
        Instant cutoff = now.minus(WINDOW);
        while (!deque.isEmpty() && deque.peekFirst().isBefore(cutoff)) {
            deque.pollFirst();
        }
    }

    private static String normalize(String email) {
        return email == null ? "" : email.trim().toLowerCase();
    }
}
