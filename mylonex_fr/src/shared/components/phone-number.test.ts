import { describe, expect, it } from 'vitest'
import { editPhone, phoneCountry, splitPhone, submissionPhone, validContact } from './phone-number'
import { contactPhoneSchema } from '../../legacy-rfq/src/domains/rfq/contact-phone'

describe('RFQ contact normalization', () => {
  it('defaults blank numbers to India and preserves old national drafts', () => {
    expect(splitPhone('')).toEqual({ country: 'IN', national: '' })
    expect(submissionPhone('9876543210')).toBe('+919876543210')
  })
  it('splits saved international numbers and retains shared calling-code selections', () => {
    expect(splitPhone('+442079460018')).toEqual({ country: 'GB', national: '2079460018' })
    expect(splitPhone('+14165550123', 'CA')).toEqual({ country: 'CA', national: '4165550123' })
    expect(phoneCountry('', 'CA')).toBe('CA')
  })
  it('pastes a complete international number without adding another prefix', () => {
    expect(editPhone('+91 98765 43210', 'GB')).toEqual({ country: 'IN', value: '+919876543210' })
    expect(editPhone('02079460018', 'GB').value).toBe('+442079460018')
  })
  it('rejects incomplete or wrong-country numbers and normalizes the API field', () => {
    expect(validContact('+4420', 'GB')).toBe(false)
    expect(validContact('+919876543210', 'GB')).toBe(false)
    expect(submissionPhone('+919876543210', 'GB')).toBe('')
    expect(contactPhoneSchema.parse('+44 20 7946 0018')).toBe('+442079460018')
    for (const value of ['123', '+9191919876543210', '+1 1111111111', '+442079460018 ext 4']) expect(contactPhoneSchema.safeParse(value).success).toBe(false)
  })
})
