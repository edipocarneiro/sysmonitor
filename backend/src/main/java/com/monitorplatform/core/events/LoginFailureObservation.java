package com.monitorplatform.core.events;

import java.util.List;
import java.util.Map;
import java.util.Set;

public record LoginFailureObservation(int failedAttempts, boolean partial, Map<String, Object> audit) {
    public static final String SOURCE = "security.login.failures";
    public static final String MESSAGE = "Amostra de falhas de autenticação";
    public static final int WINDOW_MINUTES = 5;
    private static final int MAX_COUNT = 1_000_000;

    public static boolean valid(Map<String, Object> metadata) {
        if (!(metadata.get("failedAttempts") instanceof Integer count) || count < 0 || count > MAX_COUNT
                || !(metadata.get("partial") instanceof Boolean)) return false;
        if (metadata.keySet().equals(Set.of("failedAttempts", "partial"))) return true;
        return metadata.keySet().equals(Set.of("failedAttempts", "partial", "audit"))
                && metadata.get("audit") instanceof Map<?, ?> audit && validAudit(audit, count);
    }

    private static boolean validAudit(Map<?, ?> audit, int count) {
        if (!audit.keySet().equals(Set.of("auditedAttempts", "distinctAccounts", "distinctIps",
                "attemptsWithoutIp", "distinctPairs", "groups"))
                || !(audit.get("auditedAttempts") instanceof Integer total) || total < 1 || total > count
                || !(audit.get("distinctPairs") instanceof Integer pairs) || pairs < 1 || pairs > total
                || !bounded(audit.get("distinctAccounts"), pairs) || !bounded(audit.get("distinctIps"), pairs)
                || !bounded(audit.get("attemptsWithoutIp"), total)
                || !(audit.get("groups") instanceof List<?> groups) || groups.size() != Math.min(12, pairs)) return false;
        int reported = 0;
        var identities = new java.util.HashSet<List<String>>();
        for (Object entry : groups) {
            if (!(entry instanceof Map<?, ?> group) || !group.keySet().equals(Set.of("account", "ip", "attempts"))
                    || !(group.get("account") instanceof String account) || account.isBlank()
                    || account.codePointCount(0, account.length()) > 120
                    || account.codePoints().anyMatch(c -> Character.isISOControl(c)
                            || Character.getType(c) == Character.FORMAT
                            || Character.getType(c) == Character.SURROGATE
                            || c == 0x2028 || c == 0x2029)
                    || !(group.get("ip") instanceof String ip) || !validIp(ip)
                    || !(group.get("attempts") instanceof Integer attempts) || attempts < 1 || attempts > total
                    || !identities.add(List.of(account, ip))) return false;
            reported += attempts;
        }
        return pairs == groups.size() ? reported == total : reported < total;
    }

    private static boolean bounded(Object value, int max) {
        return value instanceof Integer number && number >= 0 && number <= max;
    }

    private static boolean validIp(String ip) {
        if (ip.equals("-")) return true;
        if (!(ip.matches("[0-9]{1,3}(?:\\.[0-9]{1,3}){3}")
                || ip.indexOf(':') >= 0 && ip.matches("[0-9A-Fa-f:.]{2,45}"))) return false;
        try {
            java.net.InetAddress.getByName(ip);
            return true;
        } catch (java.net.UnknownHostException invalid) {
            return false;
        }
    }
}
