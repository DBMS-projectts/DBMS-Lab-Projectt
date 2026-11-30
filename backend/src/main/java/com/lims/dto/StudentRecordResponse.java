package com.lims.dto;

import java.time.LocalDateTime;

public record StudentRecordResponse(
    Long id,
    String studentId,
    String fullName,
    Long departmentId,
    String departmentName,
    String departmentCode,
    String batch,
    String academicSession,
    String email,
    String phone,
    Integer admissionYear,
    String enrollmentStatus,
    Long memberId,
    Long importBatchId,
    LocalDateTime createdAt,
    LocalDateTime updatedAt
) {
}
