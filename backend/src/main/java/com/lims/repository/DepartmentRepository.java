package com.lims.repository;

import com.lims.entity.Department;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DepartmentRepository extends JpaRepository<Department, Long> {
    Optional<Department> findByCode(String code);

    Optional<Department> findByNameIgnoreCase(String name);

    boolean existsByCode(String code);

    List<Department> findByNameContainingIgnoreCaseOrCodeContainingIgnoreCase(String name, String code);
}
