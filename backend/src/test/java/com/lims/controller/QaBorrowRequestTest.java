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
                return sql.contains("book_copies") ? 2 : 0;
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
}
