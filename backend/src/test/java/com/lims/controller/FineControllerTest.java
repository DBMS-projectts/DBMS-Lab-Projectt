package com.lims.controller;

import com.lims.service.FineService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The payment endpoint must never accept WAIVER as a method: a waiver is
 * not money received, and the payment path would record it without the
 * reason and staff member the waive action captures.
 */
@ExtendWith(MockitoExtension.class)
class FineControllerTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private FineService fineService;
    @Mock private Authentication authentication;

    private FineController controller() {
        return new FineController(jdbc, fineService);
    }

    @Test
    void recordPaymentRejectsWaiverMethod() {
        FineController.PaymentRequest request =
            new FineController.PaymentRequest(new BigDecimal("3.00"), "WAIVER");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().recordPayment(7L, request, authentication));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verifyNoInteractions(jdbc);
    }

    @Test
    void recordPaymentRejectsWaiverMethodInAnyCase() {
        FineController.PaymentRequest request =
            new FineController.PaymentRequest(new BigDecimal("3.00"), " waiver ");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller().recordPayment(7L, request, authentication));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void paymentAndWaiveAmountsAllowAtMostTwoDecimalPlaces() {
        // 0.999 against a 1.00 fine stored as 1.00 but left the fine
        // PARTIALLY_PAID with zero balance: unpayable and unwaivable.
        try (var factory = jakarta.validation.Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            assertFalse(validator.validate(
                new FineController.PaymentRequest(new BigDecimal("0.999"), "CASH")).isEmpty());
            assertFalse(validator.validate(
                new FineController.WaiveRequest(new BigDecimal("1.005"), "reason")).isEmpty());
            assertTrue(validator.validate(
                new FineController.PaymentRequest(new BigDecimal("1.00"), "CASH")).isEmpty());
        }
    }

    @Test
    void recordPaymentPassesTheRecordingStaffMember() {
        when(authentication.getName()).thenReturn("librarian@lims.local");
        when(jdbc.queryForList(anyString(), anyString()))
            .thenReturn(List.of(Map.of("user_id", 5L)));
        when(jdbc.queryForMap(anyString(), org.mockito.ArgumentMatchers.eq(7L)))
            .thenReturn(Map.of("fine_status", "PAID", "balance_due", BigDecimal.ZERO));
        FineController.PaymentRequest request =
            new FineController.PaymentRequest(new BigDecimal("3.00"), "CASH");

        Map<String, Object> result = controller().recordPayment(7L, request, authentication);

        assertEquals("Payment recorded", result.get("message"));
        assertEquals("PAID", result.get("status"));
        verify(jdbc).update("CALL sp_record_fine_payment(?, ?, ?, ?)",
            7L, new BigDecimal("3.00"), "CASH", 5L);
    }

    @Test
    void fineBalancesAreEnrichedWithMemberAndBookAndAcceptSearch() {
        when(jdbc.queryForList(anyString(), eq("c251040"), eq("c251040"),
                eq("%c251040%"), eq("%c251040%"), eq("%c251040%"), eq("%c251040%")))
            .thenReturn(List.of(Map.of("fine_id", 1L, "memberName", "Rakibul Hasan Rakib",
                "studentId", "C251040", "title", "Clean Code")));

        List<Map<String, Object>> result = controller().getFineBalances(" c251040 ");

        assertEquals(1, result.size());
        assertEquals("C251040", result.get(0).get("studentId"));
        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(jdbc).queryForList(sql.capture(), eq("c251040"), eq("c251040"),
            eq("%c251040%"), eq("%c251040%"), eq("%c251040%"), eq("%c251040%"));
        // Original balance columns stay; member/book fields are additive.
        assertTrue(sql.getValue().contains("fb.fine_amount"));
        assertTrue(sql.getValue().contains("fb.balance_due"));
        assertTrue(sql.getValue().contains("u.full_name AS memberName"));
        assertTrue(sql.getValue().contains("AS studentId"));
        assertTrue(sql.getValue().contains("b.title AS title"));
        // Fine detail fields: dates, late days and the per-day rate.
        assertTrue(sql.getValue().contains("br.issue_date AS issueDate"));
        assertTrue(sql.getValue().contains("br.due_date AS dueDate"));
        assertTrue(sql.getValue().contains("br.return_date AS returnDate"));
        assertTrue(sql.getValue().contains("AS lateDays"));
        assertTrue(sql.getValue().contains("mt.fine_per_day AS finePerDay"));
        // Department + semester details for the evaluation demo.
        assertTrue(sql.getValue().contains("AS departmentCode"));
        assertTrue(sql.getValue().contains("d.department_name AS departmentName"));
        assertTrue(sql.getValue().contains("AS semester"));
        assertTrue(sql.getValue().contains("LEFT JOIN departments d"));
    }

    @Test
    void fineBalancesWithoutSearchReturnEveryFine() {
        when(jdbc.queryForList(anyString(), eq(""), eq(""),
                eq("%%"), eq("%%"), eq("%%"), eq("%%")))
            .thenReturn(List.of());

        assertTrue(controller().getFineBalances(null).isEmpty());
    }
}
