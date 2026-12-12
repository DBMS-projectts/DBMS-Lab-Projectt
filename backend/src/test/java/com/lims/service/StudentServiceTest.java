package com.lims.service;

import com.lims.dto.StudentRecordRequest;
import com.lims.dto.StudentRecordResponse;
import com.lims.entity.Department;
import com.lims.entity.StudentRecord;
import com.lims.repository.DepartmentRepository;
import com.lims.repository.MemberRepository;
import com.lims.repository.StudentRecordRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Directory rules: student IDs are unique, the department must exist,
 * missing source data stays null (never invented), and enrollment status
 * is a controlled vocabulary defaulting to ENROLLED.
 */
@ExtendWith(MockitoExtension.class)
class StudentServiceTest {
    @Mock private StudentRecordRepository students;
    @Mock private DepartmentRepository departments;
    @Mock private MemberRepository members;
    @Mock private JdbcTemplate jdbc;

    @InjectMocks private StudentService service;

    private Department law;

    @BeforeEach
    void setUp() {
        law = new Department();
        law.setId(1L);
        law.setName("Law");
        law.setCode("LAW");
        law.setStatus("ACTIVE");
    }

    private StudentRecord record(long id, String studentId, String name) {
        StudentRecord record = new StudentRecord();
        record.setId(id);
        record.setStudentId(studentId);
        record.setFullName(name);
        record.setDepartment(law);
        record.setEnrollmentStatus("ENROLLED");
        return record;
    }

    private StudentRecordRequest request(String studentId, String status) {
        return new StudentRecordRequest(studentId, "New Student", 1L, null,
            "Autumn-2026", "New@Example.com", "01700000000", 2026, status);
    }

    @Test
    void createStoresRecordWithDefaults() {
        when(students.existsByStudentId("L261001")).thenReturn(false);
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        when(students.save(any(StudentRecord.class))).thenAnswer(invocation -> {
            StudentRecord record = invocation.getArgument(0);
            record.setId(10L);
            return record;
        });

        StudentRecordResponse response = service.create(request(" l261001 ", null));

        assertEquals("L261001", response.studentId());
        assertEquals("LAW", response.departmentCode());
        assertEquals("new@example.com", response.email());
        assertEquals("ENROLLED", response.enrollmentStatus());
        assertNull(response.memberId());
        assertEquals("LAW Autumn 2026", response.batch());
    }

    @Test
    void createRejectsDuplicateStudentId() {
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        when(students.existsByStudentId("L261001")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request("L261001", null)));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void createRejectsUnknownDepartment() {
        when(departments.findById(99L)).thenReturn(Optional.empty());

        StudentRecordRequest request = new StudentRecordRequest("L261001", "New", 99L,
            null, null, null, null, null, null);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void createRejectsUnknownEnrollmentStatus() {
        when(students.existsByStudentId("L261001")).thenReturn(false);
        when(departments.findById(1L)).thenReturn(Optional.of(law));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request("L261001", "BROKEN")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void updateAppliesChanges() {
        StudentRecord existing = record(10L, "L261001", "Old Name");
        when(students.findById(10L)).thenReturn(Optional.of(existing));
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        when(students.save(existing)).thenReturn(existing);

        StudentRecordResponse response = service.update(10L, request("L261001", "GRADUATED"));

        assertEquals("New Student", response.fullName());
        assertEquals("GRADUATED", response.enrollmentStatus());
    }

    @Test
    void updateRejectsStudentIdTakenByAnotherRecord() {
        StudentRecord existing = record(10L, "L261001", "Old Name");
        when(students.findById(10L)).thenReturn(Optional.of(existing));
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        when(students.findByStudentId("L263002"))
            .thenReturn(Optional.of(record(11L, "L263002", "Someone Else")));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.update(10L, request("L263002", null)));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void getRejectsUnknownRecord() {
        when(students.findById(99L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.get(99L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void listTrimsFiltersAndMapsPage() {
        Page<StudentRecord> page = new PageImpl<>(
            List.of(record(10L, "L261001", "Rahim Uddin")), PageRequest.of(0, 10), 1);
        when(students.search(eq(1L), eq("27"), eq("Autumn-2026"), eq("rahim"), any()))
            .thenReturn(page);

        Page<StudentRecordResponse> result = service.list(
            1L, " 27 ", " Autumn-2026 ", " rahim ", PageRequest.of(0, 10));

        assertEquals(1, result.getTotalElements());
        assertEquals("L261001", result.getContent().get(0).studentId());
        assertEquals("Law", result.getContent().get(0).departmentName());
    }

    @Test
    void createRejectsIdPrefixFromAnotherDepartment() {
        Department cse = new Department();
        cse.setId(2L);
        cse.setName("Computer Science & Engineering");
        cse.setCode("CSE");
        when(departments.findById(2L)).thenReturn(Optional.of(cse));

        StudentRecordRequest request = new StudentRecordRequest("ET251042", "EEE Student", 2L,
            null, null, null, null, null, null);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("does not match department CSE"));
        assertTrue(ex.getReason().contains("expected C"));
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void createRejectsMalformedStudentId() {
        when(departments.findById(1L)).thenReturn(Optional.of(law));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request("L999001", null)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("Invalid student ID format"));
    }

    @Test
    void createAcceptsVariantPrefix() {
        Department ete = new Department();
        ete.setId(3L);
        ete.setName("Electronic & Telecommunication Engineering");
        ete.setCode("ETE");
        when(students.existsByStudentId("TE251015")).thenReturn(false);
        when(departments.findById(3L)).thenReturn(Optional.of(ete));
        when(students.save(any(StudentRecord.class))).thenAnswer(invocation -> invocation.getArgument(0));

        StudentRecordRequest request = new StudentRecordRequest("te251015", "ETE Student", 3L,
            null, null, null, null, null, null);
        StudentRecordResponse response = service.create(request);

        assertEquals("TE251015", response.studentId());
        assertEquals("ETE", response.departmentCode());
        // Year/session derived from the ID when omitted.
        assertEquals(2025, response.admissionYear());
        assertEquals("Spring", response.academicSession());
        assertEquals("ETE Spring 2025", response.batch());
    }

    @Test
    void createRejectsOverlongStudentId() {
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request("L2610012345678901234", null)));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("Invalid student ID format"));
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void createRejectsNumberOnlyStudentId() {
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request("261090", null)));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("department prefix"));
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void createRejectsFutureAdmissionYear() {
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        int future = java.time.LocalDate.now().getYear() + 1;
        StudentRecordRequest request = new StudentRecordRequest("L261001", "New Student", 1L,
            null, "Spring", null, null, future, null);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("Admission year must be between 2015 and"));
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void createRejectsAdmissionYearMismatchingId() {
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        StudentRecordRequest request = new StudentRecordRequest("L251001", "New Student", 1L,
            null, "Spring", null, null, 2026, null);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("does not match student ID"));
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void createRejectsMissingAdmissionYearAndSession() {
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        StudentRecordRequest request = new StudentRecordRequest("L261001", "New Student", 1L,
            null, "  ", null, null, 1800, null);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void deleteUnlinkedRecord() {
        StudentRecord existing = record(10L, "L261001", "Wrong Entry");
        when(students.findById(10L)).thenReturn(Optional.of(existing));
        service.delete(10L);
        verify(students).delete(existing);
    }

    @Test
    void deleteLinkedRecordBlocked() {
        StudentRecord existing = record(10L, "L261001", "Linked");
        com.lims.entity.Member member = new com.lims.entity.Member();
        member.setId(5L);
        existing.setMember(member);
        when(students.findById(10L)).thenReturn(Optional.of(existing));
        when(jdbc.queryForObject(anyString(), eq(Long.class), eq(5L))).thenReturn(0L);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.delete(10L));
        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertTrue(ex.getReason().contains("Unlink"));
        verify(students, never()).delete(any(StudentRecord.class));
    }

    @Test
    void deleteWithActiveLoanBlocked() {
        StudentRecord existing = record(10L, "L261001", "Borrower");
        com.lims.entity.Member member = new com.lims.entity.Member();
        member.setId(5L);
        existing.setMember(member);
        when(students.findById(10L)).thenReturn(Optional.of(existing));
        when(jdbc.queryForObject(contains("borrowings"), eq(Long.class), eq(5L)))
            .thenReturn(1L, 0L);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.delete(10L));
        assertTrue(ex.getReason().contains("active loan"));
        verify(students, never()).delete(any(StudentRecord.class));
    }

    @Test
    void updateRejectsChangingToMismatchedId() {
        StudentRecord existing = record(10L, "L261001", "Old Name");
        when(students.findById(10L)).thenReturn(Optional.of(existing));
        when(departments.findById(1L)).thenReturn(Optional.of(law));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.update(10L, request("C251040", null)));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("does not match department LAW"));
    }

    @Test
    void createAcceptsEeeIdWithEPrefix() {
        // Real EEE records carry E... IDs (e.g. E251070), not only ET...
        Department eee = new Department();
        eee.setId(4L);
        eee.setName("Electrical & Electronic Engineering");
        eee.setCode("EEE");
        when(students.existsByStudentId("E251042")).thenReturn(false);
        when(departments.findById(4L)).thenReturn(Optional.of(eee));
        when(students.save(any(StudentRecord.class))).thenAnswer(invocation -> invocation.getArgument(0));

        StudentRecordRequest request = new StudentRecordRequest("E251042", "EEE Student", 4L,
            "EEE-59", "Spring", null, null, 2025, null);
        StudentRecordResponse response = service.create(request);

        assertEquals("E251042", response.studentId());
        assertEquals("EEE", response.departmentCode());
        assertEquals("EEE-59", response.batch());
    }

}
