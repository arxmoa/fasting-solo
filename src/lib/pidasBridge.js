import {
  activeSubItems,
  calculateElectrolyteTotals,
  FASTING_MODE_META,
  formatKstDisplayDateTime,
  getElapsedHours,
  roundHours1,
} from './fastingLogic.js';

export const PIDAS_BRIDGE_VERSION = 'pidas-bridge/v1';
export const MODULE_ID = 'extended-fasting';
export const MODULE_TITLE = '장기 단식 트래커';
export const MODULE_ICON = 'flame';
export const DEFAULT_PIDAS_ORIGIN = 'https://pidas-app.anjaeyn.workers.dev';
export const MAX_URL_PARAM_CHARS = 4000;
export const MAX_PAYLOAD_UTF8_BYTES = 65536; // 64 KiB
export const MAX_RAW_UTF8_BYTES = 262144; // 256 KiB

const MODULE_ID_REGEX = /^[a-z][a-z0-9-]{1,39}$/;
const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function toKstDate(epochMs = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(epochMs));
}

export function toKstYearMonth(epochMs = Date.now()) {
  return toKstDate(epochMs).slice(0, 7);
}

export function getPrevYearMonth(yearMonth) {
  const [yStr, mStr] = String(yearMonth).split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) {
    return toKstYearMonth(Date.now());
  }
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  return `${String(prevY).padStart(4, '0')}-${String(prevM).padStart(2, '0')}`;
}

export function formatKstIsoMinute(epochMs) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(epochMs));

  const map = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}+09:00`;
}

export function buildSessionIdempotencyKey(startedAtMs) {
  return `fast_session:${formatKstIsoMinute(startedAtMs)}`;
}

export function buildReviewIdempotencyKey(startedAtMs) {
  return `fast_review:${formatKstIsoMinute(startedAtMs)}`;
}

export function getUtf8ByteLength(text) {
  return new TextEncoder().encode(text).byteLength;
}

export function encodeUtf8ToBase64Chunked(text) {
  const bytes = new TextEncoder().encode(text);
  const CHUNK = 16384;
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    bin += String.fromCharCode(...slice);
  }
  return btoa(bin);
}

export function toBase64Url(text) {
  return encodeUtf8ToBase64Chunked(text)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function sanitizeMarkdownNoYamlId(markdown) {
  const trimmed = String(markdown || '').trim();
  if (!trimmed.startsWith('---')) return trimmed;
  const endIdx = trimmed.indexOf('\n---', 3);
  if (endIdx === -1) return trimmed;
  const frontmatter = trimmed.slice(3, endIdx);
  const body = trimmed.slice(endIdx + 4);
  const cleanedFm = frontmatter
    .split('\n')
    .filter((line) => !/^\s*id\s*:/i.test(line))
    .join('\n')
    .trim();
  if (!cleanedFm) return body.trim();
  return `---\n${cleanedFm}\n---\n${body.trim()}`;
}

export function hasForbiddenYamlId(markdown) {
  const trimmed = String(markdown || '').trim();
  if (!trimmed.startsWith('---')) return false;
  const endIdx = trimmed.indexOf('\n---', 3);
  if (endIdx === -1) return false;
  const frontmatter = trimmed.slice(3, endIdx);
  return /^\s*id\s*:/im.test(frontmatter);
}

export function buildFastSessionBridgeRecord(session, nowMs = Date.now()) {
  const endMs = session.ended_at ?? nowMs;
  const actualHours = roundHours1(getElapsedHours(session.started_at, endMs));
  const totals = calculateElectrolyteTotals(session);
  const effectiveStatus = session.refeed_completed
    ? 'completed'
    : session.status === 'active'
      ? 'fast_ended'
      : session.status;

  const refeedMeals = activeSubItems(session.refeed_meals);

  const payload = {
    type: 'fast_session',
    mode: session.mode,
    started_at: session.started_at,
    ended_at: endMs,
    target_hours: session.target_hours,
    actual_hours: actualHours,
    status: effectiveStatus,
    refeed_completed: Boolean(session.refeed_completed),
    electrolytes_count: totals.count,
    electrolytes_summary: {
      sodium_g: totals.sodium_g,
      potassium_g: totals.potassium_g,
      magnesium_mg: totals.magnesium_mg,
      water_ml: totals.water_ml,
    },
    note: (session.note || '').trim() || `${actualHours}시간 단식 기록`,
  };

  if (typeof session.start_weight_kg === 'number') {
    payload.start_weight_kg = session.start_weight_kg;
  }
  if (typeof session.end_weight_kg === 'number') {
    payload.end_weight_kg = session.end_weight_kg;
  }
  if (refeedMeals.length > 0) {
    payload.refeed_meals = refeedMeals.map((m) => m.name);
  }

  return {
    version: PIDAS_BRIDGE_VERSION,
    target: 'module_record',
    module_id: MODULE_ID,
    module_title: MODULE_TITLE,
    module_icon: MODULE_ICON,
    local_date: toKstDate(endMs),
    schema_ver: 1,
    idempotency_key: buildSessionIdempotencyKey(session.started_at),
    payload,
  };
}

export function buildReviewInboxBridgeRecord(session, options = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const endMs = session.ended_at ?? nowMs;
  const actualHours = roundHours1(getElapsedHours(session.started_at, endMs));
  const totals = calculateElectrolyteTotals(session);
  const modeLabel = (FASTING_MODE_META[session.mode] || FASTING_MODE_META.water_only).label;
  const refeedMeals = activeSubItems(session.refeed_meals);

  const lines = [
    `## ${actualHours}시간 단식 ${session.refeed_completed ? '& 보식 완료 ' : ''}기록`,
    '',
    `- 기간: ${formatKstDisplayDateTime(session.started_at)} ~ ${formatKstDisplayDateTime(endMs)} (KST)`,
    `- 방식 / 목표: ${modeLabel} · 목표 ${session.target_hours}시간 / 실제 ${actualHours}시간`,
    `- 전해질 보충: 총 ${totals.count}회 (나트륨 ${totals.sodium_g}g · 칼륨 ${totals.potassium_g}g · 마그네슘 ${totals.magnesium_mg}mg · 수분 ${totals.water_ml}ml)`,
  ];

  if (typeof session.start_weight_kg === 'number' || typeof session.end_weight_kg === 'number') {
    const delta =
      typeof session.start_weight_kg === 'number' && typeof session.end_weight_kg === 'number'
        ? ` (${(session.end_weight_kg - session.start_weight_kg).toFixed(1)}kg)`
        : '';
    lines.push(
      `- 체중: ${session.start_weight_kg ?? '-'}kg → ${session.end_weight_kg ?? '-'}kg${delta}`,
    );
  }

  if (refeedMeals.length > 0) {
    lines.push(`- 보식: ${refeedMeals.map((m) => m.name).join(', ')}`);
  }

  const reflection = (options.customNote ?? session.reflection_md ?? session.note ?? '').trim();
  if (reflection) {
    lines.push(`- 소감: ${reflection}`);
  }

  const tags = Array.from(
    new Set(['fasting', 'health', 'review', ...(options.extraTags ?? [])]),
  ).slice(0, 100);

  return {
    version: PIDAS_BRIDGE_VERSION,
    target: 'inbox_item',
    module_id: MODULE_ID,
    local_date: toKstDate(endMs),
    idempotency_key: buildReviewIdempotencyKey(session.started_at),
    payload: {
      kind: options.kind ?? 'module_export',
      tags,
      body_md: sanitizeMarkdownNoYamlId(lines.join('\n')),
    },
  };
}

export function validateBridgeRecord(record) {
  const errors = [];

  if (record.version !== PIDAS_BRIDGE_VERSION) {
    errors.push('version은 반드시 pidas-bridge/v1 이어야 합니다.');
  }
  if (!MODULE_ID_REGEX.test(record.module_id || '')) {
    errors.push('module_id는 소문자 kebab-case(2~40자) 규약을 따라야 합니다.');
  }
  if (record.target === 'module_record' && !LOCAL_DATE_REGEX.test(record.local_date || '')) {
    errors.push('module_record에는 KST 기준 YYYY-MM-DD 형식의 local_date가 필수입니다.');
  }
  if (!String(record.idempotency_key || '').trim() || String(record.idempotency_key).length > 120) {
    errors.push('idempotency_key는 1~120자 비공백 문자열이어야 합니다.');
  }

  const rawJson = JSON.stringify(record);
  const rawBytes = getUtf8ByteLength(rawJson);
  const payloadJson = JSON.stringify(record.payload);
  const payloadBytes = getUtf8ByteLength(payloadJson);
  const encodedUrlChars = toBase64Url(rawJson).length;

  if (rawBytes > MAX_RAW_UTF8_BYTES) {
    errors.push(`원시 JSON 크기가 256 KiB 상한을 초과했습니다 (${rawBytes} B).`);
  }

  if (record.target === 'module_record') {
    if (typeof record.payload !== 'object' || record.payload === null || Array.isArray(record.payload)) {
      errors.push('module_record payload는 순수 JSON 객체여야 합니다.');
    }
    if (typeof record.payload?.type !== 'string' || !record.payload.type.trim()) {
      errors.push('module_record payload.type 키가 필수입니다.');
    }
    if (payloadBytes > MAX_PAYLOAD_UTF8_BYTES) {
      errors.push(`module_record payload가 64 KiB(65,536 B) 상한을 초과했습니다 (${payloadBytes} B).`);
    }
  } else {
    const body = record.payload?.body_md;
    if (!body || !body.trim() || body.length > 100_000) {
      errors.push('inbox_item body_md는 1~100,000자 비공백 문자열이어야 합니다.');
    }
    if (hasForbiddenYamlId(body)) {
      errors.push('inbox_item body_md YAML frontmatter에는 id: 키를 포함할 수 없습니다.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    payloadBytes,
    rawBytes,
    encodedUrlChars,
    withinUrlLimit: encodedUrlChars <= MAX_URL_PARAM_CHARS,
  };
}

export function planPidasDelivery(bridgeObj, pidasOrigin = DEFAULT_PIDAS_ORIGIN) {
  const validation = validateBridgeRecord(bridgeObj);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }
  const cleanOrigin = String(pidasOrigin || '').trim().replace(/\/+$/, '') || DEFAULT_PIDAS_ORIGIN;
  const json = JSON.stringify(bridgeObj);
  const encoded = toBase64Url(json);
  const baseImportUrl = `${cleanOrigin}/import`;
  const withinUrl = encoded.length <= MAX_URL_PARAM_CHARS;

  return {
    mode: withinUrl ? 'url' : 'clipboard_or_file',
    importUrl: withinUrl ? `${baseImportUrl}?import=${encoded}` : baseImportUrl,
    baseImportUrl,
    encodedLength: encoded.length,
    payloadBytes: validation.payloadBytes,
    rawBytes: validation.rawBytes,
    json,
    fileName: `${bridgeObj.module_id}-${bridgeObj.local_date || toKstDate()}.json`,
  };
}

export function triggerJsonDownload(json, fileName) {
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
