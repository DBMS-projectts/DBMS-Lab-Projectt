package com.lims.repository;

import com.lims.entity.StudentImportBatch;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface StudentImportBatchRepository extends JpaRepository<StudentImportBatch, Long> {
    List<StudentImportBatch> findAllByOrderByCreatedAtDesc();
}
