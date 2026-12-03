package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import pt.alinha.core.tenant.RejectedInput
import pt.alinha.organization.internal.domain.FieldError

/**
 * Refusing what the person sent costs no registration attempt (alinha#220): correcting a form never locks anyone out.
 * The core gives the attempt back for any [RejectedInput] (its own tests); these are the plugin's refusals.
 */
class RegistrationRefusalsTest {

    @Test
    fun `a NIF already registered and invalid data are refusals of the input`() {
        val refusals = listOf(
            NifAlreadyRegisteredException(),
            InvalidOrganizationException(listOf(FieldError("nif", "O NIF tem 9 dígitos."))),
        )

        assertThat(refusals).allSatisfy { assertThat(it).isInstanceOf(RejectedInput::class.java) }
    }
}
