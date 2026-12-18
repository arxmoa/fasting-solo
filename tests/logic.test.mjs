import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateElectrolyteTotals,
  calculateRecommendedRefeedHours,
  calculateSnakeJuiceRecipe,
  createDemoSeedSessions,
  detectRedFlagSymptoms,
  getMetabolicStage,
} from '../src/lib/fastingLogic.js';
import {
  buildFastSessionBridgeRecord,
  buildReviewInboxBridgeRecord,
  hasForbiddenYamlId,
  planPidasDelivery,
  sanitizeMarkdownNoYamlId,
  toKstDate,
  validateBridgeRecord,
} from '../src/lib/pidasBridge.js';

test('metabolic stage, refeed recommendation, snake juice, and red-flag detection', () => {
  assert.equal(getMetabolicStage(6).id, 'blood_sugar');
  assert.equal(getMetabolicStage(30).id, 'ketosis');
  assert.equal(getMetabolicStage(54).id, 'autophagy');
  assert.equal(getMetabolicStage(90).id, 'deep_fast');

  const refeed72 = calculateRecommendedRefeedHours(72);
  assert.equal(refeed72.minHours, 36);
  assert.equal(refeed72.idealHours, 72);
  assert.equal(refeed72.riskLevel, 'high');

  const snake2L = calculateSnakeJuiceRecipe(2);
  assert.equal(snake2L.pinkSalt_g, 2.5);
  assert.equal(snake2L.potassiumChloride_g, 5.0);

  const flags = detectRedFlagSymptoms(['headache', 'chest_pain']);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].code, 'chest_pain');
});

test('electrolyte totals ignore soft-deleted entries', () => {
  const [s1] = createDemoSeedSessions();
  const baseTotals = calculateElectrolyteTotals(s1);
  const withDeleted = {
    ...s1,
    electrolytes: s1.electrolytes.map((e, i) => (i === 0 ? { ...e, deleted_at: Date.now() } : e)),
  };
  const nextTotals = calculateElectrolyteTotals(withDeleted);
  assert.equal(nextTotals.count, baseTotals.count - 1);
});

test('pidas-bridge/v1 builds valid 2-stage Upsert envelope & strips YAML id:', () => {
  const [s1] = createDemoSeedSessions();
  const record1 = buildFastSessionBridgeRecord({ ...s1, refeed_completed: false, status: 'fast_ended' });
  const record2 = buildFastSessionBridgeRecord({ ...s1, refeed_completed: true, status: 'completed' });

  assert.equal(record1.idempotency_key, record2.idempotency_key);
  assert.equal(record1.payload.status, 'fast_ended');
  assert.equal(record2.payload.status, 'completed');
  assert.equal(validateBridgeRecord(record2).valid, true);

  const plan = planPidasDelivery(record2);
  assert.equal(plan.mode, 'url');
  assert.equal(plan.importUrl.includes('?import='), true);

  const inbox = buildReviewInboxBridgeRecord(s1, {
    customNote: '---\nid: forbidden\ntitle: ok\n---\n본문 내용',
  });
  assert.equal(validateBridgeRecord(inbox).valid, true);
  assert.equal(hasForbiddenYamlId(inbox.payload.body_md), false);
  assert.equal(sanitizeMarkdownNoYamlId('---\nid: 123\ntitle: test\n---\nhello').includes('id:'), false);

  // KST midnight boundary check (2026-12-18 16:00 UTC === 2026-12-19 01:00 KST)
  assert.equal(toKstDate(Date.parse('2026-12-18T16:00:00Z')), '2026-12-19');
});
