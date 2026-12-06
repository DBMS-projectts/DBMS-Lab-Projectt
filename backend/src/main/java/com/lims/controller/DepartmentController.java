package com.lims.controller;

import com.lims.dto.DepartmentRequest;
import com.lims.dto.DepartmentResponse;
import com.lims.service.DepartmentService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/departments")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class DepartmentController {
    private final DepartmentService departmentService;

    public DepartmentController(DepartmentService departmentService) {
        this.departmentService = departmentService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public DepartmentResponse create(@Valid @RequestBody DepartmentRequest request) {
        return departmentService.create(request);
    }

    @GetMapping
    public List<DepartmentResponse> list(@RequestParam(required = false) String q) {
        return departmentService.list(q);
    }

    @GetMapping("/{id}")
    public DepartmentResponse get(@PathVariable Long id) {
        return departmentService.get(id);
    }

    @PutMapping("/{id}")
    public DepartmentResponse update(@PathVariable Long id, @Valid @RequestBody DepartmentRequest request) {
        return departmentService.update(id, request);
    }

    @PostMapping("/{id}/activate")
    public DepartmentResponse activate(@PathVariable Long id) {
        return departmentService.activate(id);
    }

    @PostMapping("/{id}/deactivate")
    public DepartmentResponse deactivate(@PathVariable Long id) {
        return departmentService.deactivate(id);
    }
}
