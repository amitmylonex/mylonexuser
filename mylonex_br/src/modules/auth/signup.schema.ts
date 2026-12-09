import { z } from 'zod';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { buyerProfileFields } from '../accounts/buyer-profile.schema.js';

export const signupSchema = z.strictObject({
  email: z.email().max(254).transform(email => email.toLowerCase()),
  password: z.string().min(6).max(1024),
  ...buyerProfileFields,
  phone: z.string().trim().max(50).transform((value, ctx) => {
    const number = /^[+\d\s().-]+$/.test(value) ? parsePhoneNumberFromString(value, { defaultCountry: 'IN', extract: false }) : undefined;
    if (!number?.isValid() || number.ext) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid mobile number including the country code.' });
      return z.NEVER;
    }
    return number.number as string;
  }),
  whatsappConsent: z.boolean().default(false),
  agreedToTerms: z.literal(true),
});
