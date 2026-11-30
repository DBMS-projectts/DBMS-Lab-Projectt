package com.lims.service;

import com.lims.dto.DepartmentAnalyticsResponse;
import com.lims.dto.DepartmentAnalyticsResponse.DepartmentStat;
import com.lims.entity.Department;
import com.lims.repository.DepartmentRepository;
import com.lims.repository.StudentRecordRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Read-only department analytics for the patron module: how many directory
 * students each department has, how many of them are linked to a library
 * member, and the enrollment-status mix. Counts come from grouped queries
 * over student_records; departments with no students report zeros.
 */
@Service
@Transactional(readOnly = true)
public class DepartmentAnalyticsService {
    private final DepartmentRepository departments;
    private final StudentRecordRepository students;

    public DepartmentAnalyticsService(DepartmentRepository departments,
                                      StudentRecordRepository students) {
        this.departments = departments;
        this.students = students;
    }

    public DepartmentAnalyticsResponse analytics() {
        List<Department> all = departments.findAll();

        Map<Long, Map<String, Long>> statusByDepartment = new HashMap<>();
        Map<Long, Long> totalByDepartment = new HashMap<>();
        for (Object[] row : students.countGroupedByDepartmentAndStatus()) {
            Long departmentId = (Long) row[0];
            String status = (String) row[1];
            long count = ((Number) row[2]).longValue();
            statusByDepartment.computeIfAbsent(departmentId, k -> new LinkedHashMap<>())
                .put(status, count);
            totalByDepartment.merge(departmentId, count, Long::sum);
        }
        Map<Long, Long> linkedByDepartment = new HashMap<>();
        for (Object[] row : students.countLinkedByDepartment()) {
            linkedByDepartment.put((Long) row[0], ((Number) row[1]).longValue());
        }

        List<DepartmentStat> stats = new ArrayList<>();
        for (Department department : all) {
            long total = totalByDepartment.getOrDefault(department.getId(), 0L);
            long linked = linkedByDepartment.getOrDefault(department.getId(), 0L);
            stats.add(new DepartmentStat(
                department.getId(), department.getCode(), department.getName(),
                department.getStatus(), total, linked, total - linked,
                statusByDepartment.getOrDefault(department.getId(), Map.of())));
        }

        long active = all.stream().filter(d -> "ACTIVE".equals(d.getStatus())).count();
        return new DepartmentAnalyticsResponse(
            all.size(), active, students.count(),
            students.countByMemberIsNotNull(), students.countByMemberIsNull(), stats);
    }
}
