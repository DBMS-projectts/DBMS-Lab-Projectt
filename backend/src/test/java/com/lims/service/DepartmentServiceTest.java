package com.lims.service;

import com.lims.dto.DepartmentRequest;
import com.lims.dto.DepartmentResponse;
import com.lims.entity.Department;
import com.lims.repository.DepartmentRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Department rules for the patron directory: codes are unique and stored
 * upper-case, departments deactivate instead of deleting, and list
 * responses carry the live student count per department.
 */
@ExtendWith(MockitoExtension.class)
class DepartmentServiceTest {
    @Mock private DepartmentRepository departments;
    @Mock private JdbcTemplate jdbc;

    @InjectMocks private DepartmentService service;

    private Department department(long id, String name, String code) {
        Department department = new Department();
        department.setId(id);
        department.setName(name);
        department.setCode(code);
        department.setStatus("ACTIVE");
        return department;
    }

    @Test
    void createNormalizesCodeAndDefaultsActive() {
        when(departments.existsByCode("LAW")).thenReturn(false);
        when(departments.save(any(Department.class))).thenAnswer(invocation -> {
            Department department = invocation.getArgument(0);
            department.setId(1L);
            return department;
        });

        DepartmentResponse response = service.create(
            new DepartmentRequest(" Law ", " law ", " Department of Law "));

        assertEquals("Law", response.name());
        assertEquals("LAW", response.code());
        assertEquals("Department of Law", response.description());
        assertEquals("ACTIVE", response.status());
        assertEquals(0, response.studentCount());
    }

    @Test
    void createRejectsDuplicateCode() {
        when(departments.existsByCode("LAW")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(new DepartmentRequest("Law", "LAW", null)));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(departments, never()).save(any(Department.class));
    }

    @Test
    void listIncludesStudentCounts() {
        when(departments.findAll()).thenReturn(List.of(
            department(1L, "Law", "LAW"), department(2L, "CSE", "CSE")));
        when(jdbc.queryForList(anyString())).thenReturn(List.of(
            Map.<String, Object>of("department_id", 1L, "student_count", 5L)));

        List<DepartmentResponse> result = service.list(null);

        assertEquals(2, result.size());
        assertEquals(5, result.get(0).studentCount());
        assertEquals(0, result.get(1).studentCount());
    }

    @Test
    void getRejectsUnknownDepartment() {
        when(departments.findById(99L)).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.get(99L));

        assertEquals(HttpStatus.NOT_FOUND, ex.getStatusCode());
    }

    @Test
    void updateAppliesChangesWhenCodeIsFree() {
        Department existing = department(1L, "Law", "LAW");
        when(departments.findById(1L)).thenReturn(Optional.of(existing));
        when(departments.findByCode("LLB")).thenReturn(Optional.empty());
        when(departments.save(existing)).thenReturn(existing);
        when(jdbc.queryForList(anyString())).thenReturn(List.of());

        DepartmentResponse response = service.update(1L,
            new DepartmentRequest("Law (LLB)", "llb", null));

        assertEquals("Law (LLB)", response.name());
        assertEquals("LLB", response.code());
        assertNull(response.description());
    }

    @Test
    void updateRejectsCodeTakenByAnotherDepartment() {
        Department existing = department(1L, "Law", "LAW");
        when(departments.findById(1L)).thenReturn(Optional.of(existing));
        when(departments.findByCode("CSE")).thenReturn(Optional.of(department(2L, "CSE", "CSE")));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.update(1L, new DepartmentRequest("Law", "CSE", null)));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(departments, never()).save(any(Department.class));
    }

    @Test
    void deactivateSetsInactiveAndActivateRestores() {
        Department existing = department(1L, "Law", "LAW");
        when(departments.findById(1L)).thenReturn(Optional.of(existing));
        when(departments.save(existing)).thenReturn(existing);
        when(jdbc.queryForList(anyString())).thenReturn(List.of());

        assertEquals("INACTIVE", service.deactivate(1L).status());
        assertEquals("ACTIVE", service.activate(1L).status());
    }
}
