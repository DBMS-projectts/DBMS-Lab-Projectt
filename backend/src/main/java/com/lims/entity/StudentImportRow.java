package com.lims.entity;

import jakarta.persistence.*;

/**
 * A validated row staged by an import preview (migration 007). Confirm
 * moves staged rows into student_records; discard deletes them. A staged
 * row is never a directory record by itself.
 */
@Entity
@Table(name = "student_import_rows")
public class StudentImportRow {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "row_id")
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "batch_id", nullable = false)
    private StudentImportBatch batch;

    @Column(name = "row_number", nullable = false)
    private int rowNumber;

    @Column(name = "student_id", nullable = false, length = 30)
    private String studentId;

    @Column(name = "full_name", nullable = false, length = 150)
    private String fullName;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "department_id", nullable = false)
    private Department department;

    @Column(name = "batch", length = 30)
    private String batchName;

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

    public Long getId() { return id; }
    public StudentImportBatch getBatch() { return batch; }
    public int getRowNumber() { return rowNumber; }
    public String getStudentId() { return studentId; }
    public String getFullName() { return fullName; }
    public Department getDepartment() { return department; }
    public String getBatchName() { return batchName; }
    public String getAcademicSession() { return academicSession; }
    public String getEmail() { return email; }
    public String getPhone() { return phone; }
    public Integer getAdmissionYear() { return admissionYear; }
    public String getEnrollmentStatus() { return enrollmentStatus; }

    public void setId(Long id) { this.id = id; }
    public void setBatch(StudentImportBatch batch) { this.batch = batch; }
    public void setRowNumber(int rowNumber) { this.rowNumber = rowNumber; }
    public void setStudentId(String studentId) { this.studentId = studentId; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public void setDepartment(Department department) { this.department = department; }
    public void setBatchName(String batchName) { this.batchName = batchName; }
    public void setAcademicSession(String academicSession) { this.academicSession = academicSession; }
    public void setEmail(String email) { this.email = email; }
    public void setPhone(String phone) { this.phone = phone; }
    public void setAdmissionYear(Integer admissionYear) { this.admissionYear = admissionYear; }
    public void setEnrollmentStatus(String enrollmentStatus) { this.enrollmentStatus = enrollmentStatus; }
}
