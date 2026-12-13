package pt.alinha.organization.internal.domain

/**
 * The yes-or-no scope questions as one flat name each (the assistant's card sends `question` and `answer`), mapped to
 * the nested answers of `PUT /scope/answers`. [label] is the question as the page asks it, in plain Portuguese.
 */
enum class ScopeQuestion(val label: String) {
    publicBody("A organização é um organismo público?"),
    criticalEntity("É uma entidade crítica?"),
    significantImpact("Uma falha teria impacto significativo na sociedade?"),
    higherEducation("É uma instituição de ensino superior?"),
    processesPersonalData("Trata dados pessoais?"),
    regularOrRiskyProcessing("Trata dados pessoais de forma regular ou arriscada?"),
    specialOrCriminalData("Trata dados sensíveis ou criminais?"),
    largeScaleMonitoring("Faz monitorização de pessoas em grande escala?"),
    largeScaleSpecialData("Trata dados sensíveis em grande escala?"),
    usesAiSystems("Usa sistemas de inteligência artificial?"),
    providesAiSystems("Desenvolve ou fornece sistemas de inteligência artificial?"),
    highRiskArea("Usa IA numa área de risco elevado?"),
    interactsOrGeneratesContent("A IA interage com pessoas ou gera conteúdo?");

    /**
     * [input] with this question answered [value]. An answer that makes the follow-up questions meaningless (no personal
     * data, no AI) also clears them, as the page does, so the answers stay consistent.
     */
    fun applyTo(input: ApplicabilityAnswersInput, value: Boolean): ApplicabilityAnswersInput {
        val nis2 = input.nis2 ?: Nis2AnswersInput()
        val gdpr = input.gdpr ?: GdprAnswersInput()
        val ai = input.aiAct ?: AiActAnswersInput()
        val clearGdpr = this == processesPersonalData && !value
        val clearAi = (this == usesAiSystems && !value && ai.providesAiSystems != true) ||
            (this == providesAiSystems && !value && ai.usesAiSystems != true)
        return input.copy(
            publicBody = if (this == publicBody) value else input.publicBody,
            nis2 = nis2.copy(
                criticalEntity = if (this == criticalEntity) value else nis2.criticalEntity,
                significantImpact = if (this == significantImpact) value else nis2.significantImpact,
                higherEducation = if (this == higherEducation) value else nis2.higherEducation,
            ),
            gdpr = gdpr.copy(
                processesPersonalData = if (this == processesPersonalData) value else gdpr.processesPersonalData,
                regularOrRiskyProcessing = if (clearGdpr) false else if (this == regularOrRiskyProcessing) value else gdpr.regularOrRiskyProcessing,
                specialOrCriminalData = if (clearGdpr) false else if (this == specialOrCriminalData) value else gdpr.specialOrCriminalData,
                largeScaleMonitoring = if (clearGdpr) false else if (this == largeScaleMonitoring) value else gdpr.largeScaleMonitoring,
                largeScaleSpecialData = if (clearGdpr) false else if (this == largeScaleSpecialData) value else gdpr.largeScaleSpecialData,
            ),
            aiAct = ai.copy(
                usesAiSystems = if (this == usesAiSystems) value else ai.usesAiSystems,
                providesAiSystems = if (this == providesAiSystems) value else ai.providesAiSystems,
                highRiskArea = if (clearAi) false else if (this == highRiskArea) value else ai.highRiskArea,
                interactsOrGeneratesContent = if (clearAi) false else if (this == interactsOrGeneratesContent) value else ai.interactsOrGeneratesContent,
            ),
        )
    }

    companion object {
        fun of(name: String?): ScopeQuestion? = entries.firstOrNull { it.name == name }

        /** `yes` or `no`, nothing else. */
        fun answer(value: String?): Boolean? = when (value) {
            "yes" -> true
            "no" -> false
            else -> null
        }
    }
}

/** What the stored answers say, as the input `PUT /scope/answers` takes. */
fun ApplicabilityAnswers.toAnswersInput() = ApplicabilityAnswersInput(
    publicBody = publicBody,
    annualBalanceSheetEur = annualBalanceSheetEur,
    nis2 = Nis2AnswersInput(nis2.entityTypes.map { it.name }, nis2.criticalEntity, nis2.significantImpact, nis2.higherEducation),
    gdpr = GdprAnswersInput(
        gdpr.processesPersonalData, gdpr.regularOrRiskyProcessing, gdpr.specialOrCriminalData,
        gdpr.largeScaleMonitoring, gdpr.largeScaleSpecialData,
    ),
    aiAct = AiActAnswersInput(aiAct.usesAiSystems, aiAct.providesAiSystems, aiAct.highRiskArea, aiAct.interactsOrGeneratesContent),
)
