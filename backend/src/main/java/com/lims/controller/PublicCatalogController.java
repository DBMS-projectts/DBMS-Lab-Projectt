package com.lims.controller;

import com.lims.dto.BookDetailResponse;
import com.lims.dto.BookResponse;
import com.lims.service.BookService;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * The public catalogue: anyone may browse and search the collection and
 * see category names without an account. BookResponse carries no member
 * or circulation data - only bibliographic fields - so the staff search
 * service can be reused as-is. Reserving or borrowing still needs a
 * login (Phase 3 design rule: guests may look, never reserve).
 */
@RestController
@RequestMapping("/api/public")
public class PublicCatalogController {
    private final BookService bookService;
    private final JdbcTemplate jdbc;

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
        return bookService.findAll(search, author, isbn, categoryId, publisherId, availableOnly);
    }

    @GetMapping("/books/search")
    public Page<BookResponse> searchBooks(@RequestParam(required = false) String search,
                                          @RequestParam(required = false) String author,
                                          @RequestParam(required = false) String isbn,
                                          @RequestParam(required = false) Long categoryId,
                                          @RequestParam(required = false) Long publisherId,
                                          @RequestParam(required = false, defaultValue = "false") boolean availableOnly,
                                          Pageable pageable) {
        return bookService.search(search, author, isbn, categoryId, publisherId, availableOnly, pageable);
    }

    @GetMapping("/books/{id}")
    public BookDetailResponse getBook(@PathVariable Long id) {
        return bookService.findDetail(id);
    }

    @GetMapping("/publishers")
    public List<Map<String, Object>> getPublishers() {
        return jdbc.queryForList(
            "SELECT publisher_id, publisher_name FROM publishers ORDER BY publisher_name");
    }

    @GetMapping("/categories")
    public List<Map<String, Object>> getCategories() {
        return jdbc.queryForList(
            "SELECT category_id, category_name FROM categories ORDER BY category_name");
    }
}
