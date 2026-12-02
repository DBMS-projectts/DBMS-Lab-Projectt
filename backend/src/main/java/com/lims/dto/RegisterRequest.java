package com.lims.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Public signup. memberTypeName is accepted for backward compatibility but
 * IGNORED: the member type is derived from the role server-side, so a
 * caller cannot claim borrowing privileges (e.g. ADMIN_STAFF) by request.
 */
public record RegisterRequest(
    @NotBlank @Size(max = 120) String fullName,
    @NotBlank @Email @Size(max = 150) String email,
    @NotBlank @Size(min = 8, max = 100) String password,
    @Size(max = 25) String phone,
    @NotBlank String roleName,
    String memberTypeName
) {
}
