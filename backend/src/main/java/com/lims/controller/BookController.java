package com.lims.controller;

import com.lims.dto.BookRequest;
import com.lims.dto.BookResponse;
import com.lims.service.BookService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/books")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class BookController {
    private final BookService bookService;

    public BookController(BookService bookService) {
        this.bookService = bookService;
    }

    @GetMapping
    public List<BookResponse> getBooks(@RequestParam(required = false) String search,
                                       @RequestParam(required = false) String author,
                                       @RequestParam(required = false) String isbn,
                                       @RequestParam(required = false) Long categoryId,
                                       @RequestParam(required = false) Long publisherId,
                                       @RequestParam(required = false, defaultValue = "false") boolean availableOnly,
                                       Authentication authentication) {
        List<BookResponse> books =
            bookService.findAll(search, author, isbn, categoryId, publisherId, availableOnly);
        return isStaff(authentication) ? books
            : books.stream().map(BookResponse::publicView).toList();
    }

    @GetMapping("/search")
    public Page<BookResponse> searchBooks(@RequestParam(required = false) String search,
                                          @RequestParam(required = false) String author,
                                          @RequestParam(required = false) String isbn,
                                          @RequestParam(required = false) Long categoryId,
                                          @RequestParam(required = false) Long publisherId,
                                          @RequestParam(required = false, defaultValue = "false") boolean availableOnly,
                                          @RequestParam(required = false) String collection,
                                          @RequestParam(required = false) String categoryName,
                                          @RequestParam(required = false) String sort,
                                          Pageable pageable, Authentication authentication) {
        Page<BookResponse> page = bookService.search(search, author, isbn, categoryId,
            publisherId, availableOnly, collection, categoryName, sort, pageable);
        return isStaff(authentication) ? page : page.map(BookResponse::publicView);
    }

    @GetMapping("/{id}")
    public BookResponse getBook(@PathVariable Long id, Authentication authentication) {
        BookResponse book = bookService.findById(id);
        return isStaff(authentication) ? book : book.publicView();
    }

    /* E-resource URLs are staff-editing data on catalogue responses.
       Everyone else (guests if these GETs are ever opened up, and signed-in
       members) receives the public view; members fetch the actual links
       through the authenticated /{id}/resource-links endpoint. This keeps
       the sign-in gate intact even if a catalogue route is made public. */
    private static boolean isStaff(Authentication authentication) {
        return authentication != null && authentication.isAuthenticated()
            && authentication.getAuthorities().stream().anyMatch(authority ->
                "ROLE_ADMIN".equals(authority.getAuthority())
                    || "ROLE_LIBRARIAN".equals(authority.getAuthority()));
    }

    /** E-resource read/download URLs. Authenticated only (see
        SecurityConfig): guests never receive these links, so there is
        no direct-URL bypass around the sign-in prompt. */
    @GetMapping("/{id}/resource-links")
    public Map<String, String> getResourceLinks(@PathVariable Long id) {
        BookResponse book = bookService.findById(id);
        Map<String, String> links = new java.util.HashMap<>();
        if (book.contentUrl() != null && !book.contentUrl().isBlank()) {
            links.put("contentUrl", book.contentUrl());
        }
        if (BookResponse.isDirectDownloadUrl(book.contentUrl(), book.downloadUrl())) {
            links.put("downloadUrl", book.downloadUrl());
        }
        return links;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public BookResponse createBook(@Valid @RequestBody BookRequest request) {
        return bookService.create(request);
    }

    @PutMapping("/{id}")
    public BookResponse updateBook(@PathVariable Long id, @Valid @RequestBody BookRequest request) {
        return bookService.update(id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteBook(@PathVariable Long id) {
        bookService.delete(id);
    }
}
