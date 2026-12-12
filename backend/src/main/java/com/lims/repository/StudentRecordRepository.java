package com.lims.repository;

import com.lims.entity.StudentRecord;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Optional;

public interface StudentRecordRepository extends JpaRepository<StudentRecord, Long> {
    Optional<StudentRecord> findByStudentId(String studentId);

    boolean existsByStudentId(String studentId);

    long countByDepartmentId(Long departmentId);

    Optional<StudentRecord> findByMemberId(Long memberId);

    long countByMemberIsNotNull();

    long countByMemberIsNull();

    java.util.List<StudentRecord> findByEnrollmentStatusAndAdmissionYearLessThanEqual(
        String enrollmentStatus, Integer admissionYear);

    @Query("SELECT s.department.id, s.enrollmentStatus, COUNT(s) FROM StudentRecord s "
        + "GROUP BY s.department.id, s.enrollmentStatus")
    java.util.List<Object[]> countGroupedByDepartmentAndStatus();

    @Query("SELECT s.department.id, COUNT(s) FROM StudentRecord s "
        + "WHERE s.member IS NOT NULL GROUP BY s.department.id")
    java.util.List<Object[]> countLinkedByDepartment();

    @Query(value = """
        SELECT s FROM StudentRecord s
        LEFT JOIN FETCH s.department
        LEFT JOIN FETCH s.member m
        LEFT JOIN FETCH m.user
        LEFT JOIN FETCH m.memberType
        WHERE (:departmentId IS NULL OR s.department.id = :departmentId)
          AND (:batch IS NULL OR s.batch = :batch)
          AND (:session IS NULL OR s.academicSession = :session)
          AND (:q IS NULL OR LOCATE(LOWER(:q), LOWER(s.fullName)) > 0
               OR LOCATE(LOWER(:q), LOWER(s.studentId)) > 0
               OR (s.email IS NOT NULL AND LOCATE(LOWER(:q), LOWER(s.email)) > 0))
        """, countQuery = """
        SELECT COUNT(s) FROM StudentRecord s
        WHERE (:departmentId IS NULL OR s.department.id = :departmentId)
          AND (:batch IS NULL OR s.batch = :batch)
          AND (:session IS NULL OR s.academicSession = :session)
          AND (:q IS NULL OR LOCATE(LOWER(:q), LOWER(s.fullName)) > 0
               OR LOCATE(LOWER(:q), LOWER(s.studentId)) > 0
               OR (s.email IS NOT NULL AND LOCATE(LOWER(:q), LOWER(s.email)) > 0))
        """)
    Page<StudentRecord> search(@Param("departmentId") Long departmentId,
                               @Param("batch") String batch,
                               @Param("session") String session,
                               @Param("q") String q,
                               Pageable pageable);
}
