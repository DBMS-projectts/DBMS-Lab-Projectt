package com.lims.entity;

import jakarta.persistence.*;

@Entity
@Table(name = "student_import_errors")
public class StudentImportError {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "error_id")
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "batch_id", nullable = false)
    private StudentImportBatch batch;

    @Column(name = "row_number", nullable = false)
    private int rowNumber;

    @Column(name = "field_name", length = 60)
    private String fieldName;

    @Column(nullable = false, length = 500)
    private String message;

    @Column(name = "row_data", length = 1000)
    private String rowData;

    public Long getId() { return id; }
    public StudentImportBatch getBatch() { return batch; }
    public int getRowNumber() { return rowNumber; }
    public String getFieldName() { return fieldName; }
    public String getMessage() { return message; }
    public String getRowData() { return rowData; }

    public void setId(Long id) { this.id = id; }
    public void setBatch(StudentImportBatch batch) { this.batch = batch; }
    public void setRowNumber(int rowNumber) { this.rowNumber = rowNumber; }
    public void setFieldName(String fieldName) { this.fieldName = fieldName; }
    public void setMessage(String message) { this.message = message; }
    public void setRowData(String rowData) { this.rowData = rowData; }
}
