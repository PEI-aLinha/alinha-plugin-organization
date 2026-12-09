package pt.alinha.organization.internal

import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.post
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

/** The core's default limits (ADR 0004): five attempts per account and address, ten per account refused data included. */
private const val ALLOWANCE = 5
private const val ACCOUNT_CEILING = 10
private const val TAKEN_NIF = "501442600"
/** Valid NIFs that no other test registers. */
private const val FREE_NIF = "509000045"
private const val OTHER_FREE_NIF = "509000053"
/** Fails the NIF check: the organization's own validation refuses it with 422. */
private const val INVALID_NIF = "123"
private val CLIENTS = AtomicInteger()

/**
 * Which refused registrations cost an attempt (alinha#220): invalid data costs none, but a NIF already registered does,
 * so the 409 cannot be used to find out, unthrottled, which NIFs are registered.
 */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class RegistrationAttemptsIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = OrganizationDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc

    /** One address per test (JUnit makes an instance per test), so the tests never share the per-IP ceiling (20). */
    private val clientAddress = "10.0.0.${CLIENTS.incrementAndGet()}"

    @Test
    fun `a NIF already registered uses up an attempt of the allowance`() {
        register(UUID.randomUUID().toString()).andExpect { status { isCreated() } }
        val other = UUID.randomUUID().toString()

        // Each 409 costs an attempt, so the allowance runs out long before the account's ceiling.
        repeat(ALLOWANCE) {
            register(other).andExpect {
                status { isConflict() }
                jsonPath("$.code") { value("NIF_ALREADY_REGISTERED") }
            }
        }

        register(other).andExpect {
            status { isTooManyRequests() }
            jsonPath("$.code") { value("TOO_MANY_REGISTRATIONS") }
            header { exists("Retry-After") }
        }
    }

    @Test
    fun `invalid data is refused before the limits, so it neither uses the allowance nor reaches the ceiling`() {
        val subject = UUID.randomUUID().toString()

        // More than the account's ceiling: the form is validated before the core takes an attempt (TenantProvisioning).
        repeat(ACCOUNT_CEILING + 1) {
            register(subject, INVALID_NIF).andExpect {
                status { isUnprocessableEntity() }
                jsonPath("$.code") { value("VALIDATION_FAILED") }
            }
        }

        register(subject, FREE_NIF).andExpect { status { isCreated() } }
    }

    @Test
    fun `a successful registration uses up an attempt`() {
        val subject = UUID.randomUUID().toString()
        register(subject, OTHER_FREE_NIF).andExpect { status { isCreated() } }

        // The core refuses the account's later registrations (409): given back to the allowance, but counted toward
        // the ceiling, of which the success already took one. Had it not, one more 409 would come before the 429.
        repeat(ACCOUNT_CEILING - 1) {
            register(subject, OTHER_FREE_NIF).andExpect {
                status { isConflict() }
                jsonPath("$.code") { value("ORGANIZATION_ALREADY_EXISTS") }
            }
        }

        register(subject, OTHER_FREE_NIF).andExpect {
            status { isTooManyRequests() }
            jsonPath("$.code") { value("TOO_MANY_REGISTRATIONS") }
        }
    }

    private fun register(subject: String, nif: String = TAKEN_NIF): ResultActionsDsl = mvc.post("/api/organization/registration") {
        header("Authorization", "Bearer registrant.$subject")
        with { it.apply { remoteAddr = clientAddress } }
        contentType = MediaType.APPLICATION_JSON
        content = """
            {"name": "Componentes Águeda, Lda.", "nif": "$nif", "cae": "29320", "sector": "industria",
             "subsector": "automoveis", "services": "Fabrico de componentes.", "employees": 120, "turnover": 18500000,
             "address": {"street": "Rua da Zona Industrial, 45", "postalCode": "3750-750", "city": "Águeda"},
             "contacts": {"phone": "234600120", "email": "geral@compagueda.pt"},
             "permanentContact": {"name": "Rui Santos", "phone": "912345678"}}
        """.trimIndent()
    }
}
