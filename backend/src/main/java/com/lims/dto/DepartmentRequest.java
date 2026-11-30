package com.lims.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record DepartmentRequest(
    @NotBlank @Size(max = 120) String name,
    @NotBlank @Size(max = 20) String code,
    @Size(max = 255) String description
) {
}
