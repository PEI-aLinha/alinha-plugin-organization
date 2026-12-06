import { describe, expect, it } from 'vitest'
import { ENTITY_TYPES } from '../test/scopeFixtures'
import { searchActivities } from './ActivitiesStep'

const ids = (query: string) => searchActivities(ENTITY_TYPES, query).map((o) => o.id)

describe('searchActivities', () => {
  it('finds nothing for an empty query', () => {
    expect(ids('   ')).toEqual([])
  })

  it('ignores accents and case, and needs every word', () => {
    expect(ids('PRODUCAO eletricidade')).toEqual(['ELECTRICITY_PRODUCER'])
    expect(ids('produção gás')).toEqual([])
  })

  it('also matches the sector name', () => {
    expect(ids('espaco')).toEqual(['SPACE_GROUND_INFRASTRUCTURE'])
    expect(ids('infraestruturas digitais')).toEqual(['DNS_SERVICE_PROVIDER'])
  })
})
