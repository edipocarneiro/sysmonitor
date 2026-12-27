package com.monitorplatform.core.inventory;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EnvironmentRepository extends JpaRepository<Environment, UUID> {
    List<Environment> findAllByOrganizationIdAndSystemIdOrderByCreatedAtAsc(UUID organizationId, UUID systemId);
    List<Environment> findAllByOrganizationIdAndSystemIdInOrderByCreatedAtAsc(
            UUID organizationId, List<UUID> systemIds);
    Optional<Environment> findByIdAndOrganizationIdAndSystemId(UUID id, UUID organizationId, UUID systemId);
    Optional<Environment> findByIdAndOrganizationId(UUID id, UUID organizationId);
    List<Environment> findAllByOrganizationIdAndIdIn(UUID organizationId, List<UUID> ids);
    long countByOrganizationIdAndEnabled(UUID organizationId, boolean enabled);
}
