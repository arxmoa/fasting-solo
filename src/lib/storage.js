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

export const DEFAULT_SYNC_REPO = {
  owner: 'arxmoa',
  repo: 'extended-fasting-sync',
  branch: 'main',
};
export const LEGACY_PAT_STORAGE_KEY = 'fasting_solo_gh_pat';

export function loadGhConfig() {
  const detected = detectRepoFromLocation();
  const defaults = {
    owner: detected?.owner ?? DEFAULT_SYNC_REPO.owner,
    repo: DEFAULT_SYNC_REPO.repo,
    branch: DEFAULT_SYNC_REPO.branch,
    pidasOrigin: DEFAULT_PIDAS_ORIGIN,
  };
  try {
    const raw = window.localStorage.getItem(GH_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const rawRepo = typeof parsed.repo === 'string' ? parsed.repo.trim() : '';
    const needsMigration = rawRepo === 'fasting-solo';
    const config = {
      owner: typeof parsed.owner === 'string' && parsed.owner.trim() ? parsed.owner.trim() : defaults.owner,
      repo: needsMigration ? DEFAULT_SYNC_REPO.repo : rawRepo || defaults.repo,
      branch:
        typeof parsed.branch === 'string' && parsed.branch.trim()
          ? parsed.branch.trim()
          : DEFAULT_SYNC_REPO.branch,
      pidasOrigin:
        typeof parsed.pidasOrigin === 'string' && parsed.pidasOrigin.trim()
          ? parsed.pidasOrigin.trim()
          : DEFAULT_PIDAS_ORIGIN,
    };
    if (needsMigration) {
      saveGhConfig(config);
    }
    return config;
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
    const current = window.localStorage.getItem(PAT_STORAGE_KEY);
    if (current) {
      if (window.localStorage.getItem(LEGACY_PAT_STORAGE_KEY) !== null) {
        window.localStorage.removeItem(LEGACY_PAT_STORAGE_KEY);
      }
      return current;
    }
    const legacy = window.localStorage.getItem(LEGACY_PAT_STORAGE_KEY);
    if (legacy !== null) {
      const clean = legacy.trim();
      if (clean) {
        window.localStorage.setItem(PAT_STORAGE_KEY, clean);
      }
      window.localStorage.removeItem(LEGACY_PAT_STORAGE_KEY);
      return clean;
    }
    return '';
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
    window.localStorage.removeItem(LEGACY_PAT_STORAGE_KEY);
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
