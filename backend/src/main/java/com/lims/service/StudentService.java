package com.lims.service;

import com.lims.dto.StudentRecordRequest;
import com.lims.dto.StudentRecordResponse;
import com.lims.exception.CodedResponseStatusException;
import com.lims.entity.Department;
import com.lims.entity.Member;
import com.lims.entity.StudentRecord;
import com.lims.repository.DepartmentRepository;
import com.lims.repository.MemberRepository;
import com.lims.repository.StudentRecordRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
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
    private final MemberRepository members;
    private final JdbcTemplate jdbc;

    public StudentService(StudentRecordRepository students, DepartmentRepository departments,
                          MemberRepository members, JdbcTemplate jdbc) {
        this.students = students;
        this.departments = departments;
        this.members = members;
        this.jdbc = jdbc;
    }

    public StudentRecordResponse create(StudentRecordRequest request) {
        String studentId = StudentIdValidator.normalize(request.studentId());
        Department department = getDepartment(request.departmentId());
        String idError = StudentIdValidator.validate(studentId, department.getCode());
        if (idError != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, idError);
        }
        if (students.existsByStudentId(studentId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Student ID already exists: " + studentId);
        }
        StudentRecord record = new StudentRecord();
        apply(record, request, studentId, true);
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
        String studentId = StudentIdValidator.normalize(request.studentId());
        Department department = getDepartment(request.departmentId());
        // Validate only when the ID or department actually changes, so
        // editing an existing record is never blocked by a legacy ID.
        boolean idOrDepartmentChanged = !studentId.equalsIgnoreCase(record.getStudentId())
            || record.getDepartment() == null
            || !department.getId().equals(record.getDepartment().getId());
        if (idOrDepartmentChanged) {
            String idError = StudentIdValidator.validate(studentId, department.getCode());
            if (idError != null) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, idError);
            }
        }
        if (!studentId.equals(record.getStudentId())) {
            students.findByStudentId(studentId)
                .filter(other -> !other.getId().equals(id))
                .ifPresent(other -> {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "Student ID already exists: " + studentId);
                });
        }
        apply(record, request, studentId, idOrDepartmentChanged);
        return toResponse(students.save(record));
    }

    /**
     * Explicitly connects a directory record to an EXISTING library member.
     * Linking never creates a user, never sets a password and never changes
     * roles - account creation stays with the member module, where the
     * librarian sets the credentials.
     */
    public StudentRecordResponse linkMember(Long studentRecordId, Long memberId) {
        StudentRecord record = getRecord(studentRecordId);
        if (record.getMember() != null) {
            throw new CodedResponseStatusException(HttpStatus.CONFLICT, "ALREADY_LINKED",
                "Student record is already linked to member " + record.getMember().getId()
                    + " - unlink it first");
        }
        if (memberId == null || memberId <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Member # is required - it is the small internal member number, "
                    + "not the student ID");
        }
        Member member = members.findById(memberId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Member #" + memberId + " not found. Member # is the small "
                    + "internal number (e.g. Member #12), not the student ID - "
                    + "if this student has no member account yet, create the "
                    + "member first and then link it"));
        students.findByMemberId(memberId)
            .ifPresent(other -> {
                throw new CodedResponseStatusException(HttpStatus.CONFLICT, "MEMBER_ALREADY_LINKED",
                    "Member " + memberId + " is already linked to student record " + other.getId());
            });
        record.setMember(member);
        return toResponse(students.save(record));
    }

    /**
     * Deletes a directory record (wrong entry, student left/died). Only the
     * student_records row is removed - never the member account or history.
     * A linked member must be unlinked first; active loans / unpaid fines
     * block deletion with an explanation.
     */
    public void delete(Long id) {
        StudentRecord record = getRecord(id);
        if (record.getMember() != null) {
            Long memberId = record.getMember().getId();
            long activeLoans = count("SELECT COUNT(*) FROM borrowings "
                + "WHERE member_id = ? AND return_date IS NULL", memberId);
            long unpaidFines = count("SELECT COUNT(*) FROM fines f "
                + "JOIN borrowings b ON b.borrowing_id = f.borrowing_id "
                + "WHERE b.member_id = ? AND f.fine_status IN ('UNPAID','PARTIALLY_PAID')",
                memberId);
            if (activeLoans > 0 || unpaidFines > 0) {
                throw new CodedResponseStatusException(HttpStatus.CONFLICT,
                    "STUDENT_HAS_OBLIGATIONS",
                    "Cannot delete " + record.getStudentId() + ": linked member has "
                        + activeLoans + " active loan(s) and " + unpaidFines
                        + " unpaid fine(s). Clear those first.");
            }
            throw new CodedResponseStatusException(HttpStatus.CONFLICT, "STUDENT_LINKED",
                "Cannot delete " + record.getStudentId()
                    + ": it is linked to member " + memberId
                    + ". Unlink the member first, then delete.");
        }
        students.delete(record);
    }

    private long count(String sql, Long memberId) {
        Long value = jdbc.queryForObject(sql, Long.class, memberId);
        return value == null ? 0 : value;
    }

    public StudentRecordResponse unlinkMember(Long studentRecordId) {
        StudentRecord record = getRecord(studentRecordId);
        if (record.getMember() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Student record is not linked to any member");
        }
        record.setMember(null);
        return toResponse(students.save(record));
    }

    private void apply(StudentRecord record, StudentRecordRequest request, String studentId,
                       boolean strictIdConsistency) {
        Department department = getDepartment(request.departmentId());
        // Admission year + session are mandatory so the batch is always
        // known; when a client omits them they are derived from the IIUC
        // ID itself (C251040 -> 2025, Spring) rather than stored blank.
        Integer admissionYear = request.admissionYear() != null
            ? request.admissionYear() : StudentIdValidator.admissionYearFromId(studentId);
        if (admissionYear == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Admission year is required");
        }
        int maxYear = LocalDate.now().getYear();
        if (admissionYear < 2015 || admissionYear > maxYear) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Admission year must be between 2015 and " + maxYear
                    + " (future admission years are not accepted)");
        }
        Integer idYear = StudentIdValidator.admissionYearFromId(studentId);
        if (strictIdConsistency && idYear != null && !idYear.equals(admissionYear)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Admission year " + admissionYear + " does not match student ID "
                    + studentId + " (ID year is " + idYear + ")");
        }
        String session = trimToNull(request.academicSession());
        if (session == null) {
            session = StudentIdValidator.sessionFromId(studentId);
        }
        if (session == null || !(session.toLowerCase().contains("spring")
                || session.toLowerCase().contains("autumn"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Admission session is required (Spring or Autumn)");
        }
        record.setStudentId(studentId);
        record.setFullName(request.fullName().trim());
        record.setDepartment(department);
        String batch = trimToNull(request.batch());
        if (batch == null) {
            String sessionWord = session.toLowerCase().contains("autumn") ? "Autumn" : "Spring";
            batch = department.getCode() + " " + sessionWord + " " + admissionYear;
        }
        record.setBatch(batch);
        record.setAcademicSession(session);
        String email = trimToNull(request.email());
        record.setEmail(email == null ? null : email.toLowerCase());
        record.setPhone(trimToNull(request.phone()));
        record.setAdmissionYear(admissionYear);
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
        var member = record.getMember();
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
            member == null ? null : member.getId(),
            member == null || member.getUser() == null ? null : member.getUser().getFullName(),
            member == null || member.getMemberType() == null ? null : member.getMemberType().getTypeName(),
            member == null ? null : member.getStatus(),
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
