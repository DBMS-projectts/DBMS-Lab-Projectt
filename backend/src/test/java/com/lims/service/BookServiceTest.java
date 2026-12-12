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
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class BookServiceTest {
    @Mock private BookRepository books;
    @Mock private CategoryRepository categories;
    @Mock private PublisherRepository publishers;
    @Mock private AuthorRepository authors;
    @Mock private BookCopyRepository copies;
    @Mock private JdbcTemplate jdbc;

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
    void pagedSearchIsOneQueryWithCollectionAndChipFilters() {
        // Catalogue first paint: one SQL query (window-count total), with
        // the physical/e-Resources split and category chip as filters,
        // page size clamped.
        String[] sql = new String[1];
        Object[][] args = new Object[1][];
        doAnswer(invocation -> {
                sql[0] = invocation.getArgument(0);
                Object[] all = invocation.getArguments();
                args[0] = java.util.Arrays.copyOfRange(all, 2, all.length);
                return null;
            }).when(jdbc).query(anyString(), any(RowCallbackHandler.class), any(), any(), any());
        when(jdbc.queryForObject(anyString(), eq(Long.class), any()))
            .thenReturn(0L);

        var page = service.search(null, null, null, null, null, false,
            "physical", "Computer Science", "title-asc", PageRequest.of(0, 500));

        assertEquals(0, page.getTotalElements());
        assertTrue(sql[0].contains("COUNT(*) OVER ()"));
        assertTrue(sql[0].contains("NOT LIKE 'e-%'"));
        assertTrue(sql[0].contains("c.category_name = ?"));
        assertTrue(sql[0].contains("ORDER BY b.title ASC"));
        // category name, then clamped LIMIT 100 / OFFSET 0
        assertEquals("Computer Science", args[0][0]);
        assertEquals(100, args[0][1]);
        assertEquals(0, args[0][2]);
    }
}
