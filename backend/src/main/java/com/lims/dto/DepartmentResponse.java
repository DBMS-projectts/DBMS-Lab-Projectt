package com.lims.dto;

import java.time.LocalDateTime;

public record DepartmentResponse(
    Long id,
    String name,
    String code,
    String description,
    String status,
    long studentCount,
    LocalDateTime createdAt,
    LocalDateTime updatedAt
) {
}
