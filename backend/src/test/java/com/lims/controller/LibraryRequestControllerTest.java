package com.lims.controller;

import com.lims.service.AiService;
import com.lims.service.ModerationService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;

import java.lang.reflect.Field;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

/**
 * Request &amp; Feedback: submission (student/teacher, book/issue),
 * auto-rejection, ownership, admin approve/reject rules. JdbcTemplate is
 * mocked like StudentReportControllerTest; SQL itself is exercised by the
 * migration on a real MySQL.
 */
@ExtendWith(MockitoExtension.class)
class LibraryRequestControllerTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private Authentication authentication;
    @Mock private AiService ai;

    private LibraryRequestController controller() {
        return new LibraryRequestController(jdbc, new ModerationService(), ai);
    }

    private void asUser(String email, String role) {
        lenient().when(authentication.getName()).thenReturn(email);
        lenient().when(authentication.getAuthorities())
            .thenAnswer(invocation -> List.of(new SimpleGrantedAuthority(role)));
    }

    private void stubCurrentUser(long userId) {
        lenient().when(jdbc.queryForList(contains("FROM users WHERE email"), anyString()))
            .thenReturn(List.of(Map.of("user_id", userId)));
    }

    private void stubInsertReturning(long requestId, Map<String, Object> detailRow) {
        when(jdbc.queryForObject(contains("COUNT(*) FROM library_requests"),
            eq(Integer.class), any(Object[].class))).thenReturn(0);
        lenient().when(jdbc.query(anyString(),
            any(org.springframework.jdbc.core.ResultSetExtractor.class), any()))
            .thenReturn(2L);
        doAnswer(invocation -> {
            KeyHolder keys = invocation.getArgument(1);
            Field keyList = GeneratedKeyHolder.class.getDeclaredField("keyList");
            keyList.setAccessible(true);
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> list = (List<Map<String, Object>>) keyList.get(keys);
            list.add(Map.of("GENERATED_KEY", requestId));
            return 1;
        }).when(jdbc).update(any(PreparedStatementCreator.class), any(KeyHolder.class));
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(detailRow));
    }

    private static LibraryRequestController.CreateRequest bookRequest() {
        return new LibraryRequestController.CreateRequest("BOOK",
            "Clean Code", "Needed for software engineering course",
            "Robert C. Martin", "9780132350884", "Prentice Hall", "1st",
            "Computer Science", null, null);
    }

    @Test
    void studentBookRequestIsPendingAndHidesModerationMetadata() {
        asUser("student@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        stubCurrentUser(4L);
        stubInsertReturning(11L, Map.of("id", 11L, "userId", 4L,
            "status", "PENDING", "moderationCategory", "ABUSE"));

        var response = controller().submit(bookRequest(), authentication);

        assertEquals(HttpStatus.CREATED, response.getStatusCode());
        assertEquals("PENDING", response.getBody().get("status"));
        assertFalse(response.getBody().containsKey("moderationCategory"));
    }

    @Test
    void newIssueSubmissionIsRefusedWithProblemReportGuidance() {
        asUser("teacher@iiuc.ac.bd", "ROLE_TEACHER");
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit(
                new LibraryRequestController.CreateRequest("ISSUE",
                    "Catalogue search broken", "Search returns no results",
                    null, null, null, null, null, null, "WEBSITE_BUG"),
                authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        org.junit.jupiter.api.Assertions.assertTrue(
            ex.getReason().contains("Problem Report"));
    }

    @Test
    void abusiveSubmissionIsAutoRejectedWithPoliteReason() {
        asUser("student@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        stubCurrentUser(4L);
        stubInsertReturning(13L, Map.of("id", 13L, "userId", 4L,
            "status", "AUTO_REJECTED",
            "rejectionReason", LibraryRequestController.AUTO_REJECT_REASON));

        var response = controller().submit(
            new LibraryRequestController.CreateRequest("BOOK",
                "Fuck this", "you bastard, fix it now",
                "Some Author", null, null, null, null, null, null),
            authentication);

        assertEquals("AUTO_REJECTED", response.getBody().get("status"));
        assertEquals(LibraryRequestController.AUTO_REJECT_REASON,
            response.getBody().get("rejectionReason"));
    }

    @Test
    void invalidSubmissionsAreRejected() {
        asUser("student@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        // Book request without author / reason.
        assertThrows(ResponseStatusException.class, () -> controller().submit(
            new LibraryRequestController.CreateRequest("BOOK", "Some Book",
                "reason here", "", null, null, null, null, null, null),
            authentication));
        // Issue without a valid category.
        assertThrows(ResponseStatusException.class, () -> controller().submit(
            new LibraryRequestController.CreateRequest("ISSUE", "Problem",
                "description here", null, null, null, null, null, null, "NOPE"),
            authentication));
        // Empty title.
        assertThrows(ResponseStatusException.class, () -> controller().submit(
            new LibraryRequestController.CreateRequest("ISSUE", " ",
                "description here", null, null, null, null, null, null, "OTHER"),
            authentication));
    }

    @Test
    void staffCannotSubmitMemberRequests() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit(bookRequest(), authentication));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
    }

    @Test
    void memberCannotReadAnotherMembersRequest() {
        asUser("other@ugrad.iiuc.ac.bd", "ROLE_TEACHER");
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 11L, "userId", 4L, "status", "PENDING")));
        stubCurrentUser(7L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().get(11L, authentication));
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void studentCannotUseAdminEndpoints() {
        asUser("student@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> controller().adminList(null, null, null, null, null, null,
                authentication)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> controller().approve(11L, null, authentication)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> controller().reject(11L,
                new LibraryRequestController.RejectRequest("Invalid request", null, null, null),
                authentication)).getStatusCode());
        assertEquals(HttpStatus.FORBIDDEN, assertThrows(ResponseStatusException.class,
            () -> controller().delete(11L, authentication)).getStatusCode());
    }

    @Test
    void staffDeleteBookRequestRemovesHistoryDetailsAndRow() {
        asUser("librarian@iiuc.ac.bd", "ROLE_LIBRARIAN");
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 11L, "type", "BOOK",
                "status", "REJECTED_BY_ADMIN")));
        java.util.List<String> deletes = new java.util.ArrayList<>();
        when(jdbc.update(contains("DELETE FROM"), any(Object[].class)))
            .thenAnswer(invocation -> {
                deletes.add(invocation.getArgument(0, String.class));
                return 1;
            });

        Map<String, Object> result = controller().delete(11L, authentication);

        assertEquals(true, result.get("deleted"));
        assertEquals(3, deletes.size());
        org.junit.jupiter.api.Assertions.assertTrue(
            deletes.get(0).contains("library_request_history"));
        org.junit.jupiter.api.Assertions.assertTrue(
            deletes.get(1).contains("library_book_request_details"));
        org.junit.jupiter.api.Assertions.assertTrue(
            deletes.get(2).contains("library_requests")
                && deletes.get(2).contains("request_type = 'BOOK'"));
    }

    @Test
    void staffDeleteUnknownOrHistoricalIssueIsNotFound() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of());
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> controller().delete(99L, authentication)).getStatusCode());

        // Historical ISSUE rows belong to Problem Reports delete, never here.
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 6L, "type", "ISSUE",
                "status", "REJECTED_BY_ADMIN")));
        assertEquals(HttpStatus.NOT_FOUND, assertThrows(ResponseStatusException.class,
            () -> controller().delete(6L, authentication)).getStatusCode());
    }

    @Test
    void adminRejectRequiresPresetAndOtherNeedsExplanation() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
            () -> controller().reject(11L,
                new LibraryRequestController.RejectRequest(null, null, null, null),
                authentication)).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, assertThrows(ResponseStatusException.class,
            () -> controller().reject(11L,
                new LibraryRequestController.RejectRequest("Other", "  ", null, null),
                authentication)).getStatusCode());
    }

    @Test
    void adminApprovePendingRequestSucceeds() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        stubCurrentUser(1L);
        when(jdbc.update(contains("SET status = 'APPROVED'"),
            any(Object[].class))).thenReturn(1);
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 11L, "status", "APPROVED")));

        Map<String, Object> result = controller().approve(11L,
            new LibraryRequestController.ApproveRequest("Order next month"),
            authentication);
        assertEquals("APPROVED", result.get("status"));
    }

    @Test
    void alreadyDecidedRequestCannotBeDecidedAgain() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        stubCurrentUser(1L);
        when(jdbc.update(contains("SET status = 'APPROVED'"),
            any(Object[].class))).thenReturn(0);
        when(jdbc.queryForList(contains("SELECT status FROM library_requests"),
            any(Object[].class)))
            .thenReturn(List.of(Map.of("status", "REJECTED_BY_ADMIN")));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().approve(11L, null, authentication));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void adminSearchFiltersByTitleAuthorNameAndEmail() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        StringBuilder capturedSql = new StringBuilder();
        java.util.concurrent.atomic.AtomicReference<Object[]> capturedArgs =
            new java.util.concurrent.atomic.AtomicReference<>();
        when(jdbc.queryForList(anyString(), any(Object[].class)))
            .thenAnswer(invocation -> {
                capturedSql.append(invocation.getArgument(0, String.class));
                capturedArgs.set(java.util.Arrays.copyOfRange(invocation.getArguments(), 1, invocation.getArguments().length));
                return List.of(Map.of("id", 3L, "title", "TEST - Refactoring",
                    "status", "PENDING"));
            });

        List<Map<String, Object>> result = controller().adminList(
            null, null, null, "Refactoring", null, null, authentication);

        assertEquals(1, result.size());
        String sql = capturedSql.toString();
        // Search must actually filter server-side on every searchable
        // field, with the '!' LIKE escape used across the codebase.
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains("r.title LIKE ? ESCAPE '!'"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains("d.author LIKE ? ESCAPE '!'"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains("u.full_name LIKE ? ESCAPE '!'"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains("u.email LIKE ? ESCAPE '!'"));
        // Regression: text-block append stripped the leading space,
        // generating "WHERE 1 = 1AND (...)" -> MySQL BadSqlGrammar.
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains("WHERE r.request_type = 'BOOK' AND ("));
        assertFalse(sql.contains("1AND"));
        assertEquals(5, capturedArgs.get().length);
        for (Object arg : capturedArgs.get()) {
            assertEquals("%Refactoring%", arg);
        }
    }

    @Test
    void adminSearchEscapesLikeWildcards() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        java.util.concurrent.atomic.AtomicReference<Object[]> capturedArgs =
            new java.util.concurrent.atomic.AtomicReference<>();
        when(jdbc.queryForList(anyString(), any(Object[].class)))
            .thenAnswer(invocation -> {
                capturedArgs.set(java.util.Arrays.copyOfRange(invocation.getArguments(), 1, invocation.getArguments().length));
                return List.of();
            });

        controller().adminList("", "", "", "100%_x", "", "", authentication);

        assertEquals("%100!%!_x%", capturedArgs.get()[0]);
    }

    @Test
    void adminSearchWithAllFiltersKeepsSpacesBeforeAnd() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        StringBuilder capturedSql = new StringBuilder();
        when(jdbc.queryForList(anyString(), any(Object[].class)))
            .thenAnswer(invocation -> {
                capturedSql.append(invocation.getArgument(0, String.class));
                return List.of();
            });

        controller().adminList("PENDING", "BOOK", "STUDENT", "Clean",
            "2026-12-01", "2026-12-15", authentication);

        String sql = capturedSql.toString();
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains("WHERE r.request_type = 'BOOK' AND r.status = ?"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains("WHERE r.request_type = 'BOOK'"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains(" AND UPPER(ro.role_name) = ?"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains(" AND (r.title LIKE ?"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains(" AND r.created_at >= ?"));
        org.junit.jupiter.api.Assertions.assertTrue(sql.contains(" AND r.created_at < DATE_ADD(?, INTERVAL 1 DAY)"));
        assertFalse(sql.contains("1AND"));
        assertFalse(sql.contains("?AND"));
    }

    @Test
    void memberHistoryHidesInternalNoteAndStaffNames() {
        asUser("student@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 11L, "userId", 4L, "status", "REJECTED_BY_ADMIN")));
        stubCurrentUser(4L);
        Map<String, Object> event = new java.util.LinkedHashMap<>();
        event.put("id", 1L);
        event.put("previousStatus", "PENDING");
        event.put("newStatus", "REJECTED_BY_ADMIN");
        event.put("changedBy", 1L);
        event.put("changedByName", "Admin Name");
        event.put("publicReason", "Book already available");
        event.put("internalNote", "staff only secret");
        when(jdbc.queryForList(contains("library_request_history"), any(Object[].class)))
            .thenReturn(List.of(event));

        List<Map<String, Object>> history = controller().history(11L, authentication);

        assertEquals("Book already available", history.get(0).get("publicReason"));
        assertEquals("Library team", history.get(0).get("actor"));
        assertFalse(history.get(0).containsKey("internalNote"));
        assertFalse(history.get(0).containsKey("changedByName"));
    }

    @Test
    void adminRejectSavesPresetAndFinalMessage() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        stubCurrentUser(1L);
        when(jdbc.update(contains("SET status = 'REJECTED_BY_ADMIN'"),
            any(Object[].class))).thenReturn(1);
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 11L, "status", "REJECTED_BY_ADMIN",
                "rejectionReason", "Invalid request",
                "rejectionMessage", "Dear Sam, edited final message.")));

        Map<String, Object> result = controller().reject(11L,
            new LibraryRequestController.RejectRequest("Invalid request", null,
                "Dear Sam, edited final message.", "internal"),
            authentication);

        assertEquals("Invalid request", result.get("rejectionReason"));
        assertEquals("Dear Sam, edited final message.", result.get("rejectionMessage"));
    }

    @Test
    void suggestionFallsBackToTemplateAndAiMessageWins() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        Map<String, Object> row = new java.util.LinkedHashMap<>();
        row.put("id", 11L); row.put("status", "PENDING");
        row.put("requesterName", "Sam Student"); row.put("requesterRole", "STUDENT");
        row.put("type", "ISSUE"); row.put("title", "Broken shelf");
        row.put("description", "Shelf is damaged"); row.put("issueCategory", "FACILITIES_SERVICE");
        row.put("createdAt", "2026-12-16 00:00:00");
        when(jdbc.queryForList(contains("WHERE r.request_id"), any(Object[].class)))
            .thenReturn(List.of(row));
        when(ai.suggestLibraryRequestRejectionMessage(eq("admin@iiuc.ac.bd"),
            contains("Broken shelf"))).thenReturn(java.util.Optional.empty());

        Map<String, Object> fallback = controller().rejectionMessageSuggestion(11L,
            new LibraryRequestController.SuggestionRequest("Invalid request", null),
            authentication);
        assertEquals("TEMPLATE", fallback.get("source"));
        org.junit.jupiter.api.Assertions.assertTrue(
            String.valueOf(fallback.get("message")).contains("Sam Student"));

        when(ai.suggestLibraryRequestRejectionMessage(eq("admin@iiuc.ac.bd"),
            contains("Broken shelf")))
            .thenReturn(java.util.Optional.of("Dear Sam Student, AI message."));
        Map<String, Object> aiResult = controller().rejectionMessageSuggestion(11L,
            new LibraryRequestController.SuggestionRequest(null, "Invalid request"),
            authentication);
        assertEquals("AI", aiResult.get("source"));
        assertEquals("Dear Sam Student, AI message.", aiResult.get("message"));
    }

    @Test
    void academicViolenceContextIsNotAutoRejected() {
        asUser("student@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        stubCurrentUser(4L);
        stubInsertReturning(14L, Map.of("id", 14L, "userId", 4L, "status", "PENDING"));

        var response = controller().submit(
            new LibraryRequestController.CreateRequest("BOOK",
                "History of war and violence",
                "Needed for research on violence in literature and murder mystery writing",
                "A. Author", null, null, null, "History", null, null),
            authentication);

        assertEquals("PENDING", response.getBody().get("status"));
    }
}
