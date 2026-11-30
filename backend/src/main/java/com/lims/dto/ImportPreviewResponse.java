package com.lims.dto;

import java.util.List;
import java.util.Map;

public record ImportPreviewResponse(
    Long batchId,
    String fileName,
    String fileType,
    List<String> headers,
    Map<String, String> mapping,
    List<String> unmappedColumns,
    int totalRows,
    int validRows,
    int duplicateRows,
    int skippedRows,
    List<StagedRowDto> previewRows,
    List<ImportErrorDto> errors
) {
    public record StagedRowDto(
        int rowNumber,
        String studentId,
        String fullName,
        String departmentCode,
        String batch,
        String academicSession,
        String email,
        String phone,
        Integer admissionYear,
        String enrollmentStatus
    ) {
    }

    public record ImportErrorDto(
        int rowNumber,
        String field,
        String message
    ) {
    }
}
