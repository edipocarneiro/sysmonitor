package com.monitorplatform.core.security;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.monitorplatform.core.web.ApiException;
import org.junit.jupiter.api.Test;

class PasswordPolicyTests {
    private final PasswordPolicy policy = new PasswordPolicy();

    @Test
    void acceptsLongPassphrases() {
        assertThatCode(() -> policy.validate("Café-laranja atravessa 4 pontes!"))
                .doesNotThrowAnyException();
    }

    @Test
    void rejectsShortAndCommonPasswords() {
        assertThatThrownBy(() -> policy.validate("short")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> policy.validate("password123")).isInstanceOf(ApiException.class);
    }
}
