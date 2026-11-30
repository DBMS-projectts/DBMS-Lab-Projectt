package com.lims.entity;

import jakarta.persistence.*;

import java.time.LocalDateTime;

/**
 * One row of the university student directory. A directory record is NOT a
 * login account: it carries no credentials and only becomes connected to
 * the library when a librarian explicitly links it to a Member.
 */
@Entity
@Table(name = "student_records")
public class StudentRecord {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "student_record_id")
    private Long id;

    @Column(name = "student_id", nullable = false, unique = true, length = 30)
    private String studentId;

    @Column(name = "full_name", nullable = false, length = 150)
    private String fullName;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "department_id", nullable = false)
    private Department department;

    @Column(length = 30)
    private String batch;

    @Column(name = "academic_session", length = 30)
    private String academicSession;

    @Column(length = 150)
    private String email;

    @Column(length = 25)
    private String phone;

    @Column(name = "admission_year")
    private Integer admissionYear;

    @Column(name = "enrollment_status", nullable = false, length = 20)
    private String enrollmentStatus = "ENROLLED";

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "member_id")
    private Member member;

    @Column(name = "import_batch_id")
    private Long importBatchId;

    @Column(name = "created_at", insertable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", insertable = false, updatable = false)
    private LocalDateTime updatedAt;

    public Long getId() { return id; }
    public String getStudentId() { return studentId; }
    public String getFullName() { return fullName; }
    public Department getDepartment() { return department; }
    public String getBatch() { return batch; }
    public String getAcademicSession() { return academicSession; }
    public String getEmail() { return email; }
    public String getPhone() { return phone; }
    public Integer getAdmissionYear() { return admissionYear; }
    public String getEnrollmentStatus() { return enrollmentStatus; }
    public Member getMember() { return member; }
    public Long getImportBatchId() { return importBatchId; }
    public LocalDateTime getCreatedAt() { return createdAt; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }

    public void setId(Long id) { this.id = id; }
    public void setStudentId(String studentId) { this.studentId = studentId; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public void setDepartment(Department department) { this.department = department; }
    public void setBatch(String batch) { this.batch = batch; }
    public void setAcademicSession(String academicSession) { this.academicSession = academicSession; }
    public void setEmail(String email) { this.email = email; }
    public void setPhone(String phone) { this.phone = phone; }
    public void setAdmissionYear(Integer admissionYear) { this.admissionYear = admissionYear; }
    public void setEnrollmentStatus(String enrollmentStatus) { this.enrollmentStatus = enrollmentStatus; }
    public void setMember(Member member) { this.member = member; }
    public void setImportBatchId(Long importBatchId) { this.importBatchId = importBatchId; }
    public void setCreatedAt(LocalDateTime createdAt) { this.createdAt = createdAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
