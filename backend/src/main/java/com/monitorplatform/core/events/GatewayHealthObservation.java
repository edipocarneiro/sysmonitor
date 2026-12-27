package com.monitorplatform.core.events;

import java.util.Map;
import java.util.Set;

public record GatewayHealthObservation(Status status, int consecutive, int latencyMillis) {
    public static final String SOURCE = "billing.gateway.health";
    public static final String MESSAGE = "Amostra de saúde da API do Gateway";

    public enum Status {
        HEALTHY, DEGRADED, UNAVAILABLE, CONNECTION_FAILURE, AUTHENTICATION_FAILURE, RATE_LIMITED
    }

    public static boolean valid(Map<String, Object> metadata) {
        return metadata.keySet().equals(Set.of("status", "consecutive", "latencyMillis"))
                && metadata.get("status") instanceof String status && validStatus(status)
                && metadata.get("consecutive") instanceof Integer consecutive && consecutive >= 1 && consecutive <= 10_000
                && metadata.get("latencyMillis") instanceof Integer latency && latency >= 0 && latency <= 120_000;
    }

    private static boolean validStatus(String value) {
        for (Status status : Status.values()) {
            if (status.name().equals(value)) return true;
        }
        return false;
    }
}
