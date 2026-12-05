import { describe, expect, it } from 'vitest'
import { groupDigits } from './format'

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
