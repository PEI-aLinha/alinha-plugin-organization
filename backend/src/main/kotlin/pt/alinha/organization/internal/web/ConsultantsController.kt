package pt.alinha.organization.internal.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.organization.internal.ConsultantView
import pt.alinha.organization.internal.ConsultantsService

/**
 * Who the organization's consultant is, with the emergency contact (organization#36, FR34). Every member may read it,
 * analysts included: in an incident anyone in the company may need to call. `organization-summary:read`, the same
 * permission as the organization's name.
 */
@RestController
@RequestMapping("/api/organization")
class ConsultantsController(private val consultants: ConsultantsService) {

    @RequiresPermission("organization-summary", "read")
    @GetMapping("/consultants")
    fun consultants(): List<ConsultantView> = consultants.consultants()
}
