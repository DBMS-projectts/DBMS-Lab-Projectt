package com.lims.exception;

import org.springframework.http.HttpStatusCode;
import org.springframework.web.server.ResponseStatusException;

/**
 * A ResponseStatusException carrying a stable, machine-readable code
 * (for example ACCOUNT_EXISTS) so the frontend can react to a specific
 * conflict instead of matching on the human-readable message.
 * ApiExceptionHandler copies the code into the ProblemDetail body.
 */
public class CodedResponseStatusException extends ResponseStatusException {
    private final String code;

    public CodedResponseStatusException(HttpStatusCode status, String code, String reason) {
        super(status, reason);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
