package com.lims.dto;

import java.util.List;
import java.util.Map;

public record DepartmentAnalyticsResponse(
    long totalDepartments,
    long activeDepartments,
    long totalStudents,
    long linkedStudents,
    long unlinkedStudents,
    List<DepartmentStat> departments
) {
    public record DepartmentStat(
        Long departmentId,
        String code,
        String name,
        String status,
        long totalStudents,
        long linkedStudents,
        long unlinkedStudents,
        Map<String, Long> byEnrollmentStatus
    ) {
    }
}
