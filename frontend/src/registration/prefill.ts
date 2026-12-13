import { digits, isValidNif } from './organizationForm'

/**
 * What the registration can tell from what the person already typed, without calling anything outside: the kind of
 * holder from the NIF's first digits, and a suggested sector from the CAE's division. Both are only suggestions the
 * person confirms; neither is stored by itself.
 */
export type NifKind = 'individual' | 'company' | 'public' | 'other'

/** The kind of holder a valid NIF belongs to; nothing for an invalid one. */
export function nifKind(value: string): NifKind | undefined {
  const nif = digits(value)
  if (!isValidNif(nif)) return undefined
  switch (nif[0]) {
    case '1': case '2': case '3': return 'individual'
    case '5': return 'company'
    case '6': return 'public'
    default: return 'other'
  }
}

export const NIF_KIND_HINT: Record<NifKind, string> = {
  company: 'NIF de empresa (pessoa coletiva).',
  individual: 'NIF de pessoa singular. A plataforma serve empresas: confirme que é o NIF da empresa.',
  public: 'NIF de entidade pública.',
  other: 'NIF válido.',
}

export interface ActivitySuggestion {
  sector: string
  subsector: string
}

const CAE_LENGTH = 5

/**
 * CAE divisions (the first two digits) that fall in one NIS2 sector of the registration list. Only those that do: a
 * division that spans several sectors, or none of them, gets no suggestion. A subsector is suggested only when the
 * division alone decides it.
 */
const BY_DIVISION: Readonly<Record<string, ActivitySuggestion>> = {
  '10': { sector: 'alimentar', subsector: '' },
  '11': { sector: 'alimentar', subsector: '' },
  '20': { sector: 'quimicos', subsector: '' },
  '26': { sector: 'industria', subsector: 'informatica' },
  '27': { sector: 'industria', subsector: 'eletrico' },
  '28': { sector: 'industria', subsector: 'maquinas' },
  '29': { sector: 'industria', subsector: 'automoveis' },
  '30': { sector: 'industria', subsector: 'outro_transporte' },
  '35': { sector: 'energia', subsector: '' },
  '36': { sector: 'agua', subsector: '' },
  '37': { sector: 'aguas_residuais', subsector: '' },
  '38': { sector: 'residuos', subsector: '' },
  '49': { sector: 'transportes', subsector: '' },
  '50': { sector: 'transportes', subsector: 'maritimo' },
  '51': { sector: 'transportes', subsector: 'aereo' },
  '53': { sector: 'postais', subsector: '' },
  '61': { sector: 'infra_digitais', subsector: '' },
  '62': { sector: 'tic', subsector: '' },
  '63': { sector: 'digitais', subsector: '' },
  '64': { sector: 'bancario', subsector: '' },
  '72': { sector: 'investigacao', subsector: '' },
  '86': { sector: 'saude', subsector: '' },
}

/** The sector (and subsector) a complete CAE points to, or nothing. */
export function suggestActivity(cae: string): ActivitySuggestion | undefined {
  const code = digits(cae)
  if (code.length !== CAE_LENGTH) return undefined
  return BY_DIVISION[code.slice(0, 2)]
}
