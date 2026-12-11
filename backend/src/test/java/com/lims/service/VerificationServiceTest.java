package com.lims.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class VerificationServiceTest {
    @Mock private JdbcTemplate jdbc;
    @Mock private MailService mail;

    private VerificationService service() {
        return new VerificationService(jdbc, mail);
    }

    @Test
    void requestCodeStoresOnlyTheHashAndEmailsThePlainCode() {
        when(jdbc.queryForObject(contains("FROM email_verifications"), eq(Integer.class),
            eq("a@ugrad.iiuc.ac.bd"), eq("REGISTER"))).thenReturn(0);
        ArgumentCaptor<String> codeCaptor = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> hashCaptor = ArgumentCaptor.forClass(String.class);

        service().requestCode("A@ugrad.iiuc.ac.bd", "REGISTER", "A Student");

        verify(mail).sendVerificationCode(eq("a@ugrad.iiuc.ac.bd"), codeCaptor.capture(),
            eq("REGISTER"), eq("A Student"));
        String code = codeCaptor.getValue();
        assertTrue(code.matches("\\d{6}"), "code must be six digits: " + code);
        verify(jdbc).update(contains("INSERT INTO email_verifications"),
            eq("a@ugrad.iiuc.ac.bd"), eq("REGISTER"), hashCaptor.capture());
        assertEquals(VerificationService.sha256(code), hashCaptor.getValue());
        assertNotEquals(code, hashCaptor.getValue());
    }

    @Test
    void requestCodeInvalidatesAnyPreviousCodeForTheSameEmailAndPurpose() {
        when(jdbc.queryForObject(contains("FROM email_verifications"), eq(Integer.class),
            eq("a@ugrad.iiuc.ac.bd"), eq("REGISTER"))).thenReturn(0);

        service().requestCode("a@ugrad.iiuc.ac.bd", "REGISTER", "A Student");

        // The invalidation UPDATE carries (email, purpose); the consume
        // UPDATE used by verifyCode carries a verification_id instead.
        verify(jdbc).update(contains("SET consumed_at = NOW()"),
            eq("a@ugrad.iiuc.ac.bd"), eq("REGISTER"));
    }

    @Test
    void requestCodeStopsAfterThreeCodesInAnHour() {
        when(jdbc.queryForObject(contains("FROM email_verifications"), eq(Integer.class),
            eq("a@ugrad.iiuc.ac.bd"), eq("REGISTER"))).thenReturn(3);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service().requestCode("a@ugrad.iiuc.ac.bd", "REGISTER", "A Student"));

        assertEquals(HttpStatus.TOO_MANY_REQUESTS, ex.getStatusCode());
        verify(mail, never()).sendVerificationCode(eq("a@ugrad.iiuc.ac.bd"),
            org.mockito.ArgumentMatchers.anyString(), eq("REGISTER"),
            org.mockito.ArgumentMatchers.any());
        verify(jdbc, never()).update(contains("INSERT INTO email_verifications"),
            org.mockito.ArgumentMatchers.any(), org.mockito.ArgumentMatchers.any(),
            org.mockito.ArgumentMatchers.any());
    }

    private void stubLiveCode(String plainCode, int attempts) {
        when(jdbc.queryForList(contains("FROM email_verifications"),
            eq("a@ugrad.iiuc.ac.bd"), eq("PASSWORD_RESET")))
            .thenReturn(List.of(Map.<String, Object>of(
                "verification_id", 5L,
                "code_hash", VerificationService.sha256(plainCode),
                "attempts", attempts)));
    }

    @Test
    void verifyCodeAcceptsTheRightCodeAndConsumesIt() {
        stubLiveCode("123456", 0);

        service().verifyCode("a@ugrad.iiuc.ac.bd", "PASSWORD_RESET", "123456");

        verify(jdbc).update(contains("SET consumed_at = NOW()"), eq(5L));
    }

    @Test
    void verifyCodeRejectsAWrongCodeAndCountsTheAttempt() {
        stubLiveCode("123456", 0);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service().verifyCode("a@ugrad.iiuc.ac.bd", "PASSWORD_RESET", "999999"));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(jdbc).update(contains("attempts = attempts + 1"), eq(5L));
    }

    @Test
    void verifyCodeOnTheFifthFailureConsumesTheCode() {
        stubLiveCode("123456", 4);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service().verifyCode("a@ugrad.iiuc.ac.bd", "PASSWORD_RESET", "999999"));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(jdbc).update(contains("attempts = attempts + 1"), eq(5L));
        verify(jdbc).update(contains("SET consumed_at = NOW()"), eq(5L));
    }

    @Test
    void verifyCodeAlreadyAtMaxAttemptsIsConsumedAndRejected() {
        stubLiveCode("123456", 5);

        // Even the correct code is refused once the attempt budget is spent.
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service().verifyCode("a@ugrad.iiuc.ac.bd", "PASSWORD_RESET", "123456"));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(jdbc).update(contains("SET consumed_at = NOW()"), eq(5L));
        verify(jdbc, never()).update(contains("attempts = attempts + 1"), eq(5L));
    }

    @Test
    void verifyCodeAttemptCountingSurvivesCallerRollback() throws Exception {
        // Regression guard: with default propagation the caller's
        // transaction rolled back the attempts increment on every wrong
        // guess, so the 5-attempt budget never counted down. The mock
        // tests above cannot see transaction behaviour, so pin the
        // annotation that makes the increment commit.
        Transactional tx = VerificationService.class
            .getMethod("verifyCode", String.class, String.class, String.class)
            .getAnnotation(Transactional.class);
        assertEquals(Propagation.REQUIRES_NEW, tx.propagation());
        assertEquals(List.of(ResponseStatusException.class), List.of(tx.noRollbackFor()));
    }

    @Test
    void verifyCodeWithoutALiveCodeFails() {
        when(jdbc.queryForList(contains("FROM email_verifications"),
            eq("a@ugrad.iiuc.ac.bd"), eq("PASSWORD_RESET"))).thenReturn(List.of());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service().verifyCode("a@ugrad.iiuc.ac.bd", "PASSWORD_RESET", "123456"));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }
}
