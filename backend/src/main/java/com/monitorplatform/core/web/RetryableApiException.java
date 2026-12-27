package com.monitorplatform.core.web;

import org.springframework.http.HttpStatus;

public class RetryableApiException extends ApiException {
    private final long retryAfterSeconds;

    public RetryableApiException(HttpStatus status, String code, String message, long retryAfterSeconds) {
        super(status, code, message);
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() { return retryAfterSeconds; }
}
