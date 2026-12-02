package com.lims.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Waivers and balances are the money paths of the library: these tests pin
 * the status transitions (UNPAID -> PARTIALLY_PAID -> WAIVED/PAID) and the
 * guard rails (settled fines and over-waivers are rejected) without a DB.
 */
@ExtendWith(MockitoExtension.class)
class FineServiceTest {
    @Mock private JdbcTemplate jdbc;

    @InjectMocks private FineService service;

    private Map<String, Object> fineRow(String status, String amount, String paid, String balance) {
        return Map.of(
            "fine_status", status,
            "fine_amount", new BigDecimal(amount),
            "total_paid", new BigDecimal(paid),
            "balance_due", new BigDecimal(balance));
    }

    private void stubFine(Map<String, Object> row) {
        when(jdbc.queryForList(contains("vw_fine_balances"), eq(7L))).thenReturn(List.of(row));
        when(jdbc.queryForList(contains("FOR UPDATE"), eq(7L)))
            .thenReturn(List.of(Map.of("fine_id", 7L)));
    }

    @Test
    void waiveFullBalanceWhenAmountNullBecomesWaived() {
        stubFine(fineRow("UNPAID", "3.00", "0.00", "3.00"));

        Map<String, Object> result = service.waiveFine(7L, null);

        assertEquals(new BigDecimal("3.00"), result.get("waivedAmount"));
        assertEquals("WAIVED", result.get("fineStatus"));
        verify(jdbc).update(contains("INSERT INTO payments"), eq(7L), eq(new BigDecimal("3.00")), isNull(), isNull());
        verify(jdbc).update(contains("UPDATE fines"), eq("WAIVED"), eq(7L));
    }

    @Test
    void waiveWithReasonStoresTheReasonOnThePaymentRow() {
        stubFine(fineRow("UNPAID", "3.00", "0.00", "3.00"));

        Map<String, Object> result = service.waiveFine(7L, null, "Book returned damaged by flood");

        assertEquals("WAIVED", result.get("fineStatus"));
        verify(jdbc).update(contains("INSERT INTO payments"), eq(7L), eq(new BigDecimal("3.00")),
            eq("Book returned damaged by flood"), isNull());
    }

    @Test
    void waivePartialAmountBecomesPartiallyPaid() {
        stubFine(fineRow("UNPAID", "3.00", "0.00", "3.00"));

        Map<String, Object> result = service.waiveFine(7L, new BigDecimal("1.00"));

        assertEquals("PARTIALLY_PAID", result.get("fineStatus"));
        verify(jdbc).update(contains("UPDATE fines"), eq("PARTIALLY_PAID"), eq(7L));
    }

    @Test
    void waiveCoveringRestOfPartiallyPaidFineBecomesWaived() {
        stubFine(fineRow("PARTIALLY_PAID", "3.00", "1.00", "2.00"));

        Map<String, Object> result = service.waiveFine(7L, new BigDecimal("2.00"));

        assertEquals("WAIVED", result.get("fineStatus"));
    }

    @Test
    void waiveRejectsSettledFine() {
        stubFine(fineRow("PAID", "3.00", "3.00", "0.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.waiveFine(7L, null));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void waiveRejectsAlreadyWaivedFine() {
        stubFine(fineRow("WAIVED", "3.00", "0.00", "0.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.waiveFine(7L, null));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void waiveRejectsZeroBalance() {
        stubFine(fineRow("UNPAID", "3.00", "3.00", "0.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.waiveFine(7L, null));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void waiveRejectsAmountAboveBalance() {
        stubFine(fineRow("UNPAID", "3.00", "0.00", "3.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.waiveFine(7L, new BigDecimal("5.00")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void waiveRejectsZeroAmount() {
        stubFine(fineRow("UNPAID", "3.00", "0.00", "3.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.waiveFine(7L, BigDecimal.ZERO));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void waiveLocksTheFineRowAndRecordsWhoWaived() {
        stubFine(fineRow("UNPAID", "3.00", "0.00", "3.00"));

        Map<String, Object> result = service.waiveFine(7L, null, "Goodwill", 42L);

        assertEquals("WAIVED", result.get("fineStatus"));
        verify(jdbc).queryForList(contains("FOR UPDATE"), eq(7L));
        verify(jdbc).update(contains("INSERT INTO payments"), eq(7L), eq(new BigDecimal("3.00")),
            eq("Goodwill"), eq(42L));
    }

    @Test
    void waiveRejectsUnknownFine() {
        when(jdbc.queryForList(contains("FOR UPDATE"), eq(99L))).thenReturn(List.of());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.waiveFine(99L, null));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void finesForMemberSumsOnlyOpenBalances() {
        List<Map<String, Object>> rows = List.of(
            Map.<String, Object>of("fine_status", "UNPAID", "balance_due", new BigDecimal("2.00")),
            Map.<String, Object>of("fine_status", "PARTIALLY_PAID", "balance_due", new BigDecimal("1.50")),
            Map.<String, Object>of("fine_status", "PAID", "balance_due", new BigDecimal("9.99")),
            Map.<String, Object>of("fine_status", "WAIVED", "balance_due", new BigDecimal("7.00")));
        when(jdbc.queryForList(anyString(), eq(2L))).thenReturn(rows);

        Map<String, Object> result = service.finesForMember(2L);

        assertEquals(2L, result.get("memberId"));
        assertEquals(new BigDecimal("3.50"), result.get("totalOutstanding"));
        assertEquals(rows, result.get("fines"));
    }

    @Test
    void paymentsRejectsUnknownFine() {
        when(jdbc.queryForList(contains("vw_fine_balances"), eq(99L))).thenReturn(List.of());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.payments(99L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }
}
