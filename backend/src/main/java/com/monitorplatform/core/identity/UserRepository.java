package com.monitorplatform.core.identity;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface UserRepository extends JpaRepository<User, UUID> {
    Optional<User> findByEmailIgnoreCase(String email);
    boolean existsByEmailIgnoreCase(String email);
    boolean existsByPlatformRole(PlatformRole platformRole);
    long countByPlatformRoleAndEnabledTrue(PlatformRole platformRole);
    @Query("""
            select user from User user
            where lower(user.name) like lower(concat('%', :search, '%'))
               or lower(user.email) like lower(concat('%', :search, '%'))
            """)
    Page<User> search(@Param("search") String search, Pageable pageable);
}
