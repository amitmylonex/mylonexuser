import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactPhoneSchema } from '../src/modules/rfqs/legacy/src/domains/rfq/contact-phone.js';

test('RFQ contact validation uses country metadata and emits E.164', () => {
  assert.equal(contactPhoneSchema.parse('9876543210'), '+919876543210');
  assert.equal(contactPhoneSchema.parse('+91 98765 43210'), '+919876543210');
  assert.equal(contactPhoneSchema.parse('+44 20 7946 0018'), '+442079460018');
  assert.equal(contactPhoneSchema.parse('+1 416 555 0123'), '+14165550123');
  for (const value of ['', '123', '+4420', '+9191919876543210', '+11111111111', '+442079460018 ext 4']) {
    assert.equal(contactPhoneSchema.safeParse(value).success, false);
  }
});
