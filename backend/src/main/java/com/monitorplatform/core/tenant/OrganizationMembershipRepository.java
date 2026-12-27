package com.monitorplatform.core.tenant;

import java.util.List;
import java.util.Collection;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;

public interface OrganizationMembershipRepository extends JpaRepository<OrganizationMembership, UUID> {
    @EntityGraph(attributePaths = {"organization", "user"})
    List<OrganizationMembership> findAllByUserIdAndStatus(UUID userId, MembershipStatus status);

    @EntityGraph(attributePaths = {"organization", "user"})
    Optional<OrganizationMembership> findByOrganizationIdAndUserId(UUID organizationId, UUID userId);

    @EntityGraph(attributePaths = {"organization", "user"})
    Optional<OrganizationMembership> findByOrganizationSlugAndUserId(String slug, UUID userId);

    @EntityGraph(attributePaths = {"organization", "user"})
    List<OrganizationMembership> findAllByOrganizationId(UUID organizationId);

    @EntityGraph(attributePaths = {"user"})
    Page<OrganizationMembership> findPageByOrganizationId(UUID organizationId, Pageable pageable);

    @EntityGraph(attributePaths = {"organization", "user"})
    List<OrganizationMembership> findAllByUserIdIn(Collection<UUID> userIds);

    long countByOrganizationIdAndRoleAndStatus(UUID organizationId, MembershipRole role, MembershipStatus status);

    @Query("select count(m) from OrganizationMembership m where m.organization.id = :organizationId "
            + "and m.role = com.monitorplatform.core.tenant.MembershipRole.ADMIN "
            + "and m.status = com.monitorplatform.core.tenant.MembershipStatus.ACTIVE "
            + "and m.organization.status = com.monitorplatform.core.tenant.OrganizationStatus.ACTIVE "
            + "and m.user.enabled = true")
    long countActiveEnabledAdministrators(@Param("organizationId") UUID organizationId);

    @Query("select m.organization.id from OrganizationMembership m where m.user.id = :userId "
            + "and m.status = com.monitorplatform.core.tenant.MembershipStatus.ACTIVE "
            + "and m.organization.status = com.monitorplatform.core.tenant.OrganizationStatus.ACTIVE")
    List<UUID> findActiveOrganizationIdsForUser(@Param("userId") UUID userId);
}
