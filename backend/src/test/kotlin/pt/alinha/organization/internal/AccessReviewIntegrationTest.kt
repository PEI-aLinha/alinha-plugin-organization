package pt.alinha.organization.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import pt.alinha.pluginapi.TenantId
import java.util.UUID

private const val REVIEW = "/api/organization/access-review"

/** The periodic review of who has access (organization access review): recorded, audited, and the Designated Officer's alone. */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class AccessReviewIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = OrganizationDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var directory: FakeIdentityMembership
    @Autowired private lateinit var jdbc: JdbcTemplate

    private var tenant = UUID.randomUUID()
    private lateinit var officer: String

    @BeforeEach
    fun organization() {
        tenant = UUID.randomUUID()
        officer = UUID.randomUUID().toString()
        directory.add(officer, TenantId(tenant), "responsible")
    }

    private fun bearer(role: String, sub: String = officer) = "Bearer $role.$sub.$tenant"

    @Test
    fun `a new organization has no review yet and one is due now`() {
        val body = mvc.get(REVIEW) { header("Authorization", bearer("responsible")) }
            .andExpect { status { isOk() } }.andReturn().response.contentAsString

        assertThat(JsonPath.read<Any?>(body, "$.lastReviewedAt")).isNull()
        assertThat(JsonPath.read<Boolean>(body, "$.due")).isTrue()
        assertThat(JsonPath.read<Any?>(body, "$.nextDueOn")).isNull()
    }

    @Test
    fun `confirming records who and how many people had access, and is no longer due`() {
        directory.add(UUID.randomUUID().toString(), TenantId(tenant), "analyst")

        val created = mvc.post(REVIEW) { header("Authorization", bearer("responsible")) }
            .andExpect { status { isCreated() } }.andReturn().response.contentAsString

        assertThat(JsonPath.read<Int>(created, "$.members")).isEqualTo(2)
        assertThat(JsonPath.read<Boolean>(created, "$.due")).isFalse()
        assertThat(JsonPath.read<String>(created, "$.nextDueOn")).isNotBlank()
        assertThat(jdbc.queryForObject("select count(*) from organization.access_review where tenant_id = ?", Int::class.java, tenant)).isEqualTo(1)

        val latest = mvc.get(REVIEW) { header("Authorization", bearer("responsible")) }
            .andExpect { status { isOk() } }.andReturn().response.contentAsString
        assertThat(JsonPath.read<Boolean>(latest, "$.due")).isFalse()
        assertThat(JsonPath.read<String>(latest, "$.lastReviewedAt")).isNotBlank()
    }

    @Test
    fun `the confirmation is in the audit trail`() {
        mvc.post(REVIEW) { header("Authorization", bearer("responsible")) }.andExpect { status { isCreated() } }

        val actions = jdbc.queryForList(
            "select action from audit.audit_event where tenant_id = ? and action = 'organization.access-reviewed'", String::class.java, tenant,
        )
        assertThat(actions).hasSize(1)
    }

    @Test
    fun `an analyst can neither read nor confirm the review`() {
        val analyst = UUID.randomUUID().toString()
        directory.add(analyst, TenantId(tenant), "analyst")

        mvc.get(REVIEW) { header("Authorization", bearer("analyst", analyst)) }.andExpect { status { isForbidden() } }
        mvc.post(REVIEW) { header("Authorization", bearer("analyst", analyst)) }.andExpect { status { isForbidden() } }
    }

    @Test
    fun `the review of one organization is never shown to another`() {
        mvc.post(REVIEW) { header("Authorization", bearer("responsible")) }.andExpect { status { isCreated() } }

        val otherTenant = UUID.randomUUID()
        val other = UUID.randomUUID().toString()
        directory.add(other, TenantId(otherTenant), "responsible")
        val body = mvc.get(REVIEW) { header("Authorization", "Bearer responsible.$other.$otherTenant") }
            .andExpect { status { isOk() } }.andReturn().response.contentAsString

        assertThat(JsonPath.read<Any?>(body, "$.lastReviewedAt")).isNull()
    }
}
