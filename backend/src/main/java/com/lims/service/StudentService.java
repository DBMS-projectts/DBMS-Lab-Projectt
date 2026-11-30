package com.lims.service;

import com.lims.dto.StudentRecordRequest;
import com.lims.dto.StudentRecordResponse;
import com.lims.entity.Department;
import com.lims.entity.StudentRecord;
import com.lims.repository.DepartmentRepository;
import com.lims.repository.StudentRecordRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.Set;

/**
 * The student directory: academic records for every department, kept
 * separate from library membership. Fields are stored only when the
 * source data or the librarian provides them - nothing is invented for
 * missing values (an email stays null until a real one is known).
 */
@Service
@Transactional
public class StudentService {
    private static final Set<String> ENROLLMENT_STATUSES =
        Set.of("ENROLLED", "GRADUATED", "DROPPED", "SUSPENDED");

    private final StudentRecordRepository students;
    private final DepartmentRepository departments;

    public StudentService(StudentRecordRepository students, DepartmentRepository departments) {
        this.students = students;
        this.departments = departments;
    }

    public StudentRecordResponse create(StudentRecordRequest request) {
        String studentId = request.studentId().trim();
        if (students.existsByStudentId(studentId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Student ID already exists: " + studentId);
        }
        StudentRecord record = new StudentRecord();
        apply(record, request, studentId);
        return toResponse(students.save(record));
    }

    @Transactional(readOnly = true)
    public Page<StudentRecordResponse> list(Long departmentId, String batch, String session,
                                            String q, Pageable pageable) {
        return students.search(departmentId, trimToNull(batch), trimToNull(session),
            trimToNull(q), pageable).map(this::toResponse);
    }

    @Transactional(readOnly = true)
    public StudentRecordResponse get(Long id) {
        return toResponse(getRecord(id));
    }

    public StudentRecordResponse update(Long id, StudentRecordRequest request) {
        StudentRecord record = getRecord(id);
        String studentId = request.studentId().trim();
        if (!studentId.equals(record.getStudentId())) {
            students.findByStudentId(studentId)
                .filter(other -> !other.getId().equals(id))
                .ifPresent(other -> {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Student ID already exists: " + studentId);
                });
        }
        apply(record, request, studentId);
        return toResponse(students.save(record));
    }

    private void apply(StudentRecord record, StudentRecordRequest request, String studentId) {
        record.setStudentId(studentId);
        record.setFullName(request.fullName().trim());
        record.setDepartment(getDepartment(request.departmentId()));
        record.setBatch(trimToNull(request.batch()));
        record.setAcademicSession(trimToNull(request.academicSession()));
        String email = trimToNull(request.email());
        record.setEmail(email == null ? null : email.toLowerCase());
        record.setPhone(trimToNull(request.phone()));
        record.setAdmissionYear(request.admissionYear());
        record.setEnrollmentStatus(normalizeStatus(request.enrollmentStatus()));
    }

    private Department getDepartment(Long departmentId) {
        return departments.findById(departmentId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Department not found: " + departmentId));
    }

    private StudentRecord getRecord(Long id) {
        return students.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Student record not found"));
    }

    private String normalizeStatus(String status) {
        if (status == null || status.isBlank()) {
            return "ENROLLED";
        }
        String normalized = status.trim().toUpperCase();
        if (!ENROLLMENT_STATUSES.contains(normalized)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Unknown enrollment status: " + status);
        }
        return normalized;
    }

    private StudentRecordResponse toResponse(StudentRecord record) {
        Department department = record.getDepartment();
        return new StudentRecordResponse(
            record.getId(),
            record.getStudentId(),
            record.getFullName(),
            department == null ? null : department.getId(),
            department == null ? null : department.getName(),
            department == null ? null : department.getCode(),
            record.getBatch(),
            record.getAcademicSession(),
            record.getEmail(),
            record.getPhone(),
            record.getAdmissionYear(),
            record.getEnrollmentStatus(),
            record.getMember() == null ? null : record.getMember().getId(),
            record.getImportBatchId(),
            record.getCreatedAt(),
            record.getUpdatedAt()
        );
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
