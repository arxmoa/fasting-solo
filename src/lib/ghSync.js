import {
  encodeUtf8ToBase64Chunked,
  getPrevYearMonth,
  getUtf8ByteLength,
  MODULE_ID,
  toKstYearMonth,
} from './pidasBridge.js';

export const PAT_STORAGE_KEY = 'fasting_solo_gh_pat';
export const GH_CONFIG_STORAGE_KEY = 'fasting_solo_gh_config';
export const MAX_MONTHLY_FILE_BYTES = 512 * 1024; // 512 KB guard (< 1 MB Contents API limit)
export const MAX_CONFLICT_RETRIES = 2;

const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MONTH_FILE_RE = /^(\d{4}-(?:0[1-9]|1[0-2]))\.json$/;

export function isValidYearMonth(yearMonth) {
  const match = YEAR_MONTH_RE.exec(String(yearMonth || ''));
  if (!match) return false;
  const year = Number(match[1]);
  return year >= 2020 && year <= 2100;
}

export function getMonthlyDataPath(yearMonth) {
  if (!isValidYearMonth(yearMonth)) {
    throw new Error(`유효하지 않은 월 경로입니다: ${yearMonth} (2020-01 ~ 2100-12 범위만 허용)`);
  }
  return `data/${yearMonth}.json`;
}

export function getSessionYearMonth(session) {
  return toKstYearMonth(session.started_at);
}

/**
 * Auto-detects GitHub Pages single-repo owner & repo from window.location.
 * Example: https://arxmoa.github.io/fasting-solo/ -> { owner: 'arxmoa', repo: 'fasting-solo' }
 */
export function detectRepoFromLocation(loc = typeof window !== 'undefined' ? window.location : null) {
  if (!loc || !loc.hostname) return null;
  const hostMatch = /^([a-z0-9-]+)\.github\.io$/i.exec(loc.hostname);
  if (!hostMatch) return null;
  const owner = hostMatch[1];
  const segments = String(loc.pathname || '')
    .split('/')
    .filter(Boolean);
  const repo = segments[0] || `${owner}.github.io`;
  return { owner, repo };
}

export function isForbiddenPat(pat) {
  const clean = String(pat || '').trim();
  if (!clean) return false;
  return (
    clean.startsWith('ghp_') ||
    clean.startsWith('gho_') ||
    clean.startsWith('ghu_') ||
    clean.startsWith('ghs_') ||
    clean.startsWith('ghr_')
  );
}

export function encodeUtf8ToBase64(text) {
  return encodeUtf8ToBase64Chunked(text);
}

export function decodeBase64ToUtf8(base64) {
  const clean = String(base64 || '').replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Merges sub-array items (electrolytes, check_ins, refeed_meals) by id union.
 * Preserves soft-deletes (deleted_at) and resolves concurrent edits via item timestamp.
 */
export function mergeSubItemsById(localArr, remoteArr) {
  const map = new Map();

  for (const item of Array.isArray(remoteArr) ? remoteArr : []) {
    if (item && item.id) map.set(item.id, item);
  }

  for (const local of Array.isArray(localArr) ? localArr : []) {
    if (!local || !local.id) continue;
    const existing = map.get(local.id);
    if (!existing) {
      map.set(local.id, local);
      continue;
    }
    const localTs = Math.max(local.updated_at || 0, local.deleted_at || 0, local.at || 0);
    const remoteTs = Math.max(existing.updated_at || 0, existing.deleted_at || 0, existing.at || 0);
    if (localTs >= remoteTs) {
      map.set(local.id, local);
    }
  }

  return Array.from(map.values()).sort((a, b) => (a.at || 0) - (b.at || 0));
}

/**
 * Session-level LWW merge by `updated_at` PLUS nested sub-array union merge
 * so concurrent PC/mobile electrolyte, check-in, and refeed logs never overwrite each other.
 */
export function mergeRecordsLww(localItems, remoteItems) {
  const map = new Map();

  for (const item of Array.isArray(remoteItems) ? remoteItems : []) {
    if (item && item.id) map.set(item.id, item);
  }

  for (const local of Array.isArray(localItems) ? localItems : []) {
    if (!local || !local.id) continue;
    const existing = map.get(local.id);
    if (!existing) {
      map.set(local.id, local);
      continue;
    }

    const winner = (local.updated_at || 0) >= (existing.updated_at || 0) ? local : existing;
    const mergedSession = {
      ...winner,
      electrolytes: mergeSubItemsById(local.electrolytes, existing.electrolytes),
      check_ins: mergeSubItemsById(local.check_ins, existing.check_ins),
      refeed_meals: mergeSubItemsById(local.refeed_meals, existing.refeed_meals),
      updated_at: Math.max(local.updated_at || 0, existing.updated_at || 0),
    };
    map.set(local.id, mergedSession);
  }

  return Array.from(map.values()).sort((a, b) => (b.started_at || 0) - (a.started_at || 0));
}

/**
 * Strips any credential-like fields before writing JSON backups or remote commits.
 */
export function sanitizeSessionsForExport(sessions) {
  return (Array.isArray(sessions) ? sessions : []).map((session) => {
    const clone = JSON.parse(JSON.stringify(session));
    delete clone.pat;
    delete clone.token;
    delete clone.gh_pat;
    delete clone.access_token;
    return clone;
  });
}

export function sanitizeBackupForExport(sessions, exportedAt = Date.now()) {
  return {
    schema: 'extended-fasting-backup/v1',
    exported_at: exportedAt,
    module_id: MODULE_ID,
    sessions: sanitizeSessionsForExport(sessions),
  };
}

/**
 * Canonical serialization of sessions (ignoring volatile `exported_at`)
 * to detect true no-op syncs and skip redundant empty Git commits.
 */
export function canonicalizeSessions(sessions) {
  const normalized = sanitizeSessionsForExport(sessions)
    .map((s) => ({
      ...s,
      electrolytes: Array.isArray(s.electrolytes)
        ? [...s.electrolytes].sort((a, b) => (a.at || 0) - (b.at || 0) || String(a.id).localeCompare(String(b.id)))
        : [],
      check_ins: Array.isArray(s.check_ins)
        ? [...s.check_ins].sort((a, b) => (a.at || 0) - (b.at || 0) || String(a.id).localeCompare(String(b.id)))
        : [],
      refeed_meals: Array.isArray(s.refeed_meals)
        ? [...s.refeed_meals].sort((a, b) => (a.at || 0) - (b.at || 0) || String(a.id).localeCompare(String(b.id)))
        : [],
    }))
    .sort((a, b) => (b.started_at || 0) - (a.started_at || 0) || String(a.id).localeCompare(String(b.id)));
  return JSON.stringify(normalized);
}

function buildHeaders(pat) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${String(pat).trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
}

function isRateLimitedResponse(res) {
  if (!res || res.status !== 403) return false;
  const remaining = res.headers?.get?.('x-ratelimit-remaining');
  return remaining === '0';
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function testGitHubConnection(config, pat, fetchImpl = fetch) {
  const owner = String(config?.owner || '').trim();
  const repo = String(config?.repo || '').trim();
  const cleanPat = String(pat || '').trim();

  if (!owner || !repo || !cleanPat) {
    return {
      status: 'network_error',
      message: '저장소 소유자(owner), 저장소 이름(repo), Fine-grained PAT를 모두 입력해 주세요.',
    };
  }
  if (isForbiddenPat(cleanPat)) {
    return {
      status: 'auth_error',
      message:
        'Classic PAT(ghp_...)는 보안상 차단됩니다. 이 저장소 1개에만 Contents: Read and write를 부여한 Fine-grained PAT(github_pat_...)를 사용해 주세요.',
    };
  }

  try {
    const res = await fetchImpl(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      {
        method: 'GET',
        headers: buildHeaders(cleanPat),
        cache: 'no-store',
      },
    );

    if (isRateLimitedResponse(res)) {
      return {
        status: 'rate_limited',
        httpStatus: 403,
        message: 'GitHub API 요청 한도(Rate Limit)에 도달했습니다. 잠시 후 다시 시도해 주세요.',
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        status: 'auth_error',
        httpStatus: res.status,
        message: '토큰이 만료되었거나 권한(Contents: Read and write)이 부족합니다.',
      };
    }
    if (!res.ok) {
      return {
        status: 'network_error',
        httpStatus: res.status,
        message: `저장소 확인 실패 (HTTP ${res.status}). 저장소 이름을 확인하세요.`,
      };
    }

    const repoData = await res.json();
    const visibilityNote =
      repoData.private === false
        ? ' (단일 Public 저장소: GitHub Pages 무료 호스팅 가능 · data/ 기록은 공개됩니다)'
        : ' (Private 저장소: 개인 기록 비공개 보호 중)';

    return {
      status: 'ok',
      httpStatus: res.status,
      isPrivate: Boolean(repoData.private),
      message: `${repoData.full_name ?? `${owner}/${repo}`} 연결 확인 완료.${visibilityNote}`,
    };
  } catch (err) {
    return {
      status: 'network_error',
      message: `네트워크 오류: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}

/**
 * PAT-free same-origin read bootstrap for single-repo Public GitHub Pages deployments.
 */
export async function fetchSameOriginMonthFile(yearMonth, fetchImpl = fetch) {
  const path = getMonthlyDataPath(yearMonth);
  try {
    const res = await fetchImpl(`./${path}?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (res.status === 404) return { status: 'not_found', sessions: [] };
    if (!res.ok) return { status: 'error', httpStatus: res.status };
    const parsed = await res.json();
    const sessions = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.sessions)
        ? parsed.sessions
        : [];
    return { status: 'found', sessions };
  } catch {
    return { status: 'error' };
  }
}

export async function fetchRemoteMonthFile(owner, repo, branch, path, pat, fetchImpl = fetch) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}?ref=${encodeURIComponent(branch)}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: buildHeaders(pat),
    cache: 'no-store',
  });

  if (res.status === 404) {
    return { status: 'not_found', httpStatus: 404, sessions: [] };
  }
  if (isRateLimitedResponse(res)) {
    return {
      status: 'rate_limited',
      httpStatus: 403,
      message: 'GitHub API 요청 한도(Rate Limit)가 초과되었습니다. 잠시 후 다시 시도해 주세요.',
    };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      status: 'auth_error',
      httpStatus: res.status,
      message: '토큰이 만료되었거나 접근 권한이 거부되었습니다 (401/403).',
    };
  }
  if (!res.ok) {
    return {
      status: 'error',
      httpStatus: res.status,
      message: `원격 파일 조회 실패 (HTTP ${res.status}).`,
    };
  }

  const data = await res.json();
  if (!data.content) {
    return {
      status: 'error',
      message: '원격 파일이 1MB 제한을 초과해 content가 생략되었습니다.',
    };
  }

  try {
    const decoded = decodeBase64ToUtf8(data.content);
    const parsed = JSON.parse(decoded);
    const sessions = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.sessions)
        ? parsed.sessions
        : [];
    return { status: 'found', httpStatus: 200, sha: data.sha, sessions };
  } catch {
    return {
      status: 'error',
      message: '원격 월별 JSON 파싱에 실패했습니다.',
    };
  }
}

export async function listRemoteDataMonths(config, pat, fetchImpl = fetch) {
  const owner = String(config?.owner || '').trim();
  const repo = String(config?.repo || '').trim();
  const branch = String(config?.branch || 'main').trim() || 'main';
  const cleanPat = String(pat || '').trim();

  if (!owner || !repo || !cleanPat) {
    return { status: 'network_error', months: [], message: '저장소 설정과 PAT를 입력해 주세요.' };
  }
  if (isForbiddenPat(cleanPat)) {
    return { status: 'auth_error', months: [], message: 'Fine-grained PAT(github_pat_...)를 사용해 주세요.' };
  }

  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/data?ref=${encodeURIComponent(branch)}`;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: buildHeaders(cleanPat),
      cache: 'no-store',
    });
    if (res.status === 404) {
      return { status: 'ok', months: [], message: '원격 data/ 폴더가 아직 비어 있습니다.' };
    }
    if (isRateLimitedResponse(res)) {
      return { status: 'rate_limited', months: [], message: 'GitHub API Rate Limit에 도달했습니다.' };
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'auth_error', months: [], message: '토큰 만료 또는 권한 오류(401/403).' };
    }
    if (!res.ok) {
      return { status: 'network_error', months: [], message: `data/ 목록 조회 실패 (HTTP ${res.status}).` };
    }
    const items = await res.json();
    const months = (Array.isArray(items) ? items : [])
      .map((item) => MONTH_FILE_RE.exec(item?.name || '')?.[1])
      .filter((ym) => ym && isValidYearMonth(ym))
      .sort()
      .reverse();
    return { status: 'ok', months, message: `원격 월별 파일 ${months.length}개 확인` };
  } catch (err) {
    return {
      status: 'network_error',
      months: [],
      message: `네트워크 오류: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}

/**
 * Syncs a single KST month (`data/YYYY-MM.json`) with GitHub Contents API.
 */
export async function syncMonthWithGitHub(
  config,
  pat,
  yearMonth,
  localMonthSessions,
  options = {},
) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const owner = String(config?.owner || '').trim();
  const repo = String(config?.repo || '').trim();
  const branch = String(config?.branch || 'main').trim() || 'main';
  const cleanPat = String(pat || '').trim();

  if (!owner || !repo || !cleanPat) {
    return {
      status: 'network_error',
      message: '동기화를 실행하려면 owner, repo, Fine-grained PAT가 필요합니다.',
    };
  }
  if (isForbiddenPat(cleanPat)) {
    return {
      status: 'auth_error',
      message: 'Classic PAT는 사용할 수 없습니다. 단일 저장소 전용 Fine-grained PAT로 교체해 주세요.',
    };
  }

  let path;
  try {
    path = getMonthlyDataPath(yearMonth);
  } catch (err) {
    return {
      status: 'network_error',
      message: err instanceof Error ? err.message : '유효하지 않은 월 형식입니다.',
    };
  }

  let attempt = 0;

  while (attempt <= MAX_CONFLICT_RETRIES) {
    try {
      const remote = await fetchRemoteMonthFile(owner, repo, branch, path, cleanPat, fetchImpl);
      if (remote.status === 'rate_limited') {
        return {
          status: 'rate_limited',
          httpStatus: remote.httpStatus,
          monthPath: path,
          retriesUsed: attempt,
          message: remote.message,
        };
      }
      if (remote.status === 'auth_error') {
        return {
          status: 'auth_error',
          httpStatus: remote.httpStatus,
          monthPath: path,
          retriesUsed: attempt,
          message: remote.message ?? '토큰 만료/권한 오류(401/403).',
        };
      }
      if (remote.status === 'error') {
        return {
          status: 'network_error',
          httpStatus: remote.httpStatus,
          monthPath: path,
          retriesUsed: attempt,
          message: remote.message ?? '원격 저장소 조회 중 오류가 발생했습니다.',
        };
      }

      const remoteSessions = remote.sessions ?? [];
      const merged = mergeRecordsLww(localMonthSessions, remoteSessions);

      // Skip PUT if nothing exists on either side
      if (remote.status === 'not_found' && merged.length === 0) {
        return {
          status: 'ok',
          skippedPut: true,
          monthPath: path,
          mergedSessions: [],
          retriesUsed: attempt,
          syncedAt: Date.now(),
          message: `${path} 기록 없음 (커밋 생략).`,
        };
      }

      // Skip PUT if remote already has identical canonical sessions (zero empty commits!)
      if (
        remote.status === 'found' &&
        canonicalizeSessions(merged) === canonicalizeSessions(remoteSessions)
      ) {
        return {
          status: 'ok',
          skippedPut: true,
          monthPath: path,
          mergedSessions: merged,
          retriesUsed: attempt,
          syncedAt: Date.now(),
          message: `${path} 이미 최신 상태 (변경 없음 · 커밋 생략).`,
        };
      }

      const payloadObj = sanitizeBackupForExport(merged);
      const serialized = JSON.stringify(payloadObj, null, 2);
      const byteLength = getUtf8ByteLength(serialized);

      if (byteLength >= MAX_MONTHLY_FILE_BYTES) {
        return {
          status: 'size_limit_exceeded',
          monthPath: path,
          retriesUsed: attempt,
          message: `${path} 크기가 512 KB 가드를 초과했습니다 (${Math.round(byteLength / 1024)} KB).`,
        };
      }

      const putBody = {
        message: `sync(fasting): update ${path}`,
        content: encodeUtf8ToBase64(serialized),
        branch,
      };
      if (remote.sha) {
        putBody.sha = remote.sha;
      }

      const putUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
      const putRes = await fetchImpl(putUrl, {
        method: 'PUT',
        headers: buildHeaders(cleanPat),
        body: JSON.stringify(putBody),
      });

      if (putRes.ok) {
        return {
          status: 'ok',
          skippedPut: false,
          httpStatus: putRes.status,
          monthPath: path,
          mergedSessions: merged,
          retriesUsed: attempt,
          syncedAt: Date.now(),
          message: `${path} LWW 동기화 완료 (${merged.filter((s) => !s.deleted_at).length}건).`,
        };
      }

      if (isRateLimitedResponse(putRes)) {
        return {
          status: 'rate_limited',
          httpStatus: 403,
          monthPath: path,
          retriesUsed: attempt,
          message: 'GitHub API 요청 한도에 도달했습니다. 잠시 후 다시 시도해 주세요.',
        };
      }

      if (putRes.status === 401 || putRes.status === 403) {
        return {
          status: 'auth_error',
          httpStatus: putRes.status,
          monthPath: path,
          retriesUsed: attempt,
          message: '동기화 쓰기 권한이 거부되었습니다(401/403). Fine-grained PAT 권한을 확인하세요.',
        };
      }

      if (putRes.status === 409 || putRes.status === 422) {
        if (attempt < MAX_CONFLICT_RETRIES) {
          const backoffMs = attempt === 0 ? 300 : 800;
          await sleepImpl(backoffMs);
          attempt += 1;
          continue;
        }
        return {
          status: 'conflict',
          httpStatus: putRes.status,
          monthPath: path,
          retriesUsed: attempt,
          message:
            '409 충돌로 2회 재시도 후 동기화에 실패했습니다. 로컬 데이터는 100% 보존되었습니다.',
        };
      }

      return {
        status: 'network_error',
        httpStatus: putRes.status,
        monthPath: path,
        retriesUsed: attempt,
        message: `동기화 업로드 실패 (HTTP ${putRes.status}). 로컬 데이터는 보존됩니다.`,
      };
    } catch (err) {
      return {
        status: 'network_error',
        monthPath: path,
        retriesUsed: attempt,
        message: `네트워크 오류: ${err instanceof Error ? err.message : '알 수 없는 오류'}.`,
      };
    }
  }

  return {
    status: 'conflict',
    monthPath: path,
    retriesUsed: MAX_CONFLICT_RETRIES,
    message: '충돌 재시도 상한(2회)을 초과했습니다. 로컬 데이터는 보존되었습니다.',
  };
}

/**
 * Resolves target months so cross-month fasts (e.g. Dec 31 -> Jan 2) are never missed:
 * Union of dirtyMonths + current KST month + previous KST month.
 */
export function resolveTargetSyncMonths(dirtyMonths = [], nowMs = Date.now()) {
  const currentMonth = toKstYearMonth(nowMs);
  const prevMonth = getPrevYearMonth(currentMonth);
  const set = new Set([currentMonth, prevMonth]);
  for (const ym of dirtyMonths) {
    if (isValidYearMonth(ym)) set.add(ym);
  }
  return Array.from(set).sort().reverse();
}

export async function syncMonthsBatch(config, pat, months, allLocalSessions, options = {}) {
  const mergedByMonth = {};
  const syncedMonths = [];
  let pushedCount = 0;
  let skippedCount = 0;

  for (const ym of months) {
    const localMonthSessions = allLocalSessions.filter((s) => getSessionYearMonth(s) === ym);
    const res = await syncMonthWithGitHub(config, pat, ym, localMonthSessions, options);
    if (res.status !== 'ok') {
      return {
        ...res,
        syncedMonths,
        mergedByMonth,
      };
    }
    syncedMonths.push(ym);
    mergedByMonth[ym] = res.mergedSessions ?? [];
    if (res.skippedPut) skippedCount += 1;
    else pushedCount += 1;
  }

  return {
    status: 'ok',
    syncedMonths,
    mergedByMonth,
    pushedCount,
    skippedCount,
    syncedAt: Date.now(),
    message:
      pushedCount > 0
        ? `${syncedMonths.join(', ')} 동기화 완료 (커밋 ${pushedCount}건 · 변경없음 ${skippedCount}건).`
        : `${syncedMonths.join(', ')} 모두 이미 최신 상태입니다 (불필요 커밋 생략).`,
  };
}

export async function pullAllRemoteMonths(config, pat, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const listRes = await listRemoteDataMonths(config, pat, fetchImpl);
  if (listRes.status !== 'ok') {
    return { status: listRes.status, sessions: [], months: [], message: listRes.message };
  }

  const owner = String(config.owner).trim();
  const repo = String(config.repo).trim();
  const branch = String(config.branch || 'main').trim() || 'main';
  const cleanPat = String(pat).trim();

  let combined = [];
  for (const ym of listRes.months) {
    const remote = await fetchRemoteMonthFile(
      owner,
      repo,
      branch,
      getMonthlyDataPath(ym),
      cleanPat,
      fetchImpl,
    );
    if (remote.status === 'found' && Array.isArray(remote.sessions)) {
      combined = mergeRecordsLww(combined, remote.sessions);
    } else if (remote.status === 'auth_error' || remote.status === 'rate_limited') {
      return { status: remote.status, sessions: combined, months: listRes.months, message: remote.message };
    }
  }

  return {
    status: 'ok',
    sessions: combined,
    months: listRes.months,
    syncedAt: Date.now(),
    message:
      listRes.months.length > 0
        ? `원격 ${listRes.months.length}개월(${listRes.months.join(', ')})에서 총 ${combined.filter((s) => !s.deleted_at).length}건 불러오기 완료.`
        : '원격 data/ 폴더에 저장된 월별 기록이 아직 없습니다.',
  };
}
