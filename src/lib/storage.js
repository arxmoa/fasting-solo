import { detectRepoFromLocation, GH_CONFIG_STORAGE_KEY, PAT_STORAGE_KEY } from './ghSync.js';
import { DEFAULT_PIDAS_ORIGIN } from './pidasBridge.js';

export const SESSIONS_STORAGE_KEY = 'fasting_solo_sessions_v1';
export const DIRTY_MONTHS_KEY = 'fasting_solo_dirty_months_v1';
export const SYNC_PREFS_KEY = 'fasting_solo_sync_prefs_v1';

export function loadSessions() {
  try {
    const raw = window.localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSessions(sessions) {
  try {
    window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadGhConfig() {
  const detected = detectRepoFromLocation();
  const defaults = {
    owner: detected?.owner ?? '',
    repo: detected?.repo ?? '',
    branch: 'main',
    pidasOrigin: DEFAULT_PIDAS_ORIGIN,
  };
  try {
    const raw = window.localStorage.getItem(GH_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      owner: typeof parsed.owner === 'string' && parsed.owner.trim() ? parsed.owner.trim() : defaults.owner,
      repo: typeof parsed.repo === 'string' && parsed.repo.trim() ? parsed.repo.trim() : defaults.repo,
      branch: typeof parsed.branch === 'string' && parsed.branch.trim() ? parsed.branch.trim() : 'main',
      pidasOrigin:
        typeof parsed.pidasOrigin === 'string' && parsed.pidasOrigin.trim()
          ? parsed.pidasOrigin.trim()
          : DEFAULT_PIDAS_ORIGIN,
    };
  } catch {
    return defaults;
  }
}

export function saveGhConfig(config) {
  try {
    window.localStorage.setItem(GH_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore
  }
}

export function loadGhPat() {
  try {
    return window.localStorage.getItem(PAT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveGhPat(pat) {
  try {
    const clean = String(pat || '').trim();
    if (!clean) window.localStorage.removeItem(PAT_STORAGE_KEY);
    else window.localStorage.setItem(PAT_STORAGE_KEY, clean);
  } catch {
    // Ignore
  }
}

export function clearGhPat() {
  try {
    window.localStorage.removeItem(PAT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function loadDirtyMonths() {
  try {
    const raw = window.localStorage.getItem(DIRTY_MONTHS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDirtyMonths(months) {
  try {
    window.localStorage.setItem(DIRTY_MONTHS_KEY, JSON.stringify(Array.from(new Set(months))));
  } catch {
    // Ignore
  }
}

export function loadSyncPrefs() {
  const defaults = { autoSync: false, lastSyncedAt: null };
  try {
    const raw = window.localStorage.getItem(SYNC_PREFS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      autoSync: Boolean(parsed.autoSync),
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return defaults;
  }
}

export function saveSyncPrefs(prefs) {
  try {
    window.localStorage.setItem(SYNC_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore
  }
}
