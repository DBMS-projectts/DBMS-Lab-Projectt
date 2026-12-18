package com.lims.service;

import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * Short in-memory cache for public catalogue reads. Measured live
 * 2026-12-18: search 2.2 s, stats 0.5-1.0 s, categories 0.4-1.0 s
 * even awake - each request pays Render -> Aiven round trips.
 * 20 s TTL keeps availability honest while making refresh/repeat
 * views answer from memory; categories/publishers change rarely.
 *
 * Lives in its own component so catalogue writes (create/update/
 * delete) can invalidate it: a deleted book must never reappear
 * from a cached public search page or hero stats.
 */
@Component
public class PublicCatalogCache {
    private record Cached(Object value, long expiresAt) {}
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    @SuppressWarnings("unchecked")
    public <T> T cached(String key, long ttlSeconds, Supplier<T> loader) {
        long now = System.currentTimeMillis();
        Cached hit = cache.get(key);
        if (hit != null && hit.expiresAt() > now) return (T) hit.value();
        T value = loader.get();
        if (cache.size() > 512) cache.clear();
        cache.put(key, new Cached(value, now + ttlSeconds * 1000));
        return value;
    }

    /** Drop every cached public read after a catalogue write. */
    public void invalidate() {
        cache.clear();
    }
}
