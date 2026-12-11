package com.lims.service;

import com.lims.entity.StudentRecord;
import com.lims.repository.StudentRecordRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;

/**
 * Graduation cleanup for the student directory. Honours programmes run
 * {@link #PROGRAMME_YEARS} years from admission: a Spring-2025 entrant
 * finishes at the end of 2028, an Autumn-2025 entrant mid-2029.
 *
 * Conservative by design: finishing students are first marked GRADUATED
 * (archived, still visible/searchable). The row is hard-deleted only after
 * a further {@link #GRACE_YEARS}-year grace period AND only when it is not
 * linked to a library member - linked records (which may carry borrowing
 * history) are never auto-deleted; staff delete those manually after
 * unlinking. Records without an admission year are never touched.
 */
@Service
@Transactional
public class StudentCleanupService {
    static final int PROGRAMME_YEARS = 4;
    static final int GRACE_YEARS = 1;

    private static final Logger log = LoggerFactory.getLogger(StudentCleanupService.class);

    private final StudentRecordRepository students;

    public StudentCleanupService(StudentRecordRepository students) {
        this.students = students;
    }

    /** Date the programme is finished for this record, or null if unknown. */
    static LocalDate completionDate(StudentRecord record) {
        if (record.getAdmissionYear() == null) {
            return null;
        }
        boolean autumn = record.getAcademicSession() != null
            && record.getAcademicSession().toLowerCase().contains("autumn");
        // Spring Y starts Jan Y -> done Jan Y+4. Autumn Y starts ~Jul Y -> done Jul Y+4.
        return autumn
            ? LocalDate.of(record.getAdmissionYear() + PROGRAMME_YEARS, 7, 1)
            : LocalDate.of(record.getAdmissionYear() + PROGRAMME_YEARS, 1, 1);
    }

    static boolean eligibleForDeletion(StudentRecord record, LocalDate today) {
        LocalDate done = completionDate(record);
        return done != null
            && "GRADUATED".equals(record.getEnrollmentStatus())
            && record.getMember() == null
            && !today.isBefore(done.plusYears(GRACE_YEARS));
    }

    /** Marks finished students GRADUATED, then deletes long-finished unlinked rows. */
    public int[] runCleanup(LocalDate today) {
        int graduated = 0;
        int deleted = 0;
        int cutoffYear = today.getYear() - PROGRAMME_YEARS;
        List<StudentRecord> enrolled = students
            .findByEnrollmentStatusAndAdmissionYearLessThanEqual("ENROLLED", cutoffYear);
        for (StudentRecord record : enrolled) {
            LocalDate done = completionDate(record);
            if (done != null && !today.isBefore(done)) {
                record.setEnrollmentStatus("GRADUATED");
                students.save(record);
                graduated++;
            }
        }
        List<StudentRecord> grads = students
            .findByEnrollmentStatusAndAdmissionYearLessThanEqual(
                "GRADUATED", cutoffYear - GRACE_YEARS);
        for (StudentRecord record : grads) {
            if (eligibleForDeletion(record, today)) {
                students.delete(record);
                deleted++;
            }
        }
        if (graduated > 0 || deleted > 0) {
            log.info("Student cleanup: {} marked GRADUATED, {} deleted after grace period",
                graduated, deleted);
        }
        return new int[]{graduated, deleted};
    }
}
