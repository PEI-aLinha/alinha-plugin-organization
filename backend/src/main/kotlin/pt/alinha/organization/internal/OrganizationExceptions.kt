package pt.alinha.organization.internal

import pt.alinha.core.tenant.RejectedInput
import pt.alinha.organization.internal.domain.FieldError

/** Refuses the data sent: [RejectedInput], so it costs no registration attempt (alinha#220). */
class InvalidOrganizationException(val errors: List<FieldError>) : RuntimeException("Invalid organization data"), RejectedInput

/**
 * Not a [RejectedInput], so it costs a registration attempt: the 409 tells whether a NIF is registered, and the
 * allowance is what throttles probing NIFs one by one.
 */
class NifAlreadyRegisteredException : RuntimeException("NIF already registered")
class OrganizationNotRegisteredException : RuntimeException("Organization not registered")
class StaleVersionException : RuntimeException("Stale organization version")
