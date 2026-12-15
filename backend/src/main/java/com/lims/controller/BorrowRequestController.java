package com.lims.controller;

import com.lims.service.AiService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Borrow requests for AVAILABLE books: the member asks from the catalogue,
 *  staff approve at the desk and a copy is issued through sp_issue_book.
 *  Books with no available copy use reservations instead. */
@RestController
@RequestMapping("/api/borrow-requests")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class BorrowRequestController {
    private final JdbcTemplate jdbc;
    private final AiService ai;

    @org.springframework.beans.factory.annotation.Autowired
    public BorrowRequestController(JdbcTemplate jdbc, AiService ai) {
        this.jdbc = jdbc; this.ai = ai;
    }
    /** Tests / no-AI wiring: suggestion endpoint serves the template. */
    public BorrowRequestController(JdbcTemplate jdbc) { this(jdbc, null); }

    public record BorrowRequestBody(@NotNull @Positive Long bookId) {}
    public record ApproveBody(@NotBlank String isbn, @NotBlank String studentId) {}
    public record RejectBody(@NotBlank @Size(max = 40) String reason,
                             @NotBlank @Size(max = 1000) String message) {}
    public record SuggestionBody(@NotBlank @Size(max = 40) String reason) {}

    /* Predefined rejection reasons (migration 024). The admin picks one,
       the UI generates a professional message from it (editable), and the
       final reason + message + date are stored for history. */
    static final Set<String> REJECTION_REASONS = Set.of(
        "BOOK_UNAVAILABLE", "BORROWING_LIMIT_REACHED", "OVERDUE_BOOK",
        "UNPAID_FINE", "INCOMPLETE_INFORMATION", "DUPLICATE_REQUEST",
        "MEMBERSHIP_NOT_ACTIVE", "OTHER");

    /* Student record lookup falls back to the account email when the desk
       has not linked member_id yet, so Student ID/department do not show
       blank for real students (MIN picks one row deterministically). */
    private static final String SELECT = """
        SELECT br.request_id AS id, br.member_id AS memberId, u.full_name AS memberName,
               u.email AS memberEmail, sr.email AS studentEmail,
               COALESCE(u.phone, sr.phone) AS memberPhone,
               COALESCE(sr.student_id,
                   CASE WHEN UPPER(SUBSTRING_INDEX(u.email, '@', 1)) REGEXP '^[A-Z]{1,3}[0-9]{6}$'
                        THEN UPPER(SUBSTRING_INDEX(u.email, '@', 1)) END) AS studentId,
               COALESCE(d.department_code,
                   CASE WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'ET%' THEN 'EEE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'EB%' THEN 'EB'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'CE%' THEN 'CE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'C%' THEN 'CSE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'E%' THEN 'EEE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'T%' THEN 'ETE'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'B%' THEN 'BBA'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'L%' THEN 'LLB'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'P%' THEN 'PHARM'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'N%' THEN 'ELL'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'Q%' THEN 'QSIS'
                        WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) LIKE 'D%' THEN 'DIS' END)
                   AS departmentCode,
               d.department_name AS departmentName,
               COALESCE(sr.batch, CASE WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) REGEXP '^[A-Z]{1,3}[0-9]{6}$'
                   THEN CONCAT(CASE WHEN SUBSTRING(RIGHT(UPPER(SUBSTRING_INDEX(u.email,'@',1)),6),3,1)='1'
                                    THEN 'Spring ' ELSE 'Autumn ' END,
                               2000 + LEFT(RIGHT(UPPER(SUBSTRING_INDEX(u.email,'@',1)),6),2)) END) AS batch,
               COALESCE(sr.academic_session, CASE WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) REGEXP '^[A-Z]{1,3}[0-9]{6}$'
                   THEN CASE WHEN SUBSTRING(RIGHT(UPPER(SUBSTRING_INDEX(u.email,'@',1)),6),3,1)='1'
                             THEN 'Spring' ELSE 'Autumn' END END) AS academicSession,
               COALESCE(sr.admission_year, CASE WHEN UPPER(SUBSTRING_INDEX(u.email,'@',1)) REGEXP '^[A-Z]{1,3}[0-9]{6}$'
                   THEN 2000 + LEFT(RIGHT(UPPER(SUBSTRING_INDEX(u.email,'@',1)),6),2) END) AS admissionYear, mt.type_name AS memberType,
               m.membership_status AS membershipStatus,
               br.book_id AS bookId, b.title AS bookTitle, b.isbn AS isbn,
               (SELECT COUNT(*) FROM book_copies bc WHERE bc.book_id = br.book_id
                  AND bc.copy_status = 'AVAILABLE' AND bc.condition_status <> 'DAMAGED')
                   AS availableCopies,
               (SELECT COUNT(*) FROM book_copies bc WHERE bc.book_id = br.book_id)
                   AS totalCopies,
               br.request_status AS status, br.requested_at AS requestedAt,
               br.decided_at AS decidedAt, br.borrowing_id AS borrowingId,
               br.rejection_reason AS rejectionReason,
               br.rejection_message AS rejectionMessage,
               br.rejected_at AS rejectedAt, ru.full_name AS rejectedByName,
               du.full_name AS decidedByName,
               loan.accession_number AS accessionNumber,
               loan.due_date AS dueDate, loan.return_date AS returnDate,
               (SELECT MIN(bo2.borrowing_id) FROM borrowings bo2 JOIN book_copies bc2 ON bc2.copy_id=bo2.copy_id WHERE bo2.member_id=br.member_id AND bc2.book_id=br.book_id AND bo2.return_date IS NULL) AS activeBorrowingId,
               (SELECT MIN(bc3.accession_number) FROM book_copies bc3 WHERE bc3.book_id=br.book_id AND bc3.copy_status='AVAILABLE' AND bc3.condition_status<>'DAMAGED') AS availableAccession
        FROM borrow_requests br
        JOIN members m ON m.member_id = br.member_id
        JOIN member_types mt ON mt.member_type_id = m.member_type_id
        JOIN users u ON u.user_id = m.user_id
        JOIN books b ON b.book_id = br.book_id
        LEFT JOIN student_records sr ON sr.student_record_id = (
            SELECT MIN(sr2.student_record_id) FROM student_records sr2
            WHERE sr2.member_id = br.member_id
               OR LOWER(sr2.email) = LOWER(u.email)
               OR UPPER(sr2.student_id) = UPPER(SUBSTRING_INDEX(u.email, '@', 1)))
        LEFT JOIN departments d ON d.department_id = sr.department_id
        LEFT JOIN users du ON du.user_id = br.decided_by
        LEFT JOIN users ru ON ru.user_id = br.rejected_by
        LEFT JOIN (SELECT bo.borrowing_id, bc.accession_number, bo.due_date, bo.return_date
                   FROM borrowings bo JOIN book_copies bc ON bc.copy_id = bo.copy_id) loan
               ON loan.borrowing_id = br.borrowing_id
        """;

    private Long currentMemberId(Authentication authentication) {
        List<Long> ids = jdbc.query(
            "SELECT member_id FROM members m JOIN users u ON u.user_id = m.user_id WHERE u.email = ?",
            (rs, rowNum) -> rs.getLong("member_id"), authentication.getName());
        if (ids.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "This account has no library membership; ask the desk to link your member record");
        }
        return ids.get(0);
    }

    @PostMapping
    public Map<String, Object> create(@Valid @RequestBody BorrowRequestBody body,
                                      Authentication authentication) {
        Long memberId = currentMemberId(authentication);
        List<Map<String, Object>> member = jdbc.queryForList(
            "SELECT membership_status FROM members WHERE member_id = ?", memberId);
        if (!"ACTIVE".equals(String.valueOf(member.get(0).get("membership_status")))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Only ACTIVE members can request to borrow");
        }
        Integer available = jdbc.queryForObject("""
            SELECT COUNT(*) FROM book_copies
            WHERE book_id = ? AND copy_status = 'AVAILABLE' AND condition_status <> 'DAMAGED'
            """, Integer.class, body.bookId());
        if (available == null || available == 0) {
            Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM books WHERE book_id = ?", Integer.class, body.bookId());
            if (exists == null || exists == 0) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Book not found: " + body.bookId());
            }
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "No copy is available right now; reserve this book instead");
        }
        Integer duplicate = jdbc.queryForObject("""
            SELECT COUNT(*) FROM borrow_requests
            WHERE member_id = ? AND book_id = ? AND request_status = 'PENDING'
            """, Integer.class, memberId, body.bookId());
        if (duplicate != null && duplicate > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "You already have a pending borrow request for this book");
        }
        Integer onLoan = jdbc.queryForObject("""
            SELECT COUNT(*) FROM borrowings br JOIN book_copies bc ON bc.copy_id = br.copy_id
            WHERE br.member_id = ? AND bc.book_id = ? AND br.return_date IS NULL
            """, Integer.class, memberId, body.bookId());
        if (onLoan != null && onLoan > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "You already have this book on loan");
        }
        KeyHolder keys = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement(
                "INSERT INTO borrow_requests(member_id, book_id) VALUES (?, ?)",
                Statement.RETURN_GENERATED_KEYS);
            ps.setLong(1, memberId); ps.setLong(2, body.bookId());
            return ps;
        }, keys);
        return Map.of("id", keys.getKey().longValue(), "status", "PENDING",
            "message", "Borrow request sent. Staff will approve it at the desk.");
    }

    @GetMapping("/my")
    public List<Map<String, Object>> my(Authentication authentication) {
        return jdbc.queryForList(SELECT + " WHERE br.member_id = ? ORDER BY br.requested_at DESC",
            currentMemberId(authentication));
    }

    @PostMapping("/{id}/cancel")
    public Map<String, Object> cancel(@PathVariable @Positive Long id, Authentication authentication) {
        int updated = jdbc.update("""
            UPDATE borrow_requests SET request_status = 'CANCELLED', decided_at = CURRENT_TIMESTAMP
            WHERE request_id = ? AND member_id = ? AND request_status = 'PENDING'
            """, id, currentMemberId(authentication));
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Only your own pending request can be cancelled");
        }
        return Map.of("message", "Borrow request cancelled");
    }

    /** Staff queue, newest first. */
    @GetMapping
    public List<Map<String, Object>> list() {
        return jdbc.queryForList(SELECT + " ORDER BY br.requested_at DESC LIMIT 200");
    }

    /* Approve = verify ISBN + student ID at desk, issue first, only then
       mark APPROVED (same transaction). Copy is selected by the request's
       book_id, never by ISBN lookup alone: catalogue ISBNs like KOHA-0007
       are shared/placeholder values, so ISBN lookup could miss the copy
       the queue counts as available. Entered ISBN may also be the copy
       accession number. Mismatch/no copy blocks approval, request stays
       PENDING. */
    @Transactional
    @PostMapping("/{id}/approve")
    public Map<String, Object> approve(@PathVariable @Positive Long id,
                                       @Valid @RequestBody ApproveBody body,
                                       Authentication authentication) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
            SELECT br.member_id, br.book_id, br.request_status, b.isbn, b.title,
                   COALESCE(sr.student_id, UPPER(SUBSTRING_INDEX(u.email,'@',1))) AS student_id
            FROM borrow_requests br
            JOIN books b ON b.book_id = br.book_id
            JOIN members m ON m.member_id = br.member_id
            JOIN users u ON u.user_id = m.user_id
            LEFT JOIN student_records sr ON sr.student_record_id = (
                SELECT MIN(sr2.student_record_id) FROM student_records sr2
                WHERE sr2.member_id = br.member_id OR LOWER(sr2.email) = LOWER(u.email)
                   OR UPPER(sr2.student_id) = UPPER(SUBSTRING_INDEX(u.email,'@',1)))
            WHERE br.request_id = ? FOR UPDATE
            """, id);
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Request not found: " + id);
        if ("APPROVED".equals(String.valueOf(rows.get(0).get("request_status")))) {
            /* Idempotent: double-click / retry after success is success. */
            return Map.of("message", "Request already approved", "status", "APPROVED");
        }
        if (!"PENDING".equals(String.valueOf(rows.get(0).get("request_status")))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Request is no longer pending");
        }
        String expectedStudent = normalizeId(String.valueOf(rows.get(0).get("student_id")));
        if (!expectedStudent.equals(normalizeId(body.studentId()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Student ID mismatch: this request belongs to " + expectedStudent + ". Approval blocked.");
        }
        Long memberId = ((Number) rows.get(0).get("member_id")).longValue();
        Long bookId = ((Number) rows.get(0).get("book_id")).longValue();
        /* Nabir workflow: book must ALREADY be issued from the top Issue
           form (student ID + ISBN/accession there). Approve only links
           that active loan; it never issues a second copy itself. */
        List<Map<String, Object>> loans = jdbc.queryForList("""
            SELECT bo.borrowing_id, bc.accession_number FROM borrowings bo
            JOIN book_copies bc ON bc.copy_id = bo.copy_id
            WHERE bo.member_id = ? AND bc.book_id = ? AND bo.return_date IS NULL
            ORDER BY bo.borrowing_id FOR UPDATE
            """, memberId, bookId);
        if (loans.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Issue the book first from the Issue form above (student ID + ISBN), then click Approve.");
        }
        String entered = normalizeId(body.isbn());
        boolean isbnMatches = entered.equals(normalizeId(String.valueOf(rows.get(0).get("isbn"))));
        Map<String, Object> chosen = loans.stream()
            .filter(c -> entered.equals(normalizeId(String.valueOf(c.get("accession_number")))))
            .findFirst().orElse(isbnMatches ? loans.get(0) : null);
        if (chosen == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "ISBN mismatch: this request is for '" + rows.get(0).get("title") + "' (ISBN "
                + rows.get(0).get("isbn") + "). Approval blocked.");
        }
        Long staffId = jdbc.queryForObject(
            "SELECT user_id FROM users WHERE email = ?", Long.class, authentication.getName());
        Object borrowingId = chosen.get("borrowing_id");
        jdbc.update("""
            UPDATE borrow_requests SET request_status = 'APPROVED', decided_at = CURRENT_TIMESTAMP,
                   decided_by = ?, borrowing_id = ?
            WHERE request_id = ?
            """, staffId, borrowingId, id);
        return Map.of("message", "Request approved; linked to issued loan", "borrowingId",
            borrowingId == null ? "" : borrowingId);
    }

    private static String normalizeId(String value) {
        return value == null ? "" : value.replaceAll("[\\s-]", "").toUpperCase();
    }

    @PostMapping("/{id}/reject")
    public Map<String, Object> reject(@PathVariable @Positive Long id,
                                      @Valid @RequestBody RejectBody body,
                                      Authentication authentication) {
        String reason = body.reason().trim().toUpperCase();
        if (!REJECTION_REASONS.contains(reason)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Choose a valid rejection reason");
        }
        String message = body.message().trim();
        Long staffId = jdbc.queryForObject(
            "SELECT user_id FROM users WHERE email = ?", Long.class, authentication.getName());
        int updated = jdbc.update("""
            UPDATE borrow_requests SET request_status = 'REJECTED',
                   decided_at = CURRENT_TIMESTAMP, decided_by = ?,
                   rejection_reason = ?, rejection_message = ?,
                   rejected_at = CURRENT_TIMESTAMP, rejected_by = ?
            WHERE request_id = ? AND request_status = 'PENDING'
            """, staffId, reason, message, staffId, id);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Request is no longer pending");
        }
        return Map.of("message", "Borrow request rejected", "status", "REJECTED",
            "rejectionReason", reason, "rejectionMessage", message);
    }

    /* AI-predicted rejection message (Copilot-style suggestion): reads this
       request's facts, asks Gemini for a message for the selected reason,
       and ALWAYS falls back to the template on any AI problem so rejection
       is never blocked. Staff-only via SecurityConfig. No email, phone or
       student id is sent to the model. */
    @PostMapping("/{id}/rejection-message-suggestion")
    public Map<String, Object> rejectionMessageSuggestion(
            @PathVariable @Positive Long id,
            @Valid @RequestBody SuggestionBody body,
            Authentication authentication) {
        String reason = body.reason().trim().toUpperCase();
        if (!REJECTION_REASONS.contains(reason)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Choose a valid rejection reason");
        }
        List<Map<String, Object>> rows = jdbc.queryForList("""
            SELECT u.full_name AS memberName, mt.type_name AS memberType,
                   mt.max_books AS maxBooks, m.membership_status AS membershipStatus,
                   b.title AS bookTitle, b.isbn AS isbn,
                   (SELECT GROUP_CONCAT(a.author_name SEPARATOR ', ')
                      FROM book_authors ba JOIN authors a ON a.author_id = ba.author_id
                     WHERE ba.book_id = b.book_id) AS authors,
                   br.request_status AS status, br.requested_at AS requestedAt,
                   (SELECT COUNT(*) FROM book_copies bc WHERE bc.book_id = br.book_id
                      AND bc.copy_status = 'AVAILABLE' AND bc.condition_status <> 'DAMAGED')
                       AS availableCopies,
                   (SELECT COUNT(*) FROM book_copies bc WHERE bc.book_id = br.book_id)
                       AS totalCopies,
                   (SELECT COUNT(*) FROM borrowings bo WHERE bo.member_id = br.member_id
                      AND bo.return_date IS NULL) AS activeLoans,
                   (SELECT COUNT(*) FROM borrowings bo WHERE bo.member_id = br.member_id
                      AND bo.return_date IS NULL AND bo.due_date < CURRENT_DATE) AS overdueLoans,
                   (SELECT COALESCE(SUM(f.fine_amount), 0) FROM fines f
                      JOIN borrowings bo ON bo.borrowing_id = f.borrowing_id
                     WHERE bo.member_id = br.member_id
                       AND f.fine_status IN ('UNPAID', 'PARTIALLY_PAID')) AS unpaidFine
            FROM borrow_requests br
            JOIN members m ON m.member_id = br.member_id
            JOIN member_types mt ON mt.member_type_id = m.member_type_id
            JOIN users u ON u.user_id = m.user_id
            JOIN books b ON b.book_id = br.book_id
            WHERE br.request_id = ?
            """, id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Borrow request not found");
        }
        Map<String, Object> r = rows.get(0);
        if (!"PENDING".equals(r.get("status"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Request is no longer pending");
        }
        String template = templateMessage(reason,
            String.valueOf(r.get("memberName")), String.valueOf(r.get("bookTitle")));
        if (ai != null) {
            String context = "Selected rejection reason: " + reason.replace('_', ' ').toLowerCase()
                + "\nMember name: " + r.get("memberName")
                + "\nMember type: " + r.get("memberType")
                + " (borrowing limit " + r.get("maxBooks") + " books)"
                + "\nMembership status: " + r.get("membershipStatus")
                + "\nBook title: " + r.get("bookTitle")
                + (r.get("authors") == null ? "" : "\nAuthor: " + r.get("authors"))
                + "\nISBN: " + r.get("isbn")
                + "\nRequested at: " + r.get("requestedAt")
                + "\nCopies available: " + r.get("availableCopies") + " of " + r.get("totalCopies")
                + "\nMember active loans: " + r.get("activeLoans")
                + "\nMember overdue loans: " + r.get("overdueLoans")
                + "\nMember unpaid fine (BDT): " + r.get("unpaidFine");
            java.util.Optional<String> aiMessage =
                ai.suggestRejectionMessage(authentication.getName(), context);
            if (aiMessage.isPresent() && !aiMessage.get().isBlank()) {
                return Map.of("message", aiMessage.get(), "source", "AI", "reason", reason);
            }
        }
        return Map.of("message", template, "source", "TEMPLATE", "reason", reason);
    }

    /* Same wording as the frontend template; used when AI is unavailable. */
    static String templateMessage(String reason, String memberName, String bookTitle) {
        String opening = "Dear " + memberName + ", your borrow request for \""
            + bookTitle + "\" could not be approved";
        String body = switch (reason) {
            case "BOOK_UNAVAILABLE" -> " because no copy is available at the moment. Please reserve the book or try again later.";
            case "BORROWING_LIMIT_REACHED" -> " because you have reached your borrowing limit. Please return a book first, then request again.";
            case "OVERDUE_BOOK" -> " because you have an overdue book. Please return it to the library desk, then request again.";
            case "UNPAID_FINE" -> " because you have an unpaid library fine. Please clear the fine at the desk, then request again.";
            case "INCOMPLETE_INFORMATION" -> " because some required information is incomplete. Please check your profile details and contact the library desk.";
            case "DUPLICATE_REQUEST" -> " because a similar request is already being processed. Please wait for the earlier request to be decided.";
            case "MEMBERSHIP_NOT_ACTIVE" -> " because your library membership is not active. Please contact the library desk to reactivate it.";
            default -> ". Please contact the library desk for more information.";
        };
        return opening + body + " Thank you for using the IIUC Library.";
    }
}
