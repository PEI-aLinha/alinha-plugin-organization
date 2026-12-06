package pt.alinha.organization.internal.web

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.http.HttpStatus
import org.springframework.web.ErrorResponseException

/** The core's refusals keep their status and `code`, with the message in Portuguese (ADR 0003). */
class OrganizationProblemsTest {

    private fun coreRefusal(status: HttpStatus, code: String) =
        ErrorResponseException(status).apply { body.setProperty("code", code) }

    @Test
    fun `too many attempts are not called registrations, since accepting an invitation gets the same code`() {
        val response = OrganizationProblems().core(coreRefusal(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_REGISTRATIONS"))

        assertThat(response.body?.detail).isEqualTo("Foram feitas demasiadas tentativas. Tente novamente mais tarde.")
    }

    @Test
    fun `an invitee who already has an organization is told in Portuguese, as a conflict`() {
        val response = OrganizationProblems().core(coreRefusal(HttpStatus.CONFLICT, "INVITEE_HAS_ORGANIZATION"))

        assertThat(response.statusCode).isEqualTo(HttpStatus.CONFLICT)
        assertThat(response.body?.properties?.get("code")).isEqualTo("INVITEE_HAS_ORGANIZATION")
        assertThat(response.body?.detail).isEqualTo(
            "Este email já tem uma conta no aLinha ligada a outra organização, por isso não pode aceitar convites. " +
                "Use outro email.",
        )
    }
}
