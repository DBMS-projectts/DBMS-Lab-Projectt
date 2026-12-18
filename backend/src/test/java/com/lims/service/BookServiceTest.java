package com.lims.service;

import com.lims.dto.BookRequest;
import com.lims.dto.BookResponse;
import com.lims.entity.Book;
import com.lims.entity.Category;
import com.lims.entity.Publisher;
import com.lims.repository.AuthorRepository;
import com.lims.repository.BookRepository;
import com.lims.repository.BookCopyRepository;
import com.lims.repository.CategoryRepository;
import com.lims.repository.PublisherRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookServiceTest {
    @Mock private BookRepository books;
    @Mock private CategoryRepository categories;
    @Mock private PublisherRepository publishers;
    @Mock private AuthorRepository authors;
    @Mock private BookCopyRepository copies;
    @Mock private JdbcTemplate jdbc;
    @Mock private PublicCatalogCache publicCache;

    @InjectMocks private BookService service;

    private Category category;
    private Publisher publisher;

    @BeforeEach
    void setUp() {
        category = new Category();
        category.setId(1L);
        category.setName("Computer Science");

        publisher = new Publisher();
        publisher.setId(1L);
        publisher.setName("Sample Academic Press");
    }

    @Test
    void createBookMapsRelatedEntities() {
        BookRequest request = new BookRequest(
            "9781234567890", "Learning Java", "First Edition", 2025, 1L, 1L);

        when(books.existsByIsbn("9781234567890")).thenReturn(false);
        when(categories.findById(1L)).thenReturn(Optional.of(category));
        when(publishers.findById(1L)).thenReturn(Optional.of(publisher));
        when(books.save(any(Book.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(copies.countGroupedByBookIds(anyCollection())).thenReturn(java.util.List.of());

        BookResponse response = service.create(request);

        assertEquals("Learning Java", response.title());
        assertEquals("Computer Science", response.categoryName());
        assertEquals("Sample Academic Press", response.publisherName());
        verify(books).save(any(Book.class));
    }

    @Test
    void plainSearchAlsoMatchesAuthors() {
        // The hero search box promises title, author or ISBN; the plain
        // (non-advanced) path must go through the author-aware query.
        when(books.searchBooks("tolkien", null, null, null, null))
            .thenReturn(java.util.List.of());

        assertTrue(service.findAll("tolkien").isEmpty());
        verify(books).searchBooks("tolkien", null, null, null, null);
        verify(books, never())
            .findByTitleContainingIgnoreCaseOrIsbnContainingIgnoreCase(any(), any());
    }

    @Test
    void createBookRejectsDuplicateIsbn() {
        BookRequest request = new BookRequest(
            "9781234567890", "Learning Java", null, 2025, 1L, null);
        when(books.existsByIsbn("9781234567890")).thenReturn(true);

        ResponseStatusException exception = assertThrows(
            ResponseStatusException.class, () -> service.create(request));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        verify(books, never()).save(any(Book.class));
    }

    @Test
    void createBookRejectsUnknownCategory() {
        BookRequest request = new BookRequest(
            "9781234567890", "Learning Java", null, 2025, 99L, null);
        when(books.existsByIsbn("9781234567890")).thenReturn(false);
        when(categories.findById(99L)).thenReturn(Optional.empty());

        ResponseStatusException exception = assertThrows(
            ResponseStatusException.class, () -> service.create(request));

        assertEquals(HttpStatus.NOT_FOUND, exception.getStatusCode());
        verify(books, never()).save(any(Book.class));
    }

    @Test
    void pagedSearchEscapesLikeAndGuardsHugePage() {
        // Count + page queries; LIKE wildcards in user input are escaped
        // (ESCAPE '!'), DAMAGED copies do not count as available, the page
        // size is clamped and a huge page number cannot overflow OFFSET.
        String[] pageSql = new String[1];
        Object[][] pageArgs = new Object[1][];
        doAnswer(invocation -> 0L).when(jdbc)
            .queryForObject(anyString(), eq(Long.class), any(Object[].class));
        doAnswer(invocation -> {
                pageSql[0] = invocation.getArgument(0);
                Object third = invocation.getArgument(2);
                pageArgs[0] = third instanceof Object[] array ? array
                    : java.util.Arrays.copyOfRange(invocation.getArguments(), 2,
                        invocation.getArguments().length);
                return java.util.List.of();
            }).when(jdbc).query(anyString(),
                any(org.springframework.jdbc.core.RowMapper.class), any(Object[].class));

        var page = service.search("100%_", "a_b", null, null, null, false,
            "physical", "Computer Science", "title-asc",
            PageRequest.of(Integer.MAX_VALUE, 500));

        assertEquals(0, page.getTotalElements());
        assertTrue(pageSql[0].contains("ESCAPE '!'"));
        assertTrue(pageSql[0].contains("condition_status <> 'DAMAGED'"));
        assertTrue(pageSql[0].contains("NOT LIKE 'e-%'"));
        assertTrue(pageSql[0].contains("ORDER BY b.title ASC"));
        assertEquals("%100!%!_%", pageArgs[0][0]);
        assertEquals("%a!_b%", pageArgs[0][3]);
        assertEquals("Computer Science", pageArgs[0][4]);
        assertEquals(100, pageArgs[0][5]);
        assertEquals((long) Integer.MAX_VALUE * 100L, pageArgs[0][6]);
    }

    @Test
    void plainSearchEscapesLikeWildcards() {
        when(books.searchBooks("100!%!_", null, null, null, null))
            .thenReturn(java.util.List.of());
        assertTrue(service.findAll("100%_").isEmpty());
        verify(books).searchBooks("100!%!_", null, null, null, null);
    }

    @Test
    void damagedCopiesDoNotCountAsAvailable() {
        Book book = new Book();
        book.setId(1L);
        book.setTitle("Algorithms");
        book.setCategory(category);
        book.setAuthors(java.util.Set.of());
        when(books.searchBooks("algo", null, null, null, null))
            .thenReturn(java.util.List.of(book));
        when(copies.countGroupedByBookIds(anyCollection())).thenReturn(java.util.List.of(
            new Object[]{1L, "AVAILABLE", "DAMAGED", 2L},
            new Object[]{1L, "AVAILABLE", "GOOD", 1L}));

        BookResponse response = service.findAll("algo").get(0);
        assertEquals(3, response.totalCopies());
        assertEquals(1, response.availableCopies());
    }

    private Book sampleBook() {
        Book book = new Book();
        book.setId(1L);
        book.setIsbn("9780000000001");
        book.setTitle("Introduction to Computer Science");
        book.setCategory(category);
        book.setAuthors(java.util.Set.of());
        return book;
    }

    @Test
    void deleteBookWithCopiesAndNoHistoryDeletesCopiesAuthorsAndBook() {
        // Regression 2026-12-18: the Sample Author duplicate has two
        // copies (ACC-0001/ACC-0002) and no history. Deleting only the
        // books row hit the book_copies FK and the card stayed.
        when(books.findById(1L)).thenReturn(Optional.of(sampleBook()));
        when(jdbc.queryForMap(anyString(), eq(1L), eq(1L), eq(1L)))
            .thenReturn(java.util.Map.of(
                "borrowings", 0L, "reservations", 0L, "borrow_requests", 0L));

        service.delete(1L);

        var order = inOrder(jdbc);
        order.verify(jdbc).update("DELETE FROM book_authors WHERE book_id = ?", 1L);
        order.verify(jdbc).update("DELETE FROM book_copies WHERE book_id = ?", 1L);
        order.verify(jdbc).update("DELETE FROM books WHERE book_id = ?", 1L);
        verify(publicCache).invalidate();
    }

    @Test
    void deleteBookWithHistoryIsRefusedNamingTheBlockers() {
        when(books.findById(1L)).thenReturn(Optional.of(sampleBook()));
        when(jdbc.queryForMap(anyString(), eq(1L), eq(1L), eq(1L)))
            .thenReturn(java.util.Map.of(
                "borrowings", 2L, "reservations", 1L, "borrow_requests", 0L));

        ResponseStatusException exception = assertThrows(
            ResponseStatusException.class, () -> service.delete(1L));

        assertEquals(HttpStatus.CONFLICT, exception.getStatusCode());
        assertTrue(exception.getReason().contains("2 borrowing record(s)"));
        assertTrue(exception.getReason().contains("1 reservation(s)"));
        assertTrue(exception.getReason().contains("9780000000001"));
        verify(jdbc, never()).update(anyString(), eq(1L));
        verify(publicCache, never()).invalidate();
    }

    @Test
    void deleteUnknownBookIs404() {
        when(books.findById(99L)).thenReturn(Optional.empty());
        ResponseStatusException exception = assertThrows(
            ResponseStatusException.class, () -> service.delete(99L));
        assertEquals(HttpStatus.NOT_FOUND, exception.getStatusCode());
    }
}
