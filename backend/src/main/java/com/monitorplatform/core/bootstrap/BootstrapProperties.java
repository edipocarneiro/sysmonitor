package com.monitorplatform.core.bootstrap;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("app.bootstrap")
public record BootstrapProperties(boolean enabled, String adminEmail, String adminName,
        String adminPassword, String organizationSlug, String organizationName) {
}
