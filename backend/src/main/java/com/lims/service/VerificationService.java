package com.lims.service;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

/**
 * Six-digit email verification codes for registration and password reset.
 * Only the SHA-256 hash of a code is stored. A code expires after 10
 * minutes, allows at most 5 attempts, is replaced by any newer code for
 * the same email and purpose, and at most 3 codes are created per email
 * and purpose per hour.
 */
@Service
@Transactional
public class VerificationService {
    public static final String PURPOSE_REGISTER = "REGISTER";
    public static final String PURPOSE_PASSWORD_RESET = "PASSWORD_RESET";

    private static final int MAX_ATTEMPTS = 5;
    private static final int MAX_CODES_PER_HOUR = 3;

    private final JdbcTemplate jdbc;
    private final MailService mail;
    private final SecureRandom random = new SecureRandom();

    public VerificationService(JdbcTemplate jdbc, MailService mail) {
        this.jdbc = jdbc;
        this.mail = mail;
    }

    /**
     * Creates and emails a fresh code. {@code displayName} only personalises
     * the email greeting; it may be null (older clients, unknown accounts).
     * If the email cannot be sent, the mail layer throws and this
     * transaction rolls back, so no unusable code row is left behind.
     */
    public void requestCode(String email, String purpose, String displayName) {
        String normalized = email.trim().toLowerCase();
        Integer sent = jdbc.queryForObject(
            "SELECT COUNT(*) FROM email_verifications "
                + "WHERE email = ? AND purpose = ? AND created_at > NOW() - INTERVAL 1 HOUR",
            Integer.class, normalized, purpose);
        if (sent != null && sent >= MAX_CODES_PER_HOUR) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                "Too many codes requested. Please wait before requesting another.");
        }
        String code = String.format("%06d", random.nextInt(1_000_000));
        jdbc.update("UPDATE email_verifications SET consumed_at = NOW() "
            + "WHERE email = ? AND purpose = ? AND consumed_at IS NULL", normalized, purpose);
        jdbc.update("INSERT INTO email_verifications(email, purpose, code_hash, expires_at) "
            + "VALUES (?, ?, ?, NOW() + INTERVAL 10 MINUTE)", normalized, purpose, sha256(code));
        mail.sendVerificationCode(normalized, code, purpose, displayName);
    }

    public void verifyCode(String email, String purpose, String code) {
        String normalized = email.trim().toLowerCase();
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT verification_id, code_hash, attempts FROM email_verifications "
                + "WHERE email = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > NOW() "
                + "ORDER BY verification_id DESC LIMIT 1",
            normalized, purpose);
        if (rows.isEmpty()) {
            throw invalidCode();
        }
        Map<String, Object> row = rows.get(0);
        long verificationId = ((Number) row.get("verification_id")).longValue();
        int attempts = ((Number) row.get("attempts")).intValue();
        if (attempts >= MAX_ATTEMPTS) {
            consume(verificationId);
            throw invalidCode();
        }
        boolean matches = MessageDigest.isEqual(
            sha256(code == null ? "" : code.trim()).getBytes(StandardCharsets.UTF_8),
            String.valueOf(row.get("code_hash")).getBytes(StandardCharsets.UTF_8));
        if (!matches) {
            jdbc.update("UPDATE email_verifications SET attempts = attempts + 1 WHERE verification_id = ?",
                verificationId);
            if (attempts + 1 >= MAX_ATTEMPTS) {
                consume(verificationId);
            }
            throw invalidCode();
        }
        consume(verificationId);
    }

    private void consume(long verificationId) {
        jdbc.update("UPDATE email_verifications SET consumed_at = NOW() WHERE verification_id = ?", verificationId);
    }

    private static ResponseStatusException invalidCode() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired verification code");
    }

    static String sha256(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 is not available", ex);
        }
    }
}
