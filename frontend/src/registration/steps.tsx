import type { ComponentProps, ReactNode } from 'react'
import { Button, Field, Section, Select, TextArea, TextInput, twoColumns } from '@alinha/ui'
import { InfoTip } from '../InfoTip'
import type { FieldKey, OrganizationErrors, OrganizationForm, StepId } from './organizationForm'
import { NIF_KIND_HINT, nifKind, suggestActivity } from './prefill'
import { SECTORS, sectorById, sectorLabel } from './sectors'

export interface StepProps {
  form: OrganizationForm
  errors: OrganizationErrors
  onChange: (changes: Partial<OrganizationForm>) => void
  /** Name of the signed-in person, for "Sou eu" on the permanent contact. */
  userName: string
}

type InputExtras = Omit<ComponentProps<typeof TextInput>, 'value' | 'onChange' | 'id' | 'name' | 'step' | 'invalid'>

interface TextFieldProps extends InputExtras {
  step: StepProps
  name: FieldKey
  label: ReactNode
  /** The explanation, in an (i) beside the label instead of a hint under the field (organization#41). */
  tip?: string
  tipLabel?: string
  /** What the form already knows from the value, shown under the field while it has no error. */
  hint?: string
}

/** A text field bound to one form key. */
function TextField({ step: { form, errors, onChange }, name, label, tip, tipLabel, hint, ...extra }: TextFieldProps) {
  const field = (
    <Field label={label} error={errors[name]} hint={hint}>
      {(p) => (
        <TextInput id={p.id} aria-describedby={[p.describedBy, tip ? `tip-${name}` : undefined].filter(Boolean).join(' ') || undefined} aria-required={p.required} invalid={p.invalid}
          name={name} value={form[name]} onChange={(e) => onChange({ [name]: e.target.value })} {...extra} />
      )}
    </Field>
  )
  if (!tip) return field
  // The tip also reaches the input itself, so a screen reader reads the format rules (9 digits, no cents) on focus.
  return <div className="relative">{field}<span id={`tip-${name}`} className="sr-only">{tip}</span><InfoTip label={tipLabel ?? 'Mais informação'}>{tip}</InfoTip></div>
}

function nifKindHint(nif: string): string | undefined {
  const kind = nifKind(nif)
  return kind ? NIF_KIND_HINT[kind] : undefined
}

function CompanyStep(props: StepProps) {
  return (
    <Section title="Identificação da empresa" description="Encontra estes dados na certidão permanente.">
      <TextField step={props} name="name" label="Denominação" tip="O nome oficial da empresa." tipLabel="Sobre a denominação" autoComplete="organization" placeholder="Ex.: Componentes Águeda, Lda." />
      <div className={twoColumns}>
        {/* 9 digits plus two separators the server ignores ("509 180 027"); the CAE is 5 digits (organization#41). */}
        <TextField step={props} name="nif" label="NIF" tip="São 9 dígitos. Pode escrevê-los com espaços." tipLabel="Sobre o NIF" inputMode="numeric" maxLength={11} placeholder="Ex.: 509 180 027"
          hint={nifKindHint(props.form.nif)} />
        <TextField step={props} name="cae" label="Código CAE principal" tip="São 5 dígitos e descrevem a atividade principal da empresa. Está na certidão permanente." tipLabel="Sobre o código CAE" inputMode="numeric" maxLength={5} placeholder="Ex.: 29320" />
      </div>
    </Section>
  )
}

function ActivityStep({ form, errors, onChange }: StepProps) {
  const sector = sectorById(form.sector)
  // The CAE typed in the first step points to a sector: offered, never filled in without a click.
  const suggestion = form.sector === '' ? suggestActivity(form.cae) : undefined
  const hasSubsectors = !!sector && sector.subsectors.length > 0
  return (
    <Section title="Atividade" description="O setor ajuda a perceber que regras de cibersegurança (NIS2) se podem aplicar à empresa.">
      {suggestion && (
        <div className="flex flex-wrap items-center gap-3 rounded-[10px] bg-paper-soft px-3.5 py-2.5 text-sm" role="note">
          <span className="min-w-0 flex-1">
            Pelo código CAE {form.cae}, o setor pode ser <strong>{sectorLabel(suggestion.sector, suggestion.subsector)}</strong>.
            Confirme se está certo.
          </span>
          <Button variant="secondary" onClick={() => onChange(suggestion)}>Usar esta sugestão</Button>
        </div>
      )}
      <div className={twoColumns}>
        <Field label="Setor" error={errors.sector}>
          {(p) => (
            <Select id={p.id} describedBy={p.describedBy} required={p.required} invalid={p.invalid}
              name="sector" value={form.sector} placeholder="Escolher o setor…"
              onChange={(sectorId) => onChange({ sector: sectorId, subsector: '' })}
              options={SECTORS.map((s) => ({ value: s.id, label: s.label }))} />
          )}
        </Field>
        <Field label="Subsetor" hint={sector && !hasSubsectors ? 'Este setor não tem subsetores.' : undefined} error={errors.subsector}>
          {(p) => (
            <Select id={p.id} describedBy={p.describedBy} required={hasSubsectors} invalid={p.invalid}
              name="subsector" disabled={!hasSubsectors} value={form.subsector}
              placeholder={sector ? (hasSubsectors ? 'Escolher o subsetor…' : 'Não se aplica') : 'Escolha primeiro o setor'}
              onChange={(subsectorId) => onChange({ subsector: subsectorId })}
              options={(sector?.subsectors ?? []).map((s) => ({ value: s.id, label: s.label }))} />
          )}
        </Field>
      </div>
      <Field label="Serviços prestados" hint="O que a empresa faz ou vende, e a quem." error={errors.services}>
        {(p) => (
          <TextArea id={p.id} aria-describedby={p.describedBy} aria-required={p.required} invalid={p.invalid} rows={4}
            name="services" value={form.services} onChange={(e) => onChange({ services: e.target.value })}
            placeholder="Ex.: Fabrico de componentes para a indústria automóvel." />
        )}
      </Field>
    </Section>
  )
}

function SizeStep(props: StepProps) {
  return (
    <Section title="Dimensão" description="Use os valores do último ano fechado. A dimensão conta para saber que obrigações se aplicam.">
      <div className={twoColumns}>
        <TextField step={props} name="employees" label="Número de trabalhadores" inputMode="numeric" placeholder="Ex.: 120" />
        <TextField step={props} name="turnover" label="Volume de negócios anual (€)" tip="Em euros, sem cêntimos." tipLabel="Sobre o volume de negócios" inputMode="numeric" placeholder="Ex.: 18 500 000" />
      </div>
    </Section>
  )
}

function ContactsStep(props: StepProps) {
  const { userName, onChange } = props
  return (
    <div className="flex flex-col gap-8">
      <Section title="Sede">
        <TextField step={props} name="address" label="Morada" autoComplete="street-address" />
        <div className={twoColumns}>
          <TextField step={props} name="postalCode" label="Código postal" autoComplete="postal-code" maxLength={8} placeholder="0000-000" />
          <TextField step={props} name="city" label="Localidade" autoComplete="address-level2" />
        </div>
      </Section>
      <Section title="Contactos da empresa">
        <div className={twoColumns}>
          <TextField step={props} name="phone" label="Telefone" type="tel" autoComplete="tel" />
          <TextField step={props} name="email" label="Email geral" type="email" placeholder="geral@empresa.pt" />
        </div>
        <TextField step={props} name="domain"
          label="Domínio da organização (site e email)" tipLabel="Sobre o domínio"
          tip="Opcional. Serve para verificarmos de fora a segurança do site e do email. Exemplo: empresa.pt"
          inputMode="url" autoComplete="url" placeholder="empresa.pt" />
      </Section>
      <Section title="Ponto de contacto permanente" description="A pessoa que o CNCS pode contactar a qualquer hora em caso de incidente.">
        <div className={twoColumns}>
          <TextField step={props} name="contactName" label="Nome" />
          <TextField step={props} name="contactPhone" label="Telefone disponível a qualquer hora" type="tel" />
        </div>
        {userName && (
          <Button variant="link" className="w-fit" onClick={() => onChange({ contactName: userName })}>
            Sou eu ({userName})
          </Button>
        )}
      </Section>
    </div>
  )
}

/** The fields of each step (the summary has its own component). */
export const STEP_FIELDS: Record<Exclude<StepId, 'summary'>, (props: StepProps) => ReactNode> = {
  company: CompanyStep,
  activity: ActivityStep,
  size: SizeStep,
  contacts: ContactsStep,
}
