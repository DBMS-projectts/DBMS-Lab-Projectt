package com.lims.controller;

import com.lims.dto.BookDetailResponse;
import com.lims.dto.BookResponse;
import com.lims.service.BookService;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * The public catalogue: anyone may browse and search the collection and
 * see category names without an account. BookResponse carries no member
 * or circulation data - only bibliographic fields. E-resource read /
 * download URLs are stripped via {@link BookResponse#publicView()}:
 * guests may browse metadata, but opening or downloading an e-resource
 * requires sign-in. Reserving or borrowing also needs a login.
 */
@RestController
@RequestMapping("/api/public")
public class PublicCatalogController {
    private final BookService bookService;
    private final JdbcTemplate jdbc;

    /* Short in-memory cache for public catalogue reads. Measured live
       2026-12-18: search 2.2 s, stats 0.5-1.0 s, categories 0.4-1.0 s
       even awake - each request pays Render -> Aiven round trips.
       20 s TTL keeps availability honest while making refresh/repeat
       views answer from memory; categories/publishers change rarely. */
    private record Cached(Object value, long expiresAt) {}
    private final Map<String, Cached> cache = new ConcurrentHashMap<>();

    @SuppressWarnings("unchecked")
    private <T> T cached(String key, long ttlSeconds, Supplier<T> loader) {
        long now = System.currentTimeMillis();
        Cached hit = cache.get(key);
        if (hit != null && hit.expiresAt() > now) return (T) hit.value();
        T value = loader.get();
        if (cache.size() > 512) cache.clear();
        cache.put(key, new Cached(value, now + ttlSeconds * 1000));
        return value;
    }

    private static <T> ResponseEntity<T> publicCache(T body, long maxAgeSeconds) {
        return ResponseEntity.ok()
            .cacheControl(CacheControl.maxAge(Duration.ofSeconds(maxAgeSeconds))
                .cachePublic().staleWhileRevalidate(Duration.ofSeconds(120)))
            .body(body);
    }

    public PublicCatalogController(BookService bookService, JdbcTemplate jdbc) {
        this.bookService = bookService;
        this.jdbc = jdbc;
    }

    @GetMapping("/books")
    public List<BookResponse> getBooks(@RequestParam(required = false) String search,
                                       @RequestParam(required = false) String author,
                                       @RequestParam(required = false) String isbn,
                                       @RequestParam(required = false) Long categoryId,
                                       @RequestParam(required = false) Long publisherId,
                                       @RequestParam(required = false, defaultValue = "false") boolean availableOnly) {
        return bookService.findAll(search, author, isbn, categoryId, publisherId, availableOnly)
            .stream().map(BookResponse::publicView).toList();
    }

    @GetMapping("/books/search")
    public ResponseEntity<Page<BookResponse>> searchBooks(@RequestParam(required = false) String search,
                                          @RequestParam(required = false) String author,
                                          @RequestParam(required = false) String isbn,
                                          @RequestParam(required = false) Long categoryId,
                                          @RequestParam(required = false) Long publisherId,
                                          @RequestParam(required = false, defaultValue = "false") boolean availableOnly,
                                          @RequestParam(required = false) String collection,
                                          @RequestParam(required = false) String categoryName,
                                          @RequestParam(required = false) String sort,
                                          Pageable pageable) {
        String key = "search|" + search + "|" + author + "|" + isbn + "|" + categoryId
            + "|" + publisherId + "|" + availableOnly + "|" + collection + "|"
            + categoryName + "|" + sort + "|" + pageable.getPageNumber()
            + "|" + pageable.getPageSize();
        Page<BookResponse> page = cached(key, 20, () -> bookService.search(
            search, author, isbn, categoryId, publisherId, availableOnly,
            collection, categoryName, sort, pageable).map(BookResponse::publicView));
        return publicCache(page, 20);
    }

    @GetMapping("/books/{id}")
    public BookDetailResponse getBook(@PathVariable Long id) {
        BookDetailResponse detail = bookService.findDetail(id);
        return new BookDetailResponse(detail.book().publicView(), detail.copies());
    }

    /** Hero totals for one collection, so the catalogue first paint
        does not need the full list just to count it. */
    @GetMapping("/catalogue-stats")
    public ResponseEntity<Map<String, Object>> getCatalogueStats(
            @RequestParam(required = false, defaultValue = "physical") String collection) {
        String condition = "eresources".equalsIgnoreCase(collection)
            ? "LOWER(c.category_name) LIKE 'e-%'"
            : "LOWER(c.category_name) NOT LIKE 'e-%'";
        return publicCache(cached("stats|" + collection, 20, () -> jdbc.queryForMap(
            "SELECT COUNT(DISTINCT b.book_id) AS total_books,"
            + " COALESCE(SUM(bc.copy_status = 'AVAILABLE'"
            + " AND bc.condition_status <> 'DAMAGED'), 0) AS available_copies"
            + " FROM books b JOIN categories c ON c.category_id = b.category_id"
            + " LEFT JOIN book_copies bc ON bc.book_id = b.book_id"
            + " WHERE " + condition)), 20);
    }

    @GetMapping("/publishers")
    public ResponseEntity<List<Map<String, Object>>> getPublishers() {
        return publicCache(cached("publishers", 120, () -> jdbc.queryForList(
            "SELECT publisher_id, publisher_name FROM publishers ORDER BY publisher_name")), 120);
    }

    @GetMapping("/categories")
    public ResponseEntity<List<Map<String, Object>>> getCategories() {
        return publicCache(cached("categories", 120, () -> jdbc.queryForList(
            "SELECT category_id, category_name FROM categories ORDER BY category_name")), 120);
    }
}
