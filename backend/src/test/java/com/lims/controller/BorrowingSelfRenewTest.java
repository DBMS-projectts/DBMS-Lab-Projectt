package com.lims.controller;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class BorrowingSelfRenewTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private Authentication authentication;

    private void memberIs(long memberId, List<Long> ownLoans) {
        when(authentication.getName()).thenReturn("c251040@ugrad.iiuc.ac.bd");
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class)))
            .thenAnswer(inv -> ((String) inv.getArgument(0)).contains("FROM members")
                ? List.of(memberId) : ownLoans);
    }

    @Test
    void ownLoanRenewsViaStoredProcedure() {
        memberIs(7L, List.of(5L));
        when(jdbc.queryForMap(eq("CALL sp_renew_book(?)"), eq(5L)))
            .thenReturn(Map.of("borrowing_id", 5L, "renewal_count", 1));
        var result = new BorrowingController(jdbc, new com.lims.service.PublicCatalogCache()).renewMyBook(5L, authentication);
        assertEquals(1, result.get("renewal_count"));
    }

    @Test
    void anotherMembersLoanIs404AndNeverRenewed() {
        memberIs(7L, List.of());
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> new BorrowingController(jdbc, new com.lims.service.PublicCatalogCache()).renewMyBook(99L, authentication));
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
        verify(jdbc, never()).queryForMap(anyString(), any(Object[].class));
    }
}
