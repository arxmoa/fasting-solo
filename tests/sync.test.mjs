import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoSeedSessions } from '../src/lib/fastingLogic.js';
import {
  canonicalizeSessions,
  detectRepoFromLocation,
  encodeUtf8ToBase64,
  getMonthlyDataPath,
  isForbiddenPat,
  isValidYearMonth,
  mergeRecordsLww,
  PAT_STORAGE_KEY,
  resolveTargetSyncMonths,
  sanitizeBackupForExport,
  syncMonthsBatch,
  syncMonthWithGitHub,
} from '../src/lib/ghSync.js';

test('single-repo location detection & year-month validation guard', () => {
  assert.equal(PAT_STORAGE_KEY, 'fasting_solo_gh_pat');
  assert.deepEqual(
    detectRepoFromLocation({ hostname: 'arxmoa.github.io', pathname: '/fasting-solo/' }),
    { owner: 'arxmoa', repo: 'fasting-solo' },
  );
  assert.equal(detectRepoFromLocation({ hostname: 'localhost', pathname: '/' }), null);

  assert.equal(isValidYearMonth('2026-12'), true);
  assert.equal(isValidYearMonth('58840-12'), false);
  assert.equal(isValidYearMonth('2026-13'), false);
  assert.throws(() => getMonthlyDataPath('58840-01'));
});

test('mergeRecordsLww merges nested electrolytes/check_ins/refeed_meals by union and preserves soft-deletes', () => {
  const [base] = createDemoSeedSessions();

  // PC adds a check-in (older updated_at), Mobile adds an electrolyte (newer updated_at)
  const pcVersion = {
    ...base,
    note: 'PC 메모',
    check_ins: [
      ...base.check_ins,
      { id: 'ci-pc-only', at: base.started_at + 1000, weight_kg: 72.0, symptoms: [], updated_at: 2000, deleted_at: null },
    ],
    updated_at: 2000,
  };

  const mobileVersion = {
    ...base,
    note: '모바일 최신 메모',
    electrolytes: [
      ...base.electrolytes,
      { id: 'el-mobile-only', at: base.started_at + 2000, kind: 'sodium', label: '소금 1g', sodium_g: 1, potassium_g: 0, magnesium_mg: 0, water_ml: 250, updated_at: 3000, deleted_at: null },
    ],
    updated_at: 3000,
  };

  const merged = mergeRecordsLww([pcVersion], [mobileVersion]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].note, '모바일 최신 메모');
  assert.equal(merged[0].check_ins.some((c) => c.id === 'ci-pc-only'), true);
  assert.equal(merged[0].electrolytes.some((e) => e.id === 'el-mobile-only'), true);

  // Soft-deleted sub-item propagates over older active version
  const withSubDelete = {
    ...merged[0],
    electrolytes: merged[0].electrolytes.map((e) =>
      e.id === 'el-mobile-only' ? { ...e, deleted_at: 4000, updated_at: 4000 } : e,
    ),
    updated_at: 4000,
  };
  const afterDeleteMerge = mergeRecordsLww([withSubDelete], [mobileVersion]);
  const deletedItem = afterDeleteMerge[0].electrolytes.find((e) => e.id === 'el-mobile-only');
  assert.equal(deletedItem?.deleted_at, 4000);
});

test('syncMonthWithGitHub uses cache: no-store and skips PUT when remote is already identical (no empty commits)', async () => {
  const [s1] = createDemoSeedSessions();
  const seenGetOptions = [];
  let putCount = 0;

  const mockFetch = async (_url, init = {}) => {
    const method = init.method ?? 'GET';
    if (method === 'GET') {
      seenGetOptions.push(init);
      const body = JSON.stringify(sanitizeBackupForExport([s1], 111111));
      return new Response(
        JSON.stringify({ sha: 'sha-same', content: encodeUtf8ToBase64(body) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    putCount += 1;
    return new Response(JSON.stringify({ content: { sha: 'sha-new' } }), { status: 200 });
  };

  const res = await syncMonthWithGitHub(
    { owner: 'arxmoa', repo: 'fasting-solo', branch: 'main' },
    'github_pat_example_token',
    '2026-12',
    [s1],
    { fetchImpl: mockFetch, sleepImpl: async () => {} },
  );

  assert.equal(res.status, 'ok');
  assert.equal(res.skippedPut, true);
  assert.equal(putCount, 0);
  assert.equal(seenGetOptions[0]?.cache, 'no-store');
  assert.equal(canonicalizeSessions([s1]), canonicalizeSessions(res.mergedSessions));
});

test('syncMonthWithGitHub retries 409 with backoff and distinguishes 403 Rate Limit vs Auth Error', async () => {
  const [s1] = createDemoSeedSessions();
  const backoffs = [];
  let putCount = 0;

  const conflictThenOkFetch = async (_url, init = {}) => {
    if ((init.method ?? 'GET') === 'GET') {
      return new Response(
        JSON.stringify({ sha: `sha-${putCount}`, content: encodeUtf8ToBase64('{"sessions":[]}') }),
        { status: 200 },
      );
    }
    putCount += 1;
    if (putCount <= 2) return new Response('conflict', { status: 409 });
    return new Response(JSON.stringify({ content: { sha: 'sha-final' } }), { status: 200 });
  };

  const okRes = await syncMonthWithGitHub(
    { owner: 'arxmoa', repo: 'fasting-solo', branch: 'main' },
    'github_pat_example_token',
    '2026-12',
    [s1],
    {
      fetchImpl: conflictThenOkFetch,
      sleepImpl: async (ms) => {
        backoffs.push(ms);
      },
    },
  );
  assert.equal(okRes.status, 'ok');
  assert.equal(okRes.retriesUsed, 2);
  assert.deepEqual(backoffs, [300, 800]);

  const rateLimitFetch = async () =>
    new Response('rate limited', {
      status: 403,
      headers: { 'x-ratelimit-remaining': '0' },
    });

  const rlRes = await syncMonthWithGitHub(
    { owner: 'arxmoa', repo: 'fasting-solo', branch: 'main' },
    'github_pat_example_token',
    '2026-12',
    [s1],
    { fetchImpl: rateLimitFetch, sleepImpl: async () => {} },
  );
  assert.equal(rlRes.status, 'rate_limited');

  assert.equal(isForbiddenPat('ghp_classic'), true);
  assert.equal(isForbiddenPat('github_pat_fine'), false);
});

test('resolveTargetSyncMonths covers cross-month boundaries and syncMonthsBatch syncs multiple months', async () => {
  // Jan 2, 2027 KST -> must include 2027-01, 2026-12, plus any older dirty month
  const jan2Kst = Date.parse('2027-01-02T10:00:00+09:00');
  const months = resolveTargetSyncMonths(['2026-10'], jan2Kst);
  assert.deepEqual(months, ['2027-01', '2026-12', '2026-10']);

  const [s1] = createDemoSeedSessions(); // started in 2026-12
  const putPaths = [];

  const batchFetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    if (method === 'GET') {
      return new Response('not found', { status: 404 });
    }
    putPaths.push(String(url));
    return new Response(JSON.stringify({ content: { sha: 'sha-ok' } }), { status: 201 });
  };

  const batchRes = await syncMonthsBatch(
    { owner: 'arxmoa', repo: 'fasting-solo', branch: 'main' },
    'github_pat_example_token',
    ['2027-01', '2026-12'],
    [s1],
    { fetchImpl: batchFetch, sleepImpl: async () => {} },
  );

  assert.equal(batchRes.status, 'ok');
  assert.equal(batchRes.pushedCount, 1); // only 2026-12 pushed
  assert.equal(batchRes.skippedCount, 1); // 2027-01 empty -> skipped
  assert.equal(putPaths.length, 1);
  assert.equal(putPaths[0].endsWith('/contents/data/2026-12.json'), true);
});
