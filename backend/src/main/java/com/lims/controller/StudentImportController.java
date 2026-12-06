package com.lims.controller;

import com.lims.dto.ImportBatchResponse;
import com.lims.dto.ImportPreviewResponse;
import com.lims.service.StudentImportService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/imports/students")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class StudentImportController {
    private final StudentImportService importService;

    public StudentImportController(StudentImportService importService) {
        this.importService = importService;
    }

    @PostMapping("/preview")
    public ImportPreviewResponse preview(@RequestParam("file") MultipartFile file,
                                         @RequestParam(value = "mapping", required = false) String mapping,
                                         Authentication authentication) {
        return importService.preview(file, mapping, authentication.getName());
    }

    @PostMapping("/{batchId}/confirm")
    public ImportBatchResponse confirm(@PathVariable Long batchId) {
        return importService.confirm(batchId);
    }

    @PostMapping("/{batchId}/discard")
    public ImportBatchResponse discard(@PathVariable Long batchId) {
        return importService.discard(batchId);
    }

    @GetMapping("/batches")
    public List<ImportBatchResponse> history() {
        return importService.history();
    }

    @GetMapping("/batches/{batchId}")
    public ImportBatchResponse.Detail detail(@PathVariable Long batchId) {
        return importService.detail(batchId);
    }

    @GetMapping("/batches/{batchId}/errors.csv")
    public ResponseEntity<String> errorsCsv(@PathVariable Long batchId) {
        return ResponseEntity.status(HttpStatus.OK)
            .header(HttpHeaders.CONTENT_DISPOSITION,
                "attachment; filename=\"import-" + batchId + "-errors.csv\"")
            .contentType(MediaType.parseMediaType("text/csv"))
            .body(importService.errorsCsv(batchId));
    }
}
