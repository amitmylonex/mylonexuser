/** Spaces an Indian number as +91 98765 43210. Other numbers are shown as saved. */
export const readablePhone = (phone: string) => phone.replace(/[\s().-]/g, '').replace(/^(\+91)(\d{5})(\d{5})$/, '$1 $2 $3')
