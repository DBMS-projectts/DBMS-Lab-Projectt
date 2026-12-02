package com.lims.security;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Strict per-IP throttle for the public (unauthenticated) AI chat: at
 * most MAX_REQUESTS questions per window from one address. Guest
 * questions are deliberately not written to ai_chat_log (its user_id is
 * a non-null foreign key), so this in-memory record is the only trace -
 * and the only cost control - for guest usage.
 */
@Service
public class GuestRateLimiter {
    static final int MAX_REQUESTS = 5;
    static final Duration WINDOW = Duration.ofMinutes(10);

    private final Map<String, Deque<Instant>> requests = new ConcurrentHashMap<>();

    public synchronized void checkAndRecord(String ipAddress) {
        String key = ipAddress == null ? "unknown" : ipAddress;
        Deque<Instant> deque = requests.computeIfAbsent(key, ignored -> new ArrayDeque<>());
        Instant now = Instant.now();
        Instant cutoff = now.minus(WINDOW);
        while (!deque.isEmpty() && deque.peekFirst().isBefore(cutoff)) {
            deque.pollFirst();
        }
        if (deque.size() >= MAX_REQUESTS) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Too many guest questions from this address. Please log in or wait a few minutes.");
        }
        deque.addLast(now);
    }
}
