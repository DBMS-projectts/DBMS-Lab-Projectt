package com.lims.scheduler;

import com.lims.service.StudentCleanupService;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.ZoneId;

/**
 * Daily graduation cleanup (02:30 Asia/Dhaka): marks students whose
 * 4-year honours programme has finished as GRADUATED and deletes
 * unlinked records one year after completion. See StudentCleanupService.
 */
@Component
public class StudentCleanupScheduler {
    private final StudentCleanupService cleanupService;

    public StudentCleanupScheduler(StudentCleanupService cleanupService) {
        this.cleanupService = cleanupService;
    }

    @Scheduled(cron = "0 30 2 * * *", zone = "Asia/Dhaka")
    public void cleanupGraduatedStudents() {
        cleanupService.runCleanup(LocalDate.now(ZoneId.of("Asia/Dhaka")));
    }
}
