package com.lims.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

/**
 * Sends verification-code email as a multipart message: a plain-text part
 * plus a branded HTML alternative (table layout, inline styles, so it
 * renders in mail clients that strip <style> blocks).
 *
 * <p>Transport, in priority order:
 * <ol>
 *   <li><b>Resend HTTP API</b> when {@code RESEND_API_KEY} is set. Hosts
 *       such as Render's free tier block outbound SMTP ports, so
 *       production sends over HTTPS instead; the sender address
 *       ({@code MAIL_FROM}) must be on a domain verified in the Resend
 *       account (e.g. {@code noreply@rakibulhasan.cv}).</li>
 *   <li><b>Brevo HTTP API</b> when {@code BREVO_API_KEY} is set; the
 *       sender address must be a verified sender (or on a verified
 *       domain) in the Brevo account.</li>
 *   <li><b>SMTP</b> when {@code MAIL_HOST} is configured (local dev).</li>
 *   <li><b>Dev console mode</b> otherwise: the code is written to the
 *       server log instead of being mailed. That mode exists for local
 *       development and demonstrations only - a real deployment must
 *       configure one of the transports above, because anyone who can
 *       read the log can read the codes.</li>
 * </ol>
 *
 * <p>Send failures throw {@link MailSendException} on every transport, so
 * the failure surfaces through ApiExceptionHandler as a 502 and the
 * caller's transaction rolls back: no code row survives an email that was
 * never sent.
 */
@Service
public class MailService {
    private static final Logger log = LoggerFactory.getLogger(MailService.class);
    private static final URI RESEND_ENDPOINT = URI.create("https://api.resend.com/emails");
    private static final URI BREVO_ENDPOINT = URI.create("https://api.brevo.com/v3/smtp/email");
    private static final Duration HTTP_TIMEOUT = Duration.ofSeconds(10);

    private final ObjectProvider<JavaMailSender> mailSender;
    private final String smtpHost;
    private final String from;
    private final String resendApiKey;
    private final String brevoApiKey;
    private final HttpClient httpClient;
    private final URI resendEndpoint;
    private final URI brevoEndpoint;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Autowired
    public MailService(ObjectProvider<JavaMailSender> mailSender, Environment environment,
                       @Value("${spring.mail.host:}") String smtpHost,
                       @Value("${lims.mail.from:no-reply@lims.local}") String from,
                       @Value("${lims.mail.resend-api-key:}") String resendApiKey,
                       @Value("${lims.mail.brevo-api-key:}") String brevoApiKey) {
        this(mailSender, smtpHost, from, resendApiKey, brevoApiKey,
            HttpClient.newBuilder().connectTimeout(HTTP_TIMEOUT).build(),
            RESEND_ENDPOINT, BREVO_ENDPOINT);
        // Fail fast in production instead of silently dropping into dev
        // console mode (codes in the server log, no email ever sent) when
        // the mail env vars were not set on the host.
        boolean prod = environment != null
            && java.util.Arrays.asList(environment.getActiveProfiles()).contains("prod");
        boolean hasTransport = isSet(resendApiKey) || isSet(brevoApiKey) || isSet(smtpHost);
        if (prod && !hasTransport) {
            throw new IllegalStateException(
                "Production mail is not configured: set RESEND_API_KEY or "
                    + "BREVO_API_KEY (and MAIL_FROM), or MAIL_HOST for SMTP");
        }
        if (prod && (from == null || from.isBlank() || from.endsWith("@lims.local"))) {
            throw new IllegalStateException(
                "Production MAIL_FROM is not configured: set MAIL_FROM to a "
                    + "verified sender address");
        }
    }

    private static boolean isSet(String value) {
        return value != null && !value.isBlank();
    }

    // Package-private so tests can point the HTTP transports at local stubs.
    MailService(ObjectProvider<JavaMailSender> mailSender, String smtpHost, String from,
                String resendApiKey, String brevoApiKey, HttpClient httpClient,
                URI resendEndpoint, URI brevoEndpoint) {
        this.mailSender = mailSender;
        this.smtpHost = smtpHost;
        this.from = from;
        this.resendApiKey = resendApiKey;
        this.brevoApiKey = brevoApiKey;
        this.httpClient = httpClient;
        this.resendEndpoint = resendEndpoint;
        this.brevoEndpoint = brevoEndpoint;
    }

    public void sendVerificationCode(String email, String code, String purpose, String displayName) {
        boolean reset = VerificationService.PURPOSE_PASSWORD_RESET.equals(purpose);
        String subject = reset
            ? "Your LIMS Password Reset Verification Code"
            : "Your LIMS Registration Verification Code";
        if (resendApiKey != null && !resendApiKey.isBlank()) {
            sendViaResend(email, subject, plainText(code, reset, displayName),
                htmlText(code, reset, displayName));
            return;
        }
        if (brevoApiKey != null && !brevoApiKey.isBlank()) {
            sendViaBrevo(email, subject, plainText(code, reset, displayName),
                htmlText(code, reset, displayName));
            return;
        }
        JavaMailSender sender = mailSender.getIfAvailable();
        if (sender == null || smtpHost == null || smtpHost.isBlank()) {
            log.warn("DEV CONSOLE MAIL (no SMTP configured) to={} purpose={} code={}", email, purpose, code);
            return;
        }
        MimeMessage message = sender.createMimeMessage();
        try {
            MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
            helper.setFrom(from);
            helper.setTo(email);
            helper.setSubject(subject);
            helper.setText(plainText(code, reset, displayName), htmlText(code, reset, displayName));
        } catch (MessagingException ex) {
            // A MailException (not the checked MessagingException) so the
            // failure surfaces through ApiExceptionHandler as a 502 and the
            // caller's transaction rolls back: no code row survives an email
            // that was never sent.
            throw new MailSendException("Could not build the verification email", ex);
        }
        sender.send(message);
    }

    private void sendViaResend(String email, String subject, String text, String html) {
        Map<String, Object> payload = Map.of(
            "from", "LIMS <" + from + ">",
            "to", List.of(email),
            "subject", subject,
            "text", text,
            "html", html);
        postToProvider("Resend", resendEndpoint,
            Map.of("Authorization", "Bearer " + resendApiKey.trim()), payload);
    }

    private void sendViaBrevo(String email, String subject, String text, String html) {
        Map<String, Object> payload = Map.of(
            "sender", Map.of("email", from, "name", "LIMS"),
            "to", List.of(Map.of("email", email)),
            "subject", subject,
            "textContent", text,
            "htmlContent", html);
        postToProvider("Brevo", brevoEndpoint,
            Map.of("api-key", brevoApiKey.trim()), payload);
    }

    private void postToProvider(String provider, URI endpoint,
                                Map<String, String> authHeaders,
                                Map<String, Object> payload) {
        String body;
        try {
            body = objectMapper.writeValueAsString(payload);
        } catch (JsonProcessingException ex) {
            throw new MailSendException("Could not build the verification email", ex);
        }
        HttpRequest.Builder builder = HttpRequest.newBuilder(endpoint)
            .timeout(HTTP_TIMEOUT)
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body));
        authHeaders.forEach(builder::header);
        HttpResponse<String> response;
        try {
            response = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException ex) {
            throw new MailSendException(
                "Could not send the verification email via " + provider, ex);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new MailSendException(
                "Could not send the verification email via " + provider, ex);
        }
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            // Status + the provider's error body (never the API key or the
            // code), so a rejected sender / bad key is diagnosable from
            // the log.
            throw new MailSendException(provider + " rejected the verification email (HTTP "
                + response.statusCode() + "): " + abbreviate(response.body()));
        }
    }

    private static String abbreviate(String value) {
        if (value == null) {
            return "";
        }
        return value.length() <= 300 ? value : value.substring(0, 300) + "...";
    }

    private static String greeting(String displayName) {
        return displayName == null || displayName.isBlank()
            ? "Hello,"
            : "Hello, " + displayName.trim() + ",";
    }

    private static String plainText(String code, boolean reset, String displayName) {
        String action = reset ? "reset your password" : "complete your registration";
        return greeting(displayName) + "\n\n"
            + "Your LIMS verification code to " + action + " is " + code + ".\n\n"
            + "It expires in 10 minutes. Never share this code with anyone; LIMS staff will "
            + "never ask you for it. If you did not request this code, you can ignore this email.";
    }

    private static String htmlText(String code, boolean reset, String displayName) {
        String action = reset
            ? "reset your password"
            : "complete your registration";
        String greeting = displayName == null || displayName.isBlank()
            ? "Hello,"
            : "Hello, " + escapeHtml(displayName.trim()) + ",";
        return HTML_TEMPLATE
            .replace("{{GREETING}}", greeting)
            .replace("{{ACTION}}", action)
            .replace("{{CODE}}", code);
    }

    private static String escapeHtml(String value) {
        return value.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&#39;");
    }

    private static final String HTML_TEMPLATE = """
        <!DOCTYPE html>
        <html lang="en">
        <head><meta charset="UTF-8"></head>
        <body style="margin:0;padding:0;background-color:#f2f5f9;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f2f5f9;">
          <tr><td align="center" style="padding:24px 12px;">
            <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background-color:#ffffff;border:1px solid #d9e2ec;border-radius:8px;">
              <tr><td style="background-color:#071426;padding:20px 28px;border-radius:8px 8px 0 0;">
                <span style="color:#ffffff;font-family:Arial,sans-serif;font-size:20px;font-weight:bold;">LIMS</span>
                <span style="color:#9db8d6;font-family:Arial,sans-serif;font-size:13px;">&nbsp; University Library Management System</span>
              </td></tr>
              <tr><td style="padding:28px;font-family:Arial,sans-serif;color:#1c2b3a;font-size:15px;line-height:1.55;">
                <p style="margin:0 0 12px;">{{GREETING}}</p>
                <p style="margin:0 0 8px;">Use the verification code below to {{ACTION}}. It expires in <strong>10 minutes</strong>.</p>
                <p style="text-align:center;margin:24px 0;">
                  <span style="display:inline-block;background-color:#eef3fa;border:1px solid #c9d8ec;border-radius:8px;padding:14px 26px;font-family:Arial,sans-serif;font-size:32px;font-weight:bold;letter-spacing:8px;color:#071426;">{{CODE}}</span>
                </p>
                <p style="margin:0 0 12px;"><strong>Security warning:</strong> never share this code with anyone. LIMS staff will never ask you for it.</p>
                <p style="margin:0;">If you did not request this code, you can safely ignore this email.</p>
              </td></tr>
              <tr><td style="padding:16px 28px;border-top:1px solid #e3eaf2;color:#62788f;font-family:Arial,sans-serif;font-size:12px;">LIMS &middot; University Library &mdash; this is an automated message, please do not reply.</td></tr>
            </table>
          </td></tr>
        </table>
        </body>
        </html>
        """;
}
