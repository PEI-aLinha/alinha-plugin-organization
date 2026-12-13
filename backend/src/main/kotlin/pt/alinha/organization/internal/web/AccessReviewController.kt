package pt.alinha.organization.internal.web

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.organization.internal.AccessReviewService
import pt.alinha.organization.internal.AccessReviewView
import java.security.Principal

/**
 * The periodic review of who has access (`getAccessReview`, `confirmAccessReview`). The team page's owner, the
 * Designated Officer, reads it and confirms it (`member:read`, `member:manage`); the tenant comes from the token (RNF03).
 */
@RestController
@RequestMapping("/api/organization/access-review")
class AccessReviewController(private val reviews: AccessReviewService) {

    @RequiresPermission("member", "read")
    @GetMapping
    fun latest(): AccessReviewView = reviews.latest()

    @RequiresPermission("member", "manage")
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun confirm(principal: Principal): AccessReviewView = reviews.confirm(principal.name)
}
