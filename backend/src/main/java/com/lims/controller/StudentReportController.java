package com.lims.controller;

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
import org.springframework.web.bind.annotation.CrossOrigin;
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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Student-submitted reports (complaints/requests) with an optional file
 * attachment, plus the staff inbox for them. This is separate from the
 * library summary reports in {@link ReportController}: students submit
 * here, staff read and resolve here.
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
    private static final Set<String> STATUSES = Set.of("NEW", "READ", "RESOLVED");
    private static final Map<String, Set<String>> ALLOWED_TYPES = Map.of(
        "pdf", Set.of("application/pdf"),
        "doc", Set.of("application/msword"),
        "docx", Set.of("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
        "txt", Set.of("text/plain"));

    private final JdbcTemplate jdbc;

    public StudentReportController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record StatusRequest(String status) {}

    /* ------------------------------------------------------------------ */
    /* Student/member side                                                 */
    /* ------------------------------------------------------------------ */

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Map<String, Object>> submit(
            @RequestParam String subject,
            @RequestParam(required = false) String body,
            @RequestParam(required = false) MultipartFile file,
            Authentication authentication) throws IOException {
        String cleanSubject = subject == null ? "" : subject.strip();
        if (cleanSubject.length() < 3 || cleanSubject.length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Subject must be between 3 and 200 characters");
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

        KeyHolder keys = new GeneratedKeyHolder();
        final String fFilename = filename;
        final String fContentType = contentType;
        final byte[] fData = data;
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement("""
                INSERT INTO student_reports
                    (user_id, member_id, subject, body, attachment_filename,
                     attachment_content_type, attachment_size, attachment_data)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, Statement.RETURN_GENERATED_KEYS);
            ps.setObject(1, user.get("user_id"));
            ps.setObject(2, memberId);
            ps.setString(3, cleanSubject);
            ps.setString(4, cleanBody.isEmpty() ? null : cleanBody);
            ps.setString(5, fFilename);
            ps.setString(6, fContentType);
            if (fData == null) {
                ps.setObject(7, null);
                ps.setBytes(8, null);
            } else {
                ps.setLong(7, fData.length);
                ps.setBytes(8, fData);
            }
            return ps;
        }, keys);
        Number id = keys.getKey();
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(detail(id == null ? 0 : id.longValue()));
    }

    @GetMapping("/my")
    public List<Map<String, Object>> myReports(Authentication authentication) {
        Map<String, Object> user = currentUser(authentication);
        return jdbc.queryForList(LIST_SQL + " WHERE r.user_id = ? ORDER BY r.created_at DESC, r.report_id DESC",
            user.get("user_id"));
    }

    /* ------------------------------------------------------------------ */
    /* Staff inbox + shared detail/download                                */
    /* ------------------------------------------------------------------ */

    @GetMapping
    public List<Map<String, Object>> inbox(
            @RequestParam(required = false) String status) {
        if (status == null || status.isBlank()) {
            return jdbc.queryForList(LIST_SQL + " ORDER BY r.created_at DESC, r.report_id DESC");
        }
        String clean = status.strip().toUpperCase();
        if (!STATUSES.contains(clean)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Status must be NEW, READ or RESOLVED");
        }
        return jdbc.queryForList(
            LIST_SQL + " WHERE r.status = ? ORDER BY r.created_at DESC, r.report_id DESC", clean);
    }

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
                                            @RequestBody StatusRequest request) {
        String status = request == null || request.status() == null
            ? "" : request.status().strip().toUpperCase();
        if (!STATUSES.contains(status)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Status must be NEW, READ or RESOLVED");
        }
        int updated = jdbc.update(
            "UPDATE student_reports SET status = ? WHERE report_id = ?", status, id);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Report not found");
        }
        return detail(id);
    }

    /* ------------------------------------------------------------------ */

    private static final String LIST_SQL = """
        SELECT r.report_id AS id, r.user_id AS userId, r.member_id AS memberId,
               u.full_name AS reporterName, u.email AS reporterEmail,
               r.subject, r.body, r.status, r.created_at AS createdAt,
               r.updated_at AS updatedAt,
               r.attachment_filename AS attachmentFilename,
               r.attachment_content_type AS attachmentContentType,
               r.attachment_size AS attachmentSize,
               (r.attachment_data IS NOT NULL) AS hasAttachment
        FROM student_reports r
        JOIN users u ON u.user_id = r.user_id
        """;

    private Map<String, Object> detail(long id) {
        List<Map<String, Object>> rows = jdbc.queryForList(LIST_SQL + " WHERE r.report_id = ?", id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Report not found");
        }
        return new LinkedHashMap<>(rows.get(0));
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
