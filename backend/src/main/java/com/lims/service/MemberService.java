package com.lims.service;

import com.lims.dto.ImportResult;
import com.lims.dto.MemberCreateRequest;
import com.lims.dto.MemberResponse;
import com.lims.dto.MemberUpdateRequest;
import com.lims.exception.CodedResponseStatusException;
import com.lims.entity.Member;
import com.lims.entity.MemberType;
import com.lims.entity.Role;
import com.lims.entity.User;
import com.lims.repository.MemberRepository;
import com.lims.repository.MemberTypeRepository;
import com.lims.repository.RoleRepository;
import com.lims.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@Transactional
public class MemberService {
    /** Bulk-imported members get a random, unknown password (see importCsv). */

    private static final Set<String> MEMBERSHIP_STATUSES = Set.of("ACTIVE", "EXPIRED", "SUSPENDED");
    private static final Set<String> ROLE_PER_TYPE = Set.of("STUDENT", "TEACHER", "GENERAL");

    private final UserRepository users;
    private final RoleRepository roles;
    private final MemberTypeRepository memberTypes;
    private final MemberRepository members;
    private final PasswordEncoder passwordEncoder;
    private final JdbcTemplate jdbc;

    public MemberService(UserRepository users, RoleRepository roles,
                         MemberTypeRepository memberTypes, MemberRepository members,
                         PasswordEncoder passwordEncoder, JdbcTemplate jdbc) {
        this.users = users;
        this.roles = roles;
        this.memberTypes = memberTypes;
        this.members = members;
        this.passwordEncoder = passwordEncoder;
        this.jdbc = jdbc;
    }

    public MemberResponse create(MemberCreateRequest request) {
        String email = request.email().trim().toLowerCase();
        if (users.existsByEmail(email)) {
            throw new CodedResponseStatusException(HttpStatus.CONFLICT, "ACCOUNT_EXISTS",
                "An account already exists for this email");
        }
        MemberType memberType = getMemberType(request.memberTypeName());
        User user = newUser(request.fullName(), email, request.password(), request.phone(),
            roleFor(memberType.getTypeName()));
        Member member = newMember(user, memberType, LocalDate.now());
        return toResponse(member, activeBorrowingCounts());
    }

    @Transactional(readOnly = true)
    public List<MemberResponse> list() {
        Map<Long, Long> counts = activeBorrowingCounts();
        return members.findAll().stream().map(member -> toResponse(member, counts)).toList();
    }

    @Transactional(readOnly = true)
    public MemberResponse get(Long id) {
        return toResponse(getMember(id), activeBorrowingCounts());
    }

    public MemberResponse update(Long id, MemberUpdateRequest request) {
        Member member = getMember(id);
        String status = request.status().trim().toUpperCase();
        if (!MEMBERSHIP_STATUSES.contains(status)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown membership status: " + status);
        }
        MemberType newType = getMemberType(request.memberTypeName());
        if (!newType.getId().equals(member.getMemberType().getId())) {
            // Borrowing limits and due dates were fixed by the current type
            // when the loans were issued; switching type mid-loan would
            // rewrite them after the fact.
            long active = activeLoanCount(id);
            if (active > 0) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "Cannot change member type while " + active + " book(s) are on loan");
            }
        }
        member.setMemberType(newType);
        member.setExpiryDate(request.expiryDate());
        member.setStatus(status);
        member = members.save(member);
        // Keep the login in step with the membership: reactivating a
        // membership restores the login that deactivate/clearance disabled,
        // and a non-ACTIVE membership does not keep a live login.
        User user = member.getUser();
        boolean shouldBeActive = "ACTIVE".equals(status);
        if (user.isActive() != shouldBeActive) {
            user.setActive(shouldBeActive);
            users.save(user);
        }
        return toResponse(member, activeBorrowingCounts());
    }

    /**
     * Soft delete: membership suspended and the login disabled; history is
     * kept. Blocked while books are still on loan or fines are unpaid —
     * deactivating first would strand the loan with nobody able to act on
     * it (the same rule clearance already enforces).
     */
    public void deactivate(Long id) {
        deactivate(id, null);
    }

    public void deactivate(Long id, String actorEmail) {
        Member member = getMember(id);
        guardLifecycleTarget(member, actorEmail);
        long active = activeLoanCount(id);
        BigDecimal unpaid = unpaidFineBalance(id);
        if (active > 0 || unpaid.compareTo(BigDecimal.ZERO) > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Deactivation blocked: " + active + " book(s) still on loan, unpaid fine balance "
                    + unpaid.toPlainString());
        }
        member.setStatus("SUSPENDED");
        members.save(member);
        User user = member.getUser();
        user.setActive(false);
        users.save(user);
    }

    /**
     * Hard delete for accounts created in error / test accounts: removes
     * the member and its login, but only when nothing in the library's
     * history references them. Any loan, reservation, request, report,
     * student-record link or staff action keeps the account (409) and
     * deactivation is the safe alternative.
     */
    public void deletePermanently(Long id, String actorEmail) {
        Member member = getMember(id);
        guardLifecycleTarget(member, actorEmail);
        long history = historyReferenceCount(member);
        if (history > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Delete blocked: this member has " + history
                    + " history record(s) (loans, reservations, requests, reports or links). "
                    + "Deactivate the account instead.");
        }
        User user = member.getUser();
        members.delete(member);
        users.delete(user);
    }

    /** Staff logins and the signed-in admin's own account are never
     *  deactivated/deleted from the members list. */
    private void guardLifecycleTarget(Member member, String actorEmail) {
        User user = member.getUser();
        if (actorEmail != null && actorEmail.equalsIgnoreCase(user.getEmail())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "You cannot deactivate or delete your own account");
        }
        String role = user.getRole() == null ? "" : user.getRole().getName();
        if ("ADMIN".equals(role) || "LIBRARIAN".equals(role)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Staff accounts cannot be deactivated or deleted from the members list");
        }
    }

    private long historyReferenceCount(Member member) {
        Long count = jdbc.queryForObject("""
            SELECT
              (SELECT COUNT(*) FROM borrowings WHERE member_id = ?)
            + (SELECT COUNT(*) FROM reservations WHERE member_id = ?)
            + (SELECT COUNT(*) FROM borrow_requests WHERE member_id = ?)
            + (SELECT COUNT(*) FROM student_records WHERE member_id = ?)
            + (SELECT COUNT(*) FROM student_reports WHERE member_id = ? OR user_id = ?)
            + (SELECT COUNT(*) FROM library_requests WHERE member_id = ? OR user_id = ?)
            + (SELECT COUNT(*) FROM ai_chat_log WHERE user_id = ?)
            + (SELECT COUNT(*) FROM borrowings WHERE issued_by = ?)
            + (SELECT COUNT(*) FROM payments WHERE received_by = ?)
            + (SELECT COUNT(*) FROM library_requests WHERE decided_by = ?)
            + (SELECT COUNT(*) FROM library_request_history WHERE changed_by = ?)
            + (SELECT COUNT(*) FROM student_import_batches WHERE uploaded_by = ?)
            """, Long.class,
            member.getId(), member.getId(), member.getId(), member.getId(),
            member.getId(), member.getUser().getId(),
            member.getId(), member.getUser().getId(),
            member.getUser().getId(), member.getUser().getId(),
            member.getUser().getId(), member.getUser().getId(),
            member.getUser().getId(), member.getUser().getId());
        return count == null ? 0 : count;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> history(Long memberId) {
        getMember(memberId);
        return borrowingHistory(memberId);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> myHistory(String email) {
        User user = users.findByEmail(email)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Current user not found"));
        Member member = members.findByUser(user)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                "No library membership is linked to this account"));
        return borrowingHistory(member.getId());
    }

    /**
     * Bulk registration from admission data. Expected CSV header:
     * full_name,email,phone,member_type[,join_date]. Duplicate emails and
     * unknown member types are skipped and reported, never duplicated.
     */
    public ImportResult importCsv(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CSV file is required");
        }
        String content;
        try {
            content = new String(file.getBytes(), StandardCharsets.UTF_8);
        } catch (IOException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Could not read the uploaded file");
        }
        // Excel exports often start with a UTF-8 BOM; without stripping it
        // the first header cell is "\uFEFFfull_name" and every import fails.
        if (content.startsWith("\uFEFF")) {
            content = content.substring(1);
        }
        List<List<String>> rows = parseCsv(content);
        if (rows.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CSV file is empty");
        }
        Map<String, Integer> columns = headerIndex(rows.get(0));
        for (String required : List.of("full_name", "email", "member_type")) {
            if (!columns.containsKey(required)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "CSV header must include column: " + required);
            }
        }

        int created = 0;
        int skipped = 0;
        List<String> errors = new ArrayList<>();
        Set<String> seenInFile = new HashSet<>();
        for (int i = 1; i < rows.size(); i++) {
            List<String> cells = rows.get(i);
            if (cells.stream().allMatch(String::isBlank)) {
                continue;
            }
            int lineNumber = i + 1;
            String fullName = cell(cells, columns.get("full_name"));
            String email = cell(cells, columns.get("email"));
            String phone = columns.containsKey("phone") ? cell(cells, columns.get("phone")) : null;
            String typeName = cell(cells, columns.get("member_type"));
            String joinDateText = columns.containsKey("join_date") ? cell(cells, columns.get("join_date")) : null;

            if (fullName == null || email == null || typeName == null) {
                skipped++;
                addError(errors, "Line " + lineNumber + ": full_name, email and member_type are required");
                continue;
            }
            String normalizedEmail = email.toLowerCase();
            // Validate before creating anything: an invalid email used to
            // become a login that can never sign in or reset its password,
            // and an over-long field failed at the database and rolled
            // back the whole import instead of skipping one row.
            String invalid = validateImportRow(fullName, normalizedEmail, phone);
            if (invalid != null) {
                skipped++;
                addError(errors, "Line " + lineNumber + ": " + invalid);
                continue;
            }
            if (seenInFile.contains(normalizedEmail) || users.existsByEmail(normalizedEmail)) {
                skipped++;
                addError(errors, "Line " + lineNumber + ": duplicate email " + normalizedEmail + " skipped");
                continue;
            }
            MemberType memberType;
            try {
                memberType = getMemberType(typeName);
            } catch (ResponseStatusException ex) {
                skipped++;
                addError(errors, "Line " + lineNumber + ": " + ex.getReason());
                continue;
            }
            LocalDate joinDate = LocalDate.now();
            if (joinDateText != null) {
                try {
                    joinDate = LocalDate.parse(joinDateText);
                } catch (DateTimeParseException ex) {
                    skipped++;
                    addError(errors, "Line " + lineNumber + ": join_date must be YYYY-MM-DD");
                    continue;
                }
            }
            // Only a row that will actually be created marks the email as
            // seen, so a valid later row is not lost to an invalid first one.
            seenInFile.add(normalizedEmail);
            User user = newUser(fullName, normalizedEmail, randomInitialPassword(), phone,
                roleFor(memberType.getTypeName()));
            newMember(user, memberType, joinDate);
            created++;
        }
        return new ImportResult(created, skipped, errors);
    }

    private static final java.util.regex.Pattern IMPORT_EMAIL =
        java.util.regex.Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");

    /** Same field limits MemberCreateRequest enforces for single creates. */
    private static String validateImportRow(String fullName, String email, String phone) {
        if (fullName.length() > 120) {
            return "full_name is longer than 120 characters";
        }
        if (email.length() > 150 || !IMPORT_EMAIL.matcher(email).matches()) {
            return "invalid email " + email;
        }
        if (phone != null && phone.length() > 25) {
            return "phone is longer than 25 characters";
        }
        return null;
    }

    /**
     * Minimal RFC 4180 reader: quoted cells may contain commas, quotes
     * (doubled) and newlines. The old split(",") shifted every column
     * after a name like "Hasan, Rakibul" and imported garbage.
     */
    private static List<List<String>> parseCsv(String content) {
        List<List<String>> rows = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < content.length(); i++) {
            char c = content.charAt(i);
            if (inQuotes) {
                if (c == '"') {
                    if (i + 1 < content.length() && content.charAt(i + 1) == '"') {
                        cell.append('"');
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    cell.append(c);
                }
            } else if (c == '"' && cell.length() == 0) {
                inQuotes = true;
            } else if (c == ',') {
                row.add(cell.toString());
                cell.setLength(0);
            } else if (c == '\n' || c == '\r') {
                if (c == '\r' && i + 1 < content.length() && content.charAt(i + 1) == '\n') {
                    i++;
                }
                row.add(cell.toString());
                cell.setLength(0);
                rows.add(row);
                row = new ArrayList<>();
            } else {
                cell.append(c);
            }
        }
        if (cell.length() > 0 || !row.isEmpty()) {
            row.add(cell.toString());
            rows.add(row);
        }
        return rows;
    }

    /**
     * Library clearance (from the librarian interview): a member is cleared
     * only when every book is returned and every fine is settled. Clearance
     * ends the membership and disables the login.
     */
    private long activeLoanCount(Long memberId) {
        Long active = jdbc.queryForObject(
            "SELECT COUNT(*) FROM borrowings WHERE member_id = ? AND return_date IS NULL",
            Long.class, memberId);
        return active == null ? 0 : active;
    }

    private BigDecimal unpaidFineBalance(Long memberId) {
        BigDecimal unpaid = jdbc.queryForObject("""
            SELECT COALESCE(SUM(fb.balance_due), 0)
            FROM vw_fine_balances fb
            JOIN borrowings br ON br.borrowing_id = fb.borrowing_id
            WHERE br.member_id = ? AND fb.fine_status IN ('UNPAID','PARTIALLY_PAID')
            """, BigDecimal.class, memberId);
        return unpaid == null ? BigDecimal.ZERO : unpaid;
    }

    public Map<String, Object> clearance(Long memberId) {
        Member member = getMember(memberId);
        long activeCount = activeLoanCount(memberId);
        BigDecimal unpaidBalance = unpaidFineBalance(memberId);
        if (activeCount > 0 || unpaidBalance.compareTo(BigDecimal.ZERO) > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Clearance blocked: " + activeCount + " book(s) still on loan, unpaid fine balance "
                    + unpaidBalance.toPlainString());
        }
        member.setStatus("EXPIRED");
        members.save(member);
        User user = member.getUser();
        user.setActive(false);
        users.save(user);
        return Map.of(
            "memberId", memberId,
            "cleared", true,
            "message", "Clearance granted: membership closed and login deactivated");
    }

    private List<Map<String, Object>> borrowingHistory(Long memberId) {
        return jdbc.queryForList("""
            SELECT br.borrowing_id, b.title, bc.accession_number,
                   br.issue_date, br.due_date, br.return_date, br.renewal_count,
                   br.borrowing_status, f.fine_amount, f.fine_status
            FROM borrowings br
            JOIN book_copies bc ON bc.copy_id = br.copy_id
            JOIN books b ON b.book_id = bc.book_id
            LEFT JOIN fines f ON f.borrowing_id = br.borrowing_id
            WHERE br.member_id = ?
            ORDER BY br.issue_date DESC, br.borrowing_id DESC
            """, memberId);
    }

    private Map<Long, Long> activeBorrowingCounts() {
        Map<Long, Long> counts = new HashMap<>();
        jdbc.queryForList(
                "SELECT member_id, COUNT(*) AS active_count FROM borrowings "
                    + "WHERE return_date IS NULL GROUP BY member_id")
            .forEach(row -> counts.put(
                ((Number) row.get("member_id")).longValue(),
                ((Number) row.get("active_count")).longValue()));
        return counts;
    }

    /**
     * Imported members receive a random password nobody knows - there is
     * no shared default left to leak. A member sets their own password
     * through the email-code forgot-password flow (or staff reset it).
     */
    private static String randomInitialPassword() {
        return java.util.UUID.randomUUID().toString();
    }

    private User newUser(String fullName, String email, String rawPassword, String phone, Role role) {
        User user = new User();
        user.setRole(role);
        user.setFullName(fullName.trim());
        user.setEmail(email.trim().toLowerCase());
        user.setPasswordHash(passwordEncoder.encode(rawPassword));
        user.setPhone(phone == null || phone.isBlank() ? null : phone.trim());
        user.setActive(true);
        return users.save(user);
    }

    private Member newMember(User user, MemberType memberType, LocalDate joinDate) {
        Member member = new Member();
        member.setUser(user);
        member.setMemberType(memberType);
        member.setJoinDate(joinDate);
        member.setStatus("ACTIVE");
        return members.save(member);
    }

    private Role roleFor(String memberTypeName) {
        if (ROLE_PER_TYPE.contains(memberTypeName)) {
            return roles.findByName(memberTypeName)
                .orElseGet(() -> roles.findByName("MEMBER")
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Role MEMBER is not configured")));
        }
        return roles.findByName("MEMBER")
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Role MEMBER is not configured"));
    }

    private MemberType getMemberType(String typeName) {
        String normalized = typeName == null ? "" : typeName.trim().toUpperCase();
        return memberTypes.findByTypeName(normalized)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Unknown member type: " + typeName));
    }

    private Member getMember(Long id) {
        return members.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Member not found"));
    }

    private MemberResponse toResponse(Member member, Map<Long, Long> activeCounts) {
        User user = member.getUser();
        return new MemberResponse(
            member.getId(),
            user.getId(),
            user.getFullName(),
            user.getEmail(),
            user.getPhone(),
            member.getMemberType().getTypeName(),
            member.getJoinDate(),
            member.getExpiryDate(),
            member.getStatus(),
            activeCounts.getOrDefault(member.getId(), 0L)
        );
    }

    private static Map<String, Integer> headerIndex(List<String> headerCells) {
        Map<String, Integer> index = new HashMap<>();
        for (int i = 0; i < headerCells.size(); i++) {
            index.put(headerCells.get(i).trim().toLowerCase(), i);
        }
        return index;
    }

    private static String cell(List<String> cells, int index) {
        if (index < 0 || index >= cells.size()) {
            return null;
        }
        String value = cells.get(index).trim();
        return value.isEmpty() ? null : value;
    }

    private static void addError(List<String> errors, String message) {
        if (errors.size() < 100) {
            errors.add(message);
        }
    }
}
