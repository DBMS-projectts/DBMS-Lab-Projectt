package com.lims.dto;

import jakarta.validation.constraints.NotNull;

public record LinkMemberRequest(
    @NotNull Long memberId
) {
}
