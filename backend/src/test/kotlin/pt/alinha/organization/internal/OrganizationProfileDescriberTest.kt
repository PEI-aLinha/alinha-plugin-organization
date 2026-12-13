package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.post
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.OrganizationProfileDescriber
import pt.alinha.pluginapi.OrganizationSizeBand
import pt.alinha.pluginapi.TenantId
import java.util.UUID

/** The minimal profile other plugins read through plugin-api: sector, subsector and size band, nothing personal. */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class OrganizationProfileDescriberTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) {
            OrganizationDatabase.register(registry)
            registry.add("alinha.provisioning.max-per-client-per-hour") { 1_000 }
        }
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var identity: FakeIdentityDirectory
    @Autowired private lateinit var describer: OrganizationProfileDescriber
    @Autowired private lateinit var tenants: TenantContext

    private fun register(employees: Int, turnover: Long): TenantId {
        identity.assigned.clear()
        val base = (10_000_000 + (Math.random() * 89_999_999).toInt()).toString()
        val fullNif = base + checkDigit(base)
        mvc.post("/api/organization/registration") {
            header("Authorization", "Bearer registrant.${UUID.randomUUID()}")
            contentType = MediaType.APPLICATION_JSON
            content = """
                {"name": "Componentes Águeda, Lda.", "nif": "$fullNif", "cae": "29320", "sector": "industria",
                 "subsector": "automoveis", "services": "Fabrico de componentes.", "employees": $employees,
                 "turnover": $turnover,
                 "address": {"street": "Rua da Zona Industrial, 45", "postalCode": "3750-750", "city": "Águeda"},
                 "contacts": {"phone": "234600120", "email": "geral@compagueda.pt"},
                 "permanentContact": {"name": "Rui Santos", "phone": "912345678"}}
            """.trimIndent()
        }.andExpect { status { isCreated() } }
        return identity.assigned.single().second
    }

    private fun checkDigit(base8: String): Int {
        val sum = base8.mapIndexed { i, c -> c.digitToInt() * (9 - i) }.sum()
        val rest = sum % 11
        return if (rest < 2) 0 else 11 - rest
    }

    private fun <T> asTenant(tenant: TenantId, block: () -> T): T {
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(tenant) { block() }
    }

    @Test
    fun `describes the sector, subsector and the size band of the current tenant`() {
        val tenant = register(employees = 120, turnover = 18_500_000)

        val described = asTenant(tenant) { describer.describe() }

        assertThat(described).isNotNull
        assertThat(described!!.sector).isEqualTo("industria")
        assertThat(described.subsector).isEqualTo("automoveis")
        assertThat(described.size).isEqualTo(OrganizationSizeBand.MEDIUM)
    }

    @Test
    fun `a tenant without an organization has no description`() {
        assertThat(asTenant(TenantId(UUID.randomUUID())) { describer.describe() }).isNull()
    }
}
