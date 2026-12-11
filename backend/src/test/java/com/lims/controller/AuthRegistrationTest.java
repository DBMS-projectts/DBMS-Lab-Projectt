package com.lims.controller;

import com.lims.dto.ProfileResponse;
import com.lims.dto.RegisterRequest;
import com.lims.entity.Member;
import com.lims.entity.MemberType;
import com.lims.entity.Role;
import com.lims.entity.User;
import com.lims.exception.CodedResponseStatusException;
import com.lims.repository.MemberRepository;
import com.lims.repository.MemberTypeRepository;
import com.lims.repository.RoleRepository;
import com.lims.repository.UserRepository;
import com.lims.security.LoginAttemptService;
import com.lims.service.VerificationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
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
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * OTP self-registration end to end at the controller level: the role is
 * derived from the verified email domain, foreign domains and duplicate
 * emails are refused, an account is created only after the code verifies,
 * and the staff endpoint can never mint an ADMIN through this path.
 */
@ExtendWith(MockitoExtension.class)
class AuthRegistrationTest {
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
    void studentDomainVerifyCreatesAStudentAccount() {
        stubAccountCreation("STUDENT");
        when(users.existsByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(false);

        ProfileResponse response = controller.registerVerify(new AuthController.RegisterVerifyRequest(
            "A Student", "a@ugrad.iiuc.ac.bd", "password123", null, "123456"));

        assertEquals("STUDENT", response.role());
        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(users).save(saved.capture());
        assertEquals("STUDENT", saved.getValue().getRole().getName());
        verify(verifications).verifyCode("a@ugrad.iiuc.ac.bd", "REGISTER", "123456");
    }

    @Test
    void teacherDomainVerifyCreatesATeacherAccount() {
        stubAccountCreation("TEACHER");
        when(users.existsByEmail("t@iiuc.ac.bd")).thenReturn(false);

        ProfileResponse response = controller.registerVerify(new AuthController.RegisterVerifyRequest(
            "A Teacher", "t@iiuc.ac.bd", "password123", null, "123456"));

        assertEquals("TEACHER", response.role());
        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(users).save(saved.capture());
        assertEquals("TEACHER", saved.getValue().getRole().getName());
    }

    @Test
    void gmailDomainIsRejectedOnRequestCodeAndOnVerify() {
        ResponseStatusException onRequest = assertThrows(ResponseStatusException.class,
            () -> controller.registerRequestCode(new AuthController.CodeRequest("x@gmail.com")));
        assertEquals(HttpStatus.BAD_REQUEST, onRequest.getStatusCode());

        ResponseStatusException onVerify = assertThrows(ResponseStatusException.class,
            () -> controller.registerVerify(new AuthController.RegisterVerifyRequest(
                "X Person", "x@gmail.com", "password123", null, "123456")));
        assertEquals(HttpStatus.BAD_REQUEST, onVerify.getStatusCode());

        verify(verifications, never()).requestCode(anyString(), anyString(), any());
        verify(verifications, never()).verifyCode(anyString(), anyString(), anyString());
        verify(users, never()).save(any(User.class));
    }

    @Test
    void existingEmailAtRequestCodeIsAccountExistsConflictAndSendsNoCode() {
        when(users.existsByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(true);

        CodedResponseStatusException ex = assertThrows(CodedResponseStatusException.class,
            () -> controller.registerRequestCode(new AuthController.CodeRequest("a@ugrad.iiuc.ac.bd")));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        assertEquals("ACCOUNT_EXISTS", ex.getCode());
        verify(verifications, never()).requestCode(anyString(), anyString(), any());
    }

    @Test
    void duplicateEmailAtVerifyIsAConflictAndChecksNoCode() {
        when(users.existsByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(true);

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller.registerVerify(new AuthController.RegisterVerifyRequest(
                "A Student", "a@ugrad.iiuc.ac.bd", "password123", null, "123456")));

        assertEquals(HttpStatus.CONFLICT, ex.getStatusCode());
        verify(verifications, never()).verifyCode(anyString(), anyString(), anyString());
        verify(users, never()).save(any(User.class));
    }

    @Test
    void staffRegisterCannotCreateAnAdministrator() {
        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller.register(new RegisterRequest(
                "Boss", "boss@iiuc.ac.bd", "password123", null, "ADMIN", null)));

        assertEquals(HttpStatus.FORBIDDEN, ex.getStatusCode());
        verify(users, never()).save(any(User.class));
    }

    @Test
    void aFailedCodeCheckCreatesNoAccount() {
        when(users.existsByEmail("a@ugrad.iiuc.ac.bd")).thenReturn(false);
        doThrow(new ResponseStatusException(HttpStatus.BAD_REQUEST,
            "Invalid or expired verification code"))
            .when(verifications).verifyCode("a@ugrad.iiuc.ac.bd", "REGISTER", "000000");

        ResponseStatusException ex = assertThrows(ResponseStatusException.class,
            () -> controller.registerVerify(new AuthController.RegisterVerifyRequest(
                "A Student", "a@ugrad.iiuc.ac.bd", "password123", null, "000000")));

        assertEquals(HttpStatus.BAD_REQUEST, ex.getStatusCode());
        verify(users, never()).save(any(User.class));
        verify(members, never()).save(any(Member.class));
    }
}
