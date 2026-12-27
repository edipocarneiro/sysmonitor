package com.monitorplatform.core.events;

import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EventRetentionService {
    private final EventRetentionPolicyRepository policies;

    public EventRetentionService(EventRetentionPolicyRepository policies) {
        this.policies = policies;
    }

    @Transactional(readOnly = true)
    public EventRetentionPolicy require(UUID organizationId) {
        return policies.findById(organizationId).orElseGet(() -> new EventRetentionPolicy(organizationId));
    }

    @Transactional
    public EventRetentionPolicy update(UUID organizationId, int infoDays, int warnDays,
            int errorDays, int criticalDays, UUID updatedBy) {
        EventRetentionPolicy policy = policies.findById(organizationId)
                .orElseGet(() -> new EventRetentionPolicy(organizationId));
        policy.update(infoDays, warnDays, errorDays, criticalDays, updatedBy);
        return policies.save(policy);
    }
}
