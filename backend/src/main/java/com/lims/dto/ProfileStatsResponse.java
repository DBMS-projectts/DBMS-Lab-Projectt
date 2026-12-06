package com.lims.dto;

import java.math.BigDecimal;

/** Library activity summary for the profile page. */
public record ProfileStatsResponse(
    long totalBorrowed,
    long currentlyBorrowed,
    long returned,
    long reservations,
    BigDecimal finesDue
) {
}
