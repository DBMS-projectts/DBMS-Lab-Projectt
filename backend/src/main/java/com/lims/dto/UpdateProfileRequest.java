package com.lims.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateProfileRequest(
    @NotBlank @Size(max = 120) String fullName,
    @Size(max = 25) String phone,
    @Size(max = 30) String semester,
    /* Optional home address from the profile form; blank clears it. */
    @Size(max = 255) String address,
    /* Data URL of the profile photo (resized client-side); empty string
       clears the photo, null leaves it unchanged. */
    @Size(max = 600000) String avatarData
) {
    /** Two-field shape kept for existing clients and tests. */
    public UpdateProfileRequest(String fullName, String phone) {
        this(fullName, phone, null, null, null);
    }
}
