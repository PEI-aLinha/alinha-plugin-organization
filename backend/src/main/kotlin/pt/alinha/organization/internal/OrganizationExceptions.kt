package pt.alinha.organization.internal

import pt.alinha.core.tenant.RejectedInput
import pt.alinha.organization.internal.domain.FieldError

/** Refuses the data sent: [RejectedInput], so it costs no registration attempt (alinha#220). */
class InvalidOrganizationException(val errors: List<FieldError>) : RuntimeException("Invalid organization data"), RejectedInput

/** Refuses the data sent: [RejectedInput], so it costs no registration attempt (alinha#220). */
class NifAlreadyRegisteredException : RuntimeException("NIF already registered"), RejectedInput
class OrganizationNotRegisteredException : RuntimeException("Organization not registered")
class StaleVersionException : RuntimeException("Stale organization version")
