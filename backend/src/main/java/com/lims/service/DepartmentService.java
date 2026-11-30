package com.lims.service;

import com.lims.dto.DepartmentRequest;
import com.lims.dto.DepartmentResponse;
import com.lims.entity.Department;
import com.lims.repository.DepartmentRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Academic departments for the university-wide patron directory. Codes are
 * the stable identifier used by import files, so they are stored upper-case
 * and must stay unique; a department is deactivated, never deleted, so
 * student records can never lose their department.
 */
@Service
@Transactional
public class DepartmentService {
    private final DepartmentRepository departments;
    private final JdbcTemplate jdbc;

    public DepartmentService(DepartmentRepository departments, JdbcTemplate jdbc) {
        this.departments = departments;
        this.jdbc = jdbc;
    }

    public DepartmentResponse create(DepartmentRequest request) {
        String code = normalizeCode(request.code());
        if (departments.existsByCode(code)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Department code already exists: " + code);
        }
        Department department = new Department();
        department.setName(request.name().trim());
        department.setCode(code);
        department.setDescription(trimToNull(request.description()));
        department.setStatus("ACTIVE");
        return toResponse(departments.save(department), 0);
    }

    @Transactional(readOnly = true)
    public List<DepartmentResponse> list(String search) {
        List<Department> found = (search == null || search.isBlank())
            ? departments.findAll()
            : departments.findByNameContainingIgnoreCaseOrCodeContainingIgnoreCase(search.trim(), search.trim());
        Map<Long, Long> counts = studentCounts();
        return found.stream().map(d -> toResponse(d, counts.getOrDefault(d.getId(), 0L))).toList();
    }

    @Transactional(readOnly = true)
    public DepartmentResponse get(Long id) {
        return toResponse(getDepartment(id), studentCounts().getOrDefault(id, 0L));
    }

    public DepartmentResponse update(Long id, DepartmentRequest request) {
        Department department = getDepartment(id);
        String code = normalizeCode(request.code());
        departments.findByCode(code)
            .filter(other -> !other.getId().equals(id))
            .ifPresent(other -> {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Department code already exists: " + code);
            });
        department.setName(request.name().trim());
        department.setCode(code);
        department.setDescription(trimToNull(request.description()));
        return toResponse(departments.save(department), studentCounts().getOrDefault(id, 0L));
    }

    public DepartmentResponse activate(Long id) {
        return setStatus(id, "ACTIVE");
    }

    public DepartmentResponse deactivate(Long id) {
        return setStatus(id, "INACTIVE");
    }

    private DepartmentResponse setStatus(Long id, String status) {
        Department department = getDepartment(id);
        department.setStatus(status);
        return toResponse(departments.save(department), studentCounts().getOrDefault(id, 0L));
    }

    private Department getDepartment(Long id) {
        return departments.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Department not found"));
    }

    private Map<Long, Long> studentCounts() {
        Map<Long, Long> counts = new HashMap<>();
        jdbc.queryForList(
                "SELECT department_id, COUNT(*) AS student_count FROM student_records GROUP BY department_id")
            .forEach(row -> counts.put(
                ((Number) row.get("department_id")).longValue(),
                ((Number) row.get("student_count")).longValue()));
        return counts;
    }

    private DepartmentResponse toResponse(Department department, long studentCount) {
        return new DepartmentResponse(
            department.getId(),
            department.getName(),
            department.getCode(),
            department.getDescription(),
            department.getStatus(),
            studentCount,
            department.getCreatedAt(),
            department.getUpdatedAt()
        );
    }

    private static String normalizeCode(String code) {
        return code == null ? "" : code.trim().toUpperCase();
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
