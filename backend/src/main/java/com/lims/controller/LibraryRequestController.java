package com.lims.controller;

import com.lims.service.AiService;
import com.lims.service.ModerationService;
import org.springframework.http.HttpStatus;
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
import org.springframework.web.server.ResponseStatusException;

import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Book Requests: students and teachers request a new book; staff review
 * them in Book Request Management. Library problems go to Problem
 * Reports ({@link StudentReportController}); historical ISSUE rows stay
 * readable/decidable by id for history, but are never listed here and
 * new ISSUE submissions are refused with guidance.
 *
 * <p>Four distinct statuses everywhere, never combined: PENDING, APPROVED,
 * REJECTED_BY_ADMIN (staff rejected it, public reason required) and
 * AUTO_REJECTED (server-side moderation found abusive/violent language;
 * the moderation category is internal and never returned to the requester).
 *
 * <p>Ownership: members only ever see their own requests (another member's
 * request id answers 404, like Student Reports). Staff endpoints are
 * restricted in SecurityConfig and re-checked here.
 */
@RestController
@RequestMapping("/api/requests")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class LibraryRequestController {

    static final Set<String> STATUSES = Set.of(
        "PENDING", "APPROVED", "REJECTED_BY_ADMIN", "AUTO_REJECTED");
    static final Set<String> ISSUE_CATEGORIES = Set.of(
        "BORROWING", "RETURN", "RESERVATION", "FINE_PAYMENT",
        "CATALOGUE_ERROR", "MISSING_UNAVAILABLE_BOOK", "ERESOURCE_ACCESS",
        "ACCOUNT_PROFILE", "WEBSITE_BUG", "FACILITIES_SERVICE",
        "SUGGESTION", "OTHER");
    /** Preset public rejection reasons; "Other" requires an explanation. */
    static final List<String> REJECT_PRESETS = List.of(
        "Duplicate request", "Book already available",
        "Insufficient information", "Outside library scope",
        "Not feasible at this time", "Invalid request", "Other");

    static final String AUTO_REJECT_REASON =
        "Automatically rejected: this request contains abusive or violent "
        + "language, which is not allowed. Please submit a new request in "
        + "polite language.";

    private final JdbcTemplate jdbc;
    private final ModerationService moderation;
    private final AiService ai;

    public LibraryRequestController(JdbcTemplate jdbc, ModerationService moderation,
                                    AiService ai) {
        this.jdbc = jdbc;
        this.moderation = moderation;
        this.ai = ai;
    }

    public record CreateRequest(String type, String title, String description,
                                String author, String isbn, String publisher,
                                String edition, String category,
                                String additionalInfo, String issueCategory) {}

    public record ApproveRequest(String internalNote) {}

    public record RejectRequest(String preset, String explanation,
                                String message, String internalNote) {}

    public record SuggestionRequest(String preset, String reason) {}

    /* ------------------------------------------------------------------ */
    /* Student / teacher side                                              */
    /* ------------------------------------------------------------------ */

    @PostMapping
    @Transactional
    public ResponseEntity<Map<String, Object>> submit(
            @RequestBody CreateRequest request, Authentication authentication) {
        if (isStaff(authentication)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Staff review requests in Request Management; "
                + "students and teachers submit them here");
        }
        if (request == null) {
            throw badRequest("Request details are required");
        }
        String type = clean(request.type()).toUpperCase();
        if (type.equals("ISSUE")) {
            throw badRequest("Library problems are handled in Problem "
                + "Report — please submit it there instead");
        }
        if (!type.equals("BOOK")) {
            throw badRequest("Type must be BOOK (new book request)");
        }
        String title = requireLength("Title", request.title(), 3, 200);
        String description = requireLength(
            type.equals("BOOK") ? "Reason for the request" : "Description",
            request.description(), 5, 5000);

        String author = null, isbn = null, publisher = null, edition = null,
               category = null, additionalInfo = null, issueCategory = null;
        if (type.equals("BOOK")) {
            author = requireLength("Author", request.author(), 2, 150);
            isbn = optionalLength("ISBN", request.isbn(), 20);
            if (isbn != null && !isbn.matches("[0-9Xx][0-9Xx\\- ]{8,18}[0-9Xx]")) {
                throw badRequest("ISBN does not look valid");
            }
            publisher = optionalLength("Publisher", request.publisher(), 150);
            edition = optionalLength("Edition", request.edition(), 50);
            category = optionalLength("Category", request.category(), 100);
            additionalInfo = optionalLength("Additional information",
                request.additionalInfo(), 2000);
        } else {
            issueCategory = clean(request.issueCategory()).toUpperCase();
            if (!ISSUE_CATEGORIES.contains(issueCategory)) {
                throw badRequest("Choose a valid issue category");
            }
        }

        Map<String, Object> user = currentUser(authentication);
        Object userId = user.get("user_id");

        Integer duplicates = jdbc.queryForObject("""
            SELECT COUNT(*) FROM library_requests
            WHERE user_id = ? AND request_type = ? AND status = 'PENDING'
              AND LOWER(TRIM(title)) = LOWER(TRIM(?))
            """, Integer.class, userId, type, title);
        if (duplicates != null && duplicates > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "You already have a pending request with this title. "
                + "Please wait for the library team to review it.");
        }

        ModerationService.Result moderationResult = moderation.check(
            title, description, author, publisher, edition, category,
            additionalInfo);
        boolean autoRejected = moderationResult.flagged();
        String status = autoRejected ? "AUTO_REJECTED" : "PENDING";

        Object memberId = jdbc.query(
            "SELECT member_id FROM members WHERE user_id = ?",
            rs -> rs.next() ? rs.getObject(1) : null, userId);

        KeyHolder keys = new GeneratedKeyHolder();
        final String fIssueCategory = issueCategory;
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement("""
                INSERT INTO library_requests
                    (user_id, member_id, request_type, title, description,
                     issue_category, status, public_rejection_reason,
                     rejection_reason, rejection_message,
                     moderation_category, decided_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, %s)
                """.formatted(autoRejected ? "CURRENT_TIMESTAMP" : "NULL"),
                Statement.RETURN_GENERATED_KEYS);
            ps.setObject(1, userId);
            ps.setObject(2, memberId);
            ps.setString(3, type);
            ps.setString(4, title);
            ps.setString(5, description);
            ps.setString(6, fIssueCategory);
            ps.setString(7, status);
            ps.setString(8, autoRejected ? AUTO_REJECT_REASON : null);
            ps.setString(9, autoRejected ? "Community Guidelines" : null);
            ps.setString(10, autoRejected ? AUTO_REJECT_REASON : null);
            ps.setString(11, autoRejected ? moderationResult.category() : null);
            return ps;
        }, keys);
        Number key = keys.getKey();
        long id = key == null ? 0 : key.longValue();

        if (type.equals("BOOK")) {
            jdbc.update("""
                INSERT INTO library_book_request_details
                    (request_id, author, isbn, publisher, edition, category,
                     additional_info)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """, id, author, isbn, publisher, edition, category, additionalInfo);
        }
        insertHistory(id, null, status,
            autoRejected ? null : userId,
            autoRejected ? AUTO_REJECT_REASON : null, null);

        return ResponseEntity.status(HttpStatus.CREATED)
            .body(memberView(detail(id)));
    }

    @GetMapping("/my")
    public List<Map<String, Object>> myRequests(
            @RequestParam(required = false) String status,
            Authentication authentication) {
        Map<String, Object> user = currentUser(authentication);
        StringBuilder sql = new StringBuilder(LIST_SQL)
            .append(" WHERE r.user_id = ? AND r.request_type = 'BOOK'");
        List<Object> args = new ArrayList<>(List.of(user.get("user_id")));
        appendStatusFilter(sql, args, status);
        sql.append(" ORDER BY r.created_at DESC, r.request_id DESC");
        return jdbc.queryForList(sql.toString(), args.toArray()).stream()
            .map(this::memberView).toList();
    }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id,
                                   Authentication authentication) {
        Map<String, Object> row = detail(id);
        requireOwnerOrStaff(row, authentication);
        return isStaff(authentication) ? staffView(row) : memberView(row);
    }

    @GetMapping("/{id}/history")
    public List<Map<String, Object>> history(@PathVariable long id,
                                             Authentication authentication) {
        Map<String, Object> row = detail(id);
        requireOwnerOrStaff(row, authentication);
        boolean staff = isStaff(authentication);
        List<Map<String, Object>> events = jdbc.queryForList("""
            SELECT h.history_id AS id, h.previous_status AS previousStatus,
                   h.new_status AS newStatus, h.changed_by AS changedBy,
                   u.full_name AS changedByName,
                   h.public_reason AS publicReason,
                   h.internal_note AS internalNote,
                   h.created_at AS createdAt
            FROM library_request_history h
            LEFT JOIN users u ON u.user_id = h.changed_by
            WHERE h.request_id = ?
            ORDER BY h.created_at ASC, h.history_id ASC
            """, id);
        return events.stream().map(event -> {
            Map<String, Object> view = new LinkedHashMap<>(event);
            // Who acted, in words the requester may see: themselves, the
            // library team, or the automatic system. Staff see real names
            // and the internal note; members never do.
            Object changedBy = event.get("changedBy");
            view.put("actor", changedBy == null ? "System (automatic)"
                : String.valueOf(changedBy).equals(String.valueOf(row.get("userId")))
                    ? "You" : "Library team");
            if (!staff) {
                view.remove("internalNote");
                view.remove("changedBy");
                view.remove("changedByName");
            }
            return view;
        }).toList();
    }

    /* ------------------------------------------------------------------ */
    /* Staff: Request Management                                           */
    /* ------------------------------------------------------------------ */

    @GetMapping
    public List<Map<String, Object>> adminList(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String role,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String from,
            @RequestParam(required = false) String to,
            Authentication authentication) {
        requireStaff(authentication);
        StringBuilder sql = new StringBuilder(LIST_SQL).append(" WHERE r.request_type = 'BOOK'");
        List<Object> args = new ArrayList<>();
        appendStatusFilter(sql, args, status);
        if (type != null && !type.isBlank()
                && !type.strip().equalsIgnoreCase("BOOK")) {
            throw badRequest("Book Request Management lists BOOK "
                + "requests only; historical issues are in Problem Reports");
        }
        if (role != null && !role.isBlank()) {
            sql.append(" AND UPPER(ro.role_name) = ?");
            args.add(role.strip().toUpperCase());
        }
        if (q != null && !q.isBlank()) {
            String like = "%" + escapeLike(q.strip()) + "%";
            // ESCAPE '!' matches BookRepository convention; backslash
            // escaping through Java text block + MySQL string parsing is
            // fragile and admin search failed live with a database error.
            // Regular string, not a text block: a text block strips the
            // leading space, producing "WHERE 1 = 1AND (...)" which MySQL
            // rejects (FUNCTION defaultdb.1AND does not exist).
            sql.append(" AND (r.title LIKE ? ESCAPE '!'"
                + " OR r.description LIKE ? ESCAPE '!'"
                + " OR u.full_name LIKE ? ESCAPE '!'"
                + " OR u.email LIKE ? ESCAPE '!'"
                + " OR d.author LIKE ? ESCAPE '!')");
            args.addAll(List.of(like, like, like, like, like));
        }
        if (from != null && !from.isBlank()) {
            sql.append(" AND r.created_at >= ?");
            args.add(from.strip() + " 00:00:00");
        }
        if (to != null && !to.isBlank()) {
            sql.append(" AND r.created_at < DATE_ADD(?, INTERVAL 1 DAY)");
            args.add(to.strip());
        }
        sql.append(" ORDER BY r.created_at DESC, r.request_id DESC LIMIT 500");
        return jdbc.queryForList(sql.toString(), args.toArray()).stream()
            .map(this::staffView).toList();
    }

    @GetMapping("/stats")
    public Map<String, Object> stats(Authentication authentication) {
        requireStaff(authentication);
        Map<String, Object> counts = new LinkedHashMap<>();
        STATUSES.forEach(s -> counts.put(s, 0L));
        jdbc.queryForList("""
            SELECT status, COUNT(*) AS total FROM library_requests WHERE request_type = 'BOOK' GROUP BY status
            """).forEach(row -> counts.put(String.valueOf(row.get("status")),
                ((Number) row.get("total")).longValue()));
        return counts;
    }

    @PatchMapping("/{id}/approve")
    @Transactional
    public Map<String, Object> approve(@PathVariable long id,
                                       @RequestBody(required = false) ApproveRequest request,
                                       Authentication authentication) {
        requireStaff(authentication);
        Map<String, Object> user = currentUser(authentication);
        String internalNote = request == null ? null
            : optionalLength("Internal note", request.internalNote(), 2000);
        int updated = jdbc.update("""
            UPDATE library_requests
            SET status = 'APPROVED', decided_by = ?, decided_at = CURRENT_TIMESTAMP,
                public_rejection_reason = NULL,
                rejection_reason = NULL, rejection_message = NULL
            WHERE request_id = ? AND status = 'PENDING'
            """, user.get("user_id"), id);
        requireDecidable(id, updated);
        insertHistory(id, "PENDING", "APPROVED", user.get("user_id"), null, internalNote);
        return staffView(detail(id));
    }

    @PatchMapping("/{id}/reject")
    @Transactional
    public Map<String, Object> reject(@PathVariable long id,
                                      @RequestBody RejectRequest request,
                                      Authentication authentication) {
        requireStaff(authentication);
        if (request == null) {
            throw badRequest("A rejection reason is required");
        }
        String preset = clean(request.preset());
        if (!REJECT_PRESETS.contains(preset)) {
            throw badRequest("Choose a rejection reason");
        }
        String explanation = optionalLength("Explanation", request.explanation(), 450);
        String message = optionalLength("Rejection message", request.message(), 1000);
        if (message == null) {
            // Older clients sent only preset + explanation; derive the
            // final student-visible message from those fields.
            if (preset.equals("Other") && explanation == null) {
                throw badRequest("Please explain the rejection reason for 'Other'");
            }
            message = explanation == null
                ? templateMessage(preset, "there", "your request")
                : preset.equals("Other") ? explanation : preset + ": " + explanation;
        }
        String internalNote = optionalLength("Internal note", request.internalNote(), 2000);

        Map<String, Object> user = currentUser(authentication);
        int updated = jdbc.update("""
            UPDATE library_requests
            SET status = 'REJECTED_BY_ADMIN', decided_by = ?,
                decided_at = CURRENT_TIMESTAMP, public_rejection_reason = ?,
                rejection_reason = ?, rejection_message = ?
            WHERE request_id = ? AND status = 'PENDING'
            """, user.get("user_id"), message, preset, message, id);
        requireDecidable(id, updated);
        insertHistory(id, "PENDING", "REJECTED_BY_ADMIN",
            user.get("user_id"), message, internalNote);
        return staffView(detail(id));
    }

    /* Staff Delete (Rakib 2026-12-18): permanently remove a BOOK
       request from the database — history, book details, then the
       request row, FK-safe and transactional. Historical ISSUE rows
       are deleted from Problem Reports, never through this endpoint:
       a non-BOOK id answers 404 here so the two flows cannot cross. */
    @DeleteMapping("/{id}")
    @Transactional
    public Map<String, Object> delete(@PathVariable long id,
                                      Authentication authentication) {
        requireStaff(authentication);
        Map<String, Object> row = detail(id);
        if (!"BOOK".equals(row.get("type"))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Book request not found");
        }
        jdbc.update("DELETE FROM library_request_history WHERE request_id = ?", id);
        jdbc.update("DELETE FROM library_book_request_details WHERE request_id = ?", id);
        int deleted = jdbc.update(
            "DELETE FROM library_requests WHERE request_id = ? AND request_type = 'BOOK'",
            id);
        if (deleted != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Book request not found");
        }
        return Map.of("deleted", true, "id", id);
    }

    /* AI-predicted rejection message (Copilot-style): template first in
       the UI, then this staff-only endpoint reads the request facts and
       asks Gemini for a message for the selected preset. Any AI problem
       falls back to the template; rejection is never blocked. No email,
       phone or student id is sent to the model. */
    @PostMapping("/{id}/rejection-message-suggestion")
    public Map<String, Object> rejectionMessageSuggestion(
            @PathVariable long id,
            @RequestBody(required = false) SuggestionRequest request,
            Authentication authentication) {
        requireStaff(authentication);
        String preset = request == null ? ""
            : clean(request.preset() != null ? request.preset() : request.reason());
        if (!REJECT_PRESETS.contains(preset)) {
            throw badRequest("Choose a rejection reason");
        }
        Map<String, Object> row = detail(id);
        if (!"PENDING".equals(row.get("status"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "This request was already decided and cannot be rejected again");
        }
        String requesterName = String.valueOf(row.getOrDefault("requesterName", "there"));
        String template = templateMessage(preset, requesterName,
            String.valueOf(row.getOrDefault("title", "your request")));
        if (ai != null) {
            StringBuilder context = new StringBuilder()
                .append("Selected rejection reason: ").append(preset)
                .append("\nRequester name: ").append(requesterName)
                .append("\nRequester role: ").append(row.get("requesterRole"))
                .append("\nRequest type: ")
                .append("BOOK".equals(row.get("type")) ? "New book request" : "Library issue report")
                .append("\nTitle: ").append(row.get("title"))
                .append("\nDescription/reason: ")
                .append(truncate(row.get("description"), 1200));
            if (row.get("issueCategory") != null) {
                context.append("\nIssue category: ").append(row.get("issueCategory"));
            }
            if ("BOOK".equals(row.get("type"))) {
                appendFact(context, "Author", row.get("author"));
                appendFact(context, "ISBN", row.get("isbn"));
                appendFact(context, "Publisher", row.get("publisher"));
                appendFact(context, "Edition", row.get("edition"));
                appendFact(context, "Category", row.get("category"));
                appendFact(context, "Additional information",
                    truncate(row.get("additionalInfo"), 600));
            }
            context.append("\nSubmitted at: ").append(row.get("createdAt"));
            java.util.Optional<String> aiMessage = ai
                .suggestLibraryRequestRejectionMessage(
                    authentication.getName(), context.toString());
            if (aiMessage.isPresent() && !aiMessage.get().isBlank()) {
                return Map.of("message", aiMessage.get(), "source", "AI",
                    "preset", preset, "reason", preset);
            }
        }
        return Map.of("message", template, "source", "TEMPLATE",
            "preset", preset, "reason", preset);
    }

    /* Same wording as the frontend template; used when AI is unavailable. */
    static String templateMessage(String preset, String requesterName, String title) {
        String opening = "Dear " + requesterName + ", your request \"" + title
            + "\" could not be approved";
        String body = switch (preset) {
            case "Duplicate request" -> " because a similar request is already being processed. Please wait for the earlier request to be decided.";
            case "Book already available" -> " because this book is already available in the library catalogue. Please search the catalogue and borrow or reserve it.";
            case "Insufficient information" -> " because some required information is incomplete. Please submit a new request with full details.";
            case "Outside library scope" -> " because it is outside the scope of the library service. Please contact the library desk if you need guidance.";
            case "Not feasible at this time" -> " because it is not feasible at this time. You may submit the request again later.";
            case "Invalid request" -> " because the request is not valid for library action. Please check the details and submit a new request if needed.";
            default -> ". Please contact the library desk for more information.";
        };
        return opening + body + " Thank you for using the IIUC Library.";
    }

    private static void appendFact(StringBuilder context, String label, Object value) {
        if (value != null && !String.valueOf(value).isBlank()) {
            context.append("\n").append(label).append(": ").append(value);
        }
    }

    private static String truncate(Object value, int max) {
        if (value == null) return "";
        String text = String.valueOf(value);
        return text.length() <= max ? text : text.substring(0, max);
    }

    /* ------------------------------------------------------------------ */

    private static final String LIST_SQL = """
        SELECT r.request_id AS id, r.user_id AS userId, r.member_id AS memberId,
               u.full_name AS requesterName, u.email AS requesterEmail,
               ro.role_name AS requesterRole,
               r.request_type AS type, r.title, r.description,
               r.issue_category AS issueCategory, r.status,
               COALESCE(r.rejection_reason, r.public_rejection_reason)
                   AS rejectionReason,
               r.rejection_message AS rejectionMessage,
               r.public_rejection_reason AS publicRejectionReason,
               r.moderation_category AS moderationCategory,
               r.decided_by AS decidedBy, du.full_name AS decidedByName,
               r.decided_at AS decidedAt,
               r.created_at AS createdAt, r.updated_at AS updatedAt,
               d.author, d.isbn, d.publisher, d.edition, d.category,
               d.additional_info AS additionalInfo
        FROM library_requests r
        JOIN users u ON u.user_id = r.user_id
        JOIN roles ro ON ro.role_id = u.role_id
        LEFT JOIN users du ON du.user_id = r.decided_by
        LEFT JOIN library_book_request_details d ON d.request_id = r.request_id
        """;

    private Map<String, Object> detail(long id) {
        List<Map<String, Object>> rows =
            jdbc.queryForList(LIST_SQL + " WHERE r.request_id = ?", id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Request not found");
        }
        return new LinkedHashMap<>(rows.get(0));
    }

    /** Requester-facing view: no moderation metadata, no staff internals. */
    private Map<String, Object> memberView(Map<String, Object> row) {
        Map<String, Object> view = new LinkedHashMap<>(row);
        view.remove("moderationCategory");
        view.remove("decidedBy");
        view.remove("decidedByName");
        view.remove("requesterName");
        view.remove("requesterEmail");
        view.remove("requesterRole");
        return view;
    }

    private Map<String, Object> staffView(Map<String, Object> row) {
        return new LinkedHashMap<>(row);
    }

    private void insertHistory(long requestId, String previousStatus,
                               String newStatus, Object changedBy,
                               String publicReason, String internalNote) {
        jdbc.update("""
            INSERT INTO library_request_history
                (request_id, previous_status, new_status, changed_by,
                 public_reason, internal_note)
            VALUES (?, ?, ?, ?, ?, ?)
            """, requestId, previousStatus, newStatus, changedBy,
            publicReason, internalNote);
    }

    /** The status='PENDING' guard makes double/concurrent decisions safe:
     *  only the first decision updates a row; later ones get 409. */
    private void requireDecidable(long id, int updated) {
        if (updated == 1) return;
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT status FROM library_requests WHERE request_id = ?", id);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Request not found");
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT,
            "This request was already decided (" + rows.get(0).get("status")
            + ") and cannot be decided again");
    }

    private void appendStatusFilter(StringBuilder sql, List<Object> args, String status) {
        if (status == null || status.isBlank()) return;
        String clean = status.strip().toUpperCase();
        if (!STATUSES.contains(clean)) {
            throw badRequest("Status must be PENDING, APPROVED, "
                + "REJECTED_BY_ADMIN or AUTO_REJECTED");
        }
        sql.append(" AND r.status = ?");
        args.add(clean);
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

    private void requireOwnerOrStaff(Map<String, Object> row, Authentication authentication) {
        if (isStaff(authentication)) return;
        Map<String, Object> user = currentUser(authentication);
        Object owner = row.get("userId");
        if (owner == null || !owner.toString().equals(user.get("user_id").toString())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Request not found");
        }
    }

    private void requireStaff(Authentication authentication) {
        if (!isStaff(authentication)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "Only library staff can manage requests");
        }
    }

    private boolean isStaff(Authentication authentication) {
        return authentication.getAuthorities().stream()
            .map(GrantedAuthority::getAuthority)
            .anyMatch(role -> role.equals("ROLE_ADMIN") || role.equals("ROLE_LIBRARIAN"));
    }

    private static String clean(String value) {
        return value == null ? "" : value.strip();
    }

    private static String requireLength(String label, String value, int min, int max) {
        String clean = clean(value);
        if (clean.length() < min || clean.length() > max) {
            throw badRequest(label + " must be between " + min + " and "
                + max + " characters");
        }
        return clean;
    }

    private static String optionalLength(String label, String value, int max) {
        String clean = clean(value);
        if (clean.isEmpty()) return null;
        if (clean.length() > max) {
            throw badRequest(label + " must be at most " + max + " characters");
        }
        return clean;
    }

    private static String escapeLike(String value) {
        return value.replace("!", "!!").replace("%", "!%").replace("_", "!_");
    }

    private static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }
}
