package com.lims.controller;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BorrowingIssueLookupTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private Authentication authentication;

    @Test
    void studentIdFragmentAndIsbnResolveToIssue() {
        when(authentication.getName()).thenReturn("admin@iiuc.ac.bd");
        when(jdbc.queryForObject(anyString(), eq(Long.class), anyString())).thenReturn(1L);
        when(jdbc.queryForList(contains("sr.student_id LIKE"), eq("251010"), eq("251010")))
            .thenReturn(List.of(Map.of("memberId", 7L, "name", "Nabir", "studentId", "C251010")));
        when(jdbc.queryForList(contains("accession_number"), eq("9780805309003"))).thenReturn(List.of());
        when(jdbc.queryForList(contains("FROM books"), eq("9780805309003")))
            .thenReturn(List.of(Map.of("bookId", 3L, "title", "Database")));
        when(jdbc.queryForList(contains("AVAILABLE"), eq("9780805309003")))
            .thenReturn(List.of(Map.of("copyId", 9L)));
        when(jdbc.queryForMap(eq("CALL sp_issue_book(?, ?, ?)"), eq(7L), eq(9L), eq(1L)))
            .thenReturn(Map.of("borrowing_id", 5L));
        var result = new BorrowingController(jdbc, new com.lims.service.PublicCatalogCache()).issueByLookup(
            new BorrowingController.IssueLookupRequest("251010", "9780805309003"), authentication);
        assertEquals(5L, result.get("borrowing_id"));
    }

    @Test
    void fullStudentIdWithPrefixResolvesExactly() {
        when(authentication.getName()).thenReturn("admin@iiuc.ac.bd");
        when(jdbc.queryForObject(anyString(), eq(Long.class), anyString())).thenReturn(1L);
        when(jdbc.queryForList(contains("UPPER(sr.student_id)"), eq("C251010"), eq("C251010")))
            .thenReturn(List.of(Map.of("memberId", 7L, "name", "Nabir", "studentId", "C251010")));
        when(jdbc.queryForList(contains("accession_number"), eq("IIUC-200006")))
            .thenReturn(List.of(Map.of("copyId", 9L, "status", "AVAILABLE")));
        when(jdbc.queryForMap(eq("CALL sp_issue_book(?, ?, ?)"), eq(7L), eq(9L), eq(1L)))
            .thenReturn(Map.of("borrowing_id", 6L));
        var result = new BorrowingController(jdbc, new com.lims.service.PublicCatalogCache()).issueByLookup(
            new BorrowingController.IssueLookupRequest("C251010", "IIUC-200006"), authentication);
        assertEquals(6L, result.get("borrowing_id"));
    }

    @Test
    void ambiguousFragmentRejected() {
        when(authentication.getName()).thenReturn("admin@iiuc.ac.bd");
        when(jdbc.queryForObject(anyString(), eq(Long.class), anyString())).thenReturn(1L);
        when(jdbc.queryForList(contains("sr.student_id LIKE"), eq("251010"), eq("251010"))).thenReturn(List.of(
            Map.of("memberId", 7L, "name", "A", "studentId", "C251010"),
            Map.of("memberId", 8L, "name", "B", "studentId", "B251010")));
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> new BorrowingController(jdbc, new com.lims.service.PublicCatalogCache()).issueByLookup(
                new BorrowingController.IssueLookupRequest("251010", "9780805309003"), authentication));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }
}
