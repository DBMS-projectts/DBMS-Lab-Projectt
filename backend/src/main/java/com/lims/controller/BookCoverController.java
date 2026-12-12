package com.lims.controller;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Direct book-cover image upload. Staff upload the image file itself
 * (no external URL needed); the bytes are stored as a BLOB on the book
 * row because the production host's filesystem is ephemeral, and
 * cover_image_url is pointed at the public serve endpoint below so the
 * catalogue renders it like any other cover.
 *
 * Security: POST /api/books/** is staff-only in SecurityConfig; the GET
 * serve endpoint is under /api/public/** (permitAll) because covers are
 * shown to guests. The stored content type is derived from the file's
 * magic bytes (never trusted from the client), and the response carries
 * X-Content-Type-Options: nosniff, so an uploaded file cannot be
 * reinterpreted as HTML/script.
 */
@RestController
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class BookCoverController {
    static final long MAX_COVER_BYTES = 2L * 1024 * 1024;

    private final JdbcTemplate jdbc;

    public BookCoverController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @PostMapping(value = "/api/books/{id}/cover", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, Object> uploadCover(@PathVariable long id,
                                           @RequestParam("file") MultipartFile file) throws IOException {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a cover image file");
        }
        if (file.getSize() > MAX_COVER_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Cover image must be at most 2 MB");
        }
        byte[] data = file.getBytes();
        String contentType = detectImageType(data);
        if (contentType == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Only JPG, PNG or WebP cover images are allowed");
        }
        String coverUrl = "/api/public/books/" + id + "/cover";
        int updated = jdbc.update(
            "UPDATE books SET cover_image_data = ?, cover_image_type = ?, cover_image_url = ? "
                + "WHERE book_id = ?",
            data, contentType, coverUrl, id);
        if (updated == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Book not found");
        }
        return Map.of("bookId", id, "coverImageUrl", coverUrl, "contentType", contentType);
    }

    @GetMapping("/api/public/books/{id}/cover")
    public ResponseEntity<byte[]> serveCover(@PathVariable long id) {
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT cover_image_data, cover_image_type FROM books WHERE book_id = ?", id);
        if (rows.isEmpty() || rows.get(0).get("cover_image_data") == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "This book has no uploaded cover");
        }
        byte[] data = (byte[]) rows.get(0).get("cover_image_data");
        String contentType = String.valueOf(rows.get(0).get("cover_image_type"));
        // Re-validate the stored type against the allowlist before serving.
        if (!List.of("image/jpeg", "image/png", "image/webp").contains(contentType)) {
            contentType = detectImageType(data);
            if (contentType == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "This book has no uploaded cover");
            }
        }
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(contentType));
        headers.setContentLength(data.length);
        headers.set("X-Content-Type-Options", "nosniff");
        headers.setCacheControl(CacheControl.maxAge(7, TimeUnit.DAYS).cachePublic());
        return new ResponseEntity<>(data, headers, HttpStatus.OK);
    }

    /** Content type from magic bytes only; null when not JPG/PNG/WebP. */
    static String detectImageType(byte[] d) {
        if (d.length >= 3 && (d[0] & 0xFF) == 0xFF && (d[1] & 0xFF) == 0xD8 && (d[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (d.length >= 8 && (d[0] & 0xFF) == 0x89 && d[1] == 'P' && d[2] == 'N' && d[3] == 'G'
                && d[4] == 0x0D && d[5] == 0x0A && d[6] == 0x1A && d[7] == 0x0A) {
            return "image/png";
        }
        if (d.length >= 12 && d[0] == 'R' && d[1] == 'I' && d[2] == 'F' && d[3] == 'F'
                && d[8] == 'W' && d[9] == 'E' && d[10] == 'B' && d[11] == 'P') {
            return "image/webp";
        }
        return null;
    }
}
