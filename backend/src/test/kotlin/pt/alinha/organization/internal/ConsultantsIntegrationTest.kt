package pt.alinha.organization.internal

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.HttpStatus
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.web.ErrorResponseException
import pt.alinha.core.tenant.ConsultantContact
import pt.alinha.pluginapi.TenantId
import java.util.UUID

private const val CONSULTANTS = "/api/organization/consultants"

/** organization#36: every member sees who their consultant is and the emergency phone (FR34). */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class ConsultantsIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = OrganizationDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var contacts: FakeConsultantContacts
    @Autowired private lateinit var users: FakeUserDirectory

    private val tenant = UUID.randomUUID()
    private fun bearer(role: String) = "Bearer $role.${UUID.randomUUID()}.$tenant"

    @AfterEach
    fun reset() {
        contacts.listed.clear()
        contacts.fail = false
        users.reset()
    }

    @Test
    fun `the Designated Officer and an analyst see the consultant with the emergency phone`() {
        contacts.listed[TenantId(tenant)] = listOf(ConsultantContact("marta", "marta@consultora.pt", "912345678"))
        users.names["marta"] = "Marta Costa"

        for (role in listOf("responsible", "analyst")) {
            mvc.get(CONSULTANTS) { header("Authorization", bearer(role)) }.andExpect {
                status { isOk() }
                jsonPath("$.length()") { value(1) }
                jsonPath("$[0].name") { value("Marta Costa") }
                jsonPath("$[0].email") { value("marta@consultora.pt") }
                jsonPath("$[0].emergencyPhone") { value("912345678") }
                jsonPath("$[0].subject") { doesNotExist() }
            }
        }
    }

    @Test
    fun `an organization never sees another organization's consultants`() {
        val other = UUID.randomUUID()
        contacts.listed[TenantId(other)] = listOf(ConsultantContact("joao", "joao@consultora.pt", "934567890"))
        users.names["joao"] = "João Lopes"

        mvc.get(CONSULTANTS) { header("Authorization", bearer("responsible")) }.andExpect {
            status { isOk() }
            jsonPath("$.length()") { value(0) }
        }
        mvc.get(CONSULTANTS) { header("Authorization", "Bearer responsible.${UUID.randomUUID()}.$other") }.andExpect {
            jsonPath("$[0].name") { value("João Lopes") }
        }
    }

    @Test
    fun `no consultant yet is an empty list`() {
        mvc.get(CONSULTANTS) { header("Authorization", bearer("responsible")) }.andExpect {
            status { isOk() }
            jsonPath("$.length()") { value(0) }
        }
    }

    @Test
    fun `the phone still shows when only the names fail`() {
        contacts.listed[TenantId(tenant)] = listOf(ConsultantContact("marta", "marta@consultora.pt", "912345678"))
        users.failWith = ErrorResponseException(HttpStatus.SERVICE_UNAVAILABLE)

        mvc.get(CONSULTANTS) { header("Authorization", bearer("responsible")) }.andExpect {
            status { isOk() }
            jsonPath("$[0].name") { doesNotExist() }
            jsonPath("$[0].emergencyPhone") { value("912345678") }
        }
    }

    @Test
    fun `the phone still shows when the names fail in any other way`() {
        contacts.listed[TenantId(tenant)] = listOf(ConsultantContact("marta", "marta@consultora.pt", "912345678"))
        users.names["marta"] = "Marta Costa"
        users.failWith = IllegalStateException("connection reset")

        mvc.get(CONSULTANTS) { header("Authorization", bearer("responsible")) }.andExpect {
            status { isOk() }
            jsonPath("$[0].name") { doesNotExist() }
            jsonPath("$[0].emergencyPhone") { value("912345678") }
        }
    }

    @Test
    fun `a consultant the directory answers as removed is listed without a name, after the named ones`() {
        contacts.listed[TenantId(tenant)] = listOf(
            ConsultantContact("sem-nome", "apoio@consultora.pt", "934567890"),
            ConsultantContact("marta", "marta@consultora.pt", "912345678"),
        )
        users.names["marta"] = "Marta Costa"

        mvc.get(CONSULTANTS) { header("Authorization", bearer("responsible")) }.andExpect {
            status { isOk() }
            jsonPath("$.length()") { value(2) }
            jsonPath("$[0].name") { value("Marta Costa") }
            jsonPath("$[1].name") { doesNotExist() }
            jsonPath("$[1].email") { value("apoio@consultora.pt") }
            jsonPath("$[1].emergencyPhone") { value("934567890") }
        }
    }

    @Test
    fun `the identity provider failing on the consultants is a 503`() {
        contacts.fail = true

        mvc.get(CONSULTANTS) { header("Authorization", bearer("responsible")) }.andExpect { status { isServiceUnavailable() } }
    }

    @Test
    fun `a new account with no organization cannot ask`() {
        mvc.get(CONSULTANTS) { header("Authorization", "Bearer registrant.${UUID.randomUUID()}") }.andExpect { status { isForbidden() } }
    }
}
