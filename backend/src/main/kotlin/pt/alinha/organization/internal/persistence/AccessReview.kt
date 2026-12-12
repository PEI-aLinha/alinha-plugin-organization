package pt.alinha.organization.internal.persistence

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.Id
import jakarta.persistence.Table
import org.springframework.data.jpa.repository.JpaRepository
import pt.alinha.core.tenant.TenantOwnedEntity
import java.time.Instant
import java.util.UUID

/** One confirmation that the people with access to the organization are the right ones. Never changed once written. */
@Entity
@Table(schema = "organization", name = "access_review")
class AccessReviewEntity(
    @Id val id: UUID,
    @Column(name = "reviewed_by", nullable = false, updatable = false) val reviewedBy: String,
    @Column(name = "reviewed_at", nullable = false, updatable = false) val reviewedAt: Instant,
    @Column(nullable = false, updatable = false) val members: Int,
) : TenantOwnedEntity()

/** Filtered by the current tenant (TenantOwnedEntity). */
interface AccessReviewRepository : JpaRepository<AccessReviewEntity, UUID> {
    fun findFirstByOrderByReviewedAtDesc(): AccessReviewEntity?
}
