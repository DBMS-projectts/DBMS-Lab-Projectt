package com.lims.controller;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;

import java.lang.reflect.Field;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Student borrow request -> borrow_requests row -> admin queue.
 * The POST must insert a PENDING row for the caller's member record and
 * the staff list must read that same table/status back.
 */
@ExtendWith(MockitoExtension.class)
class QaBorrowRequestTest {
    @Mock private JdbcTemplate jdbc;

    private static UsernamePasswordAuthenticationToken student() {
        return new UsernamePasswordAuthenticationToken("sam@ugrad.iiuc.ac.bd", null, List.of());
    }

    @Test
    @SuppressWarnings("unchecked")
    void studentCreateInsertsPendingRowForOwnMember() throws Exception {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class)))
            .thenReturn(List.of(9L));
        when(jdbc.queryForList(contains("membership_status"), any(Object[].class)))
            .thenReturn(List.of(Map.of("membership_status", "ACTIVE")));
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class)))
            .thenAnswer(invocation -> {
                String sql = invocation.getArgument(0);
                return sql.contains("copy_status = 'AVAILABLE'") ? 2 : 0;
            });
        when(jdbc.update(any(PreparedStatementCreator.class), any(KeyHolder.class)))
            .thenAnswer(invocation -> {
                KeyHolder keys = invocation.getArgument(1);
                Field keyList = keys.getClass().getDeclaredField("keyList");
                keyList.setAccessible(true);
                ((List<Map<String, Object>>) keyList.get(keys))
                    .add(Map.of("GENERATED_KEY", 5L));
                return 1;
            });

        Map<String, Object> result = controller.create(
            new BorrowRequestController.BorrowRequestBody(3L), student());

        assertEquals(5L, result.get("id"));
        assertEquals("PENDING", result.get("status"));
        verify(jdbc).update(any(PreparedStatementCreator.class), any(KeyHolder.class));
    }

    @Test
    void approveLinksAlreadyIssuedLoanAfterVerify() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        Map<String, Object> req = new java.util.HashMap<>(Map.of(
            "member_id", 9L, "book_id", 3L, "request_status", "PENDING",
            "isbn", "KOHA-0007", "title", "Applied Mathematics", "student_id", "C251010"));
        when(jdbc.queryForList(contains("FOR UPDATE"), any(Object[].class)))
            .thenReturn(List.of(req));
        when(jdbc.queryForList(contains("FROM borrowings bo"), any(Object[].class)))
            .thenReturn(List.of(Map.of("borrowing_id", 42L, "accession_number", "IIUC-200007")));
        when(jdbc.queryForObject(contains("SELECT user_id"), eq(Long.class), any(Object[].class)))
            .thenReturn(1L);
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        Map<String, Object> result = controller.approve(5L,
            new BorrowRequestController.ApproveBody("KOHA-0007", "c251010"), staff);
        assertEquals(42L, result.get("borrowingId"));
        verify(jdbc).update(contains("request_status = 'APPROVED'"), any(Object[].class));
    }

    @Test
    void approveBlockedOnStudentIdMismatch() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        Map<String, Object> req = new java.util.HashMap<>(Map.of(
            "member_id", 9L, "book_id", 3L, "request_status", "PENDING",
            "isbn", "KOHA-0007", "title", "Applied Mathematics", "student_id", "C251010"));
        when(jdbc.queryForList(contains("FOR UPDATE"), any(Object[].class)))
            .thenReturn(List.of(req));
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        assertThrows(org.springframework.web.server.ResponseStatusException.class, () ->
            controller.approve(5L, new BorrowRequestController.ApproveBody("KOHA-0007", "E251010"), staff));
        verify(jdbc, never()).update(contains("APPROVED"), any(Object[].class));
    }

    @Test
    void approveBlockedBeforeTopFormIssue() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        Map<String, Object> req = new java.util.HashMap<>(Map.of(
            "member_id", 9L, "book_id", 3L, "request_status", "PENDING",
            "isbn", "KOHA-0007", "title", "Applied Mathematics", "student_id", "C251010"));
        when(jdbc.queryForList(contains("FOR UPDATE"), any(Object[].class)))
            .thenReturn(List.of(req));
        when(jdbc.queryForList(contains("FROM borrowings bo"), any(Object[].class)))
            .thenReturn(List.of());
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        var ex = assertThrows(org.springframework.web.server.ResponseStatusException.class, () ->
            controller.approve(5L, new BorrowRequestController.ApproveBody("KOHA-0007", "C251010"), staff));
        assertTrue(ex.getReason().contains("Issue the book first"));
    }

    @Test
    void adminQueueReadsBorrowRequestsWithStatus() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        Map<String, Object> row = Map.of(
            "id", 5L, "memberName", "Sam Student", "bookTitle", "Algorithms",
            "status", "PENDING");
        String[] sql = new String[1];
        when(jdbc.queryForList(anyString())).thenAnswer(invocation -> {
            sql[0] = invocation.getArgument(0);
            return List.of(row);
        });

        List<Map<String, Object>> queue = controller.list();

        assertEquals(1, queue.size());
        assertEquals("PENDING", queue.get(0).get("status"));
        assertTrue(sql[0].contains("FROM borrow_requests"));
        assertTrue(sql[0].contains("request_status AS status"));
    }

    @Test
    void rejectSavesReasonMessageAndDate() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        when(jdbc.queryForObject(contains("SELECT user_id"), eq(Long.class), any(Object[].class)))
            .thenReturn(1L);
        String[] sql = new String[1];
        Object[][] args = new Object[1][];
        when(jdbc.update(anyString(), any(Object[].class))).thenAnswer(invocation -> {
            sql[0] = invocation.getArgument(0);
            // JdbcTemplate.update(String, Object...) spreads varargs, so the
            // bound values are arguments 1..n, not a single Object[] argument.
            args[0] = java.util.Arrays.copyOfRange(invocation.getArguments(), 1,
                invocation.getArguments().length);
            return 1;
        });
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        Map<String, Object> result = controller.reject(5L,
            new BorrowRequestController.RejectBody("OVERDUE_BOOK",
                "Dear Sam, please return the overdue book first."), staff);
        assertEquals("REJECTED", result.get("status"));
        assertEquals("OVERDUE_BOOK", result.get("rejectionReason"));
        assertTrue(sql[0].contains("rejection_reason = ?"));
        assertTrue(sql[0].contains("rejection_message = ?"));
        assertTrue(sql[0].contains("rejected_at = CURRENT_TIMESTAMP"));
        assertTrue(sql[0].contains("request_status = 'PENDING'"));
        assertEquals("OVERDUE_BOOK", args[0][1]);
    }

    @Test
    void rejectRejectsUnknownReason() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        var ex = assertThrows(org.springframework.web.server.ResponseStatusException.class, () ->
            controller.reject(5L,
                new BorrowRequestController.RejectBody("WHATEVER", "No."), staff));
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    private Map<String, Object> suggestionRow(String status) {
        return Map.ofEntries(
            Map.entry("memberName", "Sam Student"), Map.entry("memberType", "STUDENT"),
            Map.entry("maxBooks", 4), Map.entry("membershipStatus", "ACTIVE"),
            Map.entry("bookTitle", "Algorithms"), Map.entry("isbn", "KOHA-0001"),
            Map.entry("status", status), Map.entry("requestedAt", "2026-12-15 21:00:00"),
            Map.entry("availableCopies", 0), Map.entry("totalCopies", 2),
            Map.entry("activeLoans", 1), Map.entry("overdueLoans", 1),
            Map.entry("unpaidFine", 0));
    }

    @Test
    void suggestionFallsBackToTemplateWithoutAi() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        when(jdbc.queryForList(contains("AS memberName"), any(Object[].class)))
            .thenReturn(List.of(suggestionRow("PENDING")));
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        Map<String, Object> result = controller.rejectionMessageSuggestion(5L,
            new BorrowRequestController.SuggestionBody("OVERDUE_BOOK"), staff);
        assertEquals("TEMPLATE", result.get("source"));
        assertTrue(String.valueOf(result.get("message")).contains("Sam Student"));
        assertTrue(String.valueOf(result.get("message")).contains("overdue book"));
    }

    @Test
    void suggestionUsesAiMessageWhenAvailable() {
        com.lims.service.AiService ai = mock(com.lims.service.AiService.class);
        when(ai.suggestRejectionMessage(eq("admin@iiuc.ac.bd"), contains("Algorithms")))
            .thenReturn(java.util.Optional.of("Dear Sam Student, AI predicted message."));
        BorrowRequestController controller = new BorrowRequestController(jdbc, ai);
        when(jdbc.queryForList(contains("AS memberName"), any(Object[].class)))
            .thenReturn(List.of(suggestionRow("PENDING")));
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        Map<String, Object> result = controller.rejectionMessageSuggestion(5L,
            new BorrowRequestController.SuggestionBody("BOOK_UNAVAILABLE"), staff);
        assertEquals("AI", result.get("source"));
        assertEquals("Dear Sam Student, AI predicted message.", result.get("message"));
    }

    @Test
    void suggestionValidatesReasonAndPendingStatus() {
        BorrowRequestController controller = new BorrowRequestController(jdbc);
        var staff = new UsernamePasswordAuthenticationToken("admin@iiuc.ac.bd", null, List.of());
        var bad = assertThrows(org.springframework.web.server.ResponseStatusException.class, () ->
            controller.rejectionMessageSuggestion(5L,
                new BorrowRequestController.SuggestionBody("WHATEVER"), staff));
        assertEquals(org.springframework.http.HttpStatus.BAD_REQUEST, bad.getStatusCode());
        when(jdbc.queryForList(contains("AS memberName"), any(Object[].class)))
            .thenReturn(List.of(suggestionRow("REJECTED")));
        var conflict = assertThrows(org.springframework.web.server.ResponseStatusException.class, () ->
            controller.rejectionMessageSuggestion(5L,
                new BorrowRequestController.SuggestionBody("OTHER"), staff));
        assertEquals(org.springframework.http.HttpStatus.CONFLICT, conflict.getStatusCode());
    }
}
