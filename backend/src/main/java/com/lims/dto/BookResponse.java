package com.lims.dto;

import java.net.URI;
import java.util.List;
import java.util.Locale;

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
            isDirectDownloadUrl(contentUrl, downloadUrl));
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

    /** A download button must mean a file, not a publisher portal.
        Journal/database subscriptions often store the same landing page
        in both URL fields; opening it downloads nothing, so such links
        are access links only. Direct files (PDF/EPUB/...) and known
        full-text/download endpoints still count, preserving e-books. */
    public static boolean isDirectDownloadUrl(String contentUrl, String downloadUrl) {
        if (downloadUrl == null || downloadUrl.isBlank()) return false;
        String download = downloadUrl.trim();
        if (contentUrl != null && sameUrl(contentUrl.trim(), download)) return false;
        try {
            URI uri = URI.create(download);
            String path = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
            String query = uri.getQuery() == null ? "" : uri.getQuery().toLowerCase(Locale.ROOT);
            if (path.matches(".*\\.(pdf|epub3?(\\.images)?|mobi|azw3|txt|rtf|doc|docx|odt|xls|xlsx|ppt|pptx|csv|zip)$")) return true;
            if (path.contains("/download/") || path.contains("/downloads/")
                    || path.contains("/fulltext/") || path.contains("/full-text/")
                    || path.contains("/bitstream/") || path.contains("/doi/pdf/")
                    || path.contains("/doi/epub/") || path.endsWith("/pdf")) return true;
            return query.matches(".*(^|&)(download=(1|true)|format=(pdf|epub)|filename=[^&]*\\.(pdf|epub|mobi|docx?|zip))(&.*|$)");
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    private static boolean sameUrl(String a, String b) {
        return stripTrailingSlash(a).equalsIgnoreCase(stripTrailingSlash(b));
    }

    private static String stripTrailingSlash(String value) {
        return value.endsWith("/") ? value.substring(0, value.length() - 1) : value;
    }

    public record AuthorSummary(Long id, String name) {
    }
}
