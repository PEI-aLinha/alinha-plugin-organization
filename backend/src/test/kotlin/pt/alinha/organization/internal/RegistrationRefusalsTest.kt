package pt.alinha.organization.internal

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertDoesNotThrow
import org.junit.jupiter.api.assertThrows
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.web.context.request.RequestContextHolder
import org.springframework.web.context.request.ServletRequestAttributes
import pt.alinha.core.tenant.internal.LimitedAction
import pt.alinha.core.tenant.internal.ProvisioningProperties
import pt.alinha.core.tenant.internal.RegistrationRateLimiter
import pt.alinha.organization.internal.domain.FieldError

/** Refusing what the person sent costs no registration attempt (alinha#220): correcting a form never locks anyone out. */
class RegistrationRefusalsTest {
    private val limiter = RegistrationRateLimiter(ProvisioningProperties(maxPerClientPerHour = 1))

    @BeforeEach
    fun request() = RequestContextHolder.setRequestAttributes(
        ServletRequestAttributes(MockHttpServletRequest().apply { remoteAddr = "10.0.0.1" }),
    )

    @AfterEach
    fun clear() = RequestContextHolder.resetRequestAttributes()

    private fun attempt(refusal: () -> Nothing): Unit = limiter.limit(LimitedAction.REGISTRATION, "u1") { refusal() }

    @Test
    fun `a NIF already registered and invalid data do not use up the attempts`() {
        repeat(3) { assertThrows<NifAlreadyRegisteredException> { attempt { throw NifAlreadyRegisteredException() } } }
        repeat(3) {
            assertThrows<InvalidOrganizationException> {
                attempt { throw InvalidOrganizationException(listOf(FieldError("nif", "O NIF tem 9 dígitos."))) }
            }
        }

        assertDoesNotThrow { limiter.limit(LimitedAction.REGISTRATION, "u1") { } }
    }
}
