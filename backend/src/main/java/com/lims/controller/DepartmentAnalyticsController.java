package com.lims.controller;

import com.lims.dto.DepartmentAnalyticsResponse;
import com.lims.service.DepartmentAnalyticsService;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/dashboard/departments")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class DepartmentAnalyticsController {
    private final DepartmentAnalyticsService analyticsService;

    public DepartmentAnalyticsController(DepartmentAnalyticsService analyticsService) {
        this.analyticsService = analyticsService;
    }

    @GetMapping
    public DepartmentAnalyticsResponse analytics() {
        return analyticsService.analytics();
    }
}
