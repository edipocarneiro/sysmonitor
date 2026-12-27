package com.monitorplatform.core.security;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SecurityAuditRepository extends JpaRepository<SecurityAuditRecord, UUID> {
}
