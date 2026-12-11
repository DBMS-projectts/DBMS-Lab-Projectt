package com.lims.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lims.dto.ImportBatchResponse;
import com.lims.dto.ImportPreviewResponse;
import com.lims.dto.ImportPreviewResponse.ImportErrorDto;
import com.lims.dto.ImportPreviewResponse.StagedRowDto;
import com.lims.entity.Department;
import com.lims.entity.StudentImportBatch;
import com.lims.entity.StudentImportError;
import com.lims.entity.StudentImportRow;
import com.lims.entity.StudentRecord;
import com.lims.entity.User;
import com.lims.repository.DepartmentRepository;
import com.lims.repository.StudentImportBatchRepository;
import com.lims.repository.StudentImportErrorRepository;
import com.lims.repository.StudentImportRowRepository;
import com.lims.repository.StudentRecordRepository;
import com.lims.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Two-step student import. Preview parses and validates the whole file and
 * stages the good rows - nothing reaches the directory until a librarian
 * confirms, and confirm inserts the staged rows in a single transaction,
 * so a failed confirm imports nothing. Every rejected row is kept as an
 * error record with its file row number; nothing is silently discarded.
 * File contents are never written to logs.
 */
@Service
@Transactional
public class StudentImportService {
    static final long MAX_FILE_BYTES = 5L * 1024 * 1024;
    static final int MAX_ROWS = 5000;
    private static final int PREVIEW_ROW_LIMIT = 20;
    private static final int ERROR_RESPONSE_LIMIT = 200;
    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final Pattern STUDENT_ID_PATTERN = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_-]*");
    private static final Set<String> ENROLLMENT_STATUSES =
        Set.of("ENROLLED", "GRADUATED", "DROPPED", "SUSPENDED");
    private static final List<String> FIELDS = List.of(
        "studentId", "fullName", "department", "batch", "academicSession",
        "email", "phone", "admissionYear", "enrollmentStatus");
    private static final Set<String> REQUIRED_FIELDS = Set.of("studentId", "fullName", "department");
    private static final Map<String, Set<String>> HEADER_ALIASES = Map.of(
        "studentId", Set.of("studentid", "id", "idno", "studentno", "cardnumber"),
        "fullName", Set.of("fullname", "name", "studentname"),
        "department", Set.of("department", "departmentcode", "dept", "departmentname",
            "fistchoice", "firstchoice"),
        "batch", Set.of("batch"),
        "academicSession", Set.of("academicsession", "session", "semester"),
        "email", Set.of("email", "emailaddress"),
        "phone", Set.of("phone", "mobile", "contact", "phonenumber"),
        "admissionYear", Set.of("admissionyear", "year"),
        "enrollmentStatus", Set.of("enrollmentstatus", "status"));

    private final StudentFileParser parser;
    private final StudentImportBatchRepository batches;
    private final StudentImportErrorRepository errors;
    private final StudentImportRowRepository stagedRows;
    private final StudentRecordRepository students;
    private final DepartmentRepository departments;
    private final UserRepository users;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public StudentImportService(StudentFileParser parser,
                                StudentImportBatchRepository batches,
                                StudentImportErrorRepository errors,
                                StudentImportRowRepository stagedRows,
                                StudentRecordRepository students,
                                DepartmentRepository departments,
                                UserRepository users) {
        this.parser = parser;
        this.batches = batches;
        this.errors = errors;
        this.stagedRows = stagedRows;
        this.students = students;
        this.departments = departments;
        this.users = users;
    }

    public ImportPreviewResponse preview(MultipartFile file, String mappingJson, String userEmail) {
        String fileType = validateFile(file);
        StudentFileParser.ParsedFile parsed;
        try {
            parsed = parser.parse(file, fileType);
        } catch (StudentFileParser.ParseException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, ex.getMessage());
        }
        if (parsed.headers().isEmpty() || parsed.headers().stream().allMatch(String::isBlank)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File is empty or has no header row");
        }
        if (parsed.rows().size() > MAX_ROWS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "File has more than " + MAX_ROWS + " data rows");
        }
        if (parsed.rows().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File contains no data rows");
        }
        Map<String, String> mapping = resolveMapping(parsed.headers(), mappingJson);
        User uploadedBy = users.findByEmail(userEmail)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Current user not found"));

        Map<String, Department> byCode = new HashMap<>();
        Map<String, Department> byName = new HashMap<>();
        for (Department department : departments.findAll()) {
            byCode.put(department.getCode().toUpperCase(), department);
            byName.put(department.getName().toLowerCase(), department);
        }
        Map<String, Integer> columnIndex = new HashMap<>();
        for (int i = 0; i < parsed.headers().size(); i++) {
            columnIndex.putIfAbsent(parsed.headers().get(i), i);
        }

        StudentImportBatch batch = new StudentImportBatch();
        batch.setFileName(file.getOriginalFilename());
        batch.setFileType(fileType);
        batch.setUploadedBy(uploadedBy);
        batch.setStatus("PREVIEW");
        batch = batches.save(batch);

        List<StudentImportError> errorRows = new ArrayList<>();
        List<StudentImportRow> staged = new ArrayList<>();
        Set<String> seenIds = new HashSet<>();
        Map<String, Integer> firstSeenRow = new HashMap<>();
        int duplicates = 0;

        for (int r = 0; r < parsed.rows().size(); r++) {
            List<String> row = parsed.rows().get(r);
            int rowNumber = r + 2; // header is file row 1
            if (row.stream().allMatch(String::isBlank)) {
                continue; // empty row: counted in total/skipped, not an error
            }
            Map<String, String> values = new HashMap<>();
            for (String field : FIELDS) {
                String header = mapping.get(field);
                values.put(field, header == null ? null : cell(row, columnIndex.get(header)));
            }
            List<ImportErrorDto> rowErrors = new ArrayList<>();
            boolean duplicate = validateRow(values, byCode, byName, seenIds, firstSeenRow, rowNumber, rowErrors);
            if (duplicate) {
                duplicates++;
            }
            if (!rowErrors.isEmpty()) {
                for (ImportErrorDto dto : rowErrors) {
                    StudentImportError error = new StudentImportError();
                    error.setBatch(batch);
                    error.setRowNumber(rowNumber);
                    error.setFieldName(dto.field());
                    error.setMessage(dto.message());
                    errorRows.add(error);
                }
                continue;
            }
            StudentImportRow stagedRow = new StudentImportRow();
            stagedRow.setBatch(batch);
            stagedRow.setRowNumber(rowNumber);
            stagedRow.setStudentId(values.get("studentId"));
            stagedRow.setFullName(values.get("fullName"));
            stagedRow.setDepartment(resolveDepartment(values.get("department"), byCode, byName));
            stagedRow.setBatchName(values.get("batch"));
            stagedRow.setAcademicSession(values.get("academicSession"));
            stagedRow.setEmail(values.get("email"));
            stagedRow.setPhone(values.get("phone"));
            stagedRow.setAdmissionYear(values.get("admissionYear") == null
                ? null : Integer.valueOf(values.get("admissionYear")));
            stagedRow.setEnrollmentStatus(
                values.get("enrollmentStatus") == null ? "ENROLLED" : values.get("enrollmentStatus"));
            staged.add(stagedRow);
        }

        errors.saveAll(errorRows);
        stagedRows.saveAll(staged);
        batch.setTotalRows(parsed.rows().size());
        batch.setValidRows(staged.size());
        batch.setDuplicateRows(duplicates);
        batch.setSkippedRows(parsed.rows().size() - staged.size());
        batches.save(batch);

        List<String> unmapped = new ArrayList<>();
        for (String header : parsed.headers()) {
            if (!mapping.containsValue(header)) {
                unmapped.add(header);
            }
        }
        List<StagedRowDto> previewRows = staged.stream().limit(PREVIEW_ROW_LIMIT)
            .map(row -> new StagedRowDto(row.getRowNumber(), row.getStudentId(), row.getFullName(),
                row.getDepartment().getCode(), row.getBatchName(), row.getAcademicSession(),
                row.getEmail(), row.getPhone(), row.getAdmissionYear(), row.getEnrollmentStatus()))
            .toList();
        List<ImportErrorDto> errorDtos = errorRows.stream().limit(ERROR_RESPONSE_LIMIT)
            .map(e -> new ImportErrorDto(e.getRowNumber(), e.getFieldName(), e.getMessage()))
            .toList();
        return new ImportPreviewResponse(batch.getId(), batch.getFileName(), fileType,
            parsed.headers(), mapping, unmapped, batch.getTotalRows(), batch.getValidRows(),
            duplicates, batch.getSkippedRows(), previewRows, errorDtos);
    }

    public ImportBatchResponse confirm(Long batchId) {
        StudentImportBatch batch = getBatch(batchId);
        if (!"PREVIEW".equals(batch.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Import batch is not awaiting confirmation (status: " + batch.getStatus() + ")");
        }
        List<StudentImportRow> staged = stagedRows.findByBatchIdOrderByRowNumberAsc(batchId);
        List<StudentRecord> records = new ArrayList<>();
        for (StudentImportRow row : staged) {
            StudentRecord record = new StudentRecord();
            record.setStudentId(row.getStudentId());
            record.setFullName(row.getFullName());
            record.setDepartment(row.getDepartment());
            // Admission year/session are mandatory in the directory; when
            // the file omits them, derive from the IIUC ID (YY + 1/3) so
            // existing import files keep working.
            Integer admissionYear = row.getAdmissionYear() != null
                ? row.getAdmissionYear()
                : StudentIdValidator.admissionYearFromId(row.getStudentId());
            String session = row.getAcademicSession() != null
                ? row.getAcademicSession()
                : StudentIdValidator.sessionFromId(row.getStudentId());
            String batchName = row.getBatchName();
            if (batchName == null && admissionYear != null && session != null
                    && row.getDepartment() != null) {
                batchName = row.getDepartment().getCode() + " " + session + " " + admissionYear;
            }
            record.setBatch(batchName);
            record.setAcademicSession(session);
            record.setEmail(row.getEmail());
            record.setPhone(row.getPhone());
            record.setAdmissionYear(admissionYear);
            record.setEnrollmentStatus(row.getEnrollmentStatus());
            record.setImportBatchId(batchId);
            records.add(record);
        }
        students.saveAll(records);
        stagedRows.deleteByBatchId(batchId);
        batch.setStatus("IMPORTED");
        batch.setImportedRows(records.size());
        batch.setConfirmedAt(LocalDateTime.now());
        return toBatchResponse(batches.save(batch));
    }

    public ImportBatchResponse discard(Long batchId) {
        StudentImportBatch batch = getBatch(batchId);
        if (!"PREVIEW".equals(batch.getStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Only a preview can be discarded (status: " + batch.getStatus() + ")");
        }
        stagedRows.deleteByBatchId(batchId);
        batch.setStatus("DISCARDED");
        return toBatchResponse(batches.save(batch));
    }

    @Transactional(readOnly = true)
    public List<ImportBatchResponse> history() {
        return batches.findAllByOrderByCreatedAtDesc().stream().map(this::toBatchResponse).toList();
    }

    @Transactional(readOnly = true)
    public ImportBatchResponse.Detail detail(Long batchId) {
        StudentImportBatch batch = getBatch(batchId);
        List<ImportErrorDto> errorDtos = errors.findByBatchIdOrderByRowNumberAsc(batchId).stream()
            .map(e -> new ImportErrorDto(e.getRowNumber(), e.getFieldName(), e.getMessage()))
            .toList();
        return new ImportBatchResponse.Detail(toBatchResponse(batch), errorDtos);
    }

    @Transactional(readOnly = true)
    public String errorsCsv(Long batchId) {
        getBatch(batchId);
        StringBuilder csv = new StringBuilder("row_number,field,message\n");
        for (StudentImportError error : errors.findByBatchIdOrderByRowNumberAsc(batchId)) {
            csv.append(error.getRowNumber()).append(',')
                .append(csvCell(error.getFieldName())).append(',')
                .append(csvCell(error.getMessage())).append('\n');
        }
        return csv.toString();
    }

    // ---- validation ------------------------------------------------------

    private boolean validateRow(Map<String, String> values,
                                Map<String, Department> byCode,
                                Map<String, Department> byName,
                                Set<String> seenIds,
                                Map<String, Integer> firstSeenRow,
                                int rowNumber,
                                List<ImportErrorDto> rowErrors) {
        boolean duplicate = false;
        String studentId = StudentIdValidator.normalize(values.get("studentId"));
        if (studentId != null) {
            values.put("studentId", studentId);
        }
        if (studentId == null) {
            rowErrors.add(new ImportErrorDto(rowNumber, "studentId", "Student ID is required"));
        } else if (studentId.length() > 30 || !STUDENT_ID_PATTERN.matcher(studentId).matches()) {
            rowErrors.add(new ImportErrorDto(rowNumber, "studentId", "Invalid student ID format"));
        } else {
            String key = studentId.toUpperCase();
            if (!seenIds.add(key)) {
                duplicate = true;
                rowErrors.add(new ImportErrorDto(rowNumber, "studentId",
                    "Duplicate student ID in this file (first seen at row " + firstSeenRow.get(key) + ")"));
            } else {
                firstSeenRow.put(key, rowNumber);
                if (students.existsByStudentId(studentId)) {
                    duplicate = true;
                    rowErrors.add(new ImportErrorDto(rowNumber, "studentId",
                        "Student ID already exists in the directory"));
                }
            }
        }
        if (values.get("fullName") == null) {
            rowErrors.add(new ImportErrorDto(rowNumber, "fullName", "Full name is required"));
        } else if (values.get("fullName").length() > 150) {
            rowErrors.add(new ImportErrorDto(rowNumber, "fullName", "Full name is longer than 150 characters"));
        }
        String departmentValue = values.get("department");
        Department department = departmentValue == null
            ? null : resolveDepartment(departmentValue, byCode, byName);
        if (departmentValue == null) {
            rowErrors.add(new ImportErrorDto(rowNumber, "department", "Department is required"));
        } else if (department == null) {
            rowErrors.add(new ImportErrorDto(rowNumber, "department",
                "Unknown department (use a department code or exact name)"));
        } else if (studentId != null) {
            String idError = StudentIdValidator.validatePrefixIfIiucFormat(
                studentId, department.getCode());
            if (idError != null) {
                rowErrors.add(new ImportErrorDto(rowNumber, "studentId", idError));
            }
        }
        String email = values.get("email");
        if (email != null) {
            if (!EMAIL_PATTERN.matcher(email).matches()) {
                rowErrors.add(new ImportErrorDto(rowNumber, "email", "Invalid email format"));
            } else {
                values.put("email", email.toLowerCase());
            }
        }
        String phone = values.get("phone");
        if (phone != null && phone.length() > 25) {
            rowErrors.add(new ImportErrorDto(rowNumber, "phone", "Phone is longer than 25 characters"));
        }
        for (String field : List.of("batch", "academicSession")) {
            String value = values.get(field);
            if (value != null && value.length() > 30) {
                rowErrors.add(new ImportErrorDto(rowNumber, field, field + " is longer than 30 characters"));
            }
        }
        String year = values.get("admissionYear");
        if (year != null) {
            try {
                int parsed = Integer.parseInt(year);
                if (parsed < 1950 || parsed > 2100) {
                    throw new NumberFormatException("out of range");
                }
            } catch (NumberFormatException ex) {
                rowErrors.add(new ImportErrorDto(rowNumber, "admissionYear",
                    "Invalid admission year"));
            }
        }
        String status = values.get("enrollmentStatus");
        if (status != null) {
            String normalized = status.toUpperCase();
            if (!ENROLLMENT_STATUSES.contains(normalized)) {
                rowErrors.add(new ImportErrorDto(rowNumber, "enrollmentStatus",
                    "Unknown enrollment status"));
            } else {
                values.put("enrollmentStatus", normalized);
            }
        }
        return duplicate;
    }

    private Department resolveDepartment(String value, Map<String, Department> byCode,
                                         Map<String, Department> byName) {
        if (value == null) {
            return null;
        }
        Department department = byCode.get(value.toUpperCase());
        return department != null ? department : byName.get(value.toLowerCase());
    }

    // ---- mapping ---------------------------------------------------------

    private Map<String, String> resolveMapping(List<String> headers, String mappingJson) {
        Map<String, String> mapping = new LinkedHashMap<>();
        if (mappingJson != null && !mappingJson.isBlank()) {
            Map<String, String> provided;
            try {
                provided = objectMapper.readValue(mappingJson, new TypeReference<Map<String, String>>() {
                });
            } catch (Exception ex) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Column mapping is not valid JSON");
            }
            for (Map.Entry<String, String> entry : provided.entrySet()) {
                if (!FIELDS.contains(entry.getKey())) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Unknown system field in mapping: " + entry.getKey());
                }
                if (!headers.contains(entry.getValue())) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Mapped column not found in the file: " + entry.getValue());
                }
                mapping.put(entry.getKey(), entry.getValue());
            }
        } else {
            for (String field : FIELDS) {
                for (String header : headers) {
                    if (HEADER_ALIASES.get(field).contains(normalizeHeader(header))) {
                        mapping.put(field, header);
                        break;
                    }
                }
            }
        }
        List<String> missing = new ArrayList<>();
        for (String required : REQUIRED_FIELDS) {
            if (!mapping.containsKey(required)) {
                missing.add(required);
            }
        }
        if (!missing.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Could not map required field(s) " + missing + " to the file columns " + headers
                    + " - upload again with an explicit column mapping");
        }
        return mapping;
    }

    private static String normalizeHeader(String header) {
        return header == null ? "" : header.toLowerCase().replaceAll("[^a-z0-9]", "");
    }

    // ---- helpers ---------------------------------------------------------

    private String validateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File is required");
        }
        if (file.getSize() > MAX_FILE_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File is larger than 5 MB");
        }
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase();
        if (name.endsWith(".csv")) {
            return "CSV";
        }
        if (name.endsWith(".xlsx")) {
            return "XLSX";
        }
        if (name.endsWith(".xls")) {
            return "XLS";
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
            "Unsupported file type - upload a .csv, .xls or .xlsx file");
    }

    private StudentImportBatch getBatch(Long batchId) {
        return batches.findById(batchId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Import batch not found"));
    }

    private ImportBatchResponse toBatchResponse(StudentImportBatch batch) {
        return new ImportBatchResponse(
            batch.getId(), batch.getFileName(), batch.getFileType(),
            batch.getUploadedBy() == null ? null : batch.getUploadedBy().getFullName(),
            batch.getStatus(), batch.getTotalRows(), batch.getValidRows(),
            batch.getImportedRows(), batch.getSkippedRows(), batch.getDuplicateRows(),
            batch.getCreatedAt(), batch.getConfirmedAt());
    }

    private static String cell(List<String> row, Integer index) {
        if (index == null || index >= row.size()) {
            return null;
        }
        String value = row.get(index);
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static String csvCell(String value) {
        if (value == null) {
            return "";
        }
        if (value.contains(",") || value.contains("\"") || value.contains("\n")) {
            return "\"" + value.replace("\"", "\"\"") + "\"";
        }
        return value;
    }
}
