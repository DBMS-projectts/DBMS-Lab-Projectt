package com.lims.repository;

import com.lims.entity.StudentImportRow;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface StudentImportRowRepository extends JpaRepository<StudentImportRow, Long> {
    List<StudentImportRow> findByBatchIdOrderByRowNumberAsc(Long batchId);

    void deleteByBatchId(Long batchId);
}
