package com.monitorplatform.core.tenant;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface OrganizationRepository extends JpaRepository<Organization, UUID> {
    Optional<Organization> findBySlug(String slug);
    boolean existsBySlug(String slug);
    Page<Organization> findByStatusNot(OrganizationStatus status, Pageable pageable);
    @Query("""
            select organization from Organization organization
            where lower(organization.displayName) like lower(concat('%', :search, '%'))
               or lower(organization.slug) like lower(concat('%', :search, '%'))
            """)
    Page<Organization> search(@Param("search") String search, Pageable pageable);
    @Query("""
            select organization from Organization organization
            where organization.status <> :excludedStatus
              and (lower(organization.displayName) like lower(concat('%', :search, '%'))
                or lower(organization.slug) like lower(concat('%', :search, '%')))
            """)
    Page<Organization> searchExcludingStatus(@Param("search") String search,
            @Param("excludedStatus") OrganizationStatus excludedStatus, Pageable pageable);
}
