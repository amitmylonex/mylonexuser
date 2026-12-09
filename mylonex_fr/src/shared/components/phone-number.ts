import { AsYouType, getCountries, getCountryCallingCode, isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max'

const names = new Intl.DisplayNames(['en'], { type: 'region' })
export const phoneCountries = getCountries().map(country => ({ country, name: names.of(country) || country, code: '+' + getCountryCallingCode(country) }))
  .sort((a, b) => a.name.localeCompare(b.name))
export function phoneCountry(value: string, preferred?: string): CountryCode {
  if (preferred && isSupportedCountry(preferred)) return preferred
  if (value.trim().startsWith('+')) return parsePhoneNumberFromString(value)?.country || inferPhoneCountry(value) || 'IN'
  return 'IN'
}
// Incomplete international numbers still need to split their calling code.
function inferPhoneCountry(value: string): CountryCode | undefined {
  const parser = new AsYouType(); parser.input(value)
  return parser.getCountry() || phoneCountries.find(item => item.code === '+' + parser.getCallingCode())?.country
}
export function splitPhone(value: string, preferred?: string) {
  const country = phoneCountry(value, preferred)
  const code = '+' + getCountryCallingCode(country)
  const raw = value.trim()
  const national = raw.startsWith(code) ? raw.slice(code.length).trim() : raw
  return { country, national }
}
export function editPhone(raw: string, country: CountryCode) {
  if (raw.trim().startsWith('+')) {
    const parser = new AsYouType(); parser.input(raw)
    const code = parser.getCallingCode()
    const shared = code === getCountryCallingCode(country)
    const inferred = parsePhoneNumberFromString(raw)?.country || inferPhoneCountry(raw)
    const selected = shared && !inferred ? country : inferred || country
    return { country: selected, value: raw.replace(/[^+\d]/g, '') }
  }
  const digits = raw.replace(/\D/g, '')
  if (!digits) return { country, value: '' }
  const parsed = parsePhoneNumberFromString(raw, { defaultCountry: country, extract: false })
  return { country, value: parsed?.number || '+' + getCountryCallingCode(country) + digits }
}
export function validContact(value: string, country: CountryCode) {
  const phone = parsePhoneNumberFromString(value, { defaultCountry: country, extract: false })
  return !!phone?.isValid() && !phone.ext && (!phone.country || phone.country === country || phone.getPossibleCountries().includes(country))
}
export function submissionPhone(value: string, preferred?: string) {
  const country = phoneCountry(value, preferred)
  const edited = editPhone(value, country).value
  return validContact(edited, country) ? parsePhoneNumberFromString(edited)!.number : ''
}
