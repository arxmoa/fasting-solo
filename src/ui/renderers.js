import {
  activeSubItems,
  calculateElectrolyteTotals,
  calculateRecommendedRefeedHours,
  calculateSnakeJuiceRecipe,
  DAILY_ELECTROLYTE_TARGETS,
  detectRedFlagSymptoms,
  ELECTROLYTE_QUICK_ACTIONS,
  FASTING_MODE_META,
  FASTING_PRESETS,
  formatDurationHms,
  formatKstDisplayDateTime,
  formatKstShortTime,
  getElapsedHours,
  getMetabolicStage,
  getNextMetabolicStage,
  METABOLIC_STAGES,
  REFEED_FORBIDDEN_FOODS,
  REFEED_QUICK_MEALS,
  roundHours1,
  SAFETY_GUIDE_ITEMS,
  SYMPTOM_META,
} from '../lib/fastingLogic.js';
import {
  DEFAULT_PIDAS_ORIGIN,
  MAX_PAYLOAD_UTF8_BYTES,
  MAX_URL_PARAM_CHARS,
  buildFastSessionBridgeRecord,
  buildReviewInboxBridgeRecord,
  planPidasDelivery,
  toKstDate,
  toKstYearMonth,
  validateBridgeRecord,
} from '../lib/pidasBridge.js';
import {
  getMonthlyDataPath,
  getSessionYearMonth,
  PAT_STORAGE_KEY,
  resolveTargetSyncMonths,
} from '../lib/ghSync.js';

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STAGE_DESCRIPTIONS = {
  1: {
    title: '1단계 · 유동식 (위장 깨우기)',
    timing: '첫 0 ~ 12시간',
    guide: '건더기 없는 묽은 사골국, 쌀미음, 야채수 200~250ml를 20분 이상 천천히 섭취합니다.',
  },
  2: {
    title: '2단계 · 연식 & 저탄수 단백질',
    timing: '12 ~ 36시간',
    guide: '반숙 계란, 순두부, 푹 삶은 양배추, 아보카도 등 부드러운 식재료로 소화 효소를 적응시킵니다.',
  },
  3: {
    title: '3단계 · 자연식 단계 복귀',
    timing: '36시간 이후',
    guide: '흰살생선, 찐 채소, 소량의 클린 탄수화물 순으로 늘리며 폭식과 단순당을 피합니다.',
  },
};

export function renderTimerView(state) {
  const { activeSession, pendingRefeedSession, nowMs, timerForm, showEndModal, checkInForm } = state;

  if (!activeSession) {
    const pendingBanner = pendingRefeedSession
      ? `
      <section class="banner banner-amber" aria-label="보식 진행 알림">
        <div>
          <p class="banner-title">보식 미완료 세션이 있습니다</p>
          <p class="banner-body">
            ${roundHours1(getElapsedHours(pendingRefeedSession.started_at, pendingRefeedSession.ended_at ?? nowMs))}시간
            단식 종료 후 보식 ${activeSubItems(pendingRefeedSession.refeed_meals).length}건 기록됨 ·
            보식 완료 시 동일 키로 P-IDAS 2차 Upsert가 가능합니다.
          </p>
        </div>
        <div class="btn-row">
          <button type="button" class="btn-primary-sm" style="background: var(--amber-btn)" data-action="open-refeed">
            보식 기록 이어가기
          </button>
          <button type="button" class="btn-secondary" data-action="open-bridge" data-id="${esc(pendingRefeedSession.id)}">
            1차 전송 확인
          </button>
        </div>
      </section>`
      : '';

    const presetButtons = FASTING_PRESETS.map((preset) => {
      const selected = Number(timerForm.customHours) === preset.hours;
      return `
        <button type="button" class="preset-btn ${selected ? 'is-active' : ''}" data-action="select-preset" data-hours="${preset.hours}">
          <span class="preset-title mono">${esc(preset.label)}</span>
          <span class="preset-sub">${esc(preset.subtitle)}</span>
        </button>`;
    }).join('');

    const modeButtons = Object.keys(FASTING_MODE_META)
      .map((key) => {
        const meta = FASTING_MODE_META[key];
        const active = timerForm.mode === key;
        return `
          <button type="button" class="preset-btn ${active ? 'is-active' : ''}" style="min-height: 46px" data-action="select-mode" data-mode="${key}">
            <span class="h3">${esc(meta.label)}</span>
          </button>`;
      })
      .join('');

    const roadmapItems = METABOLIC_STAGES.map(
      (stage, idx) => `
        <li>
          <div class="meta-row">
            <span class="h3">0${idx + 1}. ${esc(stage.title)}</span>
            <span class="mono" style="font-size:12px;color:var(--text-sec)">${esc(stage.rangeLabel)}</span>
          </div>
          <p class="subtext">${esc(stage.summary)}</p>
        </li>`,
    ).join('');

    return `
      <div class="stack">
        ${pendingBanner}
        <div class="grid-12">
          <section class="card col-7">
            <form id="start-fast-form" class="stack">
              <div>
                <p class="eyebrow">단식 안전 프로토콜 · KST 기준 기록 · 단일 레포 자동 동기화</p>
                <h1 class="h1">새 단식 세션 시작</h1>
                <p class="subtext">목표 시간과 방식을 선택하면 대사 단계, 전해질 보충량, 증상 체크인과 보식 일정을 한 곳에서 추적합니다.</p>
              </div>

              <div class="field">
                <span class="label">단식 목표 시간 선택</span>
                <div class="grid-3">${presetButtons}</div>
              </div>

              <div class="grid-2">
                <div class="field">
                  <label class="label" for="custom-hours">직접 목표 입력 (시간)</label>
                  <input id="custom-hours" class="input mono" type="number" min="4" max="336" value="${esc(timerForm.customHours)}" />
                </div>
                <div class="field">
                  <label class="label" for="start-weight">시작 체중 (kg, 선택)</label>
                  <input id="start-weight" class="input mono" type="number" step="0.1" min="25" max="250" placeholder="예: 74.2" value="${esc(timerForm.startWeight)}" />
                </div>
              </div>

              <div class="field">
                <span class="label">단식 허용 범위</span>
                <div class="grid-3">${modeButtons}</div>
                <p class="subtext" style="margin-top:2px">${esc((FASTING_MODE_META[timerForm.mode] || FASTING_MODE_META.water_only).description)}</p>
              </div>

              <div class="field" style="border-top:1px solid var(--sep);padding-top:14px">
                <div class="meta-row">
                  <span class="label">시작 시각 (KST)</span>
                  <div class="segmented">
                    <button type="button" class="seg-btn ${timerForm.startOffsetMode === 'now' ? 'is-active' : ''}" data-action="select-start-offset" data-offset="now">지금 시작</button>
                    <button type="button" class="seg-btn ${timerForm.startOffsetMode === 'custom' ? 'is-active' : ''}" data-action="select-start-offset" data-offset="custom">이전 시각 지정</button>
                  </div>
                </div>
                ${
                  timerForm.startOffsetMode === 'custom'
                    ? `<input id="custom-start-local" class="input mono" type="datetime-local" aria-label="단식 시작 시각 (KST)" value="${esc(timerForm.customStartLocal)}" />`
                    : ''
                }
              </div>

              ${timerForm.error ? `<p role="alert" style="margin:0;color:var(--red-btn);font-size:13px;font-weight:600">${esc(timerForm.error)}</p>` : ''}

              <button type="submit" class="btn-primary btn-full">
                ${esc(Number(timerForm.customHours) || 72)}시간 단식 시작하기
              </button>
            </form>
          </section>

          <aside class="card col-5">
            <h2 class="h2">시간대별 대사 변화 로드맵</h2>
            <p class="subtext">3일(72시간) 이상 물단식 시 전해질 보충과 단계별 보식이 핵심입니다.</p>
            <hr class="divider" />
            <ol class="list-clean list-divided">${roadmapItems}</ol>
            <hr class="divider" />
            <p class="h3">단식 전 체크 원칙</p>
            <p class="subtext">
              당뇨병 약물 복용자, 임산부, 성장기 청소년, 섭식장애 병력이 있는 경우 장기 단식을 피해야 합니다.
              가슴 통증·실신 기운·지속 구토 시 즉시 중단하세요.
            </p>
          </aside>
        </div>
      </div>`;
  }

  // ACTIVE FASTING VIEW
  const elapsedMs = Math.max(0, nowMs - activeSession.started_at);
  const elapsedHours = getElapsedHours(activeSession.started_at, nowMs);
  const progressPct = Math.min(100, Math.round((elapsedHours / Math.max(1, activeSession.target_hours)) * 1000) / 10);
  const currentStage = getMetabolicStage(elapsedHours);
  const nextStage = getNextMetabolicStage(elapsedHours);
  const electrolyteTotals = calculateElectrolyteTotals(activeSession);
  const activeElectrolytes = activeSubItems(activeSession.electrolytes);
  const activeCheckIns = activeSubItems(activeSession.check_ins);

  const loggedSymptoms = activeCheckIns.flatMap((c) => c.symptoms || []);
  const activeRedFlags = detectRedFlagSymptoms([...checkInForm.selectedSymptoms, ...loggedSymptoms]);

  const ringRadius = 92;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - Math.min(100, progressPct) / 100);
  const expectedEndMs = activeSession.started_at + activeSession.target_hours * 3_600_000;

  const redFlagBanner =
    activeRedFlags.length > 0
      ? `
      <section class="banner banner-red" role="alert">
        <div>
          <p class="banner-title">즉시 단식 중단 권고 — 위험 증상 감지</p>
          <p class="banner-body">
            감지된 신호: ${esc(activeRedFlags.map((r) => r.label).join(', '))}.
            즉시 눕고 소금물과 소량의 미음·사골국으로 안전하게 단식을 중단한 뒤 필요 시 진료를 받으세요.
          </p>
        </div>
        <button type="button" class="btn-danger-solid" style="min-height:44px;padding:0 16px;border-radius:10px;font-weight:600" data-action="open-end-modal">
          안전하게 즉시 중단
        </button>
      </section>`
      : '';

  const endModal = showEndModal
    ? `
      <section class="card" style="border-color: var(--accent)" aria-label="단식 종료 확인">
        <form id="end-fast-form" class="stack-sm">
          <div class="meta-row">
            <h2 class="h2">단식 종료 및 1차 원장 기록 준비</h2>
            <span class="mono" style="font-size:13px;color:var(--accent);font-weight:600">
              실제 경과 ${roundHours1(elapsedHours)}시간 / 목표 ${esc(activeSession.target_hours)}시간
            </span>
          </div>
          <p class="subtext" style="margin-top:0">
            종료 후 세션 상태가 <strong>보식 진행 중</strong>으로 전환됩니다.
            1차로 P-IDAS 원장에 전송하고, 보식 완료 후 같은 키로 2차 Upsert 할 수 있습니다.
          </p>
          <div class="grid-2">
            <div class="field">
              <label class="label" for="end-weight">종료 체중 (kg, 선택)</label>
              <input id="end-weight" class="input mono" type="number" step="0.1" min="25" max="250" placeholder="예: 71.8" />
            </div>
            <div class="field">
              <label class="label" for="end-note">단식 종료 메모</label>
              <input id="end-note" class="input" type="text" placeholder="예: 72시간 완주, 컨디션 안정적" />
            </div>
          </div>
          <div class="btn-row" style="justify-content:flex-end;margin-top:4px">
            <button type="button" class="btn-secondary" data-action="close-end-modal">계속 진행하기</button>
            <button type="submit" class="btn-primary">단식 종료 확정</button>
          </div>
        </form>
      </section>`
    : '';

  const metrics = [
    { label: '수분', val: electrolyteTotals.water_ml, target: `${DAILY_ELECTROLYTE_TARGETS.water_ml}ml`, pct: Math.min(100, (electrolyteTotals.water_ml / DAILY_ELECTROLYTE_TARGETS.water_ml) * 100) },
    { label: '나트륨', val: electrolyteTotals.sodium_g, target: `${DAILY_ELECTROLYTE_TARGETS.sodium_g}g`, pct: Math.min(100, (electrolyteTotals.sodium_g / DAILY_ELECTROLYTE_TARGETS.sodium_g) * 100) },
    { label: '칼륨', val: electrolyteTotals.potassium_g, target: `${DAILY_ELECTROLYTE_TARGETS.potassium_g}g`, pct: Math.min(100, (electrolyteTotals.potassium_g / DAILY_ELECTROLYTE_TARGETS.potassium_g) * 100) },
    { label: '마그네슘', val: electrolyteTotals.magnesium_mg, target: `${DAILY_ELECTROLYTE_TARGETS.magnesium_mg}mg`, pct: Math.min(100, (electrolyteTotals.magnesium_mg / DAILY_ELECTROLYTE_TARGETS.magnesium_mg) * 100) },
  ];

  const recentElectrolytesHtml =
    activeElectrolytes.length > 0
      ? `
        <hr class="divider" style="margin:14px 0" />
        <ul class="list-clean list-divided">
          ${activeElectrolytes
            .slice(-5)
            .reverse()
            .map(
              (item) => `
              <li class="meta-row" style="padding:8px 0;font-size:12.5px">
                <span>${esc(item.label)}</span>
                <span class="btn-row" style="gap:6px">
                  <span class="mono" style="color:var(--text-muted)">${esc(formatKstShortTime(item.at))}</span>
                  <button type="button" class="icon-del-btn" aria-label="${esc(item.label)} 삭제" data-action="remove-electrolyte" data-entry-id="${esc(item.id)}">✕</button>
                </span>
              </li>`,
            )
            .join('')}
        </ul>`
      : '';

  const recentCheckInsHtml =
    activeCheckIns.length > 0
      ? `
        <hr class="divider" style="margin:14px 0" />
        <ul class="list-clean list-divided">
          ${activeCheckIns
            .slice(-3)
            .reverse()
            .map((ci) => {
              const vals = [
                typeof ci.weight_kg === 'number' ? `${ci.weight_kg}kg` : null,
                typeof ci.ketone_mmol === 'number' ? `케톤 ${ci.ketone_mmol}` : null,
              ]
                .filter(Boolean)
                .join(' · ');
              const symNames = (ci.symptoms || [])
                .map((code) => SYMPTOM_META.find((m) => m.code === code)?.label ?? code)
                .join(', ');
              return `
                <li style="padding:10px 0;font-size:12.5px">
                  <div class="meta-row mono" style="color:var(--text-sec)">
                    <span>${esc(formatKstShortTime(ci.at))}</span>
                    <span>${esc(vals)}</span>
                  </div>
                  ${symNames ? `<p style="margin:4px 0 0;color:var(--text-body)">증상: ${esc(symNames)}</p>` : ''}
                  ${ci.note ? `<p style="margin:3px 0 0;color:var(--text-sec)">${esc(ci.note)}</p>` : ''}
                </li>`;
            })
            .join('')}
        </ul>`
      : '';

  return `
    <div class="stack" data-timer-stage-id="${esc(currentStage.id)}">
      ${redFlagBanner}
      ${endModal}

      <div class="grid-12">
        <section class="card col-6">
          <div class="meta-row" style="font-size:12px;color:var(--text-sec)">
            <span>${esc((FASTING_MODE_META[activeSession.mode] || FASTING_MODE_META.water_only).label)} · 목표 ${esc(activeSession.target_hours)}시간</span>
            <span class="mono">시작 ${esc(formatKstShortTime(activeSession.started_at))}</span>
          </div>

          <div class="ring-wrap">
            <div class="ring-box">
              <svg class="ring-svg" viewBox="0 0 220 220" aria-hidden="true">
                <circle class="ring-track" cx="110" cy="110" r="${ringRadius}"></circle>
                <circle
                  class="ring-fill"
                  data-timer-ring
                  cx="110"
                  cy="110"
                  r="${ringRadius}"
                  stroke-dasharray="${ringCircumference}"
                  stroke-dashoffset="${strokeDashoffset}"
                ></circle>
              </svg>
              <div class="ring-center">
                <span style="font-size:12px;color:var(--text-sec);font-weight:500">경과 시간</span>
                <span class="ring-hms mono" data-timer-hms>${esc(formatDurationHms(elapsedMs))}</span>
                <span class="ring-pct mono" data-timer-pct>${progressPct.toFixed(1)}% 달성</span>
              </div>
            </div>
            <div class="btn-row mono" style="margin-top:12px;font-size:12px;color:var(--text-sec);justify-content:center">
              <span>목표 종료 ${esc(formatKstDisplayDateTime(expectedEndMs))}</span>
              ${typeof activeSession.start_weight_kg === 'number' ? `<span>· 시작 ${activeSession.start_weight_kg.toFixed(1)}kg</span>` : ''}
            </div>
          </div>

          <hr class="divider" />

          <div class="stack-sm" style="gap:6px">
            <div class="meta-row">
              <h2 class="h2">현재 구간: ${esc(currentStage.title)}</h2>
              <span class="mono" style="font-size:12px;color:var(--accent);font-weight:600">${esc(currentStage.rangeLabel)}</span>
            </div>
            <p class="subtext" style="margin:0;color:var(--text-body)">${esc(currentStage.summary)}</p>
            <p class="subtext" style="margin:0">권장 관리: ${esc(currentStage.tip)}</p>
            ${
              nextStage
                ? `<p class="mono subtext" style="margin:0" data-timer-stage-remaining>다음 단계 (${esc(nextStage.title)})까지 약 ${Math.max(0.1, roundHours1(nextStage.minHours - elapsedHours))}시간 남음</p>`
                : ''
            }
            <div class="stage-bars" aria-label="대사 단계 진행도">
              ${METABOLIC_STAGES.map((st) => {
                const reached = elapsedHours >= st.minHours;
                const isCur = st.id === currentStage.id;
                return `
                  <div>
                    <div class="stage-bar-track ${isCur ? 'is-current' : reached ? 'is-done' : ''}"></div>
                    <div class="stage-bar-label mono ${isCur ? 'is-current' : ''}">${st.minHours}h</div>
                  </div>`;
              }).join('')}
            </div>
          </div>

          <hr class="divider" />

          <div class="meta-row">
            <span class="mono" style="font-size:12px;color:var(--text-sec)">
              전해질 보충 ${electrolyteTotals.count}회 · 체크인 ${activeCheckIns.length}건
            </span>
            <button type="button" class="btn-outline-accent" data-action="open-end-modal">단식 종료하기</button>
          </div>
        </section>

        <div class="stack col-6">
          <section class="card">
            <div class="meta-row">
              <h2 class="h2">전해질 & 수분 보충</h2>
              <span class="mono" style="font-size:12px;color:var(--text-sec);font-weight:600">전해질 총 ${electrolyteTotals.count}회</span>
            </div>

            <div class="grid-4" style="margin-top:14px">
              ${metrics
                .map(
                  (m) => `
                  <div>
                    <div class="meta-row" style="font-size:12px">
                      <span style="color:var(--text-sec)">${esc(m.label)}</span>
                      <span class="mono" style="font-weight:700">${m.val}<span style="color:var(--text-muted);font-weight:400">/${m.target}</span></span>
                    </div>
                    <div class="metric-bar"><div class="metric-bar-fill" style="width:${m.pct}%"></div></div>
                  </div>`,
                )
                .join('')}
            </div>

            <div class="grid-3" style="margin-top:16px">
              ${ELECTROLYTE_QUICK_ACTIONS.map(
                (act) => `
                  <button type="button" class="quick-btn" data-action="add-electrolyte" data-quick-id="${esc(act.id)}">
                    <strong>+ ${esc(act.buttonLabel)}</strong>
                    <span>${esc(act.subLabel)}</span>
                  </button>`,
              ).join('')}
            </div>

            ${recentElectrolytesHtml}
          </section>

          <section class="card">
            <h2 class="h2">컨디션 · 증상 체크인</h2>
            <p class="subtext">두통·기립성 어지러움·아세톤 입냄새 등 변화를 기록하면 중단 시점 판단에 도움이 됩니다.</p>

            <form id="checkin-form" class="stack-sm" style="margin-top:14px">
              <div class="grid-2">
                <div class="field">
                  <label class="label" for="checkin-weight">현재 체중 (kg)</label>
                  <input id="checkin-weight" class="input mono" type="number" step="0.1" min="25" max="250" placeholder="73.1" value="${esc(checkInForm.weight)}" />
                </div>
                <div class="field">
                  <label class="label" for="checkin-ketone">혈중/소변 케톤 (mmol/L)</label>
                  <input id="checkin-ketone" class="input mono" type="number" step="0.1" min="0" max="15" placeholder="1.5" value="${esc(checkInForm.ketone)}" />
                </div>
              </div>

              <div class="field">
                <span class="label">일반 체감 증상</span>
                <div class="chip-wrap">
                  ${SYMPTOM_META.filter((s) => !s.isRedFlag)
                    .map((sym) => {
                      const on = checkInForm.selectedSymptoms.includes(sym.code);
                      return `<button type="button" class="chip ${on ? 'is-active' : ''}" aria-pressed="${on}" data-action="toggle-symptom" data-code="${sym.code}">${esc(sym.label)}</button>`;
                    })
                    .join('')}
                </div>
              </div>

              <div class="field" style="border-top:1px solid var(--sep);padding-top:10px">
                <span class="label" style="color:var(--red-btn)">즉시 중단 위험 신호</span>
                <div class="chip-wrap">
                  ${SYMPTOM_META.filter((s) => s.isRedFlag)
                    .map((sym) => {
                      const on = checkInForm.selectedSymptoms.includes(sym.code);
                      return `<button type="button" class="chip chip-red ${on ? 'is-active' : ''}" aria-pressed="${on}" data-action="toggle-symptom" data-code="${sym.code}">위험: ${esc(sym.label)}</button>`;
                    })
                    .join('')}
                </div>
              </div>

              <div class="field">
                <label class="label" for="checkin-note">메모 (선택)</label>
                <input id="checkin-note" class="input" type="text" placeholder="예: 소금물 섭취 후 두통 가라앉음" value="${esc(checkInForm.note)}" />
              </div>

              <div class="meta-row">
                <span style="font-size:12px;color:var(--accent)">${esc(checkInForm.feedback)}</span>
                <button type="submit" class="btn-primary">체크인 저장</button>
              </div>
            </form>

            ${recentCheckInsHtml}
          </section>
        </div>
      </div>
    </div>`;
}

export function renderRefeedView(state) {
  const endedSessions = state.sessions
    .filter((s) => !s.deleted_at && s.status !== 'active')
    .sort((a, b) => b.started_at - a.started_at);

  const effectiveSession =
    endedSessions.find((s) => s.id === state.refeedSessionId) ??
    endedSessions.find((s) => !s.refeed_completed) ??
    endedSessions[0] ??
    null;

  const actualHours = effectiveSession
    ? roundHours1(getElapsedHours(effectiveSession.started_at, effectiveSession.ended_at ?? Date.now()))
    : 72;
  const refeedPlan = calculateRecommendedRefeedHours(actualHours);
  const snakeRecipe = calculateSnakeJuiceRecipe(state.snakeLiters);
  const meals = effectiveSession ? activeSubItems(effectiveSession.refeed_meals) : [];

  const sessionSelector =
    endedSessions.length > 0
      ? `
        <div class="btn-row">
          <label for="refeed-session-select" class="label" style="color:var(--text-sec)">대상 세션</label>
          <select id="refeed-session-select" class="select" style="width:auto;min-width:220px">
            ${endedSessions
              .map((s) => {
                const hrs = roundHours1(getElapsedHours(s.started_at, s.ended_at ?? Date.now()));
                return `<option value="${esc(s.id)}" ${s.id === effectiveSession?.id ? 'selected' : ''}>${esc(toKstDate(s.ended_at ?? s.started_at))} · ${hrs}시간 (${s.refeed_completed ? '보식 완료' : '보식 진행 중'})</option>`;
              })
              .join('')}
          </select>
        </div>`
      : '';

  const trackerBody = !effectiveSession
    ? `<p class="subtext" style="text-align:center;padding:28px 0">아직 종료된 단식 세션이 없습니다. 단식을 종료하면 보식 기록과 2차 P-IDAS Upsert가 활성화됩니다.</p>`
    : `
      <div class="grid-12" style="margin-top:18px">
        <div class="stack col-7">
          <div class="card-subtle">
            <div class="meta-row">
              <span class="h3">실제 단식 ${actualHours}시간 기준 권장 보식</span>
              <span class="mono" style="font-size:13.5px;font-weight:700;color:var(--accent)">최소 ${refeedPlan.minHours}시간 ~ 권장 ${refeedPlan.idealHours}시간</span>
            </div>
            <p class="subtext">${esc(refeedPlan.summary)}</p>
          </div>

          <div class="card-subtle" style="background:var(--surface)">
            <ul class="list-clean list-divided">
              ${[1, 2, 3]
                .map(
                  (stage) => `
                  <li>
                    <div class="meta-row">
                      <span class="h3">${esc(STAGE_DESCRIPTIONS[stage].title)}</span>
                      <span class="mono" style="font-size:12px;color:var(--text-sec)">${esc(STAGE_DESCRIPTIONS[stage].timing)}</span>
                    </div>
                    <p class="subtext">${esc(STAGE_DESCRIPTIONS[stage].guide)}</p>
                  </li>`,
                )
                .join('')}
            </ul>
          </div>

          <div class="field">
            <span class="label">정석 보식 빠른 기록</span>
            <div class="grid-4">
              ${REFEED_QUICK_MEALS.map(
                (meal, idx) => `
                  <button type="button" class="quick-btn" data-action="add-quick-refeed" data-session-id="${esc(effectiveSession.id)}" data-meal-idx="${idx}">
                    <strong>+ ${esc(meal.name)}</strong>
                    <span>${esc(meal.stage)}단계</span>
                  </button>`,
              ).join('')}
            </div>
          </div>

          <form id="custom-refeed-form" class="stack-sm" data-session-id="${esc(effectiveSession.id)}" style="border-top:1px solid var(--sep);padding-top:14px">
            <span class="label">직접 보식 식사 추가</span>
            <div class="grid-3">
              <select id="meal-stage" class="select" aria-label="보식 단계">
                <option value="1">1단계 유동식</option>
                <option value="2">2단계 연식</option>
                <option value="3">3단계 자연식</option>
              </select>
              <input id="meal-name" class="input" type="text" placeholder="예: 사골국 250ml" />
              <select id="meal-tolerance" class="select" aria-label="소화 상태">
                <option value="good">소화 편안함</option>
                <option value="bloated">약간 더부룩함</option>
                <option value="discomfort">복통·설사 주의</option>
              </select>
            </div>
            <div class="meta-row">
              <span style="font-size:12px;color:var(--text-muted)">추가된 메뉴는 P-IDAS 원장 <span class="mono">refeed_meals</span> 배열에 반영됩니다.</span>
              <button type="submit" class="btn-outline-accent">보식 추가</button>
            </div>
          </form>
        </div>

        <div class="card-subtle col-5 stack">
          <div>
            <div class="meta-row">
              <h2 class="h2">기록된 보식 식단</h2>
              <span class="mono" style="font-size:12px;color:var(--text-sec)">총 ${meals.length}건</span>
            </div>
            ${
              meals.length === 0
                ? `<p class="subtext" style="text-align:center;padding:24px 0">아직 기록된 보식 식사가 없습니다.</p>`
                : `<ul class="list-clean list-divided" style="margin-top:12px">
                    ${meals
                      .map((meal) => {
                        const tol =
                          meal.tolerance === 'good'
                            ? '소화 편안함'
                            : meal.tolerance === 'bloated'
                              ? '약간 더부룩함'
                              : '복통·불편 주의';
                        return `
                          <li class="meta-row" style="align-items:flex-start">
                            <div>
                              <div class="h3">${esc(meal.name)}</div>
                              <div style="font-size:12px;color:var(--text-sec);margin-top:2px">
                                ${esc(meal.stage)}단계 · ${tol} · <span class="mono">${esc(formatKstShortTime(meal.at))}</span>
                              </div>
                            </div>
                            <button type="button" class="icon-del-btn" aria-label="${esc(meal.name)} 삭제" data-action="remove-refeed" data-session-id="${esc(effectiveSession.id)}" data-meal-id="${esc(meal.id)}">✕</button>
                          </li>`;
                      })
                      .join('')}
                  </ul>`
            }
          </div>

          <div style="border-top:1px solid var(--border);padding-top:14px">
            ${
              effectiveSession.refeed_completed
                ? `
                  <p class="h3" style="color:var(--accent)">보식 완료 처리됨 (status: completed)</p>
                  <p class="subtext">동일한 <span class="mono">idempotency_key</span>로 P-IDAS에 2차 재전송하면 기존 원장 행이 자동 Upsert 됩니다.</p>
                  <button type="button" class="btn-primary btn-full" style="margin-top:12px" data-action="open-bridge" data-id="${esc(effectiveSession.id)}">
                    P-IDAS 2차 Upsert 전송하러 가기
                  </button>`
                : `
                  <p class="subtext" style="margin-top:0">초기 보식을 무사히 마쳤다면 완료 처리 후 P-IDAS 원장을 최종 업데이트하세요.</p>
                  <button type="button" class="btn-primary btn-full" style="margin-top:12px" data-action="complete-refeed" data-session-id="${esc(effectiveSession.id)}">
                    보식 완료 처리
                  </button>`
            }
          </div>
        </div>
      </div>`;

  return `
    <div class="stack">
      <section class="card">
        <div class="meta-row" style="border-bottom:1px solid var(--sep);padding-bottom:16px">
          <div>
            <p class="eyebrow">단식 기간의 50~100% 보식 권장 · 리피딩 증후군 예방</p>
            <h1 class="h1">단계별 보식 관리</h1>
          </div>
          ${sessionSelector}
        </div>
        ${trackerBody}
      </section>

      <div class="grid-12">
        <section class="card col-5">
          <h2 class="h2">보식 초기 금지 식품</h2>
          <p class="subtext">장기 단식 직후 아래 음식을 섭취하면 급격한 부종과 복통, 리피딩 증후군 위험이 높아집니다.</p>
          <hr class="divider" />
          <ul class="list-clean list-divided">
            ${REFEED_FORBIDDEN_FOODS.map(
              (item) => `
                <li>
                  <div class="h3">${esc(item.name)}</div>
                  <p class="subtext" style="margin-top:2px">${esc(item.reason)}</p>
                </li>`,
            ).join('')}
          </ul>
        </section>

        <section class="card col-7">
          <div class="meta-row">
            <div>
              <h2 class="h2">스네이크 주스 & 전해질 배합 계산기</h2>
              <p class="subtext">물만 과다 섭취 시 저나트륨혈증이 옵니다. 하루 동안 여러 번 나누어 마시세요.</p>
            </div>
            <div class="segmented">
              ${[0.5, 1, 2, 3]
                .map(
                  (vol) =>
                    `<button type="button" class="seg-btn mono ${state.snakeLiters === vol ? 'is-active' : ''}" data-action="set-snake-liters" data-liters="${vol}">${vol}L</button>`,
                )
                .join('')}
            </div>
          </div>

          <div class="grid-4" style="margin-top:16px">
            <div class="card-subtle">
              <div style="font-size:12px;color:var(--text-sec)">천일염·핑크솔트</div>
              <div class="mono" style="font-size:20px;font-weight:700;margin-top:4px">${snakeRecipe.pinkSalt_g}g</div>
              <div style="font-size:11px;color:var(--text-muted)">나트륨 기본 보충</div>
            </div>
            <div class="card-subtle">
              <div style="font-size:12px;color:var(--text-sec)">저염소금 (칼륨)</div>
              <div class="mono" style="font-size:20px;font-weight:700;margin-top:4px">${snakeRecipe.potassiumChloride_g}g</div>
              <div style="font-size:11px;color:var(--text-muted)">뉴솔트·로스솔트</div>
            </div>
            <div class="card-subtle">
              <div style="font-size:12px;color:var(--text-sec)">식용 베이킹소다</div>
              <div class="mono" style="font-size:20px;font-weight:700;margin-top:4px">${snakeRecipe.bakingSoda_g}g</div>
              <div style="font-size:11px;color:var(--text-muted)">산도·나트륨 보조</div>
            </div>
            <div class="card-subtle">
              <div style="font-size:12px;color:var(--text-sec)">마그네슘 글리시네이트</div>
              <div class="mono" style="font-size:20px;font-weight:700;margin-top:4px">${snakeRecipe.magnesiumGlycinate_mg}mg</div>
              <div style="font-size:11px;color:var(--text-muted)">별도 캡슐 복용 권장</div>
            </div>
          </div>

          <hr class="divider" />
          <p class="h3">음료 허용 기준 요약</p>
          <p class="subtext">
            순수 물단식은 <strong>물 + 무당 전해질</strong>만 허용합니다. 완화 단식에서는 블랙커피·무가당 차·물 희석 애사비를 활용하며,
            <strong>제로콜라</strong>는 감미료가 가짜 배고픔을 유발할 수 있어 장기 단식에서는 가급적 피합니다.
          </p>
        </section>
      </div>
    </div>`;
}

export function renderLedgerView(state) {
  const activeAll = state.sessions
    .filter((s) => !s.deleted_at)
    .sort((a, b) => b.started_at - a.started_at);

  const visibleSessions =
    state.ledgerFilter === 'fast_ended'
      ? activeAll.filter((s) => s.status === 'fast_ended' || (!s.refeed_completed && s.status !== 'active'))
      : state.ledgerFilter === 'completed'
        ? activeAll.filter((s) => s.refeed_completed || s.status === 'completed')
        : activeAll;

  const selectedSession =
    visibleSessions.find((s) => s.id === state.selectedLedgerId) ?? visibleSessions[0] ?? null;

  const completedCount = activeAll.filter((s) => s.status !== 'active').length;
  const totalFastedHours = roundHours1(
    activeAll
      .filter((s) => s.ended_at !== null)
      .reduce((acc, s) => acc + getElapsedHours(s.started_at, s.ended_at ?? s.started_at), 0),
  );

  let bridgePanelHtml = `<p class="subtext" style="text-align:center;padding:36px 0">왼쪽 목록에서 전송할 단식 세션을 선택해 주세요.</p>`;

  if (selectedSession) {
    const envelope =
      state.bridgeTarget === 'module_record'
        ? buildFastSessionBridgeRecord(selectedSession)
        : buildReviewInboxBridgeRecord(selectedSession, {
            kind: state.inboxKind,
            customNote: state.customReflection.trim() || undefined,
          });
    const validation = validateBridgeRecord(envelope);
    const deliveryPlan = validation.valid
      ? planPidasDelivery(envelope, state.ghConfig.pidasOrigin || DEFAULT_PIDAS_ORIGIN)
      : null;

    bridgePanelHtml = `
      <div class="stack">
        <div class="meta-row" style="border-bottom:1px solid var(--sep);padding-bottom:14px">
          <div>
            <h2 class="h2">P-IDAS 브리지 전송</h2>
            <p class="subtext mono" style="margin-top:3px">
              pidas-bridge/v1 · ${esc(formatKstDisplayDateTime(selectedSession.started_at))} 시작 ·
              ${selectedSession.refeed_completed ? '2차 Upsert (보식 완료)' : '1차 전송 (단식 종료)'}
            </p>
          </div>
          <div class="segmented">
            <button type="button" class="seg-btn ${state.bridgeTarget === 'module_record' ? 'is-active' : ''}" data-action="set-bridge-target" data-target="module_record">원장 기록</button>
            <button type="button" class="seg-btn ${state.bridgeTarget === 'inbox_item' ? 'is-active' : ''}" data-action="set-bridge-target" data-target="inbox_item">볼트 회고</button>
          </div>
        </div>

        ${
          state.bridgeTarget === 'module_record'
            ? `
              <div class="card-subtle">
                <div class="meta-row">
                  <span class="h3">2단계 Upsert 멱등 키</span>
                  <code class="mono" style="font-size:12px;color:var(--accent)">${esc(envelope.idempotency_key)}</code>
                </div>
                <p class="subtext">
                  ${
                    selectedSession.refeed_completed
                      ? '보식이 완료되어 status: "completed" 및 refeed_meals가 포함됩니다. 1차 전송과 동일한 키로 자동 Upsert 됩니다.'
                      : '현재 1차 전송 상태(status: "fast_ended")입니다. 보식 완료 후 같은 키로 재전송하면 중복 없이 업데이트됩니다.'
                  }
                </p>
              </div>`
            : `
              <div class="card-subtle stack-sm">
                <div class="meta-row">
                  <span class="h3">수집함 저장 유형</span>
                  <div class="segmented">
                    <button type="button" class="seg-btn ${state.inboxKind === 'module_export' ? 'is-active' : ''}" data-action="set-inbox-kind" data-kind="module_export">module_export</button>
                    <button type="button" class="seg-btn ${state.inboxKind === 'capture' ? 'is-active' : ''}" data-action="set-inbox-kind" data-kind="capture">capture</button>
                  </div>
                </div>
                <div class="field">
                  <label class="label" for="review-note">회고 소감 보완 (YAML id: 자동 차단)</label>
                  <textarea id="review-note" class="textarea" rows="2" placeholder="예: 48시간 구간 집중력이 가장 높았고, 사골국 보식 후 속이 편안했음">${esc(state.customReflection)}</textarea>
                </div>
              </div>`
        }

        <div class="btn-row mono" style="font-size:12px;color:var(--text-sec)">
          <span>KST ${esc(envelope.local_date)}</span>
          <span>·</span>
          <span>페이로드 ${validation.payloadBytes.toLocaleString()} B / ${MAX_PAYLOAD_UTF8_BYTES.toLocaleString()} B</span>
          <span>·</span>
          <span>URL ${validation.encodedUrlChars.toLocaleString()}자 / ${MAX_URL_PARAM_CHARS.toLocaleString()}자</span>
          <span>·</span>
          <span style="color:${validation.withinUrlLimit ? 'var(--accent)' : 'var(--amber-btn)'};font-weight:600">
            ${validation.withinUrlLimit ? 'URL 직행 가능' : '4KB 초과 → 클립보드/파일 자동 폴백'}
          </span>
        </div>

        ${
          !validation.valid
            ? `<div class="banner banner-red" role="alert"><p class="banner-body">${esc(validation.errors.join(' '))}</p></div>`
            : ''
        }

        <div class="btn-row">
          ${
            deliveryPlan?.mode === 'url'
              ? `<a class="btn-primary" href="${esc(deliveryPlan.importUrl)}" target="_blank" rel="noopener noreferrer" data-action="send-pidas" data-id="${esc(selectedSession.id)}">P-IDAS로 전송 (?import=)</a>`
              : `<button type="button" class="btn-primary" ${!deliveryPlan ? 'disabled' : ''} data-action="send-pidas" data-id="${esc(selectedSession.id)}">4KB 초과 자동 폴백 전송</button>`
          }
          <button type="button" class="btn-secondary" ${!deliveryPlan ? 'disabled' : ''} data-action="copy-bridge-json">JSON 복사</button>
          <button type="button" class="btn-secondary" ${!deliveryPlan ? 'disabled' : ''} data-action="download-bridge-json">.json 다운로드</button>
        </div>

        ${
          state.bridgeStatus
            ? `<div class="banner banner-green" role="status"><p class="banner-body">${esc(state.bridgeStatus)}</p></div>`
            : ''
        }

        <div class="stack-sm" style="gap:6px;border-top:1px solid var(--sep);padding-top:14px">
          <div class="meta-row" style="font-size:12px;color:var(--text-sec)">
            <span class="h3">전송 페이로드 미리보기</span>
            <span class="mono">${esc(state.ghConfig.pidasOrigin || DEFAULT_PIDAS_ORIGIN)}/import</span>
          </div>
          <pre class="code-block" data-bridge-preview>${esc(JSON.stringify(envelope, null, 2))}</pre>
        </div>
      </div>`;
  }

  return `
    <div class="stack">
      <section class="card">
        <div class="meta-row">
          <div>
            <p class="eyebrow">트랙 1-A 원장 기록 반입 · pidas-bridge/v1 · module_id: extended-fasting</p>
            <h1 class="h1">단식 기록 원장 & P-IDAS 전송</h1>
            <p class="subtext mono">완료 세션 ${completedCount}건 · 누적 단식 ${totalFastedHours}시간</p>
          </div>
          <div class="segmented" role="tablist" aria-label="기록 필터">
            <button type="button" class="seg-btn ${state.ledgerFilter === 'all' ? 'is-active' : ''}" data-action="ledger-filter" data-filter="all">전체</button>
            <button type="button" class="seg-btn ${state.ledgerFilter === 'fast_ended' ? 'is-active' : ''}" data-action="ledger-filter" data-filter="fast_ended">보식 진행 중</button>
            <button type="button" class="seg-btn ${state.ledgerFilter === 'completed' ? 'is-active' : ''}" data-action="ledger-filter" data-filter="completed">보식 완료</button>
          </div>
        </div>
      </section>

      <div class="grid-12">
        <section class="card col-5">
          <div class="meta-row" style="margin-bottom:12px">
            <h2 class="h2">세션 목록</h2>
            <span class="mono" style="font-size:12px;color:var(--text-sec)">${visibleSessions.length}건</span>
          </div>
          ${
            visibleSessions.length === 0
              ? `<p class="subtext" style="text-align:center;padding:28px 0">기록된 단식 세션이 없습니다.</p>`
              : `<ul class="list-clean stack-sm" style="gap:8px">
                  ${visibleSessions
                    .map((s) => {
                      const isSel = selectedSession?.id === s.id;
                      const endMs = s.ended_at ?? Date.now();
                      const hrs = roundHours1(getElapsedHours(s.started_at, endMs));
                      const totals = calculateElectrolyteTotals(s);
                      const badge =
                        s.status === 'active'
                          ? `<span class="badge badge-muted">진행 중</span>`
                          : s.refeed_completed
                            ? `<span class="badge badge-green">보식 완료</span>`
                            : `<span class="badge badge-amber">보식 대기</span>`;
                      return `
                        <li class="session-item ${isSel ? 'is-selected' : ''}">
                          <button type="button" class="session-select-btn" data-action="select-ledger-session" data-id="${esc(s.id)}">
                            <div class="btn-row" style="gap:6px">
                              <span class="mono" style="font-size:16px;font-weight:700">${hrs < 1 ? `${Math.max(1, Math.round((endMs - s.started_at) / 60000))}분` : `${hrs}시간`}</span>
                              <span style="font-size:12px;color:var(--text-sec)">/ 목표 ${esc(s.target_hours)}h · ${esc((FASTING_MODE_META[s.mode] || FASTING_MODE_META.water_only).shortLabel)}</span>
                            </div>
                            <div class="btn-row" style="margin-top:4px;font-size:12px;color:var(--text-sec);gap:6px">
                              <span class="mono">${esc(toKstDate(endMs))}</span>
                              ${badge}
                              <span class="mono">전해질 ${totals.count}회</span>
                              ${s.pidas_last_sent_stage ? `<span>· P-IDAS ${s.pidas_last_sent_stage === 'completed' ? '2차' : '1차'}</span>` : ''}
                            </div>
                            ${s.note ? `<p class="subtext" style="margin-top:4px;font-size:12px">${esc(s.note)}</p>` : ''}
                          </button>
                          ${
                            s.status !== 'active'
                              ? `<button type="button" class="icon-del-btn" aria-label="기록 삭제" data-action="soft-delete-session" data-id="${esc(s.id)}">✕</button>`
                              : ''
                          }
                        </li>`;
                    })
                    .join('')}
                </ul>`
          }
        </section>

        <section class="card col-7">${bridgePanelHtml}</section>
      </div>
    </div>`;
}

export function renderSyncGuideView(state) {
  const { ghConfig, storedPat, dirtyMonths, syncPrefs, syncResult, isSyncing, backupMessage } = state;
  const currentYearMonth = toKstYearMonth(Date.now());
  const currentMonthPath = getMonthlyDataPath(currentYearMonth);
  const targetMonths = resolveTargetSyncMonths(dirtyMonths);
  const activeMonthlyCount = state.sessions.filter(
    (s) => !s.deleted_at && getSessionYearMonth(s) === currentYearMonth,
  ).length;

  let alertHtml = '';
  if (syncResult?.status === 'auth_error') {
    alertHtml = `
      <section class="banner banner-red" role="alert">
        <div>
          <p class="banner-title">GitHub 토큰 만료 또는 권한 오류 (401/403)</p>
          <p class="banner-body">${esc(syncResult.message)}</p>
        </div>
      </section>`;
  } else if (syncResult?.status === 'rate_limited') {
    alertHtml = `
      <section class="banner banner-amber" role="alert">
        <div>
          <p class="banner-title">GitHub API 요청 한도 초과 (Rate Limit)</p>
          <p class="banner-body">${esc(syncResult.message)}</p>
        </div>
      </section>`;
  } else if (syncResult?.status === 'conflict') {
    alertHtml = `
      <section class="banner banner-amber" role="alert">
        <div>
          <p class="banner-title">409 충돌 감지 — 로컬 데이터 100% 보존됨</p>
          <p class="banner-body">${esc(syncResult.message)}</p>
        </div>
        <div class="btn-row">
          <button type="button" class="btn-primary-sm" style="background:var(--amber-btn)" ${isSyncing ? 'disabled' : ''} data-action="sync-now">수동 재시도</button>
          <button type="button" class="btn-secondary" data-action="export-backup">로컬 백업 다운로드</button>
        </div>
      </section>`;
  }

  return `
    <div class="stack">
      ${alertHtml}

      <div class="grid-12">
        <section class="card col-7">
          <div style="border-bottom:1px solid var(--sep);padding-bottom:14px">
            <div class="meta-row" style="gap:8px;flex-wrap:wrap;margin-bottom:6px">
              <p class="eyebrow" style="margin:0">멀티기기 동기화 · 월별 분할 data/YYYY-MM.json · Private 저장소 격리</p>
              <span class="badge badge-green">Public Space (동기화 데이터는 Private 저장소 격리)</span>
            </div>
            <h1 class="h1">GitHub Private 저장소 동기화</h1>
            <p class="subtext">
              정적 웹앱(<span class="mono">fasting-solo</span>)과 개인 단식 기록(<span class="mono">extended-fasting-sync</span>)을 분리합니다.
              <span class="mono">dirtyMonths + 당월 + 직전월</span>을 함께 동기화해 월 경계 단식도 누락되지 않습니다.
            </p>
          </div>

          <form id="sync-config-form" class="stack-sm" style="margin-top:16px">
            <div class="grid-2">
              <div class="field">
                <label class="label" for="gh-owner">GitHub Owner</label>
                <input id="gh-owner" class="input" type="text" placeholder="예: arxmoa" value="${esc(ghConfig.owner)}" />
              </div>
              <div class="field">
                <label class="label" for="gh-repo">Private 동기화 저장소 이름</label>
                <input id="gh-repo" class="input" type="text" placeholder="예: extended-fasting-sync" value="${esc(ghConfig.repo)}" />
              </div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label class="label" for="gh-branch">브랜치</label>
                <input id="gh-branch" class="input mono" type="text" value="${esc(ghConfig.branch || 'main')}" />
              </div>
              <div class="field">
                <label class="label" for="pidas-origin">P-IDAS 수신 Origin (1-A)</label>
                <input id="pidas-origin" class="input mono" type="url" value="${esc(ghConfig.pidasOrigin || DEFAULT_PIDAS_ORIGIN)}" />
              </div>
            </div>

            <div class="field" style="border-top:1px solid var(--sep);padding-top:14px">
              <div class="meta-row">
                <label class="label" for="gh-pat">Fine-grained PAT 입력 / 교체 (Classic PAT 차단)</label>
                <span class="mono" style="font-size:11.5px;color:var(--text-sec)">${storedPat ? '저장됨 (마스킹 보관 중)' : '미설정'}</span>
              </div>
              <input
                id="gh-pat"
                class="input mono"
                type="password"
                autocomplete="off"
                placeholder="${storedPat ? '새 Fine-grained PAT(github_pat_...)를 입력하면 교체됩니다' : 'github_pat_... (extended-fasting-sync 1개 · Contents: Read and write)'}"
              />
              <span class="mono" style="font-size:11px;color:var(--text-muted)">
                격리 저장 키: localStorage['${PAT_STORAGE_KEY}']
              </span>
            </div>

            <label class="checkbox-row">
              <input id="auto-sync-toggle" type="checkbox" ${syncPrefs.autoSync ? 'checked' : ''} />
              <span>
                <strong>자동 백그라운드 동기화 켜기 (12초 디바운스 + 탭 복귀 Pull)</strong><br />
                변경이 없으면 커밋을 건너뛰므로 빈 커밋이 쌓이지 않습니다.
              </span>
            </label>

            <div class="btn-row" style="margin-top:4px">
              <button type="submit" class="btn-primary">설정·토큰 저장</button>
              <button type="button" class="btn-secondary" ${isSyncing ? 'disabled' : ''} data-action="test-gh-connection">연결 테스트</button>
              <button type="button" class="btn-outline-accent" ${isSyncing ? 'disabled' : ''} data-action="sync-now">
                ${isSyncing ? '동기화 중...' : `지금 동기화 (${targetMonths.join(', ')})`}
              </button>
            </div>

            <div class="btn-row">
              <button type="button" class="btn-secondary" ${isSyncing ? 'disabled' : ''} data-action="pull-all-months">전체 이력 불러오기 (data/*)</button>
              <button type="button" class="btn-secondary" ${isSyncing ? 'disabled' : ''} data-action="copy-mobile-url">모바일 연결 URL 복사</button>
              <button type="button" class="btn-danger" data-action="clear-pat">토큰 즉시 삭제</button>
            </div>
            <p class="subtext" style="margin:2px 0 0;font-size:11.5px">
              개인 기기 전송 후 기록 삭제 권장
            </p>

            ${
              syncResult &&
              syncResult.status !== 'auth_error' &&
              syncResult.status !== 'conflict' &&
              syncResult.status !== 'rate_limited'
                ? `<div class="banner ${syncResult.status === 'ok' ? 'banner-green' : 'banner-amber'}" role="status"><p class="banner-body">${esc(syncResult.message)}</p></div>`
                : ''
            }
          </form>

          <hr class="divider" />

          <div class="stack-sm" style="gap:6px;font-size:12px;color:var(--text-sec)">
            <p class="h3" style="color:var(--text)">개선된 Private 저장소 동기화 규약</p>
            <p style="margin:0">• <strong>No-op 커밋 생략:</strong> 병합 결과가 원격과 동일하면 PUT을 생략해 빈 커밋을 만들지 않습니다.</p>
            <p style="margin:0">• <strong>하위 배열 합집합 병합:</strong> PC·모바일 동시 기록 시 전해질·체크인·보식 항목이 덮어씌워지지 않고 id 기준으로 합쳐집니다.</p>
            <p style="margin:0">• <strong>캐시 방지 + 백오프 재시도:</strong> 모든 GET에 <span class="mono">cache: 'no-store'</span>를 적용해 409 재시도 시 구 SHA 캐시 충돌을 방지합니다.</p>
            <p style="margin:0">• <strong>월 경계 보호:</strong> 당월(<span class="mono">${esc(currentMonthPath)}</span>, ${activeMonthlyCount}건) + 직전월 + 미동기화 월(${dirtyMonths.length > 0 ? esc(dirtyMonths.join(', ')) : '없음'})을 한 번에 동기화합니다.</p>
            <p style="margin:0">• <strong>Private 데이터 격리:</strong> 정적 앱(<span class="mono">fasting-solo</span>)과 분리된 Private 저장소(<span class="mono">extended-fasting-sync</span>)에 <span class="mono">data/*.json</span>을 저장하며, Pages 배포 시 <span class="mono">_site/</span> 스테이징으로 <span class="mono">data/</span>를 원천 배제합니다.</p>
          </div>

          <hr class="divider" />

          <div class="meta-row">
            <span class="h3">로컬 JSON 백업 · 복원 (PAT 제외)</span>
            <div class="btn-row">
              <button type="button" class="btn-secondary" data-action="export-backup">백업 다운로드</button>
              <button type="button" class="btn-secondary" data-action="trigger-import">백업 복원</button>
              <button type="button" class="btn-ghost" data-action="load-demo-seed">샘플 2건 추가</button>
              <input id="backup-file-input" type="file" accept="application/json,.json" hidden />
            </div>
          </div>
          ${backupMessage ? `<p style="margin:8px 0 0;font-size:12px;color:var(--accent)">${esc(backupMessage)}</p>` : ''}
        </section>

        <aside class="card col-5">
          <h2 class="h2">장기 단식 안전 가이드 요약</h2>
          <p class="subtext">물단식·전해질·보식 핵심 실전 원칙</p>
          <hr class="divider" />
          <div class="list-divided">
            ${SAFETY_GUIDE_ITEMS.map(
              (item) => `
                <article style="padding:12px 0;border-bottom:1px solid var(--sep)">
                  <h3 class="h3">${esc(item.title)}</h3>
                  <p class="subtext" style="margin-top:4px">${esc(item.body)}</p>
                </article>`,
            ).join('')}
          </div>
        </aside>
      </div>
    </div>`;
}
