package com.lims.service;

import com.lims.dto.ImportBatchResponse;
import com.lims.dto.ImportPreviewResponse;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Staged import rules: preview validates and stages only - confirm is the
 * single step that writes to the directory; duplicates (in-file and
 * already-imported), unknown departments and bad values are reported per
 * row and never silently dropped.
 */
@ExtendWith(MockitoExtension.class)
class StudentImportServiceTest {
    @Mock private StudentImportBatchRepository batches;
    @Mock private StudentImportErrorRepository errors;
    @Mock private StudentImportRowRepository stagedRows;
    @Mock private StudentRecordRepository students;
    @Mock private DepartmentRepository departments;
    @Mock private UserRepository users;

    private StudentImportService service;
    private Department law;
    private Department cse;

    @BeforeEach
    void setUp() {
        service = new StudentImportService(new StudentFileParser(),
            batches, errors, stagedRows, students, departments, users);
        law = department(1L, "Law", "LAW");
        cse = department(2L, "Computer Science and Engineering", "CSE");
    }

    private Department department(long id, String name, String code) {
        Department department = new Department();
        department.setId(id);
        department.setName(name);
        department.setCode(code);
        department.setStatus("ACTIVE");
        return department;
    }

    private MockMultipartFile csv(String name, String content) {
        return new MockMultipartFile("file", name, "text/csv",
            content.getBytes(StandardCharsets.UTF_8));
    }

    private void stubPreviewBasics() {
        User user = new User();
        user.setId(1L);
        user.setEmail("librarian@lims.local");
        user.setFullName("Librarian");
        when(users.findByEmail("librarian@lims.local")).thenReturn(Optional.of(user));
        when(departments.findAll()).thenReturn(List.of(law, cse));
        when(batches.save(any(StudentImportBatch.class))).thenAnswer(invocation -> {
            StudentImportBatch batch = invocation.getArgument(0);
            if (batch.getId() == null) {
                batch.setId(100L);
            }
            return batch;
        });
    }

    @Test
    void previewStagesValidRowsOnly() {
        stubPreviewBasics();
        when(students.existsByStudentId(anyString())).thenReturn(false);
        String csv = "Student ID,Full Name,Department,Email,Session\n"
            + "L1,Rahim Uddin,LAW,rahim@example.com,Autumn-2026\n"
            + "L2,Ayesha Siddika,Computer Science and Engineering,,Autumn-2026\n";

        ImportPreviewResponse response = service.preview(
            csv("students.csv", csv), null, "librarian@lims.local");

        assertEquals(100L, response.batchId());
        assertEquals(2, response.totalRows());
        assertEquals(2, response.validRows());
        assertEquals(0, response.duplicateRows());
        assertEquals(0, response.skippedRows());
        assertTrue(response.errors().isEmpty());
        assertEquals(2, response.previewRows().size());
        assertEquals("CSE", response.previewRows().get(1).departmentCode());
        assertNull(response.previewRows().get(1).email());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<StudentImportRow>> captor = ArgumentCaptor.forClass(List.class);
        verify(stagedRows).saveAll(captor.capture());
        assertEquals(2, captor.getValue().size());
        assertEquals("rahim@example.com", captor.getValue().get(0).getEmail());
        verify(students, never()).saveAll(anyList());
    }

    @Test
    void previewReportsDuplicatesAndRowErrors() {
        stubPreviewBasics();
        when(students.existsByStudentId(anyString())).thenReturn(false);
        when(students.existsByStudentId("L9")).thenReturn(true);
        String csv = "Student ID,Full Name,Department,Email\n"
            + "L1,Rahim Uddin,LAW,rahim@example.com\n"
            + "L1,Rahim Again,LAW,rahim2@example.com\n"
            + "L2,Bad Email,LAW,not-an-email\n"
            + "L3,No Dept,XXX,x@example.com\n"
            + "L4,,LAW,y@example.com\n"
            + "L9,Already There,LAW,z@example.com\n";

        ImportPreviewResponse response = service.preview(
            csv("students.csv", csv), null, "librarian@lims.local");

        assertEquals(6, response.totalRows());
        assertEquals(1, response.validRows());
        assertEquals(2, response.duplicateRows());
        assertEquals(5, response.skippedRows());
        assertEquals(5, response.errors().size());
        assertTrue(response.errors().stream()
            .anyMatch(e -> e.rowNumber() == 3 && e.message().contains("Duplicate student ID in this file")));
        assertTrue(response.errors().stream()
            .anyMatch(e -> e.rowNumber() == 4 && e.message().contains("Invalid email format")));
        assertTrue(response.errors().stream()
            .anyMatch(e -> e.rowNumber() == 5 && e.message().contains("Unknown department")));
        assertTrue(response.errors().stream()
            .anyMatch(e -> e.rowNumber() == 6 && e.message().contains("Full name is required")));
        assertTrue(response.errors().stream()
            .anyMatch(e -> e.rowNumber() == 7 && e.message().contains("already exists in the directory")));
        assertTrue(response.errors().stream().noneMatch(e -> e.message().contains("L1")
            || e.message().contains("L9") || e.message().contains("not-an-email")
            || e.message().contains("rahim")));
    }

    @Test
    void previewRejectsUnsupportedFileType() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.preview(csv("notes.txt", "a,b"), null, "librarian@lims.local"));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void previewRejectsFileWithoutRequiredColumns() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.preview(csv("x.csv", "Foo,Bar\n1,2\n"), null, "librarian@lims.local"));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        assertTrue(ex.getReason().contains("Could not map required field"));
    }

    @Test
    void previewHonoursExplicitColumnMapping() {
        stubPreviewBasics();
        when(students.existsByStudentId(anyString())).thenReturn(false);
        String csv = "Reg No,Student Name,Dept Code\nL7,Nusrat Jahan,LAW\n";
        String mapping = "{\"studentId\":\"Reg No\",\"fullName\":\"Student Name\",\"department\":\"Dept Code\"}";

        ImportPreviewResponse response = service.preview(
            csv("students.csv", csv), mapping, "librarian@lims.local");

        assertEquals(1, response.validRows());
        assertEquals("L7", response.previewRows().get(0).studentId());
    }

    @Test
    void previewMapsFistChoiceColumnToDepartment() {
        stubPreviewBasics();
        when(students.existsByStudentId(anyString())).thenReturn(false);
        // The real IIUC admission sheet misspells the column as "Fist Choice"
        // and carries the department's full name in it.
        String csv = "ID No,Name,Fist Choice\n"
            + "DEMO-C233001,Ariful Islam,Computer Science and Engineering\n";

        ImportPreviewResponse response = service.preview(
            csv("admission.csv", csv), null, "librarian@lims.local");

        assertEquals(1, response.validRows());
        assertEquals("CSE", response.previewRows().get(0).departmentCode());
    }

    @Test
    void previewRejectsOversizedFile() {
        byte[] big = new byte[(int) StudentImportService.MAX_FILE_BYTES + 1];
        MockMultipartFile file = new MockMultipartFile("file", "big.csv", "text/csv", big);
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.preview(file, null, "librarian@lims.local"));
        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    private StudentImportBatch batchWithStatus(String status) {
        StudentImportBatch batch = new StudentImportBatch();
        batch.setId(100L);
        batch.setFileName("students.csv");
        batch.setFileType("CSV");
        batch.setStatus(status);
        return batch;
    }

    private StudentImportRow stagedRow(String studentId) {
        StudentImportRow row = new StudentImportRow();
        row.setStudentId(studentId);
        row.setFullName("Student " + studentId);
        row.setDepartment(law);
        row.setEnrollmentStatus("ENROLLED");
        return row;
    }

    @Test
    void confirmImportsStagedRowsInOneCall() {
        StudentImportBatch batch = batchWithStatus("PREVIEW");
        when(batches.findById(100L)).thenReturn(Optional.of(batch));
        when(stagedRows.findByBatchIdOrderByRowNumberAsc(100L))
            .thenReturn(List.of(stagedRow("L1"), stagedRow("L2")));
        when(batches.save(any(StudentImportBatch.class))).thenAnswer(i -> i.getArgument(0));

        ImportBatchResponse response = service.confirm(100L);

        assertEquals("IMPORTED", response.status());
        assertEquals(2, response.importedRows());
        assertNotNull(response.confirmedAt());

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<StudentRecord>> captor = ArgumentCaptor.forClass(List.class);
        verify(students).saveAll(captor.capture());
        assertEquals(2, captor.getValue().size());
        assertEquals(100L, captor.getValue().get(0).getImportBatchId());
        verify(stagedRows).deleteByBatchId(100L);
    }

    @Test
    void confirmRejectsBatchThatIsNotAwaitingConfirmation() {
        when(batches.findById(100L)).thenReturn(Optional.of(batchWithStatus("IMPORTED")));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.confirm(100L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(students, never()).saveAll(anyList());
    }

    @Test
    void discardClearsStagingAndMarksBatch() {
        StudentImportBatch batch = batchWithStatus("PREVIEW");
        when(batches.findById(100L)).thenReturn(Optional.of(batch));
        when(batches.save(any(StudentImportBatch.class))).thenAnswer(i -> i.getArgument(0));

        ImportBatchResponse response = service.discard(100L);

        assertEquals("DISCARDED", response.status());
        verify(stagedRows).deleteByBatchId(100L);
        verify(students, never()).saveAll(anyList());
    }

    @Test
    void errorsCsvQuotesCellsWithCommas() {
        when(batches.findById(100L)).thenReturn(Optional.of(batchWithStatus("IMPORTED")));
        StudentImportError error = new StudentImportError();
        error.setRowNumber(3);
        error.setFieldName("email");
        error.setMessage("Unknown department, check mapping");
        when(errors.findByBatchIdOrderByRowNumberAsc(100L)).thenReturn(List.of(error));

        String csv = service.errorsCsv(100L);

        assertTrue(csv.startsWith("row_number,field,message\n"));
        assertTrue(csv.contains("3,email,\"Unknown department, check mapping\""));
        assertFalse(csv.contains("row_data"));
    }

    @Test
    void previewRejectsIiucIdFiledUnderWrongDepartment() {
        stubPreviewBasics();
        when(students.existsByStudentId(anyString())).thenReturn(false);
        String csv = "Student ID,Full Name,Department\n"
            + "et251042,EEE Student,CSE\n"
            + "c251040,CSE Student,CSE\n";

        ImportPreviewResponse response = service.preview(
            csv("students.csv", csv), null, "librarian@lims.local");

        assertEquals(1, response.validRows());
        assertEquals("C251040", response.previewRows().get(0).studentId());
        assertTrue(response.errors().stream()
            .anyMatch(e -> e.rowNumber() == 2 && e.field().equals("studentId")
                && e.message().contains("does not match department CSE")));
    }
}
