package com.lims.service;

import com.lims.dto.DepartmentAnalyticsResponse;
import com.lims.dto.DepartmentAnalyticsResponse.DepartmentStat;
import com.lims.entity.Department;
import com.lims.repository.DepartmentRepository;
import com.lims.repository.StudentRecordRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DepartmentAnalyticsServiceTest {
    @Mock private DepartmentRepository departments;
    @Mock private StudentRecordRepository students;

    private DepartmentAnalyticsService service;

    @BeforeEach
    void setUp() {
        service = new DepartmentAnalyticsService(departments, students);
    }

    private Department department(long id, String code, String status) {
        Department department = new Department();
        department.setId(id);
        department.setName(code + " Department");
        department.setCode(code);
        department.setStatus(status);
        return department;
    }

    @Test
    void assemblesTotalsAndPerDepartmentStats() {
        when(departments.findAll()).thenReturn(List.of(
            department(1L, "LAW", "ACTIVE"),
            department(2L, "CSE", "ACTIVE"),
            department(3L, "EEE", "INACTIVE")));
        when(students.count()).thenReturn(5L);
        when(students.countByMemberIsNotNull()).thenReturn(2L);
        when(students.countByMemberIsNull()).thenReturn(3L);
        when(students.countGroupedByDepartmentAndStatus()).thenReturn(List.<Object[]>of(
            new Object[]{1L, "ENROLLED", 3L},
            new Object[]{1L, "GRADUATED", 1L},
            new Object[]{2L, "ENROLLED", 1L}));
        when(students.countLinkedByDepartment()).thenReturn(List.<Object[]>of(
            new Object[]{1L, 2L}));

        DepartmentAnalyticsResponse response = service.analytics();

        assertEquals(3, response.totalDepartments());
        assertEquals(2, response.activeDepartments());
        assertEquals(5, response.totalStudents());
        assertEquals(2, response.linkedStudents());
        assertEquals(3, response.unlinkedStudents());

        DepartmentStat law = response.departments().get(0);
        assertEquals(4, law.totalStudents());
        assertEquals(2, law.linkedStudents());
        assertEquals(2, law.unlinkedStudents());
        assertEquals(Map.of("ENROLLED", 3L, "GRADUATED", 1L), law.byEnrollmentStatus());

        DepartmentStat cse = response.departments().get(1);
        assertEquals(1, cse.totalStudents());
        assertEquals(0, cse.linkedStudents());
        assertEquals(1, cse.unlinkedStudents());

        DepartmentStat eee = response.departments().get(2);
        assertEquals(0, eee.totalStudents());
        assertTrue(eee.byEnrollmentStatus().isEmpty());
    }
}
