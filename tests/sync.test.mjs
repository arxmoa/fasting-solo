import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDemoSeedSessions } from '../src/lib/fastingLogic.js';
import {
  canonicalizeSessions,
  detectRepoFromLocation,
  encodeUtf8ToBase64,
  getMonthlyDataPath,
  GH_CONFIG_STORAGE_KEY,
  isForbiddenPat,
  isValidYearMonth,
  mergeRecordsLww,
  PAT_STORAGE_KEY,
  resolveTargetSyncMonths,
  sanitizeBackupForExport,
  syncMonthsBatch,
  syncMonthWithGitHub,
  testGitHubConnection,
} from '../src/lib/ghSync.js';
import { LEGACY_PAT_STORAGE_KEY, loadGhConfig, loadGhPat, saveGhPat } from '../src/lib/storage.js';

test('single-repo location detection & year-month validation guard', () => {
  assert.equal(PAT_STORAGE_KEY, 'pidas_spoke_fasting-solo_gh_pat');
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

function withMockWindowStorage(initial = {}, fn) {
  const store = new Map(Object.entries(initial));
  const stats = { setCount: 0, removeCount: 0 };
  const prevWindow = globalThis.window;
  globalThis.window = {
    location: { hostname: 'localhost', pathname: '/' },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        stats.setCount += 1;
        store.set(k, String(v));
      },
      removeItem: (k) => {
        stats.removeCount += 1;
        store.delete(k);
      },
    },
  };
  return Promise.resolve()
    .then(() => fn({ store, stats }))
    .finally(() => {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
    });
}

test('loadGhConfig defaults to arxmoa/extended-fasting-sync and migrates legacy fasting-solo once', async () => {
  await withMockWindowStorage({}, () => {
    const cfg = loadGhConfig();
    assert.equal(cfg.owner, 'arxmoa');
    assert.equal(cfg.repo, 'extended-fasting-sync');
    assert.equal(cfg.branch, 'main');
  });

  await withMockWindowStorage(
    {
      [GH_CONFIG_STORAGE_KEY]: JSON.stringify({
        owner: 'arxmoa',
        repo: 'fasting-solo',
        branch: 'main',
      }),
    },
    ({ store, stats }) => {
      const first = loadGhConfig();
      assert.equal(first.repo, 'extended-fasting-sync');
      assert.equal(stats.setCount, 1);
      assert.equal(JSON.parse(store.get(GH_CONFIG_STORAGE_KEY)).repo, 'extended-fasting-sync');

      const second = loadGhConfig();
      assert.equal(second.repo, 'extended-fasting-sync');
      assert.equal(stats.setCount, 1);
    },
  );
});

test('loadGhPat migrates legacy fasting_solo_gh_pat once and deletes legacy key', async () => {
  await withMockWindowStorage(
    { [LEGACY_PAT_STORAGE_KEY]: 'github_pat_legacy_example' },
    ({ store, stats }) => {
      const first = loadGhPat();
      assert.equal(first, 'github_pat_legacy_example');
      assert.equal(store.get(PAT_STORAGE_KEY), 'github_pat_legacy_example');
      assert.equal(store.has(LEGACY_PAT_STORAGE_KEY), false);
      assert.equal(stats.setCount, 1);
      assert.equal(stats.removeCount, 1);

      const second = loadGhPat();
      assert.equal(second, 'github_pat_legacy_example');
      assert.equal(stats.setCount, 1);
      assert.equal(stats.removeCount, 1);
    },
  );
});

test('PAT is not persisted when GitHub connection verification fails', async () => {
  await withMockWindowStorage({}, async ({ store }) => {
    const failingFetch = async () => new Response('Unauthorized', { status: 401 });
    const conn = await testGitHubConnection(
      { owner: 'arxmoa', repo: 'extended-fasting-sync', branch: 'main' },
      'github_pat_invalid_token',
      failingFetch,
    );
    assert.equal(conn.status, 'auth_error');
    if (conn.status === 'ok') {
      saveGhPat('github_pat_invalid_token');
    }
    assert.equal(loadGhPat(), '');
    assert.equal(store.has(PAT_STORAGE_KEY), false);
  });

  // Verify consumeHashPatBootstrap in src/app.js strips hash immediately and only calls saveGhPat inside conn.status === 'ok'
  const appSource = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const fnStart = appSource.indexOf('async function consumeHashPatBootstrap()');
  const fnEnd = appSource.indexOf('function getSelectedLedgerSession()', fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart);
  const body = appSource.slice(fnStart, fnEnd);

  const replaceIdx = body.indexOf('window.history.replaceState');
  const testConnIdx = body.indexOf('testGitHubConnection');
  const okBranchIdx = body.indexOf("if (conn.status === 'ok')");
  const savePatIdx = body.indexOf('saveGhPat(pat)');
  assert.ok(replaceIdx > 0 && testConnIdx > replaceIdx);
  assert.ok(okBranchIdx > testConnIdx && savePatIdx > okBranchIdx);
  assert.equal(body.indexOf('saveGhPat('), savePatIdx);
});

