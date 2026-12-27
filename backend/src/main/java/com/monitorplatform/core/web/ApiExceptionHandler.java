package com.monitorplatform.core.web;

import com.monitorplatform.core.security.CorrelationIdFilter;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URI;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.dao.DataIntegrityViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.validation.FieldError;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class ApiExceptionHandler {
    private static final Logger LOGGER = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(RetryableApiException.class)
    ResponseEntity<ProblemDetail> retryable(RetryableApiException exception, HttpServletRequest request) {
        return ResponseEntity.status(exception.getStatus())
                .header("Retry-After", Long.toString(exception.getRetryAfterSeconds()))
                .body(problemBody(exception.getStatus(), exception.getCode(), exception.getMessage(), request, null));
    }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<ProblemDetail> api(ApiException exception, HttpServletRequest request) {
        return problem(exception.getStatus(), exception.getCode(), exception.getMessage(), request, null);
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ProblemDetail> validation(MethodArgumentNotValidException exception,
            HttpServletRequest request) {
        List<Map<String, String>> fields = exception.getBindingResult().getFieldErrors().stream()
                .map(this::fieldError).toList();
        return problem(HttpStatus.BAD_REQUEST, "validation_failed", "Verifique os campos informados.",
                request, fields);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ProblemDetail> unreadable(HttpMessageNotReadableException exception,
            HttpServletRequest request) {
        return problem(HttpStatus.BAD_REQUEST, "invalid_payload",
                "O corpo da requisição está ausente, incompleto ou malformado.", request, null);
    }

    @ExceptionHandler({ServletRequestBindingException.class,
            HandlerMethodValidationException.class, MethodArgumentTypeMismatchException.class})
    ResponseEntity<ProblemDetail> invalidRequest(Exception exception, HttpServletRequest request) {
        return problem(HttpStatus.BAD_REQUEST, "invalid_request",
                "Verifique os parâmetros e cabeçalhos informados.", request, null);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<ProblemDetail> conflict(DataIntegrityViolationException exception,
            HttpServletRequest request) {
        return problem(HttpStatus.CONFLICT, "resource_conflict",
                "A operação conflita com um recurso existente.", request, null);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ProblemDetail> unexpected(Exception exception, HttpServletRequest request) {
        Throwable cause = mostSpecificCause(exception);
        Object correlationId = request.getAttribute(CorrelationIdFilter.ATTRIBUTE);
        if (cause instanceof SQLException sqlException) {
            LOGGER.error("Unhandled database exception type={} sqlState={} vendorCode={} correlationId={}",
                    exception.getClass().getName(), sqlException.getSQLState(),
                    sqlException.getErrorCode(), correlationId);
        } else {
            LOGGER.error("Unhandled API exception type={} cause={} correlationId={}",
                    exception.getClass().getName(), cause.getClass().getName(), correlationId);
        }
        return problem(HttpStatus.INTERNAL_SERVER_ERROR, "internal_error",
                "Não foi possível concluir a operação.", request, null);
    }

    private Throwable mostSpecificCause(Throwable value) {
        Throwable current = value;
        while (current.getCause() != null && current.getCause() != current) current = current.getCause();
        return current;
    }

    private Map<String, String> fieldError(FieldError error) {
        Map<String, String> value = new LinkedHashMap<>();
        value.put("field", error.getField());
        value.put("message", error.getDefaultMessage());
        return value;
    }

    private ResponseEntity<ProblemDetail> problem(HttpStatus status, String code, String detail,
            HttpServletRequest request, Object fields) {
        return ResponseEntity.status(status).body(problemBody(status, code, detail, request, fields));
    }

    private ProblemDetail problemBody(HttpStatus status, String code, String detail,
            HttpServletRequest request, Object fields) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setType(URI.create("urn:monitor:problem:" + code));
        problem.setTitle(status.getReasonPhrase());
        problem.setProperty("code", code);
        problem.setProperty("correlationId", request.getAttribute(CorrelationIdFilter.ATTRIBUTE));
        if (fields != null) problem.setProperty("fields", fields);
        return problem;
    }
}
