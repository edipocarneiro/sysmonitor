package com.monitorplatform.core.inventory;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EnvironmentDeploymentRepository extends JpaRepository<EnvironmentDeployment, UUID> {
    List<EnvironmentDeployment> findAllByOrganizationIdAndEnvironmentId(UUID organizationId, UUID environmentId);
    List<EnvironmentDeployment> findAllByOrganizationIdAndEnvironmentIdIn(
            UUID organizationId, List<UUID> environmentIds);
    Optional<EnvironmentDeployment> findByIdAndOrganizationId(UUID id, UUID organizationId);
    Optional<EnvironmentDeployment> findByOrganizationIdAndEnvironmentIdAndServerId(
            UUID organizationId, UUID environmentId, UUID serverId);
    boolean existsByOrganizationIdAndServerId(UUID organizationId, UUID serverId);
}
