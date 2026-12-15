package com.lims.service;

import com.lims.dto.ImportResult;
import com.lims.dto.MemberCreateRequest;
import com.lims.dto.MemberResponse;
import com.lims.dto.MemberUpdateRequest;
import com.lims.entity.Member;
import com.lims.entity.MemberType;
import com.lims.entity.Role;
import com.lims.entity.User;
import com.lims.repository.MemberRepository;
import com.lims.repository.MemberTypeRepository;
import com.lims.repository.RoleRepository;
import com.lims.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Member lifecycle rules from the librarian interview and the security
 * passes: unique emails, known member types/statuses, clearance only when
 * nothing is on loan and no fine is open, and CSV import that skips
 * duplicates instead of duplicating members.
 */
@ExtendWith(MockitoExtension.class)
class MemberServiceTest {
    @Mock private UserRepository users;
    @Mock private RoleRepository roles;
    @Mock private MemberTypeRepository memberTypes;
    @Mock private MemberRepository members;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private JdbcTemplate jdbc;

    @InjectMocks private MemberService service;

    private MemberType studentType;
    private MemberType generalType;
    private Role studentRole;

    @BeforeEach
    void setUp() {
        studentType = new MemberType();
        studentType.setId(1L);
        studentType.setTypeName("STUDENT");

        generalType = new MemberType();
        generalType.setId(3L);
        generalType.setTypeName("GENERAL");

        studentRole = new Role();
        studentRole.setId(2L);
        studentRole.setName("STUDENT");
    }

    private Member existingMember(long id) {
        User user = new User();
        user.setId(42L);
        user.setFullName("Existing Member");
        user.setEmail("member@x.com");
        user.setActive(true);
        Member member = new Member();
        member.setId(id);
        member.setUser(user);
        member.setMemberType(studentType);
        member.setJoinDate(LocalDate.of(2026, 1, 10));
        member.setStatus("ACTIVE");
        return member;
    }

    private void stubSaves() {
        when(users.save(any(User.class))).thenAnswer(invocation -> {
            User user = invocation.getArgument(0);
            user.setId(42L);
            return user;
        });
        when(members.save(any(Member.class))).thenAnswer(invocation -> {
            Member member = invocation.getArgument(0);
            member.setId(9L);
            return member;
        });
    }

    @Test
    void createNormalizesEmailAndAssignsTypeRole() {
        when(users.existsByEmail("new@x.com")).thenReturn(false);
        when(memberTypes.findByTypeName("STUDENT")).thenReturn(Optional.of(studentType));
        when(roles.findByName("STUDENT")).thenReturn(Optional.of(studentRole));
        when(passwordEncoder.encode("password123")).thenReturn("HASHED");
        stubSaves();
        when(jdbc.queryForList(anyString())).thenReturn(List.of());

        MemberResponse response = service.create(new MemberCreateRequest(
            "  New Student ", " New@X.com ", "password123", " 017 ", "student"));

        assertEquals(9L, response.memberId());
        assertEquals("New Student", response.fullName());
        assertEquals("new@x.com", response.email());
        assertEquals("017", response.phone());
        assertEquals("STUDENT", response.memberType());
        assertEquals("ACTIVE", response.status());
        verify(passwordEncoder).encode("password123");
    }

    @Test
    void createRejectsDuplicateEmail() {
        when(users.existsByEmail("dup@x.com")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(new MemberCreateRequest(
                "Dup", "dup@x.com", "password123", null, "STUDENT")));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(members, never()).save(any(Member.class));
    }

    @Test
    void createRejectsUnknownMemberType() {
        when(users.existsByEmail("new@x.com")).thenReturn(false);
        when(memberTypes.findByTypeName("WIZARD")).thenReturn(Optional.empty());

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.create(new MemberCreateRequest(
                "New", "new@x.com", "password123", null, "WIZARD")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(users, never()).save(any(User.class));
    }

    @Test
    void updateRejectsUnknownStatus() {
        when(members.findById(9L)).thenReturn(Optional.of(existingMember(9L)));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.update(9L, new MemberUpdateRequest("STUDENT", null, "BROKEN")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void updateChangesTypeStatusAndExpiry() {
        Member member = existingMember(9L);
        when(members.findById(9L)).thenReturn(Optional.of(member));
        when(memberTypes.findByTypeName("GENERAL")).thenReturn(Optional.of(generalType));
        when(members.save(member)).thenReturn(member);
        when(jdbc.queryForList(anyString())).thenReturn(List.of());

        MemberResponse response = service.update(9L, new MemberUpdateRequest(
            "GENERAL", LocalDate.of(2027, 6, 30), "suspended"));

        assertEquals("GENERAL", response.memberType());
        assertEquals("SUSPENDED", response.status());
        assertEquals(LocalDate.of(2027, 6, 30), response.expiryDate());
    }

    @Test
    void deactivateSuspendsMemberAndDisablesLogin() {
        Member member = existingMember(9L);
        when(members.findById(9L)).thenReturn(Optional.of(member));

        service.deactivate(9L);

        assertEquals("SUSPENDED", member.getStatus());
        assertFalse(member.getUser().isActive());
        verify(members).save(member);
        verify(users).save(member.getUser());
    }

    @Test
    void updateToActiveReenablesLogin() {
        Member member = existingMember(9L);
        member.setStatus("SUSPENDED");
        member.getUser().setActive(false);
        when(members.findById(9L)).thenReturn(Optional.of(member));
        when(memberTypes.findByTypeName("STUDENT")).thenReturn(Optional.of(studentType));
        when(members.save(member)).thenReturn(member);
        when(jdbc.queryForList(anyString())).thenReturn(List.of());

        MemberResponse response = service.update(9L, new MemberUpdateRequest(
            "STUDENT", null, "ACTIVE"));

        assertEquals("ACTIVE", response.status());
        assertTrue(member.getUser().isActive());
        verify(users).save(member.getUser());
    }

    @Test
    void updateTypeChangeBlockedWhileBooksOnLoan() {
        Member member = existingMember(9L);
        when(members.findById(9L)).thenReturn(Optional.of(member));
        when(memberTypes.findByTypeName("GENERAL")).thenReturn(Optional.of(generalType));
        when(jdbc.queryForObject(contains("COUNT(*)"), eq(Long.class), eq(9L))).thenReturn(1L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.update(9L, new MemberUpdateRequest("GENERAL", null, "ACTIVE")));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(members, never()).save(any(Member.class));
    }

    @Test
    void deactivateBlockedByActiveLoan() {
        when(members.findById(9L)).thenReturn(Optional.of(existingMember(9L)));
        when(jdbc.queryForObject(contains("COUNT(*)"), eq(Long.class), eq(9L))).thenReturn(2L);
        when(jdbc.queryForObject(contains("SUM(fb.balance_due)"), eq(BigDecimal.class), eq(9L)))
            .thenReturn(BigDecimal.ZERO);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.deactivate(9L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(members, never()).save(any(Member.class));
    }

    @Test
    void deactivateBlockedByUnpaidFine() {
        when(members.findById(9L)).thenReturn(Optional.of(existingMember(9L)));
        when(jdbc.queryForObject(contains("COUNT(*)"), eq(Long.class), eq(9L))).thenReturn(0L);
        when(jdbc.queryForObject(contains("SUM(fb.balance_due)"), eq(BigDecimal.class), eq(9L)))
            .thenReturn(new BigDecimal("5.00"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.deactivate(9L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(members, never()).save(any(Member.class));
    }

    @Test
    void clearanceBlockedByActiveLoan() {
        when(members.findById(9L)).thenReturn(Optional.of(existingMember(9L)));
        when(jdbc.queryForObject(contains("COUNT(*)"), eq(Long.class), eq(9L))).thenReturn(1L);
        when(jdbc.queryForObject(contains("SUM(fb.balance_due)"), eq(BigDecimal.class), eq(9L)))
            .thenReturn(BigDecimal.ZERO);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.clearance(9L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(members, never()).save(any(Member.class));
    }

    @Test
    void clearanceBlockedByUnpaidFine() {
        when(members.findById(9L)).thenReturn(Optional.of(existingMember(9L)));
        when(jdbc.queryForObject(contains("COUNT(*)"), eq(Long.class), eq(9L))).thenReturn(0L);
        when(jdbc.queryForObject(contains("SUM(fb.balance_due)"), eq(BigDecimal.class), eq(9L)))
            .thenReturn(new BigDecimal("2.50"));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.clearance(9L));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
    }

    @Test
    void clearanceSucceedsWhenNothingOutstanding() {
        Member member = existingMember(9L);
        when(members.findById(9L)).thenReturn(Optional.of(member));
        when(jdbc.queryForObject(contains("COUNT(*)"), eq(Long.class), eq(9L))).thenReturn(0L);
        when(jdbc.queryForObject(contains("SUM(fb.balance_due)"), eq(BigDecimal.class), eq(9L)))
            .thenReturn(BigDecimal.ZERO);

        Map<String, Object> result = service.clearance(9L);

        assertEquals(Boolean.TRUE, result.get("cleared"));
        assertEquals("EXPIRED", member.getStatus());
        assertFalse(member.getUser().isActive());
    }

    @Test
    void deletePermanentlyRemovesMemberAndLoginWhenNoHistory() {
        Member member = existingMember(55L);
        when(members.findById(55L)).thenReturn(Optional.of(member));
        when(jdbc.queryForObject(contains("student_import_batches"), eq(Long.class),
            any(), any(), any(), any(), any(), any(), any(), any(),
            any(), any(), any(), any(), any(), any())).thenReturn(0L);

        service.deletePermanently(55L, "admin@iiuc.ac.bd");

        verify(members).delete(member);
        verify(users).delete(member.getUser());
    }

    @Test
    void deletePermanentlyBlockedByHistory() {
        Member member = existingMember(55L);
        when(members.findById(55L)).thenReturn(Optional.of(member));
        when(jdbc.queryForObject(contains("student_import_batches"), eq(Long.class),
            any(), any(), any(), any(), any(), any(), any(), any(),
            any(), any(), any(), any(), any(), any())).thenReturn(3L);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.deletePermanently(55L, "admin@iiuc.ac.bd"));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertTrue(ex.getReason().contains("Deactivate"));
        verify(members, never()).delete(any(Member.class));
        verify(users, never()).delete(any(User.class));
    }

    @Test
    void lifecycleBlockedForOwnAndStaffAccounts() {
        Member member = existingMember(55L);
        when(members.findById(55L)).thenReturn(Optional.of(member));
        ResponseStatusException own = assertThrows(ResponseStatusException.class,
            () -> service.deletePermanently(55L, "member@x.com"));
        assertEquals(HttpStatus.CONFLICT, own.getStatusCode());

        Role admin = new Role();
        admin.setName("ADMIN");
        member.getUser().setRole(admin);
        ResponseStatusException staff = assertThrows(ResponseStatusException.class,
            () -> service.deactivate(55L, "other@iiuc.ac.bd"));
        assertEquals(HttpStatus.CONFLICT, staff.getStatusCode());
        verify(members, never()).delete(any(Member.class));
    }

    @Test
    void importCsvRejectsEmptyFile() {
        MockMultipartFile file = new MockMultipartFile(
            "file", "empty.csv", "text/csv", new byte[0]);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.importCsv(file));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void importCsvRejectsMissingHeaderColumn() {
        MockMultipartFile file = new MockMultipartFile("file", "bad.csv", "text/csv",
            "name,email\nSome One,some@x.com\n".getBytes(StandardCharsets.UTF_8));

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> service.importCsv(file));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
    }

    @Test
    void importCsvCreatesValidRowsAndSkipsBadOnes() {
        String csv = """
            full_name,email,phone,member_type,join_date
            Valid One,valid@x.com,017,STUDENT,2026-01-15
            Dup In File,VALID@x.com,017,STUDENT,
            Bad Type,bad@x.com,017,WIZARD,
            Bad Date,date@x.com,017,GENERAL,15-01-2026
            """;
        MockMultipartFile file = new MockMultipartFile(
            "file", "members.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
        when(users.existsByEmail(anyString())).thenReturn(false);
        when(memberTypes.findByTypeName("STUDENT")).thenReturn(Optional.of(studentType));
        when(memberTypes.findByTypeName("GENERAL")).thenReturn(Optional.of(generalType));
        when(memberTypes.findByTypeName("WIZARD")).thenReturn(Optional.empty());
        when(roles.findByName("STUDENT")).thenReturn(Optional.of(studentRole));
        when(passwordEncoder.encode(anyString())).thenReturn("HASHED");
        stubSaves();

        ImportResult result = service.importCsv(file);

        assertEquals(1, result.created());
        assertEquals(3, result.skipped());
        assertEquals(3, result.errors().size());
        verify(passwordEncoder).encode(anyString());
    }

    @Test
    void importCsvSkipsInvalidEmailsAndHandlesBomAndQuotedNames() {
        // BOM from an Excel export, a quoted name containing a comma, an
        // invalid email (used to become an unusable login), and a valid
        // retry of an email whose first row had an unknown member type.
        String csv = "\uFEFFfull_name,email,phone,member_type\n"
            + "\"Hasan, Rakibul\",rakib@x.com,017,STUDENT\n"
            + "Bad Email,not-an-email,017,STUDENT\n"
            + "Retry One,retry@x.com,017,WIZARD\n"
            + "Retry One,retry@x.com,017,STUDENT\n";
        MockMultipartFile file = new MockMultipartFile(
            "file", "members.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
        when(users.existsByEmail(anyString())).thenReturn(false);
        when(memberTypes.findByTypeName("STUDENT")).thenReturn(Optional.of(studentType));
        when(memberTypes.findByTypeName("WIZARD")).thenReturn(Optional.empty());
        when(roles.findByName("STUDENT")).thenReturn(Optional.of(studentRole));
        when(passwordEncoder.encode(anyString())).thenReturn("HASHED");
        stubSaves();

        ImportResult result = service.importCsv(file);

        assertEquals(2, result.created());
        assertEquals(2, result.skipped());
    }

    @Test
    void importCsvSkipsEmailAlreadyRegistered() {
        String csv = """
            full_name,email,member_type
            Old Member,old@x.com,STUDENT
            """;
        MockMultipartFile file = new MockMultipartFile(
            "file", "members.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
        when(users.existsByEmail("old@x.com")).thenReturn(true);

        ImportResult result = service.importCsv(file);

        assertEquals(0, result.created());
        assertEquals(1, result.skipped());
        verify(users, never()).save(any(User.class));
    }
}
