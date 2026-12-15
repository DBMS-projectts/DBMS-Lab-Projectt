package com.lims.controller;

import com.lims.dto.ChangePasswordRequest;
import com.lims.dto.ProfileResponse;
import com.lims.dto.RegisterRequest;
import com.lims.dto.UpdateProfileRequest;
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
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

@RestController
@RequestMapping("/api/auth")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class AuthController {
    /** Public registration must never grant staff or administrator privileges. */
    private static final Set<String> PUBLIC_REGISTRATION_ROLES =
        Set.of("STUDENT", "TEACHER", "GENERAL", "MEMBER");
    private static final Set<String> MEMBER_ROLES = PUBLIC_REGISTRATION_ROLES;

    private final UserRepository users;
    private final RoleRepository roles;
    private final MemberTypeRepository memberTypes;
    private final MemberRepository members;
    private final PasswordEncoder passwordEncoder;
    private final VerificationService verifications;
    private final LoginAttemptService loginAttempts;
    private final List<String> studentDomains;
    private final List<String> teacherDomains;

    public AuthController(UserRepository users, RoleRepository roles,
                          MemberTypeRepository memberTypes, MemberRepository members,
                          PasswordEncoder passwordEncoder,
                          VerificationService verifications,
                          LoginAttemptService loginAttempts,
                          @Value("${lims.auth.student-domains}") List<String> studentDomains,
                          @Value("${lims.auth.teacher-domains}") List<String> teacherDomains) {
        this.users = users;
        this.roles = roles;
        this.memberTypes = memberTypes;
        this.members = members;
        this.passwordEncoder = passwordEncoder;
        this.verifications = verifications;
        this.loginAttempts = loginAttempts;
        this.studentDomains = studentDomains;
        this.teacherDomains = teacherDomains;
    }

    /**
     * A request for a verification code. {@code fullName} is optional and
     * only personalises the email greeting; older clients that send just an
     * email keep working (Jackson leaves the field null).
     */
    public record CodeRequest(@NotBlank @Email String email,
                              @Size(max = 120) String fullName) {
        /** Email-only shape, kept for existing clients and tests. */
        public CodeRequest(String email) {
            this(email, null);
        }
    }

    public record RegisterVerifyRequest(
        @NotBlank @Size(max = 120) String fullName,
        @NotBlank @Email @Size(max = 150) String email,
        @NotBlank @Size(min = 8, max = 100) String password,
        @Size(max = 25) String phone,
        @NotBlank String code
    ) {
    }

    public record ResetPasswordRequest(
        @NotBlank @Email String email,
        @NotBlank String code,
        @NotBlank @Size(min = 8, max = 100) String newPassword
    ) {
    }

    /**
     * Staff-side account creation (the endpoint itself is staff-only since
     * Phase 2): self-registration goes through the email-code flow below,
     * which derives the role from the verified domain instead of trusting
     * a caller-supplied role.
     */
    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public ProfileResponse register(@Valid @RequestBody RegisterRequest request) {
        String roleName = request.roleName().trim().toUpperCase();
        if (!PUBLIC_REGISTRATION_ROLES.contains(roleName)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                "This role cannot be assigned through public registration");
        }
        return createAccount(request.fullName(), request.email(), request.password(),
            request.phone(), roleName);
    }

    @PostMapping("/register/request-code")
    public Map<String, String> registerRequestCode(@Valid @RequestBody CodeRequest request) {
        String email = request.email().trim().toLowerCase();
        if (roleForDomain(email) == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "This email domain cannot self-register. Students use their IIUC student "
                    + "email; anyone else can ask the library staff to create an account.");
        }
        // Deliberate tradeoff (requested 2026-12-11): tell the user the
        // account already exists instead of silently sending no code,
        // which left people waiting for an email that never arrives.
        // This lets the endpoint probe registered IIUC emails; rate
        // limiting on code requests still applies to real sends.
        if (users.existsByEmail(email)) {
            throw new CodedResponseStatusException(HttpStatus.CONFLICT, "ACCOUNT_EXISTS",
                "An account already exists for this email");
        }
        verifications.requestCode(email, VerificationService.PURPOSE_REGISTER, request.fullName());
        return Map.of("message", "A verification code has been sent to your email.");
    }

    @PostMapping("/register/verify")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public ProfileResponse registerVerify(@Valid @RequestBody RegisterVerifyRequest request) {
        String email = request.email().trim().toLowerCase();
        String roleName = roleForDomain(email);
        if (roleName == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "This email domain cannot self-register.");
        }
        if (users.existsByEmail(email)) {
            throw new CodedResponseStatusException(HttpStatus.CONFLICT, "ACCOUNT_EXISTS",
                "An account already exists for this email");
        }
        verifications.verifyCode(email, VerificationService.PURPOSE_REGISTER, request.code());
        return createAccount(request.fullName(), email, request.password(), request.phone(), roleName);
    }

    @PostMapping("/forgot-password/request-code")
    public Map<String, String> forgotPasswordRequestCode(@Valid @RequestBody CodeRequest request) {
        String email = request.email().trim().toLowerCase();
        if (users.existsByEmail(email)) {
            String displayName = users.findByEmail(email).map(User::getFullName).orElse(null);
            try {
                verifications.requestCode(email, VerificationService.PURPOSE_PASSWORD_RESET, displayName);
            } catch (ResponseStatusException ex) {
                // The generic answer below is meant to hide whether the
                // account exists; a 429 (3 codes/hour) only ever fires
                // for a real account, so it would give that away after
                // three probes. Swallow just the rate limit - the user
                // who really owns the inbox already has a recent code.
                if (ex.getStatusCode() != HttpStatus.TOO_MANY_REQUESTS) {
                    throw ex;
                }
            }
        }
        return Map.of("message", "If an account exists for this email, a verification code has been sent.");
    }

    @PostMapping("/forgot-password/reset")
    @Transactional
    public Map<String, String> forgotPasswordReset(@Valid @RequestBody ResetPasswordRequest request) {
        String email = request.email().trim().toLowerCase();
        verifications.verifyCode(email, VerificationService.PURPOSE_PASSWORD_RESET, request.code());
        User user = users.findByEmail(email)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Invalid or expired verification code"));
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        users.save(user);
        loginAttempts.recordSuccess(email);
        return Map.of("message", "Password has been reset. You can log in now.");
    }

    /** The role a verified email domain maps to, or null when it may not self-register. */
    private String roleForDomain(String email) {
        int at = email.lastIndexOf('@');
        if (at < 0) {
            return null;
        }
        String domain = email.substring(at + 1);
        if (studentDomains.stream().anyMatch(domain::equalsIgnoreCase)) {
            return "STUDENT";
        }
        if (teacherDomains.stream().anyMatch(domain::equalsIgnoreCase)) {
            return "TEACHER";
        }
        return null;
    }

    private ProfileResponse createAccount(String fullName, String emailValue, String rawPassword,
                                          String phone, String roleName) {
        String email = emailValue.trim().toLowerCase();
        if (users.existsByEmail(email)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email is already registered");
        }
        Role role = roles.findByName(roleName)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown role: " + roleName));

        MemberType memberType = null;
        if (MEMBER_ROLES.contains(roleName)) {
            // The member type is DERIVED from the role, never taken from the
            // request: accepting a caller-supplied type let a STUDENT-role
            // signup claim ADMIN_STAFF borrowing privileges. MEMBER is the
            // generic login role and maps to the GENERAL borrowing policy.
            // (Phase 2 derives the role itself from the verified email
            // domain; any memberTypeName still sent by old clients is
            // ignored.)
            String typeName = "MEMBER".equals(roleName) ? "GENERAL" : roleName;
            memberType = memberTypes.findByTypeName(typeName)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Unknown member type: " + typeName));
        }

        User user = new User();
        user.setRole(role);
        user.setFullName(fullName.trim());
        user.setEmail(email);
        user.setPasswordHash(passwordEncoder.encode(rawPassword));
        user.setPhone(phone == null ? null : phone.trim());
        user.setActive(true);
        user = users.save(user);

        Member member = null;
        if (memberType != null) {
            member = new Member();
            member.setUser(user);
            member.setMemberType(memberType);
            member.setJoinDate(LocalDate.now());
            member.setStatus("ACTIVE");
            member = members.save(member);
        }
        return toProfile(user, member);
    }

    @GetMapping("/me")
    @Transactional(readOnly = true)
    public ProfileResponse me(Authentication authentication) {
        User user = getCurrentUser(authentication);
        Member member = members.findByUser(user).orElse(null);
        return toProfile(user, member);
    }

    @PutMapping("/profile")
    @Transactional
    public ProfileResponse updateProfile(Authentication authentication,
                                         @Valid @RequestBody UpdateProfileRequest request) {
        User user = getCurrentUser(authentication);
        user.setFullName(request.fullName().trim());
        user.setPhone(request.phone() == null ? null : request.phone().trim());
        user.setSemester(request.semester() == null || request.semester().isBlank()
            ? null : request.semester().trim());
        user.setAddress(request.address() == null || request.address().isBlank()
            ? null : request.address().trim());
        if (request.avatarData() != null) {
            String avatar = request.avatarData().trim();
            if (!avatar.isEmpty() && !isSupportedAvatarDataUrl(avatar)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Profile photo must be a JPG, PNG or WEBP image");
            }
            user.setAvatarData(avatar.isEmpty() ? null : avatar);
        }
        user = users.save(user);
        Member member = members.findByUser(user).orElse(null);
        return toProfile(user, member);
    }

    @PostMapping("/change-password")
    @Transactional
    public Map<String, String> changePassword(Authentication authentication,
                                              @Valid @RequestBody ChangePasswordRequest request) {
        User user = getCurrentUser(authentication);
        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Current password is incorrect");
        }
        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        users.save(user);
        return Map.of("message", "Password changed");
    }

    private User getCurrentUser(Authentication authentication) {
        return users.findByEmail(authentication.getName())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Current user not found"));
    }

    private ProfileResponse toProfile(User user, Member member) {
        return new ProfileResponse(
            user.getId(),
            user.getFullName(),
            user.getEmail(),
            user.getPhone(),
            user.getRole().getName(),
            user.isActive(),
            member == null ? null : member.getId(),
            member == null ? null : member.getMemberType().getTypeName(),
            member == null ? null : member.getStatus(),
            user.getSemester(),
            user.getAddress(),
            user.getAvatarData()
        );
    }

    /* The browser resizes the photo to a small JPEG data URL; only image
       data URLs may be stored, never arbitrary text. */
    private static boolean isSupportedAvatarDataUrl(String value) {
        return value.startsWith("data:image/jpeg;base64,")
            || value.startsWith("data:image/png;base64,")
            || value.startsWith("data:image/webp;base64,");
    }
}
