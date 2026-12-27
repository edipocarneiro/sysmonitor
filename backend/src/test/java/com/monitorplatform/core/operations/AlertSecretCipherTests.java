package com.monitorplatform.core.operations;

import static org.assertj.core.api.Assertions.*;
import com.monitorplatform.core.web.ApiException;
import java.util.Base64;
import org.junit.jupiter.api.Test;

class AlertSecretCipherTests {
    @Test void encryptsWithRandomizedAuthenticatedCiphertext() {
        String key = Base64.getEncoder().encodeToString(new byte[32]);
        AlertSecretCipher cipher = new AlertSecretCipher(key);
        String first = cipher.encrypt("token-value"); String second = cipher.encrypt("token-value");
        assertThat(first).doesNotContain("token-value").isNotEqualTo(second);
        assertThat(cipher.decrypt(first)).isEqualTo("token-value");
    }
    @Test void refusesPlaintextFallbackWhenKeyIsMissing() {
        AlertSecretCipher cipher = new AlertSecretCipher("");
        assertThatThrownBy(() -> cipher.encrypt("secret")).isInstanceOf(ApiException.class)
                .extracting("code").isEqualTo("alert_encryption_unavailable");
    }
}
