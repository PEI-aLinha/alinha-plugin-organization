package pt.alinha.organization.internal

import org.springframework.stereotype.Component
import pt.alinha.organization.api.OrganizationApi
import pt.alinha.pluginapi.OrganizationProfileDescriber
import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.pluginapi.OrganizationSizeBand

/**
 * The minimal profile other plugins may read through plugin-api (sector and size band only): never the name, NIF,
 * contacts or the free-text services. Reads the current tenant's organization through [OrganizationApi].
 */
@Component
class OrganizationProfileDescriberImpl(private val organizations: OrganizationApi) : OrganizationProfileDescriber {
    override fun describe(): OrganizationProfileDescription? =
        organizations.currentProfile()?.let {
            OrganizationProfileDescription(it.sector, it.subsector, OrganizationSizeBand.of(it.employees, it.turnover))
        }
}
