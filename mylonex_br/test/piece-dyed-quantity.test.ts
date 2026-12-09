import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TextAnalysis } from '../src/modules/rfqs/legacy/src/domains/rfq/text/analysis.js';
import { collectPlainFields } from '../src/modules/rfqs/legacy/src/domains/rfq/text/plain-fields.js';
import { validateAiExtraction } from '../src/modules/rfqs/legacy/src/domains/rfq/text/ai-validation.js';

const paragraph = 'We need 2,500 metres of olive green 3/1 twill for trousers. Composition is 98% cotton and 2% elastane, fabric weight is 240 GSM, and finished width is 56 inches. Yarn count is 20s × 16s and construction is 108 × 56 EPI/PPI. Please quote for piece-dyed fabric with a peach finish. Delivery to Pune, Maharashtra, PIN 411001.';
const variants = ['2,500 metres', '2500 meters', '2,500 mtrs', '2500 mtr', '2500 m', '2.5k metres'];
const response = (source: string, phrase: string) => ({ fabrics: [{ source, fields: [{ field: 'quantity', value: '2500 m', sourcePhrases: [phrase], interpretation: 'explicit' }], yarns: [], alternatives: [], issues: [] }] });
test('backend deterministic recognition and AI grounding retain all metre variants beside piece-dyed processing', () => {
  for (const amount of variants) {
    const text = paragraph.replace('2,500 metres', amount);
    assert.equal(collectPlainFields(new TextAnalysis(text)).quantity, 2500, amount);
    const checked = validateAiExtraction(text, response(text, amount));
    assert.equal(checked.fabrics[0].fields.find(item => item.field === 'quantity')?.value, '2500 m', amount);
    assert.equal(checked.fabrics[0].fields.find(item => item.field === 'productionCycle'), undefined);
  }
  assert.equal(collectPlainFields(new TextAnalysis(paragraph.replace('2,500 metres of ', ''))).quantity, undefined);
  assert.equal(collectPlainFields(new TextAnalysis('100 m olive green and 2 pieces black, piece-dyed')).quantity, undefined);
});

test('backend extraction service preserves quantity in a simulated AI response and returns explicit deterministic fallback', async () => {
  const key = process.env.OPENAI_API_KEY, originalFetch = globalThis.fetch;
  process.env.OPENAI_API_KEY = 'fixture-only';
  try {
    globalThis.fetch = async () => Response.json({ id: 'fixture', object: 'chat.completion', created: 0, model: 'gpt-5-mini', choices: [
      { index: 0, message: { role: 'assistant', content: JSON.stringify(response(paragraph, '2,500 metres')), refusal: null }, finish_reason: 'stop' },
    ] });
    const { extractBuyerRequirements } = await import('../src/modules/rfqs/legacy/src/domains/rfq/text/service.js');
    const ai = await extractBuyerRequirements(paragraph, true);
    assert.equal(ai.mode, 'ai-assisted');
    if (ai.mode === 'ai-assisted') assert.equal(ai.fabrics[0].fields.find(item => item.field === 'quantity')?.value, '2500 m');
    assert.equal((await extractBuyerRequirements(paragraph, false)).mode, 'deterministic');
    globalThis.fetch = async () => { throw new Error('fixture unavailable'); };
    assert.equal((await extractBuyerRequirements(paragraph, true)).mode, 'deterministic');
  } finally { globalThis.fetch = originalFetch; if (key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = key; }
});
