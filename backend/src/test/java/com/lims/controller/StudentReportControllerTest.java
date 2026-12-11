package com.lims.controller;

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

    private StudentReportController controller() {
        return new StudentReportController(jdbc);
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
            () -> controller().submit("Broken shelf", "  ", null, authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void submitRejectsBadAttachmentType() {
        MockMultipartFile file = new MockMultipartFile(
            "file", "evil.exe", "application/octet-stream", new byte[]{1, 2, 3});
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit("Report", "", file, authentication));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void submitRejectsOversizeAttachment() {
        MockMultipartFile file = new MockMultipartFile(
            "file", "big.pdf", "application/pdf",
            new byte[(int) StudentReportController.MAX_ATTACHMENT_BYTES + 1]);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().submit("Report", "", file, authentication));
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

        var response = controller().submit("Broken shelf", "Shelf 3 is damaged", null, authentication);

        assertEquals(HttpStatus.CREATED, response.getStatusCode());
        assertEquals("NEW", response.getBody().get("status"));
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
        when(jdbc.update(anyString(), anyString(), any(Long.class))).thenReturn(1);
        when(jdbc.queryForList(contains("WHERE r.report_id"), any(Object[].class)))
            .thenReturn(List.of(Map.of("id", 9L, "status", "RESOLVED")));

        Map<String, Object> result = controller().updateStatus(
            9L, new StudentReportController.StatusRequest("resolved"));
        assertEquals("RESOLVED", result.get("status"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().updateStatus(9L, new StudentReportController.StatusRequest("DONE")));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void safeFilenameStripsPaths() {
        assertEquals("report.pdf",
            StudentReportController.safeFilename("../../etc/report.pdf"));
        assertEquals("report.pdf",
            StudentReportController.safeFilename("C:\\Users\\x\\report.pdf"));
    }
}
