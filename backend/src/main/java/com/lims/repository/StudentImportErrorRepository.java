package com.lims.repository;

import com.lims.entity.StudentImportError;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface StudentImportErrorRepository extends JpaRepository<StudentImportError, Long> {
    List<StudentImportError> findByBatchIdOrderByRowNumberAsc(Long batchId);
}
