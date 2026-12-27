package com.monitorplatform.core.events;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EventRetentionPolicyRepository extends JpaRepository<EventRetentionPolicy, UUID> {}
