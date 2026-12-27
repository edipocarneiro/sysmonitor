package com.monitorplatform.core.security;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditService {
    private final SecurityAuditRepository audits;
    public AuditService(SecurityAuditRepository audits) { this.audits = audits; }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(UUID actorId, UUID organizationId, String action,
            String subjectType, String subjectId, HttpServletRequest request) {
        String correlationId = (String) request.getAttribute(CorrelationIdFilter.ATTRIBUTE);
        String forwarded = request.getHeader("X-Forwarded-For");
        String ip = forwarded == null ? request.getRemoteAddr() : forwarded.split(",", 2)[0].trim();
        audits.save(new SecurityAuditRecord(actorId, organizationId, action, subjectType,
                subjectId, ip, request.getHeader("User-Agent"), correlationId, Map.of()));
    }
}
