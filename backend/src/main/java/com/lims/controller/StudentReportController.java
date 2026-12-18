package com.lims.controller;

import com.lims.service.AiService;
import com.lims.service.ModerationService;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The single Problem Report flow: members submit a library problem or
 * suggestion with an optional category and optional file attachment;
 * staff read, resolve or reject them in the Problem Reports inbox.
 * (Library summary reports live in {@link ReportController}.)
 *
 * Attachments are stored as BLOBs in the database because the production
 * host's filesystem is ephemeral. Size is capped at 5 MB and only
 * PDF/DOC/DOCX/TXT files are accepted.
 */
@RestController
@RequestMapping("/api/reports/student")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class StudentReportController {
    static final long MAX_ATTACHMENT_BYTES = 5L * 1024 * 1024;
    private static final Set<String> STATUSES =
        Set.of("NEW", "READ", "RESOLVED", "REJECTED");
    static final java.util.List<String> REJECT_PRESETS = java.util.List.of(
        "Invalid/incomplete information", "Duplicate report",
        "Outside library scope", "Already resolved", "Other");
    static final Set<String> CATEGORIES = Set.of(
        "BORROWING", "RETURN", "RESERVATION", "FINE_PAYMENT",
        "CATALOGUE_ERROR", "MISSING_UNAVAILABLE_BOOK", "ERESOURCE_ACCESS",
        "ACCOUNT_PROFILE", "WEBSITE_BUG", "FACILITIES_SERVICE",
        "SUGGESTION", "OTHER");
    static final String AUTO_REJECT_REASON = "Community Guidelines";
    static final String AUTO_REJECT_MESSAGE =
        "Automatically rejected: this report contains abusive or violent "
        + "language, which is not allowed. Please submit a new report in "
        + "polite language.";
    private static final Map<String, Set<String>> ALLOWED_TYPES = Map.of(
        "pdf", Set.of("application/pdf"),
        "doc", Set.of("application/msword"),
        "docx", Set.of("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        "txt", Set.of("text/plain"));

    private final JdbcTemplate jdbc;
    private final ModerationService moderation;
    private final AiService ai;

    public StudentReportController(JdbcTemplate jdbc, ModerationService moderation,
                                   AiService ai) {
        this.jdbc = jdbc;
        this.moderation = moderation;
        this.ai = ai;
    }

    public record StatusRequest(String status) {}

    public record RejectRequest(String reason, String preset, String message) {}

    public record SuggestionRequest(String reason, String preset) {}

    /* ------------------------------------------------------------------ */
    /* Student/member side                                                 */
    /* ------------------------------------------------------------------ */

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, Object>> submit(
            @RequestParam String subject,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String body,
            @RequestParam(required = false) MultipartFile file,
            Authentication authentication) throws IOException {
        String cleanSubject = subject == null ? "" : subject.strip();
        if (cleanSubject.length() < 3 || cleanSubject.length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Subject must be between 3 and 200 characters");
        }
        String cleanCategory = category == null || category.isBlank()
            ? null : category.strip().toUpperCase();
        if (cleanCategory != null && !CATEGORIES.contains(cleanCategory)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Choose a valid problem category");
        }
        String cleanBody = body == null ? "" : body.strip();
        if (cleanBody.length() > 10000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Report text must be at most 10000 characters");
        }
        boolean hasFile = file != null && !file.isEmpty();
        if (cleanBody.isEmpty() && !hasFile) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Write your report or attach a file (PDF, DOC, DOCX or TXT)");
        }

        String filename = null;
        String contentType = null;
        byte[] data = null;
        if (hasFile) {
            if (file.getSize() > MAX_ATTACHMENT_BYTES) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Attachment must be at most 5 MB");
            }
            filename = safeFilename(file.getOriginalFilename());
            String extension = extensionOf(filename);
            Set<String> types = ALLOWED_TYPES.get(extension);
            String declared = file.getContentType() == null ? ""
                : file.getContentType().split(";")[0].strip().toLowerCase();
            if (types == null || (!declared.isEmpty()
                    && !types.contains(declared)
                    && !declared.equals("application/octet-stream"))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Only PDF, DOC, DOCX or TXT attachments are allowed");
            }
            contentType = types.iterator().next();
            data = file.getBytes();
        }

        Map<String, Object> user = currentUser(authentication);
        Object memberId = jdbc.query(
            "SELECT member_id FROM members WHERE user_id = ?",
            rs -> rs.next() ? rs.getObject(1) : null, user.get("user_id"));

        ModerationService.Result moderationResult =
            moderation.check(cleanSubject, cleanBody, filename);
        boolean autoRejected = moderationResult.flagged();

        KeyHolder keys = new GeneratedKeyHolder();
        final String fFilename = filename;
        final String fContentType = contentType;
        final byte[] fData = data;
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement("""
                INSERT INTO student_reports
                    (user_id, member_id, subject, category, body,
                     attachment_filename, attachment_content_type,
                     attachment_size, attachment_data,
                     status, rejection_reason, rejection_message, rejected_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, %s)
                """.formatted(autoRejected ? "CURRENT_TIMESTAMP" : "NULL"),
                Statement.RETURN_GENERATED_KEYS);
            ps.setObject(1, user.get("user_id"));
            ps.setObject(2, memberId);
            ps.setString(3, cleanSubject);
            ps.setString(4, cleanCategory);
            ps.setString(5, cleanBody.isEmpty() ? null : cleanBody);
            ps.setString(6, fFilename);
            ps.setString(7, fContentType);
            if (fData == null) {
                ps.setObject(8, null);
                ps.setBytes(9, null);
            } else {
                ps.setLong(8, fData.length);
                ps.setBytes(9, fData);
            }
            ps.setString(10, autoRejected ? "REJECTED" : "NEW");
            ps.setString(11, autoRejected ? AUTO_REJECT_REASON : null);
            ps.setString(12, autoRejected ? AUTO_REJECT_MESSAGE : null);
            return ps;
        }, keys);
        Number id = keys.getKey();
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(detail(id == null ? 0 : id.longValue()));
    }

    @GetMapping("/my")
    public List<Map<String, Object>> myReports(Authentication authentication) {
        Map<String, Object> user = currentUser(authentication);
        List<Map<String, Object>> all = new ArrayList<>(jdbc.queryForList(
            LIST_SQL + " WHERE r.user_id = ?", user.get("user_id"))
            .stream().map(StudentReportController::withSource).toList());
        all.addAll(historicalIssues(user.get("user_id")));
        return sorted(all);
    }

    /* ------------------------------------------------------------------ */
    /* Staff inbox + shared detail/download                                */
    /* ------------------------------------------------------------------ */

    @GetMapping
    public List<Map<String, Object>> inbox(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String q) {
        String cleanStatus = status == null || status.isBlank() ? null
            : status.strip().toUpperCase();
        if (cleanStatus != null && !STATUSES.contains(cleanStatus)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Status must be NEW (Submitted), READ (Under Review), "
                + "RESOLVED or REJECTED");
        }
        String cleanCategory = category == null || category.isBlank() ? null
            : category.strip().toUpperCase();
        /* GENERAL is the label for reports submitted without a
           category (stored as NULL), so it is a filter value only,
           never a stored category. */
        if (cleanCategory != null && !CATEGORIES.contains(cleanCategory)
                && !"GENERAL".equals(cleanCategory)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Choose a valid problem category");
        }
        String needle = q == null ? "" : q.strip().toLowerCase();
        List<Map<String, Object>> all = new ArrayList<>(jdbc.queryForList(LIST_SQL)
            .stream().map(StudentReportController::withSource).toList());
        all.addAll(historicalIssues(null));
        return sorted(all.stream()
            .filter(r -> cleanStatus == null || cleanStatus.equals(r.get("status")))
            .filter(r -> cleanCategory == null
                || ("GENERAL".equals(cleanCategory)
                    ? r.get("category") == null
                        || String.valueOf(r.get("category")).isBlank()
                    : cleanCategory.equals(r.get("category"))))
            .filter(r -> needle.isEmpty() || contains(r, needle))
            .toList());
    }

    private static boolean contains(Map<String, Object> row, String needle) {
        for (String key : List.of("subject", "body", "reporterName",
                "reporterEmail", "category")) {
            Object value = row.get(key);
            if (value != null
                    && String.valueOf(value).toLowerCase().contains(needle)) {
                return true;
            }
        }
        return false;
    }

    private static Map<String, Object> withSource(Map<String, Object> row) {
        Map<String, Object> view = new LinkedHashMap<>(row);
        view.put("source", "PROBLEM_REPORT");
        view.put("historical", false);
        return view;
    }

    private static List<Map<String, Object>> sorted(
            List<Map<String, Object>> rows) {
        List<Map<String, Object>> copy = new ArrayList<>(rows);
        copy.sort(Comparator.comparing(
            (Map<String, Object> r) -> String.valueOf(r.get("createdAt")),
            Comparator.reverseOrder()));
        return copy;
    }

    /* Historical library-issue requests (pre-consolidation) surface here
       as Problem Reports with negative ids, so no record is copied or
       duplicated and ownership/history stay in library_requests. */
    private List<Map<String, Object>> historicalIssues(Object userId) {
        String sql = HISTORICAL_SQL + (userId == null ? "" : " AND r.user_id = ?");
        List<Map<String, Object>> rows = userId == null
            ? jdbc.queryForList(sql) : jdbc.queryForList(sql, userId);
        return rows.stream().map(StudentReportController::historicalView).toList();
    }

    private static Map<String, Object> historicalView(Map<String, Object> row) {
        Map<String, Object> view = new LinkedHashMap<>(row);
        long requestId = ((Number) row.get("historicalRequestId")).longValue();
        view.put("id", -requestId);
        view.put("source", "HISTORICAL_ISSUE");
        view.put("historical", true);
        view.put("status", switch (String.valueOf(row.get("rawStatus"))) {
            case "APPROVED" -> "RESOLVED";
            case "REJECTED_BY_ADMIN", "AUTO_REJECTED" -> "REJECTED";
            default -> "NEW";
        });
        view.remove("rawStatus");
        return view;
    }

    private static final String HISTORICAL_SQL = """
        SELECT r.request_id AS historicalRequestId, r.user_id AS userId,
               r.member_id AS memberId, u.full_name AS reporterName,
               u.email AS reporterEmail, r.title AS subject,
               r.issue_category AS category, r.description AS body,
               r.status AS rawStatus,
               COALESCE(r.rejection_reason, r.public_rejection_reason)
                   AS rejectionReason,
               COALESCE(r.rejection_message, r.public_rejection_reason)
                   AS rejectionMessage,
               r.decided_at AS rejectedAt, r.decided_by AS rejectedBy,
               r.created_at AS createdAt, r.updated_at AS updatedAt,
               NULL AS attachmentFilename, NULL AS attachmentContentType,
               NULL AS attachmentSize, FALSE AS hasAttachment
        FROM library_requests r
        JOIN users u ON u.user_id = r.user_id
        WHERE r.request_type = 'ISSUE'
        """;

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id, Authentication authentication) {
        Map<String, Object> report = detail(id);
        requireOwnerOrStaff(report, authentication);
        return report;
    }

    @GetMapping("/{id}/attachment")
    public ResponseEntity<byte[]> attachment(@PathVariable long id,
                                             Authentication authentication) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
            SELECT user_id, attachment_filename, attachment_content_type, attachment_data
            FROM student_reports WHERE report_id = ?
            """, id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Report not found");
        }
        Map<String, Object> row = rows.get(0);
        requireOwnerOrStaff(row, authentication);
        byte[] data = (byte[]) row.get("attachment_data");
        if (data == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "This report has no attachment");
        }
        String filename = safeFilename(String.valueOf(row.get("attachment_filename")));
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(
            String.valueOf(row.get("attachment_content_type"))));
        headers.setContentDisposition(ContentDisposition.attachment()
            .filename(filename, StandardCharsets.UTF_8).build());
        headers.set("X-Content-Type-Options", "nosniff");
        headers.setContentLength(data.length);
        return new ResponseEntity<>(data, headers, HttpStatus.OK);
    }

    @PatchMapping("/{id}/status")
    public Map<String, Object> updateStatus(@PathVariable long id,
                                            @RequestBody StatusRequest request,
                                            Authentication authentication) {
        requireStaff(authentication);
        String status = request == null || request.status() == null
            ? "" : request.status().strip().toUpperCase();
        if (!Set.of("NEW", "READ", "RESOLVED").contains(status)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Status must be NEW, READ or RESOLVED; use Reject with a reason "
                + "to reject a report");
        }
        Map<String, Object> existing = detail(id);
        if (id < 0) {
            return updateHistoricalStatus(-id, status, existing, authentication);
        }
        if ("REJECTED".equals(existing.get("status")) && !status.equals("NEW")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "A rejected report can only be reopened (back to Submitted)");
        }
        int updated = jdbc.update("""
            UPDATE student_reports
            SET status = ?,
                rejection_reason = CASE WHEN ? = 'NEW' THEN NULL ELSE rejection_reason END,
                rejection_message = CASE WHEN ? = 'NEW' THEN NULL ELSE rejection_message END,
                rejected_at = CASE WHEN ? = 'NEW' THEN NULL ELSE rejected_at END,
                rejected_by = CASE WHEN ? = 'NEW' THEN NULL ELSE rejected_by END
            WHERE report_id = ?
            """, status, status, status, status, status, id);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Report not found");
        }
        return detail(id);
    }

    private Map<String, Object> updateHistoricalStatus(
            long requestId, String status, Map<String, Object> existing,
            Authentication authentication) {
        if (status.equals("READ")) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Historical issue reports have no Under Review state; "
                + "resolve or reject them instead");
        }
        Map<String, Object> user = currentUser(authentication);
        String previous = String.valueOf(existing.get("status"));
        int updated;
        String newRaw;
        if (status.equals("RESOLVED")) {
            newRaw = "APPROVED";
            updated = jdbc.update("""
                UPDATE library_requests SET status = 'APPROVED',
                    decided_by = ?, decided_at = CURRENT_TIMESTAMP,
                    public_rejection_reason = NULL, rejection_reason = NULL,
                    rejection_message = NULL
                WHERE request_id = ? AND request_type = 'ISSUE'
                  AND status = 'PENDING'
                """, user.get("user_id"), requestId);
        } else { // NEW: reopen to Submitted/PENDING, clearing rejection
            newRaw = "PENDING";
            updated = jdbc.update("""
                UPDATE library_requests SET status = 'PENDING',
                    decided_by = NULL, decided_at = NULL,
                    public_rejection_reason = NULL, rejection_reason = NULL,
                    rejection_message = NULL
                WHERE request_id = ? AND request_type = 'ISSUE'
                  AND status IN ('APPROVED', 'REJECTED_BY_ADMIN', 'AUTO_REJECTED')
                """, requestId);
        }
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "This historical report (" + previous
                + ") cannot move to " + status);
        }
        insertHistoricalHistory(requestId,
            rawStatus(previous), newRaw, user.get("user_id"), null);
        return detail(-requestId);
    }

    private static String rawStatus(String mapped) {
        return switch (mapped) {
            case "RESOLVED" -> "APPROVED";
            case "REJECTED" -> "REJECTED_BY_ADMIN";
            default -> "PENDING";
        };
    }

    private void insertHistoricalHistory(long requestId, String previous,
                                         String next, Object changedBy,
                                         String publicReason) {
        jdbc.update("""
            INSERT INTO library_request_history
                (request_id, previous_status, new_status, changed_by,
                 public_reason, internal_note)
            VALUES (?, ?, ?, ?, ?, NULL)
            """, requestId, previous, next, changedBy, publicReason);
    }

    @PostMapping("/{id}/reject")
    public Map<String, Object> reject(@PathVariable long id,
                                      @RequestBody RejectRequest request,
                                      Authentication authentication) {
        requireStaff(authentication);
        String reason = rejectReason(request == null ? null
            : request.reason() != null ? request.reason() : request.preset());
        String message = request == null || request.message() == null
            ? "" : request.message().strip();
        if (message.isEmpty() || message.length() > 1000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Rejection message must be between 1 and 1000 characters");
        }
        Map<String, Object> user = currentUser(authentication);
        if (id < 0) {
            int updated = jdbc.update("""
                UPDATE library_requests SET status = 'REJECTED_BY_ADMIN',
                    decided_by = ?, decided_at = CURRENT_TIMESTAMP,
                    public_rejection_reason = ?, rejection_reason = ?,
                    rejection_message = ?
                WHERE request_id = ? AND request_type = 'ISSUE'
                  AND status = 'PENDING'
                """, user.get("user_id"), message, reason, message, -id);
            if (updated == 0) {
                detail(id);
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Only a submitted historical report can be rejected");
            }
            insertHistoricalHistory(-id, "PENDING", "REJECTED_BY_ADMIN",
                user.get("user_id"), message);
            return detail(id);
        }
        int updated = jdbc.update("""
            UPDATE student_reports
            SET status = 'REJECTED', rejection_reason = ?,
                rejection_message = ?, rejected_at = CURRENT_TIMESTAMP,
                rejected_by = ?
            WHERE report_id = ? AND status IN ('NEW', 'READ')
            """, reason, message, user.get("user_id"), id);
        if (updated == 0) {
            detail(id); // 404 when missing
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Only a submitted or under-review report can be rejected");
        }
        return detail(id);
    }

    /* Staff-only permanent delete (e.g. abusive reports that must not
       stay visible). Historical ISSUE rows live in library_requests
       with negative ids here; delete history/details first so the
       delete is FK-safe even where CASCADE is absent. */
    @DeleteMapping("/{id}")
    @Transactional
    public Map<String, Object> delete(@PathVariable long id,
                                      Authentication authentication) {
        requireStaff(authentication);
        detail(id); // 404 when missing
        if (id < 0) {
            jdbc.update("DELETE FROM library_request_history WHERE request_id = ?",
                -id);
            jdbc.update("DELETE FROM library_book_request_details WHERE request_id = ?",
                -id);
            int deleted = jdbc.update("""
                DELETE FROM library_requests
                WHERE request_id = ? AND request_type = 'ISSUE'
                """, -id);
            if (deleted == 0) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "Report not found");
            }
        } else {
            int deleted = jdbc.update(
                "DELETE FROM student_reports WHERE report_id = ?", id);
            if (deleted == 0) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "Report not found");
            }
        }
        return Map.of("deleted", true, "id", id);
    }

    /* AI-predicted rejection message: template in the UI first, then
       this staff-only endpoint reads the report and asks Gemini for a
       message for the selected reason. Fallback template on any AI
       problem. No email, phone or student id is sent to the model. */
    @PostMapping("/{id}/rejection-message-suggestion")
    public Map<String, Object> rejectionMessageSuggestion(
            @PathVariable long id,
            @RequestBody(required = false) SuggestionRequest request,
            Authentication authentication) {
        requireStaff(authentication);
        String reason = rejectReason(request == null ? null
            : request.reason() != null ? request.reason() : request.preset());
        Map<String, Object> report = detail(id);
        if (!Set.of("NEW", "READ").contains(String.valueOf(report.get("status")))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Only a submitted or under-review report can be rejected");
        }
        String reporterName = String.valueOf(
            report.getOrDefault("reporterName", "there"));
        String template = templateMessage(reason, reporterName,
            String.valueOf(report.getOrDefault("subject", "your report")));
        if (ai != null) {
            String context = "Selected rejection reason: " + reason
                + "\nStudent name: " + reporterName
                + "\nReport subject: " + report.get("subject")
                + "\nCategory: " + report.getOrDefault("category", "General")
                + "\nReport text: " + truncate(report.get("body"), 1500)
                + "\nAttachment: " + (Boolean.TRUE.equals(report.get("hasAttachment"))
                    || "1".equals(String.valueOf(report.get("hasAttachment")))
                    ? String.valueOf(report.get("attachmentFilename")) : "none")
                + "\nSubmitted at: " + report.get("createdAt")
                + "\nCurrent status: " + report.get("status");
            java.util.Optional<String> aiMessage = ai
                .suggestStudentReportRejectionMessage(
                    authentication.getName(), context);
            if (aiMessage.isPresent() && !aiMessage.get().isBlank()) {
                return Map.of("message", aiMessage.get(), "source", "AI",
                    "reason", reason);
            }
        }
        return Map.of("message", template, "source", "TEMPLATE", "reason", reason);
    }

    static String templateMessage(String reason, String reporterName, String subject) {
        String opening = "Dear " + reporterName + ", your report \"" + subject
            + "\" could not be accepted";
        String body = switch (reason) {
            case "Invalid/incomplete information" -> " because the information provided is invalid or incomplete. Please submit a new report with full details.";
            case "Duplicate report" -> " because a similar report is already being reviewed. Please wait for the earlier report to be resolved.";
            case "Outside library scope" -> " because it is outside the scope of the library service. Please contact the library desk if you need guidance.";
            case "Already resolved" -> " because this issue has already been resolved. Please submit a new report if the problem happens again.";
            default -> ". Please contact the library desk for more information.";
        };
        return opening + body + " Thank you for using the IIUC Library.";
    }

    private static String rejectReason(String value) {
        String reason = value == null ? "" : value.strip();
        if (!REJECT_PRESETS.contains(reason)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Choose a valid rejection reason");
        }
        return reason;
    }

    private static String truncate(Object value, int max) {
        if (value == null) return "";
        String text = String.valueOf(value);
        return text.length() <= max ? text : text.substring(0, max);
    }

    private void requireStaff(Authentication authentication) {
        if (!isStaff(authentication)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Only library staff can manage student reports");
        }
    }

    /* ------------------------------------------------------------------ */

    private static final String LIST_SQL = """
        SELECT r.report_id AS id, r.user_id AS userId, r.member_id AS memberId,
               u.full_name AS reporterName, u.email AS reporterEmail,
               r.subject, r.category, r.body, r.status,
               r.rejection_reason AS rejectionReason,
               r.rejection_message AS rejectionMessage,
               r.rejected_at AS rejectedAt, r.rejected_by AS rejectedBy,
               r.created_at AS createdAt,
               r.updated_at AS updatedAt,
               r.attachment_filename AS attachmentFilename,
               r.attachment_content_type AS attachmentContentType,
               r.attachment_size AS attachmentSize,
               (r.attachment_data IS NOT NULL) AS hasAttachment
        FROM student_reports r
        JOIN users u ON u.user_id = r.user_id
        """;

    private Map<String, Object> detail(long id) {
        if (id < 0) {
            List<Map<String, Object>> rows = jdbc.queryForList(
                HISTORICAL_SQL + " AND r.request_id = ?", -id);
            if (rows.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "Report not found");
            }
            return historicalView(rows.get(0));
        }
        List<Map<String, Object>> rows = jdbc.queryForList(LIST_SQL + " WHERE r.report_id = ?", id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Report not found");
        }
        return withSource(rows.get(0));
    }

    private Map<String, Object> currentUser(Authentication authentication) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT user_id, full_name, email FROM users WHERE email = ?",
            authentication.getName());
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Current user not found");
        }
        return rows.get(0);
    }

    private void requireOwnerOrStaff(Map<String, Object> report, Authentication authentication) {
        if (isStaff(authentication)) return;
        Map<String, Object> user = currentUser(authentication);
        Object owner = report.get("userId") != null ? report.get("userId") : report.get("user_id");
        if (owner == null || !owner.toString().equals(user.get("user_id").toString())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Report not found");
        }
    }

    private boolean isStaff(Authentication authentication) {
        return authentication.getAuthorities().stream()
            .map(GrantedAuthority::getAuthority)
            .anyMatch(role -> role.equals("ROLE_ADMIN") || role.equals("ROLE_LIBRARIAN"));
    }

    /** Basename only, no path separators or control characters. */
    static String safeFilename(String name) {
        String base = name == null ? "attachment" : name.replace('\\', '/');
        base = base.substring(base.lastIndexOf('/') + 1)
            .replaceAll("[\\r\\n\\u0000-\\u001F\"]", "").strip();
        if (base.isEmpty()) base = "attachment";
        return base.length() > 255 ? base.substring(base.length() - 255) : base;
    }

    private static String extensionOf(String filename) {
        int dot = filename.lastIndexOf('.');
        return dot < 0 ? "" : filename.substring(dot + 1).toLowerCase();
    }
}
