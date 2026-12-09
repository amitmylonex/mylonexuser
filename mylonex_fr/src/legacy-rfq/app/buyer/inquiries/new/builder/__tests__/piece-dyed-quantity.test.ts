import { afterEach, expect, it, vi } from 'vitest';
vi.mock('../../../../../../adapters/http', () => ({ builderFetch: (...args: Parameters<typeof fetch>) => fetch(...args) }));
import { parseText } from '../parse-text';
import { readRequirements } from '../read-requirements';
import { lineDraft, missingRequired } from '../draft';
import { TextAnalysis } from '../../../../../../src/domains/rfq/text/analysis';
import { collectPlainFields } from '../../../../../../src/domains/rfq/text/plain-fields';
import { validateAiExtraction } from '../../../../../../src/domains/rfq/text/ai-validation';
import { field, extraction } from '../../../../../../src/domains/rfq/text/__tests__/ai-fixtures';

const paragraph = 'We need 2,500 metres of olive green 3/1 twill for trousers. Composition is 98% cotton and 2% elastane, fabric weight is 240 GSM, and finished width is 56 inches. Yarn count is 20s × 16s and construction is 108 × 56 EPI/PPI. Please quote for piece-dyed fabric with a peach finish. Delivery to Pune, Maharashtra, PIN 411001.';
const variants = ['2,500 metres', '2500 meters', '2,500 mtrs', '2500 mtr', '2500 m', '2.5k metres'];
afterEach(() => vi.unstubAllGlobals());
it.each(variants)('retains %s after colour reconciliation, draft mapping and summary calculation', amount => {
  const source = paragraph.replace('2,500 metres', amount);
  const fields = collectPlainFields(new TextAnalysis(source));
  expect(fields.quantity).toBe(2500);
  const lines = parseText(source);
  expect(lines).toHaveLength(1);
  const line = lines[0];
  expect(line.original).toBe(source);
  expect(line.draft).toMatchObject({ quantity: 2500, gsm: 240, width: '56 inches', weaveType: '3/1 twill', fabricState: 'dyed' });
  expect(line.sourceEvidence?.some(item => /quantity/.test(item.field) && item.unit === 'm' && item.value === 2500)).toBe(true);
  expect(lineDraft(line).quantity).toBe(2500);
  expect(lines.reduce((sum, item) => sum + (item.draft.quantity || 0), 0)).toBe(2500);
  expect(line.draft.productionCycle).toBeUndefined();
  expect(missingRequired(line)).toContain('production cycle');
});
it.each(['piece-dyed', 'piece dyed', 'piece–dyed', 'piece dyeing'])('does not treat %s as a package unit', wording => {
  expect(parseText(paragraph.replace('piece-dyed', wording))[0].draft.quantity).toBe(2500);
});
it('keeps unrelated technical numbers and the PIN out of quantity', () => {
  expect(parseText(paragraph.replace('2,500 metres of ', ''))[0].draft.quantity).toBeUndefined();
  expect(parseText('100 m olive green and 2 pieces black, piece-dyed')[0].draft.quantity).toBeUndefined();
});
it.each(['quantity', 'omitted', 'conflicting', 'fallback', 'failed'])('preserves the exact paragraph through AI %s and fallback paths', async mode => {
  const raw = extraction(paragraph, mode === 'omitted' ? [] : [field('quantity', mode === 'conflicting' ? '411001 m' : '2500 m', mode === 'conflicting' ? 'PIN 411001' : '2,500 metres')]);
  const validated = validateAiExtraction(paragraph, raw);
  if (mode === 'quantity') expect(validated.fabrics[0].fields).toContainEqual(expect.objectContaining({ field: 'quantity', value: '2500 m' }));
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
    if (mode === 'failed') throw new Error('fixture timeout');
    return { ok: true, json: async () => ({ data: mode === 'fallback' ? { mode: 'deterministic', reason: 'fixture fallback' } : { mode: 'ai-assisted', ...validated, proposals: raw.fabrics } }) };
  }));
  const [line] = await readRequirements(paragraph, true);
  expect(line.draft.quantity).toBe(2500);
  expect(line.draft.productionCycle).toBeUndefined();
});
