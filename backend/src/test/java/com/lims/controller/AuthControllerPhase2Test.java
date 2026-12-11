package com.lims.controller;

import com.lims.dto.ProfileResponse;
import com.lims.entity.Member;
import com.lims.entity.MemberType;
import com.lims.entity.Role;
import com.lims.entity.User;
import com.lims.repository.MemberRepository;
import com.lims.repository.MemberTypeRepository;
import com.lims.repository.RoleRepository;
import com.lims.repository.UserRepository;
import com.lims.security.LoginAttemptService;
import com.lims.service.VerificationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Phase 2 self-registration: the role comes from the verified email
 * domain (ugrad subdomain -> STUDENT, main domain -> TEACHER), never
 * from the request. Registration deliberately answers ACCOUNT_EXISTS
 * for a registered email (requested 2026-12-11, PRs #80/#81) so people
 * are not left waiting for a code that never arrives; the
 * forgot-password endpoint still answers generically.
 */
@ExtendWith(MockitoExtension.class)
class AuthControllerPhase2Test {
    @Mock private UserRepository users;
    @Mock private RoleRepository roles;
    @Mock private MemberTypeRepository memberTypes;
    @Mock private MemberRepository members;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private VerificationService verifications;
    @Mock private LoginAttemptService loginAttempts;

    private AuthController controller;

    @BeforeEach
    void setUp() {
        controller = new AuthController(users, roles, memberTypes, members, passwordEncoder,
            verifications, loginAttempts,
            List.of("ugrad.iiuc.ac.bd"), List.of("iiuc.ac.bd"));
    }

    private Role role(String name) {
        Role role = new Role();
        role.setName(name);
        return role;
    }

    private MemberType type(String name) {
        MemberType type = new MemberType();
        type.setTypeName(name);
        return type;
    }

    private void stubAccountCreation(String roleName) {
        when(roles.findByName(roleName)).thenReturn(Optional.of(role(roleName)));
        when(memberTypes.findByTypeName(roleName)).thenReturn(Optional.of(type(roleName)));
        when(passwordEncoder.encode(anyString())).thenReturn("HASH");
        when(users.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(members.save(any(Member.class))).thenAnswer(invocation -> invocation.getArgument(0));
    }

    @Test
    void requestCodeRejectsAForeignDomain() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller.registerRequestCode(new AuthController.CodeRequest("x@gmail.com")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(verifications, never()).requestCode(anyString(), anyString(), any());
    }

    @Test
    void requestCodeForAnExistingAccountSendsNothingAndReportsAccountExists() {
        when(users.existsByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller.registerRequestCode(new AuthController.CodeRequest("a@ugrad.iiuc.ac.bd")));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(verifications, never()).requestCode(anyString(), anyString(), any());
    }

    @Test
    void forgotPasswordRateLimitDoesNotRevealTheAccountExists() {
        when(users.existsByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(true);
        when(users.findByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(Optional.empty());
        org.mockito.Mockito.doThrow(new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS))
            .when(verifications).requestCode(anyString(), anyString(), any());

        // Same generic answer as an unknown email: a visible 429 would
        // confirm the account exists after three probes.
        var response = controller.forgotPasswordRequestCode(
            new AuthController.CodeRequest("a@ugrad.iiuc.ac.bd"));

        assertEquals("If an account exists for this email, a verification code has been sent.",
            response.get("message"));
    }

    @Test
    void verifyCreatesAStudentAccountForTheUgradDomain() {
        stubAccountCreation("STUDENT");
        when(users.existsByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(false);

        ProfileResponse response = controller.registerVerify(new AuthController.RegisterVerifyRequest(
            "A Student", "a@ugrad.iiuc.ac.bd", "password123", null, "123456"));

        assertEquals("STUDENT", response.role());
        assertEquals("STUDENT", response.memberType());
        verify(verifications).verifyCode("a@ugrad.iiuc.ac.bd", "REGISTER", "123456");
    }

    @Test
    void verifyCreatesATeacherAccountForTheMainDomain() {
        stubAccountCreation("TEACHER");
        when(users.existsByEmail("t@iiuc.ac.bd")).thenReturn(false);

        ProfileResponse response = controller.registerVerify(new AuthController.RegisterVerifyRequest(
            "A Teacher", "t@iiuc.ac.bd", "password123", null, "123456"));

        assertEquals("TEACHER", response.role());
        assertEquals("TEACHER", response.memberType());
    }

    @Test
    void forgotPasswordRequestForUnknownEmailSendsNothing() {
        when(users.existsByEmail("ghost@ugrad.iiuc.ac.bd")).thenReturn(false);

        controller.forgotPasswordRequestCode(new AuthController.CodeRequest("ghost@ugrad.iiuc.ac.bd"));

        verify(verifications, never()).requestCode(anyString(), anyString(), any());
    }

    @Test
    void resetPasswordSetsTheNewHashAndClearsLoginAttempts() {
        User user = new User();
        user.setEmail("a@ugrad.iiuc.ac.bd");
        when(users.findByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(Optional.of(user));
        when(passwordEncoder.encode("newpassword1")).thenReturn("NEWHASH");

        controller.forgotPasswordReset(new AuthController.ResetPasswordRequest(
            "a@ugrad.iiuc.ac.bd", "123456", "newpassword1"));

        assertEquals("NEWHASH", user.getPasswordHash());
        verify(users).save(user);
        verify(loginAttempts).recordSuccess("a@ugrad.iiuc.ac.bd");
        verify(verifications).verifyCode("a@ugrad.iiuc.ac.bd", "PASSWORD_RESET", "123456");
    }
}
