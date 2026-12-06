const NINE_DIGITS = /^\d{9}$/
const SEPARATORS = /[\s.-]/g

/** Groups a 9-digit NIF or Portuguese phone number in threes ("509 180 027"); anything else is shown as given. */
export function groupDigits(value: string): string {
  const digits = value.replace(SEPARATORS, '')
  return NINE_DIGITS.test(digits) ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : value
}

/**
 * A `tel:` link for a phone number written with or without spaces, dots and dashes: a Portuguese 9-digit number dials
 * with +351, anything else as written, without the separators.
 */
export function telHref(phone: string): string {
  const digits = phone.replace(SEPARATORS, '')
  return `tel:${NINE_DIGITS.test(digits) ? `+351${digits}` : digits}`
}
