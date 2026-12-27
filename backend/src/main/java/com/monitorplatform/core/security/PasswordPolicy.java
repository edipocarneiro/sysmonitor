package com.monitorplatform.core.security;

import com.monitorplatform.core.web.ApiException;
import java.util.Locale;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class PasswordPolicy {
    private static final Set<String> COMMON = Set.of(
            "password", "password123", "123456789012", "qwerty123456",
            "admin12345678", "letmein123456", "senha12345678");

    public void validate(String password) {
        if (password == null || password.length() < 12 || password.length() > 128) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "password_policy",
                    "The password must contain between 12 and 128 characters.");
        }
        if (COMMON.contains(password.toLowerCase(Locale.ROOT)) || password.chars().distinct().count() < 5) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "password_common",
                    "Choose a less common password or secret phrase.");
        }
    }
}
