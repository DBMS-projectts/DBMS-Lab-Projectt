package com.lims.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record StudentRecordRequest(
    @NotBlank @Size(max = 30) String studentId,
    @NotBlank @Size(max = 150) String fullName,
    @NotNull Long departmentId,
    @Size(max = 30) String batch,
    @NotBlank @Size(max = 30) String academicSession,
    @Email @Size(max = 150) String email,
    @Size(max = 25) String phone,
    @NotNull @Min(2015) @Max(2100) Integer admissionYear,
    @Size(max = 20) String enrollmentStatus
) {
}
