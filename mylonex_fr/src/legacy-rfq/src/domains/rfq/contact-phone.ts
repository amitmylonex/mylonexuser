import { z } from 'zod';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

// Keep the API field as one international number. Legacy national drafts use India.
export const contactPhoneSchema = z.string({ error: 'Contact phone is required' }).trim().max(80)
  .transform((value, ctx) => {
    const phone = /^[+\d\s().-]+$/.test(value) ? parsePhoneNumberFromString(value, { defaultCountry: 'IN', extract: false }) : undefined;
    if (!phone?.isValid() || phone.ext) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid contact phone number including its country code.' });
      return z.NEVER;
    }
    return phone.number as string;
  });
