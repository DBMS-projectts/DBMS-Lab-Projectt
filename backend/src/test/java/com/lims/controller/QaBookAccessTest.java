package com.lims.controller;

import com.lims.dto.BookDetailResponse;
import com.lims.dto.BookResponse;
import com.lims.dto.CopyConditionRequest;
import com.lims.dto.CopyRequest;
import com.lims.dto.CopyStatusRequest;
import com.lims.entity.Book;
import com.lims.entity.BookCopy;
import com.lims.repository.BookCopyRepository;
import com.lims.repository.BookRepository;
import com.lims.service.BookService;
import com.lims.service.PublicCatalogCache;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * QA regressions: e-resource URLs must never reach guests/members through
 * any catalogue response (only staff editing views and the authenticated
 * resource-links endpoint carry them), and a DAMAGED-condition copy must
 * never sit at AVAILABLE status.
 */
@ExtendWith(MockitoExtension.class)
class QaBookAccessTest {
    @Mock private BookService bookService;
    @Mock private BookCopyRepository copies;
    @Mock private BookRepository books;
    @Mock private JdbcTemplate jdbc;

    private static BookResponse ebook() {
        return new BookResponse(7L, "ISBN-7", "E-Book", null, 2024, 2L, "e-Books",
            null, null, List.of(), null, 0, 0,
            "https://example.test/read", "https://example.test/file.pdf");
    }

    private static Authentication auth(String role) {
        if (role == null) {
            return new AnonymousAuthenticationToken("key", "anonymousUser",
                List.of(new SimpleGrantedAuthority("ROLE_ANONYMOUS")));
        }
        return new UsernamePasswordAuthenticationToken("user@test", null,
            List.of(new SimpleGrantedAuthority("ROLE_" + role)));
    }

    @Test
    void guestAndMemberCatalogueResponsesStripResourceUrls() {
        BookController controller = new BookController(bookService);
        when(bookService.findAll(any(), any(), any(), any(), any(), anyBoolean()))
            .thenReturn(List.of(ebook()));
        when(bookService.search(any(), any(), any(), any(), any(), anyBoolean(),
                any(), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of(ebook())));
        when(bookService.findById(7L)).thenReturn(ebook());

        for (Authentication who : List.of(auth(null), auth("STUDENT"))) {
            BookResponse listed = controller.getBooks(null, null, null, null, null, false, who).get(0);
            assertNull(listed.contentUrl());
            assertNull(listed.downloadUrl());
            assertTrue(listed.contentAvailable(), "availability flag survives stripping");
            assertTrue(listed.downloadAvailable());

            BookResponse searched = controller.searchBooks(null, null, null, null, null,
                false, null, null, null, PageRequest.of(0, 10), who).getContent().get(0);
            assertNull(searched.contentUrl());
            assertNull(searched.downloadUrl());

            BookResponse detail = controller.getBook(7L, who);
            assertNull(detail.contentUrl());
            assertNull(detail.downloadUrl());
        }
    }

    @Test
    void staffCatalogueResponsesKeepResourceUrlsForEditing() {
        BookController controller = new BookController(bookService);
        when(bookService.findById(7L)).thenReturn(ebook());
        BookResponse detail = controller.getBook(7L, auth("LIBRARIAN"));
        assertEquals("https://example.test/read", detail.contentUrl());
        assertEquals("https://example.test/file.pdf", detail.downloadUrl());
    }

    @Test
    void publicCatalogueStripsResourceUrls() {
        PublicCatalogController controller = new PublicCatalogController(bookService, jdbc, new PublicCatalogCache());
        when(bookService.findAll(any(), any(), any(), any(), any(), anyBoolean()))
            .thenReturn(List.of(ebook()));
        when(bookService.search(any(), any(), any(), any(), any(), anyBoolean(),
                any(), any(), any(), any()))
            .thenReturn(new PageImpl<>(List.of(ebook())));
        when(bookService.findDetail(7L))
            .thenReturn(new BookDetailResponse(ebook(), List.of()));

        assertNull(controller.getBooks(null, null, null, null, null, false).get(0).contentUrl());
        assertNull(controller.searchBooks(null, null, null, null, null, false,
            null, null, null, PageRequest.of(0, 10)).getBody().getContent().get(0).downloadUrl());
        // Second identical search answers from the 20 s in-memory cache:
        // the service (and its DB round trips) runs only once.
        controller.searchBooks(null, null, null, null, null, false,
            null, null, null, PageRequest.of(0, 10));
        verify(bookService, times(1)).search(any(), any(), any(), any(), any(),
            anyBoolean(), any(), any(), any(), any());
        assertNull(controller.getBook(7L).getBody().book().contentUrl());
        assertNull(controller.getBook(7L).getBody().book().downloadUrl());
        // Detail is cached 20 s like search (live uncached detail was
        // ~2.2 s per open): repeat opens must not re-hit the service,
        // and the cached copy is the URL-stripped public view.
        verify(bookService, times(1)).findDetail(7L);
        assertTrue(controller.getBook(7L).getHeaders().getCacheControl()
            .contains("max-age=20"));
    }

    @Test
    void journalPortalIsAccessLinkNotDownload() {
        String portal = "https://www.cambridge.org/core/journals";
        BookResponse journal = new BookResponse(647L, "IIUC-J009",
            "Cambridge University Press — Journals", "IIUC Subscription", 2026,
            34L, "e-Journals", null, "Cambridge University Press", List.of(),
            null, 1, 1, portal, portal);
        assertTrue(journal.contentAvailable());
        assertFalse(journal.downloadAvailable(),
            "portal landing page downloads nothing");
        assertFalse(BookResponse.isDirectDownloadUrl(portal,
            "https://www.cambridge.org/core/journals/some-journal"));
        assertTrue(BookResponse.isDirectDownloadUrl("https://example.test/read",
            "https://example.test/files/frankenstein.epub"));
        assertTrue(BookResponse.isDirectDownloadUrl("https://example.test/read",
            "https://example.test/doi/pdf/10.1000/xyz"));
        assertTrue(BookResponse.isDirectDownloadUrl(
            "https://www.gutenberg.org/ebooks/84",
            "https://www.gutenberg.org/ebooks/84.epub3.images"),
            "Project Gutenberg EPUB download stays");
    }

    private BookCopy copy(String status, String condition) {
        Book book = new Book();
        book.setId(3L);
        book.setTitle("Algorithms");
        BookCopy copy = new BookCopy();
        copy.setId(11L);
        copy.setBook(book);
        copy.setAccessionNumber("ACC-11");
        copy.setCopyStatus(status);
        copy.setConditionStatus(condition);
        return copy;
    }

    @Test
    void copyCreatedDamagedStartsDamagedNotAvailable() {
        BookCopyController controller = new BookCopyController(copies, books, jdbc, new PublicCatalogCache());
        Book book = new Book();
        book.setId(3L);
        book.setTitle("Algorithms");
        when(books.findById(3L)).thenReturn(Optional.of(book));
        when(copies.existsByAccessionNumber("ACC-9")).thenReturn(false);
        when(copies.save(any(BookCopy.class))).thenAnswer(inv -> inv.getArgument(0));

        var created = controller.createCopy(new CopyRequest(3L, "ACC-9", "DAMAGED"));
        assertEquals("DAMAGED", created.copyStatus());
        assertEquals("DAMAGED", created.conditionStatus());
    }

    @Test
    void damagedConditionSyncsStatusAndBlocksAvailable() {
        BookCopyController controller = new BookCopyController(copies, books, jdbc, new PublicCatalogCache());
        BookCopy copy = copy("AVAILABLE", "GOOD");
        when(copies.findById(11L)).thenReturn(Optional.of(copy));
        when(copies.save(any(BookCopy.class))).thenAnswer(inv -> inv.getArgument(0));
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any()))
            .thenReturn(0);

        // Marking condition DAMAGED pulls the copy out of AVAILABLE.
        var damaged = controller.updateCondition(11L, new CopyConditionRequest("DAMAGED"));
        assertEquals("DAMAGED", damaged.copyStatus());

        // It cannot be flipped back to AVAILABLE while still damaged.
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller.updateStatus(11L, new CopyStatusRequest("AVAILABLE")));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());

        // Repairing the condition makes it lendable again.
        var repaired = controller.updateCondition(11L, new CopyConditionRequest("GOOD"));
        assertEquals("AVAILABLE", repaired.copyStatus());
        assertEquals("GOOD", repaired.conditionStatus());
    }
}
