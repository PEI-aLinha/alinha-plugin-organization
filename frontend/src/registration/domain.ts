const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const TOP_LEVEL = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/
const MAX_LENGTH = 253
/**
 * The letters IDNA2003 (the backend's `java.net.IDN`) maps to other ones (`ß` to `ss`, final `ς` to `σ`) while the
 * browser's URL parser keeps them. The backend refuses such names rather than store another domain, so they are
 * refused here too.
 */
const IDNA_DEVIATIONS = /[\u00df\u03c2\u200c\u200d]/

/**
 * The organization's domain from what was typed (`https://www.empresa.pt/` → `empresa.pt`), internationalized
 * names in ASCII form, or null when it is not a domain. The backend (`DomainName.kt`) checks it again and is the one
 * that decides: it parses with `java.net.IDN` (IDNA2003), not the URL parser (UTS #46), and also refuses registry
 * suffixes such as `com.pt`, shared domains such as gmail.com and reserved or internal names such as intranet.local.
 * Inputs where the two parsers differed are listed in both test files (`domain.test.ts`, `DomainNameTest.kt`).
 */
export function normalizeDomain(raw: string): string | null {
  const text = raw.trim().toLowerCase()
  if (!text || /[\s@[\]]/.test(text) || IDNA_DEVIATIONS.test(text)) return null
  let host: string
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(text) ? text : `http://${text}`).hostname
  } catch {
    return null
  }
  host = host.replace(/\.$/, '').replace(/^(?:www\.)+/, '')
  const labels = host.split('.')
  const valid = host.length <= MAX_LENGTH && labels.length >= 2 && labels.every((l) => LABEL.test(l)) &&
    TOP_LEVEL.test(labels[labels.length - 1])
  return valid ? host : null
}
