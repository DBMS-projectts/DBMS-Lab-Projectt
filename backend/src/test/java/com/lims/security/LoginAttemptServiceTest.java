package com.lims.security;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class LoginAttemptServiceTest {
    private final LoginAttemptService service = new LoginAttemptService();

    @Test
    void blocksAfterFiveFailuresInsideTheWindow() {
        for (int i = 0; i < 4; i++) {
            service.recordFailure("student@ugrad.iiuc.ac.bd");
        }
        assertFalse(service.isBlocked("student@ugrad.iiuc.ac.bd"));

        service.recordFailure("student@ugrad.iiuc.ac.bd");

        assertTrue(service.isBlocked("student@ugrad.iiuc.ac.bd"));
    }

    @Test
    void successClearsTheFailureRecord() {
        for (int i = 0; i < 5; i++) {
            service.recordFailure("a@iiuc.ac.bd");
        }
        assertTrue(service.isBlocked("a@iiuc.ac.bd"));

        service.recordSuccess("a@iiuc.ac.bd");

        assertFalse(service.isBlocked("a@iiuc.ac.bd"));
    }

    @Test
    void accountsAreTrackedIndependentlyAndCaseInsensitively() {
        for (int i = 0; i < 5; i++) {
            service.recordFailure("Person@IIUC.ac.bd");
        }
        assertTrue(service.isBlocked("person@iiuc.ac.bd"));
        assertFalse(service.isBlocked("other@iiuc.ac.bd"));
    }
}
