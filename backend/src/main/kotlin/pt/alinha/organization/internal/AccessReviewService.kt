package pt.alinha.organization.internal

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionTemplate
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.tenant.TenantMembership
import pt.alinha.organization.internal.persistence.AccessReviewEntity
import pt.alinha.organization.internal.persistence.AccessReviewRepository
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID

internal const val ACCESS_REVIEW_ENTITY_TYPE = "access-review"
internal const val ACCESS_REVIEWED = "organization.access-reviewed"

/** Months between two reviews of who has access. */
internal const val REVIEW_EVERY_MONTHS = 3L

private val LISBON = ZoneId.of("Europe/Lisbon")

/** `AccessReview` in the contract. [due] is true without a review or once [nextDueOn] has come. */
data class AccessReviewView(val lastReviewedAt: Instant?, val nextDueOn: LocalDate?, val due: Boolean, val members: Int?)

/**
 * The periodic review of access: the Designated Officer confirms, every [REVIEW_EVERY_MONTHS] months, that the people on
 * the team page are the right ones. Recording it is the whole of it: nothing is removed or changed, and the audit trail
 * says who confirmed and how many people had access (a count, never names: RNF15).
 *
 * The team is read first, outside any transaction of ours, because it may call the identity provider
 * ([TenantMembership]); the row and its audit entry are then one short transaction (RNF04).
 */
@Service
class AccessReviewService(
    private val reviews: AccessReviewRepository,
    private val membership: TenantMembership,
    private val audit: AuditTrail,
    private val tx: TransactionTemplate,
    private val clock: Clock = Clock.system(LISBON),
) {
    @Transactional(readOnly = true)
    fun latest(): AccessReviewView = view(reviews.findFirstByOrderByReviewedAtDesc())

    fun confirm(subject: String): AccessReviewView {
        val members = membership.members().size
        val saved = tx.execute {
            val entity = reviews.save(AccessReviewEntity(UUID.randomUUID(), subject, Instant.now(clock), members))
            audit.record(ACCESS_REVIEWED, ACCESS_REVIEW_ENTITY_TYPE, entity.id.toString(), mapOf("members" to members))
            entity
        }
        return view(checkNotNull(saved))
    }

    private fun view(review: AccessReviewEntity?): AccessReviewView {
        if (review == null) return AccessReviewView(null, null, true, null)
        val next = review.reviewedAt.atZone(LISBON).toLocalDate().plusMonths(REVIEW_EVERY_MONTHS)
        return AccessReviewView(review.reviewedAt, next, !LocalDate.now(clock).isBefore(next), review.members)
    }
}
