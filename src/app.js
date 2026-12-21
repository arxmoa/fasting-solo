import {
  activeSubItems,
  createDemoSeedSessions,
  ELECTROLYTE_QUICK_ACTIONS,
  formatDurationHms,
  getElapsedHours,
  getMetabolicStage,
  getNextMetabolicStage,
  REFEED_QUICK_MEALS,
  roundHours1,
  toDatetimeLocalKstValue,
} from './lib/fastingLogic.js';
import {
  buildFastSessionBridgeRecord,
  buildReviewInboxBridgeRecord,
  DEFAULT_PIDAS_ORIGIN,
  planPidasDelivery,
  toKstDate,
  toKstYearMonth,
  triggerJsonDownload,
} from './lib/pidasBridge.js';
import {
  getSessionYearMonth,
  isForbiddenPat,
  mergeRecordsLww,
  PAT_STORAGE_KEY,
  pullAllRemoteMonths,
  resolveTargetSyncMonths,
  sanitizeBackupForExport,
  syncMonthsBatch,
  testGitHubConnection,
} from './lib/ghSync.js';
import {
  clearGhPat,
  loadDirtyMonths,
  loadGhConfig,
  loadGhPat,
  loadSessions,
  loadSyncPrefs,
  saveDirtyMonths,
  saveGhConfig,
  saveGhPat,
  saveSessions,
  saveSyncPrefs,
} from './lib/storage.js';
import {
  renderLedgerView,
  renderRefeedView,
  renderSyncGuideView,
  renderTimerView,
} from './ui/renderers.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 92;
const AUTO_SYNC_DEBOUNCE_MS = 12_000;

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const state = {
  activeTab: 'timer',
  sessions: loadSessions(),
  ghConfig: loadGhConfig(),
  storedPat: loadGhPat(),
  dirtyMonths: loadDirtyMonths(),
  syncPrefs: loadSyncPrefs(),
  nowMs: Date.now(),
  showEndModal: false,
  selectedLedgerId: null,
  refeedSessionId: '',
  snakeLiters: 2,
  ledgerFilter: 'all',
  bridgeTarget: 'module_record',
  inboxKind: 'module_export',
  customReflection: '',
  bridgeStatus: '',
  isSyncing: false,
  syncResult: null,
  backupMessage: '',
  timerForm: {
    customHours: '72',
    mode: 'water_only',
    startOffsetMode: 'now',
    customStartLocal: toDatetimeLocalKstValue(Date.now() - 3_600_000),
    startWeight: '',
    error: '',
  },
  checkInForm: {
    weight: '',
    ketone: '',
    selectedSymptoms: [],
    note: '',
    feedback: '',
  },
};

let autoSyncTimerId = null;
let toastTimerId = null;
let isComposing = false;

const workspaceEl = document.getElementById('workspace');
const toastEl = document.getElementById('toast');

function getActiveSession() {
  return state.sessions.find((s) => !s.deleted_at && s.status === 'active') ?? null;
}

function getPendingRefeedSession() {
  return (
    state.sessions
      .filter((s) => !s.deleted_at && s.status === 'fast_ended' && !s.refeed_completed)
      .sort((a, b) => b.started_at - a.started_at)[0] ?? null
  );
}

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  if (toastTimerId) clearTimeout(toastTimerId);
  toastTimerId = setTimeout(() => {
    toastEl.hidden = true;
  }, 2800);
}

function markMonthDirty(yearMonth) {
  if (!yearMonth) return;
  if (!state.dirtyMonths.includes(yearMonth)) {
    state.dirtyMonths = [...state.dirtyMonths, yearMonth];
    saveDirtyMonths(state.dirtyMonths);
  }
  scheduleAutoSync();
}

function mutateSessions(updater, affectedMonths = []) {
  state.sessions = updater(state.sessions);
  saveSessions(state.sessions);
  for (const ym of affectedMonths) {
    markMonthDirty(ym);
  }
  render();
}

function scheduleAutoSync() {
  if (autoSyncTimerId) clearTimeout(autoSyncTimerId);
  if (!state.syncPrefs.autoSync || !state.storedPat || !state.ghConfig.owner || !state.ghConfig.repo) {
    return;
  }
  autoSyncTimerId = setTimeout(() => {
    if (!state.isSyncing && state.dirtyMonths.length > 0) {
      runSyncNow({ silent: true });
    }
  }, AUTO_SYNC_DEBOUNCE_MS);
}

function updateTopbarChrome() {
  const activeSession = getActiveSession();
  const pendingRefeed = getPendingRefeedSession();

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    const isCur = btn.dataset.nav === state.activeTab;
    btn.classList.toggle('is-active', isCur);
    if (isCur) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  const hasDirty = state.dirtyMonths.length > 0;
  document.querySelectorAll('[data-dirty-indicator]').forEach((dot) => {
    dot.hidden = !hasDirty;
  });

  const syncPill = document.querySelector('[data-sync-pill]');
  const syncLabel = document.querySelector('[data-sync-pill-label]');
  if (syncPill && syncLabel) {
    syncPill.classList.toggle('is-busy', state.isSyncing);
    syncPill.classList.toggle('is-dirty', !state.isSyncing && hasDirty);
    syncPill.classList.toggle(
      'is-error',
      !state.isSyncing &&
        Boolean(state.syncResult) &&
        state.syncResult.status !== 'ok' &&
        state.syncResult.status !== 'idle',
    );
    syncPill.classList.toggle(
      'is-ok',
      !state.isSyncing && !hasDirty && Boolean(state.syncPrefs.lastSyncedAt),
    );
    if (state.isSyncing) syncLabel.textContent = '동기화 중';
    else if (hasDirty) syncLabel.textContent = `미동기화 (${state.dirtyMonths.length})`;
    else if (state.storedPat) syncLabel.textContent = '동기화됨';
    else syncLabel.textContent = '동기화';
  }

  const ctaBtn = document.querySelector('[data-header-cta]');
  if (ctaBtn) {
    ctaBtn.textContent = activeSession
      ? '단식 종료'
      : pendingRefeed && state.activeTab !== 'refeed'
        ? '보식 기록'
        : '새 단식';
  }
}

function render() {
  const viewState = {
    ...state,
    activeSession: getActiveSession(),
    pendingRefeedSession: getPendingRefeedSession(),
  };

  if (state.activeTab === 'timer') {
    workspaceEl.innerHTML = renderTimerView(viewState);
  } else if (state.activeTab === 'refeed') {
    workspaceEl.innerHTML = renderRefeedView(viewState);
  } else if (state.activeTab === 'ledger') {
    workspaceEl.innerHTML = renderLedgerView(viewState);
  } else {
    workspaceEl.innerHTML = renderSyncGuideView(viewState);
  }

  updateTopbarChrome();
}

/**
 * Non-destructive 1-second timer DOM patch so typing Korean in check-in inputs never loses focus.
 */
function tickActiveTimer() {
  const activeSession = getActiveSession();
  if (!activeSession || state.activeTab !== 'timer') return;

  state.nowMs = Date.now();
  const elapsedMs = Math.max(0, state.nowMs - activeSession.started_at);
  const elapsedHours = getElapsedHours(activeSession.started_at, state.nowMs);
  const progressPct = Math.min(
    100,
    Math.round((elapsedHours / Math.max(1, activeSession.target_hours)) * 1000) / 10,
  );

  const stageContainer = workspaceEl.querySelector('[data-timer-stage-id]');
  const currentStage = getMetabolicStage(elapsedHours);
  if (stageContainer && stageContainer.dataset.timerStageId !== currentStage.id) {
    render();
    return;
  }

  const hmsEl = workspaceEl.querySelector('[data-timer-hms]');
  if (hmsEl) hmsEl.textContent = formatDurationHms(elapsedMs);

  const pctEl = workspaceEl.querySelector('[data-timer-pct]');
  if (pctEl) pctEl.textContent = `${progressPct.toFixed(1)}% 달성`;

  const ringEl = workspaceEl.querySelector('[data-timer-ring]');
  if (ringEl) {
    const offset = RING_CIRCUMFERENCE * (1 - Math.min(100, progressPct) / 100);
    ringEl.setAttribute('stroke-dashoffset', String(offset));
  }

  const remainEl = workspaceEl.querySelector('[data-timer-stage-remaining]');
  const nextStage = getNextMetabolicStage(elapsedHours);
  if (remainEl && nextStage) {
    remainEl.textContent = `다음 단계 (${nextStage.title})까지 약 ${Math.max(0.1, roundHours1(nextStage.minHours - elapsedHours))}시간 남음`;
  }
}

function readSyncFormInputsIfPresent() {
  const ownerEl = document.getElementById('gh-owner');
  const repoEl = document.getElementById('gh-repo');
  const branchEl = document.getElementById('gh-branch');
  const originEl = document.getElementById('pidas-origin');
  const patEl = document.getElementById('gh-pat');
  const autoEl = document.getElementById('auto-sync-toggle');

  if (ownerEl && repoEl) {
    state.ghConfig = {
      owner: ownerEl.value.trim(),
      repo: repoEl.value.trim(),
      branch: branchEl?.value.trim() || 'main',
      pidasOrigin: originEl?.value.trim() || DEFAULT_PIDAS_ORIGIN,
    };
    saveGhConfig(state.ghConfig);
  }

  if (autoEl) {
    state.syncPrefs = { ...state.syncPrefs, autoSync: autoEl.checked };
    saveSyncPrefs(state.syncPrefs);
  }

  const typedPat = patEl?.value.trim() || '';
  if (typedPat) {
    if (isForbiddenPat(typedPat)) {
      return { pat: typedPat, rejectedClassic: true };
    }
    saveGhPat(typedPat);
    state.storedPat = typedPat;
    if (patEl) patEl.value = '';
  }

  return { pat: state.storedPat, rejectedClassic: false };
}

async function runSyncNow({ silent = false } = {}) {
  if (state.isSyncing) return;

  const { pat, rejectedClassic } = readSyncFormInputsIfPresent();
  if (rejectedClassic) {
    state.syncResult = {
      status: 'auth_error',
      message: 'Classic PAT(ghp_...)는 보안상 저장할 수 없습니다. Fine-grained PAT(github_pat_...)를 입력해 주세요.',
    };
    render();
    return;
  }

  if (!pat || !state.ghConfig.owner || !state.ghConfig.repo) {
    if (!silent) {
      state.activeTab = 'sync';
      state.syncResult = {
        status: 'network_error',
        message: '저장소(owner/repo)와 Fine-grained PAT를 먼저 설정해 주세요.',
      };
      render();
      showToast('동기화 탭에서 저장소와 PAT를 먼저 연결하세요');
    }
    return;
  }

  state.isSyncing = true;
  updateTopbarChrome();
  if (state.activeTab === 'sync') render();

  const targetMonths = resolveTargetSyncMonths(state.dirtyMonths);
  const res = await syncMonthsBatch(state.ghConfig, pat, targetMonths, state.sessions);

  if (res.status === 'ok') {
    let nextSessions = state.sessions;
    for (const ym of res.syncedMonths) {
      const others = nextSessions.filter((s) => getSessionYearMonth(s) !== ym);
      nextSessions = mergeRecordsLww(others, res.mergedByMonth[ym] || []);
    }
    state.sessions = nextSessions;
    saveSessions(state.sessions);

    state.dirtyMonths = state.dirtyMonths.filter((m) => !res.syncedMonths.includes(m));
    saveDirtyMonths(state.dirtyMonths);

    state.syncPrefs = { ...state.syncPrefs, lastSyncedAt: res.syncedAt };
    saveSyncPrefs(state.syncPrefs);

    state.syncResult = res;
    if (!silent) showToast(res.message);
  } else {
    state.syncResult = res;
    if (!silent) showToast(res.message);
  }

  state.isSyncing = false;
  render();
}

async function runPullAllMonths() {
  if (state.isSyncing) return;
  const { pat, rejectedClassic } = readSyncFormInputsIfPresent();
  if (rejectedClassic) {
    state.syncResult = { status: 'auth_error', message: 'Fine-grained PAT(github_pat_...)를 사용해 주세요.' };
    render();
    return;
  }

  state.isSyncing = true;
  render();

  const res = await pullAllRemoteMonths(state.ghConfig, pat);
  if (res.status === 'ok') {
    state.sessions = mergeRecordsLww(state.sessions, res.sessions);
    saveSessions(state.sessions);
    state.syncPrefs = { ...state.syncPrefs, lastSyncedAt: res.syncedAt };
    saveSyncPrefs(state.syncPrefs);
    showToast(res.message);
  } else {
    showToast(res.message);
  }
  state.syncResult = res;
  state.isSyncing = false;
  render();
}

/**
 * One-click client-side PAT bootstrap via URL hash fragment (#pat=github_pat_...).
 * Hash fragments are never transmitted to servers and are stripped immediately via replaceState.
 */
async function consumeHashPatBootstrap() {
  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length < 2) return;
  const params = new URLSearchParams(rawHash.slice(1));
  const pat = (params.get('pat') || '').trim();
  const owner = (params.get('owner') || '').trim();
  const repo = (params.get('repo') || '').trim();
  const branch = (params.get('branch') || '').trim();

  if (!pat && !owner && !repo) return;

  // Strip sensitive hash from address bar immediately
  try {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  } catch {
    // Ignore history API errors
  }

  if (owner || repo || branch) {
    state.ghConfig = {
      ...state.ghConfig,
      owner: owner || state.ghConfig.owner,
      repo: repo || state.ghConfig.repo,
      branch: branch || state.ghConfig.branch || 'main',
    };
    saveGhConfig(state.ghConfig);
  }

  if (!pat) {
    render();
    return;
  }

  state.activeTab = 'sync';
  if (isForbiddenPat(pat)) {
    state.syncResult = {
      status: 'auth_error',
      message: 'Classic PAT(ghp_...)는 보안상 차단됩니다. Fine-grained PAT(github_pat_...)를 사용해 주세요.',
    };
    render();
    return;
  }

  state.isSyncing = true;
  render();

  const conn = await testGitHubConnection(state.ghConfig, pat);
  state.syncResult = conn;
  state.isSyncing = false;

  if (conn.status === 'ok') {
    saveGhPat(pat);
    state.storedPat = pat;
    render();
    showToast('토큰 자동 주입 및 저장소 연결 완료!');
    await runSyncNow();
  } else {
    render();
    showToast('토큰 연결 확인 실패 — 토큰이 저장되지 않았습니다');
  }
}

function getSelectedLedgerSession() {
  const activeAll = state.sessions
    .filter((s) => !s.deleted_at)
    .sort((a, b) => b.started_at - a.started_at);
  const visible =
    state.ledgerFilter === 'fast_ended'
      ? activeAll.filter((s) => s.status === 'fast_ended' || (!s.refeed_completed && s.status !== 'active'))
      : state.ledgerFilter === 'completed'
        ? activeAll.filter((s) => s.refeed_completed || s.status === 'completed')
        : activeAll;
  return visible.find((s) => s.id === state.selectedLedgerId) ?? visible[0] ?? null;
}

function getCurrentBridgePlan() {
  const session = getSelectedLedgerSession();
  if (!session) return null;
  const envelope =
    state.bridgeTarget === 'module_record'
      ? buildFastSessionBridgeRecord(session)
      : buildReviewInboxBridgeRecord(session, {
          kind: state.inboxKind,
          customNote: state.customReflection.trim() || undefined,
        });
  try {
    return {
      session,
      envelope,
      plan: planPidasDelivery(envelope, state.ghConfig.pidasOrigin || DEFAULT_PIDAS_ORIGIN),
    };
  } catch {
    return null;
  }
}

// Global Click Delegation
document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === 'nav-tab') {
    state.activeTab = btn.dataset.tab;
    state.bridgeStatus = '';
    render();
    return;
  }

  if (action === 'quick-sync') {
    await runSyncNow();
    return;
  }

  if (action === 'header-cta') {
    const active = getActiveSession();
    const pending = getPendingRefeedSession();
    if (active) {
      state.activeTab = 'timer';
      state.showEndModal = true;
    } else if (pending && state.activeTab !== 'refeed') {
      state.activeTab = 'refeed';
    } else {
      state.activeTab = 'timer';
    }
    render();
    return;
  }

  if (action === 'open-refeed') {
    state.activeTab = 'refeed';
    render();
    return;
  }

  if (action === 'open-bridge') {
    if (btn.dataset.id) state.selectedLedgerId = btn.dataset.id;
    state.activeTab = 'ledger';
    state.bridgeStatus = '';
    render();
    return;
  }

  if (action === 'select-preset') {
    state.timerForm.customHours = String(btn.dataset.hours);
    state.timerForm.error = '';
    render();
    return;
  }

  if (action === 'select-mode') {
    state.timerForm.mode = btn.dataset.mode;
    render();
    return;
  }

  if (action === 'select-start-offset') {
    state.timerForm.startOffsetMode = btn.dataset.offset;
    if (btn.dataset.offset === 'custom') {
      state.timerForm.customStartLocal = toDatetimeLocalKstValue(Date.now() - 3_600_000);
    }
    render();
    return;
  }

  if (action === 'open-end-modal') {
    state.showEndModal = true;
    render();
    return;
  }

  if (action === 'close-end-modal') {
    state.showEndModal = false;
    render();
    return;
  }

  if (action === 'add-electrolyte') {
    const active = getActiveSession();
    const quick = ELECTROLYTE_QUICK_ACTIONS.find((a) => a.id === btn.dataset.quickId);
    if (!active || !quick) return;
    const now = Date.now();
    const fullEntry = { ...quick.entry, id: makeId('el'), at: now, updated_at: now, deleted_at: null };
    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === active.id
            ? { ...s, electrolytes: [...(s.electrolytes || []), fullEntry], updated_at: now }
            : s,
        ),
      [getSessionYearMonth(active)],
    );
    showToast(`${quick.buttonLabel} 기록됨`);
    return;
  }

  if (action === 'remove-electrolyte') {
    const active = getActiveSession();
    const entryId = btn.dataset.entryId;
    if (!active || !entryId) return;
    const now = Date.now();
    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === active.id
            ? {
                ...s,
                electrolytes: (s.electrolytes || []).map((e) =>
                  e.id === entryId ? { ...e, deleted_at: now, updated_at: now } : e,
                ),
                updated_at: now,
              }
            : s,
        ),
      [getSessionYearMonth(active)],
    );
    return;
  }

  if (action === 'toggle-symptom') {
    const code = btn.dataset.code;
    const wEl = document.getElementById('checkin-weight');
    const kEl = document.getElementById('checkin-ketone');
    const nEl = document.getElementById('checkin-note');
    if (wEl) state.checkInForm.weight = wEl.value;
    if (kEl) state.checkInForm.ketone = kEl.value;
    if (nEl) state.checkInForm.note = nEl.value;

    const list = state.checkInForm.selectedSymptoms;
    state.checkInForm.selectedSymptoms = list.includes(code)
      ? list.filter((c) => c !== code)
      : [...list, code];
    render();
    return;
  }

  if (action === 'add-quick-refeed') {
    const sessionId = btn.dataset.sessionId;
    const meal = REFEED_QUICK_MEALS[Number(btn.dataset.mealIdx)];
    const target = state.sessions.find((s) => s.id === sessionId);
    if (!target || !meal) return;
    const now = Date.now();
    const fullMeal = {
      id: makeId('rf'),
      at: now,
      stage: meal.stage,
      name: meal.name,
      portion: meal.portion,
      tolerance: 'good',
      updated_at: now,
      deleted_at: null,
    };
    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? { ...s, refeed_meals: [...(s.refeed_meals || []), fullMeal], updated_at: now }
            : s,
        ),
      [getSessionYearMonth(target)],
    );
    showToast(`${meal.name} 보식 기록됨`);
    return;
  }

  if (action === 'remove-refeed') {
    const { sessionId, mealId } = btn.dataset;
    const target = state.sessions.find((s) => s.id === sessionId);
    if (!target || !mealId) return;
    const now = Date.now();
    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                refeed_meals: (s.refeed_meals || []).map((m) =>
                  m.id === mealId ? { ...m, deleted_at: now, updated_at: now } : m,
                ),
                updated_at: now,
              }
            : s,
        ),
      [getSessionYearMonth(target)],
    );
    return;
  }

  if (action === 'complete-refeed') {
    const sessionId = btn.dataset.sessionId;
    const target = state.sessions.find((s) => s.id === sessionId);
    if (!target) return;
    const now = Date.now();
    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? {
                ...s,
                status: 'completed',
                refeed_completed: true,
                refeed_completed_at: now,
                updated_at: now,
              }
            : s,
        ),
      [getSessionYearMonth(target)],
    );
    showToast('보식 완료 처리되었습니다');
    return;
  }

  if (action === 'set-snake-liters') {
    state.snakeLiters = Number(btn.dataset.liters) || 2;
    render();
    return;
  }

  if (action === 'ledger-filter') {
    state.ledgerFilter = btn.dataset.filter;
    render();
    return;
  }

  if (action === 'select-ledger-session') {
    state.selectedLedgerId = btn.dataset.id;
    state.bridgeStatus = '';
    render();
    return;
  }

  if (action === 'soft-delete-session') {
    const id = btn.dataset.id;
    const target = state.sessions.find((s) => s.id === id);
    if (!target) return;
    const now = Date.now();
    mutateSessions(
      (prev) => prev.map((s) => (s.id === id ? { ...s, deleted_at: now, updated_at: now } : s)),
      [getSessionYearMonth(target)],
    );
    showToast('세션이 삭제(Soft Delete)되었습니다');
    return;
  }

  if (action === 'set-bridge-target') {
    state.bridgeTarget = btn.dataset.target;
    state.bridgeStatus = '';
    render();
    return;
  }

  if (action === 'set-inbox-kind') {
    state.inboxKind = btn.dataset.kind;
    render();
    return;
  }

  if (action === 'send-pidas') {
    const bundle = getCurrentBridgePlan();
    if (!bundle) return;
    const { session, plan } = bundle;
    const stage = session.refeed_completed ? 'completed' : 'fast_ended';
    const now = Date.now();

    if (state.bridgeTarget === 'module_record') {
      mutateSessions(
        (prev) =>
          prev.map((s) =>
            s.id === session.id
              ? { ...s, pidas_last_sent_stage: stage, pidas_last_sent_at: now, updated_at: now }
              : s,
          ),
        [getSessionYearMonth(session)],
      );
    }

    if (plan.mode === 'url') {
      state.bridgeStatus = `P-IDAS /import URL 전송 준비 완료 (${plan.encodedLength}자 / 4,000자 상한 이내).`;
      render();
      return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(plan.json);
        state.bridgeStatus = '4,000자 초과로 클립보드에 자동 복사했습니다. P-IDAS /import에 붙여넣기 하세요.';
        render();
        return;
      }
    } catch {
      // Fall back to file download
    }
    triggerJsonDownload(plan.json, plan.fileName);
    state.bridgeStatus = `4,000자 초과로 ${plan.fileName} 파일로 자동 다운로드했습니다.`;
    render();
    return;
  }

  if (action === 'copy-bridge-json') {
    const bundle = getCurrentBridgePlan();
    if (!bundle) return;
    try {
      await navigator.clipboard.writeText(bundle.plan.json);
      state.bridgeStatus = 'pidas-bridge/v1 JSON이 클립보드에 복사되었습니다.';
    } catch {
      state.bridgeStatus = '클립보드 권한이 차단되어 .json 다운로드를 이용해 주세요.';
    }
    render();
    return;
  }

  if (action === 'download-bridge-json') {
    const bundle = getCurrentBridgePlan();
    if (!bundle) return;
    triggerJsonDownload(bundle.plan.json, bundle.plan.fileName);
    state.bridgeStatus = `${bundle.plan.fileName} 다운로드 완료.`;
    render();
    return;
  }

  if (action === 'test-gh-connection') {
    const { pat, rejectedClassic } = readSyncFormInputsIfPresent();
    if (rejectedClassic) {
      state.syncResult = { status: 'auth_error', message: 'Classic PAT(ghp_...)는 차단됩니다.' };
      render();
      return;
    }
    state.isSyncing = true;
    render();
    state.syncResult = await testGitHubConnection(state.ghConfig, pat);
    state.isSyncing = false;
    render();
    return;
  }

  if (action === 'sync-now') {
    await runSyncNow();
    return;
  }

  if (action === 'pull-all-months') {
    await runPullAllMonths();
    return;
  }

  if (action === 'copy-mobile-url') {
    const pat = String(state.storedPat || '').trim();
    if (!pat) {
      state.syncResult = {
        status: 'auth_error',
        message: '저장된 Fine-grained PAT가 없어 모바일 연결 URL을 복사할 수 없습니다. 먼저 설정·토큰 저장을 완료해 주세요.',
      };
      showToast('먼저 Fine-grained PAT를 저장해 주세요');
      render();
      return;
    }
    if (isForbiddenPat(pat)) {
      state.syncResult = {
        status: 'auth_error',
        message: 'Classic PAT(ghp_...)는 복사할 수 없습니다. Fine-grained PAT(github_pat_...)를 사용해 주세요.',
      };
      render();
      return;
    }
    const params = new URLSearchParams({
      pat,
      owner: state.ghConfig.owner || 'arxmoa',
      repo: state.ghConfig.repo || 'extended-fasting-sync',
      branch: state.ghConfig.branch || 'main',
    });
    const mobileUrl = `${window.location.origin}${window.location.pathname}#${params.toString()}`;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(mobileUrl);
      state.syncResult = {
        status: 'ok',
        message: '모바일 연결 URL이 클립보드에 복사되었습니다. 개인 기기 전송 후 기록 삭제 권장.',
      };
      showToast('모바일 연결 URL 복사됨 (개인 기기 전송 후 기록 삭제 권장)');
    } catch {
      state.syncResult = {
        status: 'network_error',
        message: '클립보드 권한이 차단되어 모바일 연결 URL을 복사할 수 없습니다.',
      };
      showToast('클립보드 복사 실패 — 브라우저 권한을 확인하세요');
    }
    render();
    return;
  }

  if (action === 'clear-pat') {
    clearGhPat();
    state.storedPat = '';
    state.syncResult = { status: 'idle', message: '브라우저에 보관된 GitHub PAT가 즉시 삭제되었습니다.' };
    render();
    showToast('PAT가 삭제되었습니다');
    return;
  }

  if (action === 'export-backup') {
    const safeBackup = sanitizeBackupForExport(state.sessions);
    const json = JSON.stringify(safeBackup, null, 2);
    const fileName = `fasting-solo-backup-${toKstDate()}.json`;
    triggerJsonDownload(json, fileName);
    state.backupMessage = `${fileName} 백업 완료 (PAT 시크릿은 절대 포함되지 않습니다).`;
    render();
    return;
  }

  if (action === 'trigger-import') {
    document.getElementById('backup-file-input')?.click();
    return;
  }

  if (action === 'load-demo-seed') {
    const seeds = createDemoSeedSessions();
    const months = Array.from(new Set(seeds.map(getSessionYearMonth)));
    mutateSessions((prev) => mergeRecordsLww(prev, seeds), months);
    state.backupMessage = '샘플 단식 기록 2건이 병합 추가되었습니다.';
    showToast('샘플 2건이 추가되었습니다');
    render();
  }
});

// Form Submit Delegation
document.addEventListener('submit', (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;

  if (form.id === 'start-fast-form') {
    event.preventDefault();
    const hoursVal = Number(document.getElementById('custom-hours')?.value);
    const weightRaw = document.getElementById('start-weight')?.value?.trim() || '';
    const customStartRaw = document.getElementById('custom-start-local')?.value || '';

    state.timerForm.customHours = String(document.getElementById('custom-hours')?.value || '72');
    state.timerForm.startWeight = weightRaw;
    if (customStartRaw) state.timerForm.customStartLocal = customStartRaw;

    if (!Number.isFinite(hoursVal) || hoursVal < 4 || hoursVal > 336) {
      state.timerForm.error = '목표 시간은 4시간 이상 336시간(14일) 이하로 입력해 주세요.';
      render();
      return;
    }

    let startedAt = Date.now();
    if (state.timerForm.startOffsetMode === 'custom') {
      const parsedMs = Date.parse(`${customStartRaw}:00+09:00`);
      if (Number.isNaN(parsedMs) || parsedMs > Date.now() + 60_000) {
        state.timerForm.error = '올바른 과거 시작 시각(KST)을 선택해 주세요.';
        render();
        return;
      }
      startedAt = parsedMs;
    }

    const parsedWeight = weightRaw ? Number(weightRaw) : undefined;
    if (parsedWeight !== undefined && (!Number.isFinite(parsedWeight) || parsedWeight < 25 || parsedWeight > 250)) {
      state.timerForm.error = '체중은 25kg ~ 250kg 범위로 입력해 주세요.';
      render();
      return;
    }

    const now = Date.now();
    const newSession = {
      id: makeId('fast'),
      started_at: startedAt,
      ended_at: null,
      target_hours: Math.round(hoursVal),
      mode: state.timerForm.mode,
      status: 'active',
      start_weight_kg: parsedWeight,
      electrolytes: [],
      check_ins: [],
      refeed_completed: false,
      refeed_completed_at: null,
      refeed_meals: [],
      note: '',
      updated_at: now,
      deleted_at: null,
    };

    state.timerForm.error = '';
    state.nowMs = now;
    mutateSessions((prev) => [newSession, ...prev], [toKstYearMonth(startedAt)]);
    showToast(`${Math.round(hoursVal)}시간 단식을 시작했습니다`);
    return;
  }

  if (form.id === 'end-fast-form') {
    event.preventDefault();
    const active = getActiveSession();
    if (!active) return;
    const now = Date.now();
    const elapsedHours = getElapsedHours(active.started_at, now);
    const weightRaw = document.getElementById('end-weight')?.value?.trim() || '';
    const noteRaw = document.getElementById('end-note')?.value?.trim() || '';
    const weightVal = weightRaw ? Number(weightRaw) : undefined;

    state.showEndModal = false;
    state.selectedLedgerId = active.id;
    state.activeTab = 'ledger';

    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === active.id
            ? {
                ...s,
                ended_at: now,
                status: 'fast_ended',
                end_weight_kg: Number.isFinite(weightVal) ? weightVal : s.end_weight_kg,
                note: noteRaw || `${roundHours1(elapsedHours)}시간 단식 종료, 보식 단계로 전환`,
                updated_at: now,
              }
            : s,
        ),
      [getSessionYearMonth(active)],
    );
    showToast('단식이 종료되었습니다. 보식과 P-IDAS 전송을 진행하세요.');
    return;
  }

  if (form.id === 'checkin-form') {
    event.preventDefault();
    const active = getActiveSession();
    if (!active) return;

    const wRaw = document.getElementById('checkin-weight')?.value?.trim() || '';
    const kRaw = document.getElementById('checkin-ketone')?.value?.trim() || '';
    const nRaw = document.getElementById('checkin-note')?.value?.trim() || '';
    const weightVal = wRaw ? Number(wRaw) : undefined;
    const ketoneVal = kRaw ? Number(kRaw) : undefined;

    if (
      weightVal === undefined &&
      ketoneVal === undefined &&
      state.checkInForm.selectedSymptoms.length === 0 &&
      !nRaw
    ) {
      state.checkInForm.feedback = '체중, 케톤 수치, 증상 또는 메모 중 하나 이상 입력해 주세요.';
      render();
      return;
    }

    const now = Date.now();
    const entry = {
      id: makeId('ci'),
      at: now,
      weight_kg: Number.isFinite(weightVal) ? weightVal : undefined,
      ketone_mmol: Number.isFinite(ketoneVal) ? ketoneVal : undefined,
      symptoms: [...state.checkInForm.selectedSymptoms],
      note: nRaw || undefined,
      updated_at: now,
      deleted_at: null,
    };

    state.checkInForm = {
      weight: '',
      ketone: '',
      selectedSymptoms: [],
      note: '',
      feedback: '컨디션 체크인이 저장되었습니다.',
    };

    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === active.id
            ? {
                ...s,
                check_ins: [...(s.check_ins || []), entry],
                end_weight_kg: entry.weight_kg ?? s.end_weight_kg,
                updated_at: now,
              }
            : s,
        ),
      [getSessionYearMonth(active)],
    );
    showToast('컨디션 체크인 저장됨');
    return;
  }

  if (form.id === 'custom-refeed-form') {
    event.preventDefault();
    const sessionId = form.dataset.sessionId;
    const target = state.sessions.find((s) => s.id === sessionId);
    const mealName = document.getElementById('meal-name')?.value?.trim() || '';
    const mealStage = Number(document.getElementById('meal-stage')?.value) || 1;
    const mealTolerance = document.getElementById('meal-tolerance')?.value || 'good';
    if (!target || !mealName) {
      showToast('보식 메뉴 이름을 입력해 주세요');
      return;
    }

    const now = Date.now();
    const fullMeal = {
      id: makeId('rf'),
      at: now,
      stage: mealStage,
      name: mealName,
      tolerance: mealTolerance,
      updated_at: now,
      deleted_at: null,
    };
    mutateSessions(
      (prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? { ...s, refeed_meals: [...(s.refeed_meals || []), fullMeal], updated_at: now }
            : s,
        ),
      [getSessionYearMonth(target)],
    );
    showToast(`${mealName} 보식 추가됨`);
    return;
  }

  if (form.id === 'sync-config-form') {
    event.preventDefault();
    const { rejectedClassic } = readSyncFormInputsIfPresent();
    if (rejectedClassic) {
      state.syncResult = {
        status: 'auth_error',
        message: 'Classic PAT(ghp_...)는 보안상 저장할 수 없습니다. Fine-grained PAT(github_pat_...)를 사용해 주세요.',
      };
    } else {
      state.syncResult = {
        status: 'ok',
        message: `설정이 저장되었습니다. PAT는 브라우저 키(${PAT_STORAGE_KEY})에만 격리 보관됩니다.`,
      };
      showToast('동기화 설정 저장됨');
    }
    render();
  }
});

// Change & Input Delegation (Korean IME-safe)
document.addEventListener('compositionstart', () => {
  isComposing = true;
});
document.addEventListener('compositionend', () => {
  isComposing = false;
});

document.addEventListener('change', (event) => {
  const el = event.target;
  if (!(el instanceof HTMLElement)) return;

  if (el.id === 'refeed-session-select') {
    state.refeedSessionId = el.value;
    render();
    return;
  }

  if (el.id === 'auto-sync-toggle') {
    state.syncPrefs = { ...state.syncPrefs, autoSync: el.checked };
    saveSyncPrefs(state.syncPrefs);
    showToast(el.checked ? '자동 백그라운드 동기화 켜짐 (12초 디바운스)' : '자동 동기화 꺼짐');
    if (el.checked && state.dirtyMonths.length > 0) scheduleAutoSync();
    return;
  }

  if (el.id === 'backup-file-input') {
    const file = el.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const imported = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.sessions)
            ? parsed.sessions
            : null;
        if (!imported) {
          state.backupMessage = '유효한 단식 백업 JSON 형식이 아닙니다.';
          render();
          return;
        }
        const months = Array.from(new Set(imported.map(getSessionYearMonth)));
        mutateSessions((prev) => mergeRecordsLww(prev, imported), months);
        state.backupMessage = `로컬 백업 ${imported.length}건을 LWW + 하위 배열 합집합 규칙으로 병합 복원했습니다.`;
        showToast(`백업 ${imported.length}건 복원 완료`);
        render();
      } catch {
        state.backupMessage = 'JSON 파일을 읽는 중 오류가 발생했습니다.';
        render();
      } finally {
        el.value = '';
      }
    };
    reader.readAsText(file);
  }
});

document.addEventListener('input', (event) => {
  const el = event.target;
  if (!(el instanceof HTMLElement)) return;

  if (el.id === 'review-note') {
    state.customReflection = el.value;
    if (isComposing) return;
    const bundle = getCurrentBridgePlan();
    const pre = workspaceEl.querySelector('[data-bridge-preview]');
    if (bundle && pre) {
      pre.textContent = JSON.stringify(bundle.envelope, null, 2);
    }
  }
});

// Keyboard Shortcuts (Alt+1..4 for tabs)
document.addEventListener('keydown', (event) => {
  if (!event.altKey || event.ctrlKey || event.metaKey) return;
  const map = { '1': 'timer', '2': 'refeed', '3': 'ledger', '4': 'sync' };
  const target = map[event.key];
  if (target) {
    event.preventDefault();
    state.activeTab = target;
    render();
  }
});

// Visibility-change pull when auto-sync is enabled
document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'visible' &&
    state.syncPrefs.autoSync &&
    state.storedPat &&
    state.ghConfig.owner &&
    state.ghConfig.repo &&
    !state.isSyncing
  ) {
    runSyncNow({ silent: true });
  }
});

// Register Service Worker for PWA offline shell
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial Render + 1-Click Hash PAT Bootstrap + 1-Second Live Tick
render();
consumeHashPatBootstrap();
window.setInterval(tickActiveTimer, 1000);
