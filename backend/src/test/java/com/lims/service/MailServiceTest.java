package com.lims.service;

import jakarta.mail.Message;
import jakarta.mail.Multipart;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;

import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.Properties;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The HTML verification email: exact subjects, the code in the body, and
 * SMTP failures propagating to the caller (ApiExceptionHandler turns them
 * into a 502; VerificationService's transaction rolls the code row back).
 * No real mail is sent - the JavaMailSender is a mock whose
 * createMimeMessage returns a real, inspectable MimeMessage.
 */
@ExtendWith(MockitoExtension.class)
class MailServiceTest {
    @Mock private ObjectProvider<JavaMailSender> provider;
    @Mock private JavaMailSender sender;

    private MailService service(String host) {
        return new MailService(provider, new org.springframework.mock.env.MockEnvironment(),
            host, "library@iiuc.ac.bd", "", "");
    }

    private void stubSender() {
        when(provider.getIfAvailable()).thenReturn(sender);
        when(sender.createMimeMessage())
            .thenAnswer(invocation -> new MimeMessage(Session.getInstance(new Properties())));
    }

    private static String flatten(Object content) throws Exception {
        if (content instanceof String text) {
            return text;
        }
        if (content instanceof Multipart multipart) {
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < multipart.getCount(); i++) {
                out.append(flatten(multipart.getBodyPart(i).getContent()));
            }
            return out.toString();
        }
        return String.valueOf(content);
    }

    @Test
    void sendsTheRegistrationEmailWithExactSubjectCodeAndGreeting() throws Exception {
        stubSender();

        service("smtp.gmail.com").sendVerificationCode(
            "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student");

        ArgumentCaptor<MimeMessage> captor = ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(captor.capture());
        MimeMessage message = captor.getValue();
        assertEquals("Your LIMS Registration Verification Code", message.getSubject());
        assertEquals("a@ugrad.iiuc.ac.bd",
            message.getRecipients(Message.RecipientType.TO)[0].toString());
        String content = flatten(message.getContent());
        assertTrue(content.contains("123456"), "the code must be in the email body");
        assertTrue(content.contains("A Student"), "the greeting uses the display name");
    }

    @Test
    void sendsThePasswordResetEmailWithItsOwnExactSubject() throws Exception {
        stubSender();

        service("smtp.gmail.com").sendVerificationCode(
            "a@ugrad.iiuc.ac.bd", "654321", VerificationService.PURPOSE_PASSWORD_RESET, null);

        ArgumentCaptor<MimeMessage> captor = ArgumentCaptor.forClass(MimeMessage.class);
        verify(sender).send(captor.capture());
        assertEquals("Your LIMS Password Reset Verification Code", captor.getValue().getSubject());
        assertTrue(flatten(captor.getValue().getContent()).contains("654321"));
    }

    @Test
    void authenticationFailurePropagatesToTheCaller() {
        stubSender();
        doThrow(new MailAuthenticationException("Authentication failed"))
            .when(sender).send(any(MimeMessage.class));

        assertThrows(MailAuthenticationException.class,
            () -> service("smtp.gmail.com").sendVerificationCode(
                "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student"));
    }

    @Test
    void connectionFailurePropagatesToTheCaller() {
        stubSender();
        doThrow(new MailSendException("Could not connect to SMTP host"))
            .when(sender).send(any(MimeMessage.class));

        assertThrows(MailSendException.class,
            () -> service("smtp.gmail.com").sendVerificationCode(
                "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student"));
    }

    @Test
    void withoutAnSmtpHostNothingIsSentOrBuilt() {
        when(provider.getIfAvailable()).thenReturn(sender);

        service("").sendVerificationCode(
            "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student");

        verify(sender, never()).createMimeMessage();
        verify(sender, never()).send(any(MimeMessage.class));
    }

    /**
     * Brevo transport against a local stub: the API key travels in the
     * api-key header, the JSON payload carries sender/recipient/subject
     * and the code, and SMTP is never touched even with a host configured
     * (production sets BREVO_API_KEY precisely because SMTP is blocked).
     */
    @Test
    void brevoKeySendsOverHttpAndSkipsSmtp() throws Exception {
        AtomicReference<String> apiKey = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        HttpServer server = stubBrevo(201, apiKey, body);
        try {
            MailService service = new MailService(provider, "smtp.gmail.com",
                "library@iiuc.ac.bd", "", "test-brevo-key", HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build(),
                URI.create("http://127.0.0.1:1/emails"),
                URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/v3/smtp/email"));

            service.sendVerificationCode(
                "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student");

            assertEquals("test-brevo-key", apiKey.get());
            assertTrue(body.get().contains("\"email\":\"library@iiuc.ac.bd\""), body.get());
            assertTrue(body.get().contains("\"email\":\"a@ugrad.iiuc.ac.bd\""), body.get());
            assertTrue(body.get().contains("Your LIMS Registration Verification Code"), body.get());
            assertTrue(body.get().contains("123456"), body.get());
            verify(sender, never()).send(any(MimeMessage.class));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void brevoRejectionPropagatesAsMailSendException() throws Exception {
        HttpServer server = stubBrevo(401, new AtomicReference<>(), new AtomicReference<>());
        try {
            MailService service = new MailService(provider, "",
                "library@iiuc.ac.bd", "", "bad-key", HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build(),
                URI.create("http://127.0.0.1:1/emails"),
                URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/v3/smtp/email"));

            MailSendException ex = assertThrows(MailSendException.class,
                () -> service.sendVerificationCode(
                    "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student"));
            assertTrue(ex.getMessage().contains("401"), ex.getMessage());
        } finally {
            server.stop(0);
        }
    }

    /**
     * Resend transport against a local stub: the API key travels as a
     * Bearer token, the JSON payload carries from/to/subject and the
     * code, and SMTP is never touched even with a host configured.
     * Both keys are set here to pin the precedence: Resend wins, so the
     * Brevo endpoint (a dead port) is never called.
     */
    @Test
    void resendKeySendsOverHttpAndWinsOverBrevoAndSmtp() throws Exception {
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> body = new AtomicReference<>();
        HttpServer server = stubProvider("/emails", 200, "Authorization", authorization, body);
        try {
            MailService service = new MailService(provider, "smtp.gmail.com",
                "noreply@rakibulhasan.cv", "test-resend-key", "test-brevo-key",
                HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build(),
                URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/emails"),
                URI.create("http://127.0.0.1:1/v3/smtp/email"));

            service.sendVerificationCode(
                "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student");

            assertEquals("Bearer test-resend-key", authorization.get());
            assertTrue(body.get().contains("\"from\":\"LIMS <noreply@rakibulhasan.cv>\""),
                body.get());
            assertTrue(body.get().contains("\"to\":[\"a@ugrad.iiuc.ac.bd\"]"), body.get());
            assertTrue(body.get().contains("Your LIMS Registration Verification Code"), body.get());
            assertTrue(body.get().contains("123456"), body.get());
            verify(sender, never()).send(any(MimeMessage.class));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void resendRejectionPropagatesAsMailSendException() throws Exception {
        HttpServer server = stubProvider("/emails", 401, "Authorization",
            new AtomicReference<>(), new AtomicReference<>());
        try {
            MailService service = new MailService(provider, "",
                "noreply@rakibulhasan.cv", "bad-key", "", HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build(),
                URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/emails"),
                URI.create("http://127.0.0.1:1/v3/smtp/email"));

            MailSendException ex = assertThrows(MailSendException.class,
                () -> service.sendVerificationCode(
                    "a@ugrad.iiuc.ac.bd", "123456", VerificationService.PURPOSE_REGISTER, "A Student"));
            assertTrue(ex.getMessage().contains("Resend"), ex.getMessage());
            assertTrue(ex.getMessage().contains("401"), ex.getMessage());
        } finally {
            server.stop(0);
        }
    }

    private static HttpServer stubBrevo(int status, AtomicReference<String> apiKey,
                                        AtomicReference<String> body) throws IOException {
        return stubProvider("/v3/smtp/email", status, "api-key", apiKey, body);
    }

    private static HttpServer stubProvider(String path, int status, String authHeader,
                                           AtomicReference<String> authValue,
                                           AtomicReference<String> body) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext(path, exchange -> {
            authValue.set(exchange.getRequestHeaders().getFirst(authHeader));
            body.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] response = "{}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, response.length);
            exchange.getResponseBody().write(response);
            exchange.close();
        });
        server.start();
        return server;
    }

    @Test
    void prodProfileFailsFastWithoutMailTransport() {
        var env = new org.springframework.mock.env.MockEnvironment();
        env.setActiveProfiles("prod");
        IllegalStateException ex = assertThrows(IllegalStateException.class,
            () -> new MailService(provider, env, "", "noreply@rakibulhasan.cv", "", ""));
        assertTrue(ex.getMessage().contains("RESEND_API_KEY"));
    }

    @Test
    void prodProfileFailsFastWithDefaultMailFrom() {
        var env = new org.springframework.mock.env.MockEnvironment();
        env.setActiveProfiles("prod");
        IllegalStateException ex = assertThrows(IllegalStateException.class,
            () -> new MailService(provider, env, "", "no-reply@lims.local", "resend-key", ""));
        assertTrue(ex.getMessage().contains("MAIL_FROM"));
    }

    @Test
    void prodProfileStartsWithResendAndVerifiedFrom() {
        var env = new org.springframework.mock.env.MockEnvironment();
        env.setActiveProfiles("prod");
        new MailService(provider, env, "", "noreply@rakibulhasan.cv", "resend-key", "");
    }
}
