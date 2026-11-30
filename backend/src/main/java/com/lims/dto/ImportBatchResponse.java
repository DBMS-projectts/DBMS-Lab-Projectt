package com.lims.dto;

import java.time.LocalDateTime;
import java.util.List;

public record ImportBatchResponse(
    Long id,
    String fileName,
    String fileType,
    String uploadedBy,
    String status,
    int totalRows,
    int validRows,
    int importedRows,
    int skippedRows,
    int duplicateRows,
    LocalDateTime createdAt,
    LocalDateTime confirmedAt
) {
    public record Detail(
        ImportBatchResponse batch,
        List<ImportPreviewResponse.ImportErrorDto> errors
    ) {
    }
}
