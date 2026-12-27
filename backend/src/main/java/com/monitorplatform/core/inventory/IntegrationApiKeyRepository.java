package com.monitorplatform.core.inventory;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface IntegrationApiKeyRepository extends JpaRepository<IntegrationApiKey, UUID> {
    Page<IntegrationApiKey> findAllByOrganizationIdAndEnvironmentId(UUID organizationId,
            UUID environmentId, Pageable pageable);
    Optional<IntegrationApiKey> findByIdAndOrganizationIdAndEnvironmentId(UUID id,
            UUID organizationId, UUID environmentId);
    Optional<IntegrationApiKey> findByOrganizationIdAndTokenHash(UUID organizationId, String tokenHash);

    @Modifying
    @Query("update IntegrationApiKey key set key.lastUsedAt = :usedAt "
            + "where key.id = :id and key.organizationId = :organizationId "
            + "and (key.lastUsedAt is null or key.lastUsedAt < :threshold)")
    int touchLastUsed(@Param("organizationId") UUID organizationId, @Param("id") UUID id,
            @Param("usedAt") java.time.Instant usedAt, @Param("threshold") java.time.Instant threshold);
}
