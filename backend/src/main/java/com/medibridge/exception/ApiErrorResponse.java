package com.medibridge.exception;

import java.time.Instant;
import java.util.List;

public record ApiErrorResponse(
        int status,
        String code,
        String message,
        List<FieldValidationError> fieldErrors,
        Instant timestamp
) {
    public record FieldValidationError(String field, String message) {}
}
