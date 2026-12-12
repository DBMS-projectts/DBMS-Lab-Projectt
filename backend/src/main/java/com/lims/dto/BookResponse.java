package com.lims.dto;

import java.util.List;

public record BookResponse(
    Long id,
    String isbn,
    String title,
    String edition,
    Integer publicationYear,
    Long categoryId,
    String categoryName,
    Long publisherId,
    String publisherName,
    List<AuthorSummary> authors,
    String coverImageUrl,
    long totalCopies,
    long availableCopies,
    String contentUrl,
    String downloadUrl,
    boolean contentAvailable,
    boolean downloadAvailable
) {
    /** Compatibility constructor: availability follows the URLs present. */
    public BookResponse(Long id, String isbn, String title, String edition,
                        Integer publicationYear, Long categoryId, String categoryName,
                        Long publisherId, String publisherName, List<AuthorSummary> authors,
                        String coverImageUrl, long totalCopies, long availableCopies,
                        String contentUrl, String downloadUrl) {
        this(id, isbn, title, edition, publicationYear, categoryId, categoryName,
            publisherId, publisherName, authors, coverImageUrl, totalCopies,
            availableCopies, contentUrl, downloadUrl,
            contentUrl != null && !contentUrl.isBlank(),
            downloadUrl != null && !downloadUrl.isBlank());
    }

    /** Guest view: metadata + availability flags, never the resource URLs.
        Reading/downloading an e-resource requires sign-in, so the direct
        links must not reach an unauthenticated client at all. */
    public BookResponse publicView() {
        return new BookResponse(id, isbn, title, edition, publicationYear,
            categoryId, categoryName, publisherId, publisherName, authors,
            coverImageUrl, totalCopies, availableCopies, null, null,
            contentAvailable, downloadAvailable);
    }

    public record AuthorSummary(Long id, String name) {
    }
}
