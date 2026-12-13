package pt.alinha.organization.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.web.ErrorResponseException
import pt.alinha.pluginapi.TenantId
import java.util.UUID

private const val MEMBERS = "/api/organization/members"
private const val INVITATIONS = "/api/organization/invitations"
private const val ACCEPT = "/api/organization/invitations/accept"
private const val PREVIEW = "/api/organization/invitations/preview"

/** The team endpoints on the core's real TenantMembership, RBAC and tenant resolution; only Keycloak is a fake. */
@SpringBootTest(classes = [OrganizationTestApplication::class])
@AutoConfigureMockMvc
@ExtendWith(OutputCaptureExtension::class)
class MembersIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) {
            OrganizationDatabase.register(registry)
            registry.add("alinha.provisioning.max-per-client-per-hour") { 1_000 }
        }
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var directory: FakeIdentityMembership
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var users: FakeUserDirectory
    @Autowired private lateinit var identity: FakeIdentityDirectory
    @Autowired private lateinit var mailer: FakeInvitationMailer

    private var tenant = UUID.randomUUID()
    private lateinit var officer: String

    @BeforeEach
    fun organization() {
        tenant = UUID.randomUUID()
        officer = UUID.randomUUID().toString()
        directory.add(officer, TenantId(tenant), "responsible")
    }

    @AfterEach
    fun resetNames() {
        users.reset()
        mailer.failWith = null
    }

    private fun bearer(role: String, sub: String = UUID.randomUUID().toString()) =
        if (role == "registrant") "Bearer registrant.$sub" else "Bearer $role.$sub.$tenant"

    private fun invite(email: String, role: String = "responsible"): ResultActionsDsl = mvc.post(INVITATIONS) {
        header("Authorization", bearer(role, officer))
        if (role == "consultant") header("X-Alinha-Tenant", tenant)
        contentType = MediaType.APPLICATION_JSON
        content = """{"email": "$email"}"""
    }

    private fun accept(token: String, sub: String): ResultActionsDsl = mvc.post(ACCEPT) {
        header("Authorization", bearer("registrant", sub))
        contentType = MediaType.APPLICATION_JSON
        content = """{"token": "$token"}"""
    }

    private fun freshNif(): String {
        val base = (10_000_000 + (Math.random() * 89_999_999).toInt()).toString()
        val sum = base.mapIndexed { i, c -> c.digitToInt() * (9 - i) }.sum()
        val rest = sum % 11
        return base + (if (rest < 2) 0 else 11 - rest)
    }

    /** Registers an organization called [name] through the API and returns its tenant, where its profile lives. */
    private fun registered(name: String): UUID {
        val founder = UUID.randomUUID().toString()
        mvc.post("/api/organization/registration") {
            header("Authorization", "Bearer registrant.$founder")
            contentType = MediaType.APPLICATION_JSON
            content = """
                {"name": "$name", "nif": "${freshNif()}", "cae": "29320", "sector": "industria",
                 "subsector": "automoveis", "services": "Fabrico de componentes para a indústria automóvel.",
                 "employees": 120, "turnover": 18500000,
                 "address": {"street": "Rua da Zona Industrial, 45", "postalCode": "3750-750", "city": "Águeda"},
                 "contacts": {"phone": "234600120", "email": "geral@compagueda.pt"},
                 "permanentContact": {"name": "Rui Santos", "phone": "912345678"}}
            """.trimIndent()
        }.andExpect { status { isCreated() } }
        return identity.assigned.last { it.first == founder }.second.value
    }

    private fun issued(email: String): Pair<String, String> {
        val body = invite(email).andExpect { status { isCreated() } }.andReturn().response.contentAsString
        return JsonPath.read<String>(body, "$.id") to JsonPath.read(body, "$.token")
    }

    @Test
    fun `inviting an analyst sends the invitation e-mail with its secret`() {
        val (id, token) = issued("convidado-${UUID.randomUUID()}@empresa.pt")
        val sent = mailer.sent.single { it.id.toString() == id }
        assertThat(sent.token).isEqualTo(token)
        assertThat(sent.email).startsWith("convidado-")
        assertThat(sent.toString()).doesNotContain(token).doesNotContain("@")
    }

    @Test
    fun `an invitation whose e-mail cannot be queued still stands, and the secret is not logged`(output: CapturedOutput) {
        mailer.failWith = IllegalStateException("smtp said no to secret-in-message")
        val email = "falha-${UUID.randomUUID()}@empresa.pt"
        val body = invite(email).andExpect { status { isCreated() } }.andReturn().response.contentAsString
        val token = JsonPath.read<String>(body, "$.token")
        mvc.get(INVITATIONS) { header("Authorization", bearer("responsible", officer)) }
            .andExpect { jsonPath("$[?(@.email == '$email')]") { exists() } }
        assertThat(output.all).doesNotContain(token).doesNotContain(email).doesNotContain("secret-in-message")
    }

    @Test
    fun `the invitation secret is not in the audit trail`() {
        val (_, token) = issued("auditoria-${UUID.randomUUID()}@empresa.pt")
        val audit = jdbc.queryForList("select cast(details as text) from audit.audit_event", String::class.java)
        assertThat(audit.joinToString()).doesNotContain(token)
    }

    @Test
    fun `the Designated Officer invites an analyst, who accepts and appears in the team`() {
        val sub = UUID.randomUUID().toString()
        val (id, token) = issued("$sub@empresa.pt")

        mvc.get(INVITATIONS) { header("Authorization", bearer("responsible", officer)) }.andExpect {
            status { isOk() }
            jsonPath("$[0].id") { value(id) }
            jsonPath("$[0].expired") { value(false) }
            jsonPath("$[0].token") { doesNotExist() }
            jsonPath("$[0].createdAt") { exists() }
        }
        accept(token, sub).andExpect { status { isNoContent() } }

        mvc.get(MEMBERS) { header("Authorization", bearer("responsible", officer)) }.andExpect {
            status { isOk() }
            jsonPath("$.length()") { value(2) }
            jsonPath("$[1].id") { value(sub) }
            jsonPath("$[1].role") { value("analyst") }
        }
        mvc.get(INVITATIONS) { header("Authorization", bearer("responsible", officer)) }.andExpect { jsonPath("$.length()") { value(0) } }
    }

    private fun preview(token: String, sub: String): ResultActionsDsl = mvc.post(PREVIEW) {
        header("Authorization", bearer("registrant", sub))
        contentType = MediaType.APPLICATION_JSON
        content = """{"token": "$token"}"""
    }

    @Test
    fun `the invitee sees who invited them before accepting, and nothing changes (organization#38)`() {
        val sub = UUID.randomUUID().toString()
        val (_, token) = issued("$sub@empresa.pt")
        users.names[officer] = "Rui Santos"

        preview(token, sub).andExpect {
            status { isOk() }
            jsonPath("$.invitedByName") { value("Rui Santos") }
            jsonPath("$.expiresAt") { exists() }
            jsonPath("$.organizationName") { isEmpty() }
        }
        mvc.get(INVITATIONS) { header("Authorization", bearer("responsible", officer)) }.andExpect { jsonPath("$.length()") { value(1) } }
        accept(token, sub).andExpect { status { isNoContent() } }
    }

    @Test
    fun `the preview names the inviting organization, read as that organization`() {
        registered("Outra Empresa, S.A.")
        tenant = registered("Componentes Águeda, Lda.")
        directory.add(officer, TenantId(tenant), "responsible")
        val sub = UUID.randomUUID().toString()
        val (_, token) = issued("$sub@empresa.pt")

        preview(token, sub).andExpect {
            status { isOk() }
            jsonPath("$.organizationName") { value("Componentes Águeda, Lda.") }
        }
    }

    @Test
    fun `another organization's profile never shows in the preview`() {
        registered("Outra Empresa, S.A.")
        val sub = UUID.randomUUID().toString()
        val (_, token) = issued("$sub@empresa.pt")

        preview(token, sub).andExpect {
            status { isOk() }
            jsonPath("$.organizationName") { isEmpty() }
        }
    }

    @Test
    fun `the preview still answers without the inviter's name when the identity provider is down`() {
        val sub = UUID.randomUUID().toString()
        val (_, token) = issued("$sub@empresa.pt")
        users.names[officer] = "Rui Santos"
        users.failWith = ErrorResponseException(HttpStatus.SERVICE_UNAVAILABLE)

        preview(token, sub).andExpect {
            status { isOk() }
            jsonPath("$.invitedByName") { isEmpty() }
            jsonPath("$.expiresAt") { exists() }
        }
    }

    @Test
    fun `the preview still answers without the inviter's name when the directory fails in any other way`() {
        val sub = UUID.randomUUID().toString()
        val (_, token) = issued("$sub@empresa.pt")
        users.names[officer] = "Rui Santos"
        users.failWith = IllegalStateException("connection reset")

        preview(token, sub).andExpect {
            status { isOk() }
            jsonPath("$.invitedByName") { isEmpty() }
            jsonPath("$.expiresAt") { exists() }
        }
    }

    @Test
    fun `an inviter whose account is gone is not named`() {
        val sub = UUID.randomUUID().toString()
        val (_, token) = issued("$sub@empresa.pt")

        preview(token, sub).andExpect {
            status { isOk() }
            jsonPath("$.invitedByName") { isEmpty() }
        }
    }

    @Test
    fun `a preview for another email or an unknown token gives nothing away`() {
        val (_, token) = issued("ana@empresa.pt")

        preview(token, UUID.randomUUID().toString()).andExpect {
            status { isForbidden() }
            jsonPath("$.code") { value("INVITATION_FOR_ANOTHER_EMAIL") }
            jsonPath("$.invitedByName") { doesNotExist() }
        }
        preview("nao-existe", UUID.randomUUID().toString()).andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("INVITATION_NOT_FOUND") }
        }
        mvc.post(PREVIEW) {
            header("Authorization", bearer("analyst"))
            contentType = MediaType.APPLICATION_JSON
            content = """{"token": "$token"}"""
        }.andExpect { status { isForbidden() } }
    }

    @Test
    fun `analysts and consultants cannot see or manage the team`() {
        mvc.get(MEMBERS) { header("Authorization", bearer("analyst")) }.andExpect { status { isForbidden() } }
        invite("ana@empresa.pt", role = "analyst").andExpect { status { isForbidden() } }
        invite("ana@empresa.pt", role = "consultant").andExpect { status { isForbidden() } }
        assertThat(jdbc.queryForObject("select count(*) from core.invitation where tenant_id = ?", Long::class.java, tenant)).isZero()
    }

    @Test
    fun `only a new account can accept an invitation`() {
        val (_, token) = issued("ana@empresa.pt")

        mvc.post(ACCEPT) {
            header("Authorization", bearer("analyst"))
            contentType = MediaType.APPLICATION_JSON
            content = """{"token": "$token"}"""
        }.andExpect { status { isForbidden() } }
    }

    @Test
    fun `an invalid email is a field error in Portuguese`() {
        invite("nao-e-um-email").andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.code") { value("INVALID_EMAIL") }
            jsonPath("$.errors[0].field") { value("email") }
            jsonPath("$.errors[0].message") { value("Este email não parece válido. Exemplo: nome@empresa.pt") }
        }
    }

    @Test
    fun `inviting someone already in the team is refused`() {
        invite("$officer@empresa.pt").andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("ALREADY_MEMBER") }
        }
    }

    @Test
    fun `an invitation for another email says so in Portuguese`() {
        val (_, token) = issued("ana@empresa.pt")

        accept(token, UUID.randomUUID().toString()).andExpect {
            status { isForbidden() }
            jsonPath("$.code") { value("INVITATION_FOR_ANOTHER_EMAIL") }
            jsonPath("$.detail") { value("Este convite foi enviado para outro email. Entre com a conta desse email para o aceitar.") }
        }
    }

    @Test
    fun `an unknown invitation is not found`() {
        accept("nao-existe", UUID.randomUUID().toString()).andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("INVITATION_NOT_FOUND") }
        }
    }

    @Test
    fun `the Designated Officer revokes an invitation and removes an analyst`() {
        val (id, _) = issued("ana@empresa.pt")
        val analyst = UUID.randomUUID().toString()
        directory.add(analyst, TenantId(tenant), "analyst")

        mvc.delete("$INVITATIONS/$id") { header("Authorization", bearer("responsible", officer)) }
            .andExpect { status { isNoContent() } }
        mvc.delete("$MEMBERS/$analyst") { header("Authorization", bearer("responsible", officer)) }
            .andExpect { status { isNoContent() } }

        mvc.get(MEMBERS) { header("Authorization", bearer("responsible", officer)) }.andExpect { jsonPath("$.length()") { value(1) } }
        mvc.delete("$MEMBERS/$officer") { header("Authorization", bearer("responsible", officer)) }.andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("MEMBER_NOT_FOUND") }
        }
    }

    @Test
    fun `an analyst of another organization cannot be removed from here`() {
        val elsewhere = UUID.randomUUID().toString()
        directory.add(elsewhere, TenantId(UUID.randomUUID()), "analyst")

        mvc.delete("$MEMBERS/$elsewhere") { header("Authorization", bearer("responsible", officer)) }.andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("MEMBER_NOT_FOUND") }
        }
        assertThat(directory.accounts).containsKey(elsewhere)
    }

    @Test
    fun `a consultant or an analyst cannot remove anyone`() {
        val analyst = UUID.randomUUID().toString()
        directory.add(analyst, TenantId(tenant), "analyst")

        mvc.delete("$MEMBERS/$analyst") {
            header("Authorization", bearer("consultant"))
            header("X-Alinha-Tenant", tenant)
        }.andExpect { status { isForbidden() } }
        mvc.delete("$MEMBERS/$analyst") { header("Authorization", bearer("analyst")) }.andExpect { status { isForbidden() } }
        assertThat(directory.accounts).containsKey(analyst)
    }

    @Test
    fun `another organization's invitation cannot be revoked`() {
        val (id, _) = issued("ana@empresa.pt")

        mvc.delete("$INVITATIONS/$id") { header("Authorization", "Bearer responsible.${UUID.randomUUID()}.${UUID.randomUUID()}") }
            .andExpect { status { isNotFound() } }
    }

    @Test
    fun `members page through in the same order, and stay a plain array without parameters`() {
        val analysts = (1..3).map { UUID.randomUUID().toString().also { id -> directory.add(id, TenantId(tenant), "analyst") } }
        directory.add(UUID.randomUUID().toString(), TenantId(UUID.randomUUID()), "analyst")
        val get = { query: String -> mvc.get("$MEMBERS$query") { header("Authorization", bearer("responsible", officer)) } }

        val all = JsonPath.read<List<Map<String, Any>>>(get("").andReturn().response.contentAsString, "$")
        assertThat(all).hasSize(1 + analysts.size)
        val paged = (0..1).flatMap {
            JsonPath.read<List<Map<String, Any>>>(get("?page=$it&pageSize=2").andReturn().response.contentAsString, "$.items")
        }
        assertThat(paged).isEqualTo(all)
        get("?page=0&pageSize=2").andExpect { jsonPath("$.total") { value(4) } }
        get("?page=5&pageSize=2").andExpect { jsonPath("$.items.length()") { value(0) }; jsonPath("$.total") { value(4) } }
        get("?page=-1").andExpect { status { isBadRequest() } }
        get("?pageSize=500").andExpect { status { isBadRequest() } }
    }

    @Test
    fun `an analyst cannot read the members when paging either`() {
        mvc.get("$MEMBERS?page=0&pageSize=5") { header("Authorization", bearer("analyst")) }.andExpect { status { isForbidden() } }
    }
}
