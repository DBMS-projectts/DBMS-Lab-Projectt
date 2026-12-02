package com.lims.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

/**
 * Sends verification-code email. When no SMTP host is configured
 * (MAIL_HOST unset), the service runs in dev console mode: the code is
 * written to the server log instead of being mailed. That mode exists for
 * local development and demonstrations only - a real deployment must
 * configure SMTP, because anyone who can read the log can read the codes.
 */
@Service
public class MailService {
    private static final Logger log = LoggerFactory.getLogger(MailService.class);

    private final ObjectProvider<JavaMailSender> mailSender;
    private final String smtpHost;
    private final String from;

    public MailService(ObjectProvider<JavaMailSender> mailSender,
                       @Value("${spring.mail.host:}") String smtpHost,
                       @Value("${lims.mail.from:no-reply@lims.local}") String from) {
        this.mailSender = mailSender;
        this.smtpHost = smtpHost;
        this.from = from;
    }

    public void sendVerificationCode(String email, String code, String purpose) {
        boolean reset = VerificationService.PURPOSE_PASSWORD_RESET.equals(purpose);
        String subject = reset ? "LIMS password reset code" : "LIMS registration code";
        String text = "Your LIMS verification code is " + code + ".\n\n"
            + "It expires in 10 minutes. If you did not request this code, you can ignore this email.";
        JavaMailSender sender = mailSender.getIfAvailable();
        if (sender == null || smtpHost == null || smtpHost.isBlank()) {
            log.warn("DEV CONSOLE MAIL (no SMTP configured) to={} purpose={} code={}", email, purpose, code);
            return;
        }
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(email);
        message.setSubject(subject);
        message.setText(text);
        sender.send(message);
    }
}
