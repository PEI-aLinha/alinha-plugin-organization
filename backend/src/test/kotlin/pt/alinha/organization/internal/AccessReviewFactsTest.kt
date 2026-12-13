package pt.alinha.organization.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.time.Instant
import java.time.LocalDate

class AccessReviewFactsTest {
    private fun facts(view: AccessReviewView) = accessReviewFacts(view).associate { it.label to it.value }

    @Test
    fun `no review yet says so and that one is due`() {
        val facts = facts(AccessReviewView(null, null, due = true, members = null))

        assertThat(facts["Última revisão de acessos"]).isEqualTo("nunca")
        assertThat(facts["Revisão de acessos"]).isEqualTo("por fazer")
    }

    @Test
    fun `a recent review gives its date, how many people it covered and the next date`() {
        val facts = facts(AccessReviewView(Instant.parse("2026-12-01T10:00:00Z"), LocalDate.parse("2027-03-01"), due = false, members = 3))

        assertThat(facts["Última revisão de acessos"]).isEqualTo("2026-12-01, com 3 pessoas")
        assertThat(facts["Próxima revisão de acessos"]).isEqualTo("2027-03-01")
        assertThat(facts["Revisão de acessos"]).isEqualTo("em dia")
    }

    @Test
    fun `a review past its date is late and gives no future date`() {
        val facts = facts(AccessReviewView(Instant.parse("2026-08-01T10:00:00Z"), LocalDate.parse("2026-11-01"), due = true, members = 1))

        assertThat(facts["Última revisão de acessos"]).isEqualTo("2026-08-01, com 1 pessoa")
        assertThat(facts["Revisão de acessos"]).isEqualTo("em atraso, devia ter sido feita até 2026-11-01")
        assertThat(facts).doesNotContainKey("Próxima revisão de acessos")
    }

    @Test
    fun `names no one`() {
        assertThat(accessReviewFacts(AccessReviewView(Instant.parse("2026-12-01T10:00:00Z"), LocalDate.parse("2027-03-01"), false, 3)).toString())
            .doesNotContain("@")
    }
}
