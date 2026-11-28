package pt.alinha.organization.internal.persistence

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import pt.alinha.core.tenant.TenantOwnedEntity
import java.time.Instant
import java.util.UUID

/** ConsultantAssigned was published for this organization (organization#5): at most one per tenant. */
@Entity
@Table(schema = "organization", name = "consultant_notice")
class ConsultantNoticeEntity(
    @Id val id: UUID,
    @Column(nullable = false, updatable = false) val consultant: String,
    @Column(name = "published_at", nullable = false, updatable = false) val publishedAt: Instant,
) : TenantOwnedEntity()

interface ConsultantNoticeRepository : JpaRepository<ConsultantNoticeEntity, UUID> {
    /**
     * Records the notice unless the tenant already has one: 1 when recorded, 0 when it was already published. HQL,
     * so it stays inside JPA (docs/tenancy.md); an insert statement does not get the tenant filled in like an
     * entity, so [tenant] is passed explicitly.
     */
    @Modifying
    @Query(
        """
        insert into ConsultantNoticeEntity (id, tenantId, consultant, publishedAt)
        values (:id, :tenant, :consultant, :publishedAt)
        on conflict do nothing
        """,
    )
    fun recordOnce(
        @Param("id") id: UUID,
        @Param("tenant") tenant: UUID,
        @Param("consultant") consultant: String,
        @Param("publishedAt") publishedAt: Instant,
    ): Int
}
