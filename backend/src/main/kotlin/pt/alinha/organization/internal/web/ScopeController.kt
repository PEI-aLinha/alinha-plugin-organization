package pt.alinha.organization.internal.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.organization.internal.ScopeService
import pt.alinha.organization.internal.ScopeView
import pt.alinha.organization.internal.domain.AiActAnswersInput
import pt.alinha.organization.internal.domain.ApplicabilityAnswersInput
import pt.alinha.organization.internal.domain.CncsQualificationInput
import pt.alinha.organization.internal.domain.GdprAnswersInput
import pt.alinha.organization.internal.domain.Nis2AnswersInput
import java.time.LocalDate

/** Body of `PUT /scope/answers`: the answers plus the version they were loaded with (null on the first save). */
data class ApplicabilityAnswersUpdate(
    val version: Long? = null,
    val publicBody: Boolean? = null,
    val annualBalanceSheetEur: Long? = null,
    val nis2: Nis2AnswersInput? = null,
    val gdpr: GdprAnswersInput? = null,
    val aiAct: AiActAnswersInput? = null,
) {
    fun toInput() = ApplicabilityAnswersInput(publicBody, annualBalanceSheetEur, nis2, gdpr, aiAct)
}

/** Body of `PATCH /scope/answers`: one yes-or-no question by its flat name (`publicBody`, ...) and `yes` or `no`. */
data class ScopeAnswerPatch(val question: String? = null, val answer: String? = null)

/** Body of `PUT /scope/qualification`: the Qualification Act plus the version it was loaded with (null the first time). */
data class CncsQualificationUpdate(
    val version: Long? = null,
    val classification: String? = null,
    val actDate: LocalDate? = null,
    val actReference: String? = null,
) {
    fun toInput() = CncsQualificationInput(classification, actDate, actReference)
}

/** Regulatory scope and NIS2 classification (organization#4). Errors: OrganizationProblems. */
@RestController
@RequestMapping("/api/organization/scope")
class ScopeController(private val scopes: ScopeService) {

    @RequiresPermission("organization", "read")
    @GetMapping
    fun scope(): ScopeView = scopes.scope()

    @RequiresPermission("organization", "edit")
    @PutMapping("/answers")
    fun saveAnswers(@RequestBody body: ApplicabilityAnswersUpdate): ScopeView =
        scopes.saveAnswers(body.toInput(), body.version)

    /** One question at a time, no version needed: for the assistant's card. The page keeps using the `PUT`. */
    @RequiresPermission("organization", "edit")
    @PatchMapping("/answers")
    fun answerQuestion(@RequestBody body: ScopeAnswerPatch): ScopeView = scopes.answerQuestion(body.question, body.answer)

    @RequiresPermission("organization", "edit")
    @PutMapping("/qualification")
    fun registerQualification(@RequestBody body: CncsQualificationUpdate): ScopeView =
        scopes.registerQualification(body.toInput(), body.version)
}
