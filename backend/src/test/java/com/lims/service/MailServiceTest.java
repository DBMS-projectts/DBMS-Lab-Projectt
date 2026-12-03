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

import java.util.Properties;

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
        return new MailService(provider, host, "library@iiuc.ac.bd");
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
}
