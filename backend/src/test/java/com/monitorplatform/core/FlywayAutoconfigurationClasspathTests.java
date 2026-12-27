package com.monitorplatform.core;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.IOException;

import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;

class FlywayAutoconfigurationClasspathTests {

    @Test
    void includesSpringBootFlywayAutoconfiguration() {
        assertDoesNotThrow(() -> Class.forName(
                "org.springframework.boot.flyway.autoconfigure.FlywayAutoConfiguration"));
    }

    @Test
    void includesSpringBootRedisSessionAutoconfiguration() {
        assertDoesNotThrow(() -> Class.forName(
                "org.springframework.boot.session.data.redis.autoconfigure.SessionDataRedisAutoConfiguration"));
    }

    @Test
    void configuresIndexedRedisSessionsUsingSpringBootFourProperty() throws IOException {
        StandardEnvironment environment = new StandardEnvironment();
        new YamlPropertySourceLoader().load("application", new ClassPathResource("application.yml"))
                .forEach(environment.getPropertySources()::addFirst);

        assertEquals("indexed", Binder.get(environment)
                .bind("spring.session.data.redis.repository-type", String.class)
                .orElseThrow(() -> new AssertionError("Redis session repository type is not configured")));
    }
}
