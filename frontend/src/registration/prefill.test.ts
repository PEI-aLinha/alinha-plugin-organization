import { describe, expect, it } from 'vitest'
import { nifKind, suggestActivity } from './prefill'
import { sectorById } from './sectors'

describe('nifKind', () => {
  it('reads the kind of holder from the first digits of a valid NIF', () => {
    expect(nifKind('509180027')).toBe('company')
    expect(nifKind('509 180 027')).toBe('company')
  })

  it('knows nothing from a NIF with a wrong check digit or length', () => {
    expect(nifKind('509180028')).toBeUndefined()
    expect(nifKind('5091800')).toBeUndefined()
    expect(nifKind('')).toBeUndefined()
  })

  it('tells individuals, public bodies and others apart', () => {
    expect(nifKind('100000002')).toBe('individual')
    expect(nifKind('600000001')).toBe('public')
    expect(nifKind('900000007')).toBe('other')
    expect(nifKind('600000000')).toBeUndefined() // wrong check digit: nothing is claimed
  })
})

describe('suggestActivity', () => {
  it('suggests the sector and subsector of a CAE whose division maps to one', () => {
    expect(suggestActivity('29320')).toEqual({ sector: 'industria', subsector: 'automoveis' })
    expect(suggestActivity('62010')).toEqual({ sector: 'tic', subsector: '' })
  })

  it('suggests only a sector when the subsector depends on more than the division', () => {
    expect(suggestActivity('35110')).toEqual({ sector: 'energia', subsector: '' })
  })

  it('suggests nothing for an incomplete CAE or one that matches no sector of the list', () => {
    expect(suggestActivity('293')).toBeUndefined()
    expect(suggestActivity('47110')).toBeUndefined()
    expect(suggestActivity('')).toBeUndefined()
  })

  it('only suggests sectors and subsectors that exist in the registration list', () => {
    for (const cae of ['35000', '49000', '64000', '86000', '36000', '37000', '38000', '53000', '20000', '10000', '26000', '27000', '28000', '29000', '30000', '61000', '62000', '63000', '72000']) {
      const found = suggestActivity(cae)
      expect(found, cae).toBeDefined()
      const sector = sectorById(found!.sector)
      expect(sector, cae).toBeDefined()
      if (found!.subsector) expect(sector!.subsectors.map((s) => s.id)).toContain(found!.subsector)
    }
  })
})
