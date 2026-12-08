package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import pt.alinha.core.tenant.RejectedInput
import pt.alinha.organization.internal.domain.FieldError

/**
 * Which of the plugin's refusals the core gives back to the allowance (alinha#220). The behaviour end to end, through
 * the core's limiter, is in [RegistrationAttemptsIntegrationTest].
 */
class RegistrationRefusalsTest {

    @Test
    fun `invalid data reveals nothing, so it is a refusal of the input`() {
        val invalid = InvalidOrganizationException(listOf(FieldError("nif", "O NIF tem 9 dígitos.")))

        assertThat(invalid).isInstanceOf(RejectedInput::class.java)
    }

    @Test
    fun `a NIF already registered is not, so probing NIFs costs attempts`() {
        assertThat(NifAlreadyRegisteredException()).isNotInstanceOf(RejectedInput::class.java)
    }
}
