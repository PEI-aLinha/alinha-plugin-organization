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

/** The core's default limits (ADR 0004): five attempts per account and address, ten per account refused data included. */
private const val ALLOWANCE = 5
private const val ACCOUNT_CEILING = 10
private const val TAKEN_NIF = "501442600"

/** A refused registration costs no attempt of the allowance, but is not unlimited (alinha#220). */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
class RegistrationAttemptsIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = OrganizationDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc

    @Test
    fun `a NIF already registered leaves the allowance and still runs into the account's ceiling`() {
        register(UUID.randomUUID().toString()).andExpect { status { isCreated() } }
        val other = UUID.randomUUID().toString()

        // More refusals than the allowance, so each was given back to it; up to the ceiling, which they count toward.
        repeat(ACCOUNT_CEILING) {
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

    private fun register(subject: String): ResultActionsDsl = mvc.post("/api/organization/registration") {
        header("Authorization", "Bearer registrant.$subject")
        contentType = MediaType.APPLICATION_JSON
        content = """
            {"name": "Componentes Águeda, Lda.", "nif": "$TAKEN_NIF", "cae": "29320", "sector": "industria",
             "subsector": "automoveis", "services": "Fabrico de componentes.", "employees": 120, "turnover": 18500000,
             "address": {"street": "Rua da Zona Industrial, 45", "postalCode": "3750-750", "city": "Águeda"},
             "contacts": {"phone": "234600120", "email": "geral@compagueda.pt"},
             "permanentContact": {"name": "Rui Santos", "phone": "912345678"}}
        """.trimIndent()
    }
}
