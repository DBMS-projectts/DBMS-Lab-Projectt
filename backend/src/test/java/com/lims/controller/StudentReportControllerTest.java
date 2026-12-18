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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.server.ResponseStatusException;

import java.lang.reflect.Field;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class StudentReportControllerTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private Authentication authentication;
    @Mock private AiService ai;

    private StudentReportController controller() {
        return new StudentReportController(jdbc, new ModerationService(), ai);
    }

    private void asUser(String email, String role) {
        lenient().when(authentication.getName()).thenReturn(email);
        lenient().when(authentication.getAuthorities())
            .thenAnswer(invocation -> List.of(new SimpleGrantedAuthority(role)));
    }

    private void stubCurrentUser(long userId) {
        when(jdbc.queryForList(contains("FROM users"), anyString()))
            .thenReturn(List.of(Map.of("user_id", userId)));
    }

    @Test
    void submitRejectsEmptyReport() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit("Broken shelf", null, "  ", null, authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void submitRejectsBadAttachmentType() {
        MockMultipartFile file = new MockMultipartFile(
            "file", "evil.exe", "application/octet-stream", new byte[]{1, 2, 3});
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit("Report", null, "", file, authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void submitRejectsOversizeAttachment() {
        MockMultipartFile file = new MockMultipartFile(
            "file", "big.pdf", "application/pdf",
            new byte[(int) StudentReportController.MAX_ATTACHMENT_BYTES + 1]);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit("Report", null, "", file, authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void submitTextReportSucceeds() throws Exception {
        asUser("c251040@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        stubCurrentUser(4L);
        when(jdbc.query(anyString(), any(org.springframework.jdbc.core.ResultSetExtractor.class), any()))
            .thenReturn(2L);
        doAnswer(invocation -> {
            KeyHolder keys = invocation.getArgument(1);
            Field keyList = GeneratedKeyHolder.class.getDeclaredField("keyList");
            keyList.setAccessible(true);
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> list = (List<Map<String, Object>>) keyList.get(keys);
            list.add(Map.of("GENERATED_KEY", 9L));
            return 1;
        }).when(jdbc).update(any(PreparedStatementCreator.class), any(KeyHolder.class));
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 9L, "userId", 4L, "subject", "Broken shelf",
                "status", "NEW")));

        var response = controller().submit("Broken shelf", "FACILITIES_SERVICE", "Shelf 3 is damaged", null, authentication);

        assertEquals(HttpStatus.CREATED, response.getStatusCode());
        assertEquals("NEW", response.getBody().get("status"));
    }

    @Test
    void submitRejectsUnknownCategory() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit("Broken shelf", "NOPE", "text", null, authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void memberCannotReadAnotherMembersReport() {
        asUser("other@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 9L, "userId", 4L, "subject", "x")));
        stubCurrentUser(7L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().get(9L, authentication));
        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void staffCanUpdateStatusAndBadStatusIsRejected() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 9L, "status", "NEW")),
                List.of(Map.of("id", 9L, "status", "RESOLVED")));
        when(jdbc.update(contains("UPDATE student_reports"),
            any(Object[].class))).thenReturn(1);

        Map<String, Object> result = controller().updateStatus(
            9L, new StudentReportController.StatusRequest("resolved"), authentication);
        assertEquals("RESOLVED", result.get("status"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().updateStatus(9L,
                new StudentReportController.StatusRequest("DONE"), authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void abusiveReportIsAutoRejectedAndAcademicContextIsNot() throws Exception {
        asUser("c251040@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        stubCurrentUser(4L);
        when(jdbc.query(anyString(), any(org.springframework.jdbc.core.ResultSetExtractor.class), any()))
            .thenReturn(2L);
        doAnswer(invocation -> {
            KeyHolder keys = invocation.getArgument(1);
            Field keyList = GeneratedKeyHolder.class.getDeclaredField("keyList");
            keyList.setAccessible(true);
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> list = (List<Map<String, Object>>) keyList.get(keys);
            list.add(Map.of("GENERATED_KEY", 10L));
            return 1;
        }).when(jdbc).update(any(PreparedStatementCreator.class), any(KeyHolder.class));
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 10L, "userId", 4L, "status", "REJECTED",
                "rejectionReason", "Community Guidelines",
                "rejectionMessage", StudentReportController.AUTO_REJECT_MESSAGE)));

        var response = controller().submit("Fix it", null, "I will kill you, bastard",
            null, authentication);
        assertEquals("REJECTED", response.getBody().get("status"));
        assertEquals("Community Guidelines", response.getBody().get("rejectionReason"));
    }

    @Test
    void adminRejectAndSuggestionFallback() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        stubCurrentUser(1L);
        Map<String, Object> row = new java.util.LinkedHashMap<>();
        row.put("id", 9L); row.put("status", "NEW");
        row.put("reporterName", "Sam Student"); row.put("subject", "Broken shelf");
        row.put("body", "Shelf damaged"); row.put("hasAttachment", false);
        row.put("createdAt", "2026-12-16 00:00:00");
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(row),
                List.of(Map.of("id", 9L, "status", "REJECTED",
                    "rejectionReason", "Duplicate report",
                    "rejectionMessage", "Dear Sam Student, edited message.")));
        when(ai.suggestStudentReportRejectionMessage(
            org.mockito.ArgumentMatchers.eq("admin@iiuc.ac.bd"),
            contains("Broken shelf"))).thenReturn(java.util.Optional.empty());

        Map<String, Object> suggestion = controller().rejectionMessageSuggestion(9L,
            new StudentReportController.SuggestionRequest("Duplicate report", null),
            authentication);
        assertEquals("TEMPLATE", suggestion.get("source"));
        org.junit.jupiter.api.Assertions.assertTrue(
            String.valueOf(suggestion.get("message")).contains("Sam Student"));

        when(jdbc.update(contains("SET status = 'REJECTED'"),
            any(Object[].class))).thenReturn(1);
        Map<String, Object> rejected = controller().reject(9L,
            new StudentReportController.RejectRequest("Duplicate report", null,
                "Dear Sam Student, edited message."), authentication);
        assertEquals("REJECTED", rejected.get("status"));
        assertEquals("Duplicate report", rejected.get("rejectionReason"));
    }

    @Test
    void rejectedReportReopensOnlyAsNotSolved() {
        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 9L, "status", "REJECTED")));
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().updateStatus(9L,
                new StudentReportController.StatusRequest("RESOLVED"), authentication));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void inboxGeneralCategoryMatchesReportsWithoutCategory() {
        Map<String, Object> general = new java.util.LinkedHashMap<>();
        general.put("id", 1L); general.put("status", "NEW");
        general.put("category", null); general.put("subject", "General one");
        general.put("createdAt", "2026-12-17 00:00:00");
        Map<String, Object> borrowing = new java.util.LinkedHashMap<>(general);
        borrowing.put("id", 2L); borrowing.put("category", "BORROWING");
        borrowing.put("subject", "Borrowing one");
        when(jdbc.queryForList(contains("FROM student_reports")))
            .thenReturn(List.of(general, borrowing));
        when(jdbc.queryForList(contains("FROM library_requests")))
            .thenReturn(List.of());

        var result = controller().inbox(null, "GENERAL", null);

        assertEquals(1, result.size());
        assertEquals("General one", result.get(0).get("subject"));
    }

    @Test
    void staffCanDeleteReportAndHistoricalIssue() {
        asUser("admin@iiuc.ac.bd", "ROLE_LIBRARIAN");
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 9L, "status", "REJECTED")));
        when(jdbc.update(contains("DELETE FROM student_reports"),
            any(Object[].class))).thenReturn(1);
        assertEquals(Boolean.TRUE, controller().delete(9L, authentication)
            .get("deleted"));

        Map<String, Object> historical = new java.util.LinkedHashMap<>();
        historical.put("historicalRequestId", 5L);
        historical.put("rawStatus", "PENDING");
        historical.put("subject", "Old issue");
        when(jdbc.queryForList(contains("AND r.request_id"), any(Object[].class)))
            .thenReturn(List.of(historical));
        when(jdbc.update(contains("DELETE FROM library_request_history"),
            any(Object[].class))).thenReturn(2);
        when(jdbc.update(contains("DELETE FROM library_book_request_details"),
            any(Object[].class))).thenReturn(0);
        when(jdbc.update(contains("DELETE FROM library_requests"),
            any(Object[].class))).thenReturn(1);
        assertEquals(-5L, controller().delete(-5L, authentication).get("id"));
    }

    @Test
    void memberCannotDeleteAndUnknownReportIs404() {
        asUser("c251040@ugrad.iiuc.ac.bd", "ROLE_STUDENT");
        ResponseStatusException forbidden = assertThrows(
            ResponseStatusException.class,
            () -> controller().delete(9L, authentication));
        assertEquals(HttpStatus.FORBIDDEN, forbidden.getStatusCode());

        asUser("admin@iiuc.ac.bd", "ROLE_ADMIN");
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of());
        ResponseStatusException missing = assertThrows(
            ResponseStatusException.class,
            () -> controller().delete(404L, authentication));
        assertEquals(HttpStatus.NOT_FOUND, missing.getStatusCode());
    }

    @Test
    void safeFilenameStripsPaths() {
        assertEquals("report.pdf",
            StudentReportController.safeFilename("../../etc/report.pdf"));
        assertEquals("report.pdf",
            StudentReportController.safeFilename("C:\\Users\\x\\report.pdf"));
    }
}
