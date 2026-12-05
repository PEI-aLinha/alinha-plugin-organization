const NINE_DIGITS = /^\d{9}$/

/** Groups a 9-digit NIF or Portuguese phone number in threes ("509 180 027"); anything else is shown as given. */
export function groupDigits(value: string): string {
  const digits = value.replace(/[\s.-]/g, '')
  return NINE_DIGITS.test(digits) ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : value
}
