package com.lims.service;

import com.lims.entity.Member;
import com.lims.entity.StudentRecord;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.*;

class StudentCleanupServiceTest {
    private StudentRecord record(int year, String session, String status, boolean linked) {
        StudentRecord r = new StudentRecord();
        r.setStudentId("C" + (year % 100) + "11040");
        r.setAdmissionYear(year);
        r.setAcademicSession(session);
        r.setEnrollmentStatus(status);
        if (linked) {
            Member m = new Member();
            m.setId(1L);
            r.setMember(m);
        }
        return r;
    }

    @Test
    void completionDates() {
        assertEquals(LocalDate.of(2029, 1, 1),
            StudentCleanupService.completionDate(record(2025, "Spring", "ENROLLED", false)));
        assertEquals(LocalDate.of(2029, 7, 1),
            StudentCleanupService.completionDate(record(2025, "Autumn", "ENROLLED", false)));
    }

    @Test
    void deletionOnlyAfterGraceAndOnlyUnlinkedGraduated() {
        LocalDate today = LocalDate.of(2030, 6, 1);
        // Spring 2025: done Jan 2029, grace ends Jan 2030 -> eligible.
        assertTrue(StudentCleanupService.eligibleForDeletion(
            record(2025, "Spring", "GRADUATED", false), today));
        // Linked records are never auto-deleted.
        assertFalse(StudentCleanupService.eligibleForDeletion(
            record(2025, "Spring", "GRADUATED", true), today));
        // Still enrolled (not yet marked) -> not deleted directly.
        assertFalse(StudentCleanupService.eligibleForDeletion(
            record(2025, "Spring", "ENROLLED", false), today));
        // Autumn 2025: done Jul 2029, grace until Jul 2030 -> not yet.
        assertFalse(StudentCleanupService.eligibleForDeletion(
            record(2025, "Autumn", "GRADUATED", false), today));
        // No admission year -> never touched.
        StudentRecord unknown = record(2025, "Spring", "GRADUATED", false);
        unknown.setAdmissionYear(null);
        assertFalse(StudentCleanupService.eligibleForDeletion(unknown, today));
    }
}
