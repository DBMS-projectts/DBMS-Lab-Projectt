package com.lims.exception;

import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.data.mapping.PropertyReferenceException;
import jakarta.validation.ConstraintViolationException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.mail.MailException;

import java.sql.SQLException;
import java.util.stream.Collectors;

@RestControllerAdvice
public class ApiExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    /**
     * An SMTP failure (server unreachable, authentication rejected, the
     * message refused) is an upstream problem, not a client error: answer
     * 502 with one safe detail. The technical cause is logged server-side
     * only; the exception message never contains the verification code or
     * the SMTP credentials, so logging it is safe.
     */
    @ExceptionHandler(MailException.class)
    public ProblemDetail handleMail(MailException ex) {
        log.error("Mail delivery failed: {}", ex.getMessage(), ex);
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_GATEWAY,
            "The verification email could not be sent. Please try again later.");
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ProblemDetail handleStatus(ResponseStatusException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(ex.getStatusCode(),
            ex.getReason() == null ? "Request failed" : ex.getReason());
        if (ex instanceof CodedResponseStatusException coded) {
            problem.setProperty("code", coded.getCode());
        }
        return problem;
    }

    /**
     * An unknown sort property on a paged endpoint (e.g. /api/books/search)
     * surfaces from Spring Data as a PropertyReferenceException. That is a
     * client input error, so answer 400 instead of an opaque 500.
     */
    @ExceptionHandler(PropertyReferenceException.class)
    public ProblemDetail handleInvalidSort(PropertyReferenceException ex) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
            "Invalid sort property: '" + ex.getPropertyName() + "'");
    }

    /**
     * Malformed client input - a non-numeric id/page/categoryId, a bad
     * boolean, an unreadable JSON body or a missing required parameter -
     * is a 400 with a readable detail, never an empty 401/500. (A request
     * to a protected endpoint without credentials still gets its 401 from
     * the security filter before MVC sees it.)
     */
    @ExceptionHandler({MethodArgumentTypeMismatchException.class,
        HttpMessageNotReadableException.class,
        MissingServletRequestParameterException.class,
        ConstraintViolationException.class})
    public ProblemDetail handleMalformedInput(Exception ex) {
        String detail = "The request contains invalid input.";
        if (ex instanceof MethodArgumentTypeMismatchException mismatch) {
            detail = "Invalid value for '" + mismatch.getName() + "'.";
        } else if (ex instanceof MissingServletRequestParameterException missing) {
            detail = "Missing required parameter '" + missing.getParameterName() + "'.";
        } else if (ex instanceof HttpMessageNotReadableException) {
            detail = "The request body could not be read as valid JSON.";
        }
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, detail);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ProblemDetail handleValidation(MethodArgumentNotValidException ex) {
        String detail = ex.getBindingResult().getFieldErrors().stream()
            .map(error -> error.getField() + ": " + error.getDefaultMessage())
            .distinct().collect(Collectors.joining("; "));
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, detail);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    public ProblemDetail handleConstraint(DataIntegrityViolationException ex) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, "The request conflicts with existing database records.");
    }

    /**
     * Stored procedures report business-rule violations (borrow limits, the
     * renewal cap, overpayment, ...) with SIGNAL SQLSTATE '45000'. Surface the
     * procedure's own message as a 409 ProblemDetail instead of an opaque 500
     * whose body hides why the operation was refused.
     */
    @ExceptionHandler(DataAccessException.class)
    public ProblemDetail handleDataAccess(DataAccessException ex) {
        SQLException signal = findSignal(ex);
        if (signal != null) {
            return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, signal.getMessage());
        }
        String invalidProperty = findInvalidSortProperty(ex);
        if (invalidProperty != null) {
            return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST,
                "Invalid sort property: '" + invalidProperty + "'");
        }
        // Log the real cause server-side: this generic 500 previously
        // left no trace in Render logs, so intermittent failures (e.g.
        // admin request search) could not be diagnosed at all.
        log.error("Database error: {}", ex.getMessage(), ex);
        return ProblemDetail.forStatusAndDetail(HttpStatus.INTERNAL_SERVER_ERROR,
            "A database error occurred. Please try again.");
    }

    /**
     * An unknown sort property on a paged endpoint (e.g. /api/books/search)
     * reaches this handler wrapped inside a DataAccessException: either as a
     * PropertyReferenceException or as a Hibernate SemanticException
     * ("Could not resolve attribute 'x' of ..."). Both are client input
     * errors, so they surface as 400 rather than the generic 500 above.
     */
    private String findInvalidSortProperty(Throwable error) {
        Throwable current = error;
        while (current != null) {
            if (current instanceof PropertyReferenceException pre) {
                return pre.getPropertyName();
            }
            String message = current.getMessage();
            String marker = "Could not resolve attribute '";
            if (message != null && message.contains(marker)) {
                int start = message.indexOf(marker) + marker.length();
                int end = message.indexOf('\'', start);
                return end > start ? message.substring(start, end) : "";
            }
            current = current.getCause();
        }
        return null;
    }

    private SQLException findSignal(Throwable error) {
        Throwable current = error;
        while (current != null) {
            if (current instanceof SQLException sql) {
                SQLException candidate = sql;
                while (candidate != null) {
                    if ("45000".equals(candidate.getSQLState())) {
                        return candidate;
                    }
                    candidate = candidate.getNextException();
                }
            }
            current = current.getCause();
        }
        return null;
    }
}
