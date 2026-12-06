package com.lims.dto;

import java.util.List;

/**
 * Full detail for one book: the catalogue fields plus every physical copy
 * with its live status, so the UI can show a copy tracker (how many copies
 * exist, how many are available, and the state of each accession).
 */
public record BookDetailResponse(
    BookResponse book,
    List<CopySummary> copies
) {
    public record CopySummary(Long id, String accessionNumber, String copyStatus, String conditionStatus) {
    }
}
