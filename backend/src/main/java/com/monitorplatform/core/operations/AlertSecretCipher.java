package com.monitorplatform.core.operations;

import com.monitorplatform.core.web.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class AlertSecretCipher {
    private final byte[] key;
    private final SecureRandom random = new SecureRandom();
    public AlertSecretCipher(@Value("${app.alerts.encryption-key:}") String configured) {
        if (configured == null || configured.isBlank()) { key = null; return; }
        try {
            byte[] decoded = Base64.getDecoder().decode(configured);
            if (decoded.length != 32) throw new IllegalArgumentException();
            key = decoded;
        } catch (IllegalArgumentException exception) {
            throw new IllegalStateException("APP_ALERT_ENCRYPTION_KEY must be a base64 encoded 32-byte key");
        }
    }
    public String encrypt(String plain) {
        if (plain == null || plain.isBlank()) return null;
        if (key == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "alert_encryption_unavailable",
                "Configure a chave de criptografia antes de salvar credenciais do canal.");
        try {
            byte[] nonce = new byte[12]; random.nextBytes(nonce);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
            byte[] encrypted = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] result = new byte[nonce.length + encrypted.length];
            System.arraycopy(nonce, 0, result, 0, nonce.length); System.arraycopy(encrypted, 0, result, nonce.length, encrypted.length);
            return Base64.getEncoder().encodeToString(result);
        } catch (Exception exception) { throw new IllegalStateException("Unable to encrypt alert secret", exception); }
    }
    public String decrypt(String encoded) {
        if (encoded == null || encoded.isBlank()) return null;
        if (key == null) throw new IllegalStateException("Alert encryption key unavailable");
        try {
            byte[] value = Base64.getDecoder().decode(encoded); byte[] nonce = java.util.Arrays.copyOfRange(value, 0, 12);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
            return new String(cipher.doFinal(value, 12, value.length - 12), StandardCharsets.UTF_8);
        } catch (Exception exception) { throw new IllegalStateException("Unable to decrypt alert secret", exception); }
    }
}
