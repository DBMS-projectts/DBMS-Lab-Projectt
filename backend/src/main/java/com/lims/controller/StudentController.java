package com.lims.controller;

import com.lims.dto.LinkMemberRequest;
import com.lims.dto.StudentRecordRequest;
import com.lims.dto.StudentRecordResponse;
import com.lims.service.StudentService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/students")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class StudentController {
    private final StudentService studentService;

    public StudentController(StudentService studentService) {
        this.studentService = studentService;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public StudentRecordResponse create(@Valid @RequestBody StudentRecordRequest request) {
        return studentService.create(request);
    }

    @GetMapping
    public Page<StudentRecordResponse> list(@RequestParam(required = false) Long departmentId,
                                            @RequestParam(required = false) String batch,
                                            @RequestParam(required = false) String session,
                                            @RequestParam(required = false) String q,
                                            Pageable pageable) {
        return studentService.list(departmentId, batch, session, q, pageable);
    }

    @GetMapping("/{id}")
    public StudentRecordResponse get(@PathVariable Long id) {
        return studentService.get(id);
    }

    @PutMapping("/{id}")
    public StudentRecordResponse update(@PathVariable Long id,
                                        @Valid @RequestBody StudentRecordRequest request) {
        return studentService.update(id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        studentService.delete(id);
    }

    @PostMapping("/{id}/link-member")
    public StudentRecordResponse linkMember(@PathVariable Long id,
                                            @Valid @RequestBody LinkMemberRequest request) {
        return studentService.linkMember(id, request.memberId());
    }

    @DeleteMapping("/{id}/link-member")
    public StudentRecordResponse unlinkMember(@PathVariable Long id) {
        return studentService.unlinkMember(id);
    }
}
