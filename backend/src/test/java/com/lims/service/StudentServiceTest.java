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
        when(students.existsByStudentId("L999001")).thenReturn(false);
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        when(students.save(any(StudentRecord.class))).thenAnswer(invocation -> {
            StudentRecord record = invocation.getArgument(0);
            record.setId(10L);
            return record;
        });

        StudentRecordResponse response = service.create(request(" L999001 ", null));

        assertEquals("L999001", response.studentId());
        assertEquals("LAW", response.departmentCode());
        assertEquals("new@example.com", response.email());
        assertEquals("ENROLLED", response.enrollmentStatus());
        assertNull(response.memberId());
        assertNull(response.batch());
    }

    @Test
    void createRejectsDuplicateStudentId() {
        when(students.existsByStudentId("L999001")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request("L999001", null)));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void createRejectsUnknownDepartment() {
        when(students.existsByStudentId("L999001")).thenReturn(false);
        when(departments.findById(99L)).thenReturn(Optional.empty());

        StudentRecordRequest request = new StudentRecordRequest("L999001", "New", 99L,
            null, null, null, null, null, null);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void createRejectsUnknownEnrollmentStatus() {
        when(students.existsByStudentId("L999001")).thenReturn(false);
        when(departments.findById(1L)).thenReturn(Optional.of(law));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(request("L999001", "BROKEN")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(students, never()).save(any(StudentRecord.class));
    }

    @Test
    void updateAppliesChanges() {
        StudentRecord existing = record(10L, "L999001", "Old Name");
        when(students.findById(10L)).thenReturn(Optional.of(existing));
        when(departments.findById(1L)).thenReturn(Optional.of(law));
        when(students.save(existing)).thenReturn(existing);

        StudentRecordResponse response = service.update(10L, request("L999001", "GRADUATED"));

        assertEquals("New Student", response.fullName());
        assertEquals("GRADUATED", response.enrollmentStatus());
    }

    @Test
    void updateRejectsStudentIdTakenByAnotherRecord() {
        StudentRecord existing = record(10L, "L999001", "Old Name");
        when(students.findById(10L)).thenReturn(Optional.of(existing));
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
            List.of(record(10L, "L999001", "Rahim Uddin")), PageRequest.of(0, 10), 1);
        when(students.search(eq(1L), eq("27"), eq("Autumn-2026"), eq("rahim"), any()))
            .thenReturn(page);

        Page<StudentRecordResponse> result = service.list(
            1L, " 27 ", " Autumn-2026 ", " rahim ", PageRequest.of(0, 10));

        assertEquals(1, result.getTotalElements());
        assertEquals("L999001", result.getContent().get(0).studentId());
        assertEquals("Law", result.getContent().get(0).departmentName());
    }
}
