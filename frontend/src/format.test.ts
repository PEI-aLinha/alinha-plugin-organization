import { describe, expect, it } from 'vitest'
import { groupDigits, telHref } from './format'

describe('groupDigits', () => {
  it('groups nine digits in threes, ignoring spaces, dots and dashes', () => {
    expect(groupDigits('509180027')).toBe('509 180 027')
    expect(groupDigits('912-345.678')).toBe('912 345 678')
    expect(groupDigits(' 234 600 120 ')).toBe('234 600 120')
  })

  it('leaves anything else as it is', () => {
    expect(groupDigits('+351912345678')).toBe('+351912345678')
    expect(groupDigits('12345')).toBe('12345')
  })
})

describe('telHref', () => {
  it('dials a Portuguese number with +351, however it is written', () => {
    expect(telHref('912345678')).toBe('tel:+351912345678')
    expect(telHref('912 345 678')).toBe('tel:+351912345678')
    expect(telHref('912.345.678')).toBe('tel:+351912345678')
    expect(telHref('912-345-678')).toBe('tel:+351912345678')
  })

  it('dials anything else as written, without the separators', () => {
    expect(telHref('+351 912 345 678')).toBe('tel:+351912345678')
    expect(telHref('+44 20 7946 0958')).toBe('tel:+442079460958')
  })
})
