export const FASTING_PRESETS = [
  { hours: 16, label: '16시간', subtitle: '16:8 간헐적', refeedSummary: '일반 저탄수 식사 가능' },
  { hours: 24, label: '24시간', subtitle: '1일 1식 (OMAD)', refeedSummary: '가벼운 단백질·채소 우선' },
  { hours: 36, label: '36시간', subtitle: '격일 단식 (ADF)', refeedSummary: '소화 잘되는 연식 1~2끼' },
  { hours: 48, label: '48시간', subtitle: '2일 물단식', refeedSummary: '1일 보식 (유동식 → 연식)' },
  { hours: 72, label: '72시간', subtitle: '3일 물단식 정석', refeedSummary: '1.5~3일 단계별 보식 필수' },
  { hours: 120, label: '120시간', subtitle: '5일 장기 단식', refeedSummary: '3~5일 엄격한 보식 필수' },
];

export const FASTING_MODE_META = {
  water_only: {
    label: '순수 물단식',
    shortLabel: '물단식',
    description: '물과 무당 전해질(천일염·칼륨·마그네슘)만 허용하는 정석 방식',
  },
  flexible_zero: {
    label: '완화 단식',
    shortLabel: '완화형',
    description: '물·전해질 외 블랙커피, 무가당 차, 물에 희석한 애사비까지 허용',
  },
  bone_broth: {
    label: '사골국 병행',
    shortLabel: '사골병행',
    description: '장기 구간 기력 저하 시 간을 약하게 한 사골국물 소량을 허용하는 수정 단식',
  },
};

export const METABOLIC_STAGES = [
  {
    id: 'blood_sugar',
    minHours: 0,
    maxHours: 12,
    title: '혈당 안정화',
    rangeLabel: '0 ~ 12시간',
    summary: '마지막 식사 소화가 마무리되고 인슐린 분비가 서서히 내려갑니다.',
    tip: '수분을 충분히 마시고, 카페인은 위장 자극을 보며 조절하세요.',
  },
  {
    id: 'glycogen',
    minHours: 12,
    maxHours: 24,
    title: '글리코겐 소모',
    rangeLabel: '12 ~ 24시간',
    summary: '간 글리코겐을 소진하며 지방 동원 준비로 전환됩니다. 첫 허기 파도가 찾아옵니다.',
    tip: '가벼운 두통이나 허기가 오면 물 300ml와 천일염 한 꼬집을 먼저 보충하세요.',
  },
  {
    id: 'ketosis',
    minHours: 24,
    maxHours: 48,
    title: '케토시스 진입',
    rangeLabel: '24 ~ 48시간',
    summary: '글리코겐 고갈 후 지방산이 케톤체로 전환됩니다. 아세톤 입냄새가 날 수 있습니다.',
    tip: '신장의 나트륨 배출이 빨라집니다. 나트륨·칼륨·마그네슘 분할 섭취가 핵심입니다.',
  },
  {
    id: 'autophagy',
    minHours: 48,
    maxHours: 72,
    title: '자가포식 활성',
    rangeLabel: '48 ~ 72시간',
    summary: '세포 재활용(오토파지)이 활성화되고 그렐린 안정으로 허기가 잦아드는 구간입니다.',
    tip: '일어설 때 기립성 저혈압을 주의하고, 보식용 사골국·미음 재료를 미리 준비하세요.',
  },
  {
    id: 'deep_fast',
    minHours: 72,
    maxHours: null,
    title: '심화 장기 구간',
    rangeLabel: '72시간 이상',
    summary: '깊은 케토시스와 면역 재편이 진행되지만 전해질 불균형·체력 저하 위험이 커집니다.',
    tip: '격한 운동과 뜨거운 사우나를 피하고, 위험 신호 시 즉시 안전하게 중단하세요.',
  },
];

export const SYMPTOM_META = [
  {
    code: 'headache',
    label: '두통',
    isRedFlag: false,
    guidance: '나트륨 부족의 가장 흔한 신호입니다. 물과 소금 1g을 나누어 섭취해 보세요.',
  },
  {
    code: 'dizziness',
    label: '기립성 어지러움',
    isRedFlag: false,
    guidance: '누웠다 일어날 때 천천히 움직이고, 전해질(소금·칼륨)과 수분을 보충하세요.',
  },
  {
    code: 'hunger_wave',
    label: '가짜 배고픔',
    isRedFlag: false,
    guidance: '그렐린 파도는 보통 20~30분 뒤 가라앉습니다. 따뜻한 물이나 탄산수가 도움이 됩니다.',
  },
  {
    code: 'keto_breath',
    label: '아세톤 입냄새',
    isRedFlag: false,
    guidance: '지방 연소(케토시스) 진입 신호입니다. 수분 섭취와 혀 클리너 관리가 효과적입니다.',
  },
  {
    code: 'tingling',
    label: '근육 경련·손발 저림',
    isRedFlag: false,
    guidance: '마그네슘과 칼륨 부족 가능성이 높습니다. 마그네슘 글리시네이트와 저염소금을 챙기세요.',
  },
  {
    code: 'mental_clarity',
    label: '정신 맑음',
    isRedFlag: false,
    guidance: '케톤 에너지 전환이 안정적으로 이루어지고 있는 긍정적 상태입니다.',
  },
  {
    code: 'insomnia',
    label: '수면 얕음·불면',
    isRedFlag: false,
    guidance: '단식 중 교감신경 활성으로 흔히 발생합니다. 취침 전 마그네슘 보충이 도움이 됩니다.',
  },
  {
    code: 'chest_pain',
    label: '가슴 통증·심한 두근거림',
    isRedFlag: true,
    guidance: '전해질 이상 또는 부정맥 위험 신호입니다. 즉시 단식을 중단하고 진료 받으세요.',
  },
  {
    code: 'near_syncope',
    label: '실신 직전 심한 어지러움',
    isRedFlag: true,
    guidance: '심한 저혈압·저혈당 가능성이 있습니다. 즉시 눕고 단식을 중단해 염분과 유동식을 섭취하세요.',
  },
  {
    code: 'persistent_vomiting',
    label: '지속 구토·식은땀',
    isRedFlag: true,
    guidance: '탈수 및 대사 이상 신호입니다. 즉시 단식을 중단하고 수분·전해질 회복을 우선하세요.',
  },
];

export const DAILY_ELECTROLYTE_TARGETS = {
  water_ml: 2500,
  sodium_g: 4.0,
  potassium_g: 2.0,
  magnesium_mg: 350,
};

export const ELECTROLYTE_QUICK_ACTIONS = [
  {
    id: 'water_250',
    buttonLabel: '물 +250ml',
    subLabel: '한 컵 수분 보충',
    entry: { kind: 'water', label: '물 250ml', sodium_g: 0, potassium_g: 0, magnesium_mg: 0, water_ml: 250 },
  },
  {
    id: 'water_500',
    buttonLabel: '물 +500ml',
    subLabel: '텀블러 1병',
    entry: { kind: 'water', label: '물 500ml', sodium_g: 0, potassium_g: 0, magnesium_mg: 0, water_ml: 500 },
  },
  {
    id: 'sodium_1g',
    buttonLabel: '소금 +1g',
    subLabel: '천일염·핑크솔트',
    entry: { kind: 'sodium', label: '천일염·핑크솔트 1g', sodium_g: 1, potassium_g: 0, magnesium_mg: 0, water_ml: 250 },
  },
  {
    id: 'potassium_05g',
    buttonLabel: '칼륨 +0.5g',
    subLabel: '저염소금(뉴솔트)',
    entry: { kind: 'potassium', label: '저염소금(칼륨) 0.5g', sodium_g: 0, potassium_g: 0.5, magnesium_mg: 0, water_ml: 250 },
  },
  {
    id: 'magnesium_100',
    buttonLabel: '마그네슘 +100mg',
    subLabel: '글리시네이트',
    entry: { kind: 'magnesium', label: '마그네슘 글리시네이트 100mg', sodium_g: 0, potassium_g: 0, magnesium_mg: 100, water_ml: 150 },
  },
  {
    id: 'snake_juice',
    buttonLabel: '스네이크 주스',
    subLabel: '500ml · Na 1g · K 0.5g',
    entry: { kind: 'snake_juice', label: '스네이크 주스 500ml', sodium_g: 1, potassium_g: 0.5, magnesium_mg: 0, water_ml: 500 },
  },
];

export const REFEED_QUICK_MEALS = [
  { stage: 1, name: '사골국 250ml', portion: '건더기 없이 따뜻하게' },
  { stage: 1, name: '쌀미음 200ml', portion: '아주 묽게 천천히' },
  { stage: 1, name: '야채수(양배추물) 250ml', portion: '무가염 채소 우린 물' },
  { stage: 2, name: '반숙 계란 2개', portion: '소금 약간, 천천히 씹기' },
  { stage: 2, name: '순두부 반모', portion: '간장 소량' },
  { stage: 2, name: '삶은 양배추 100g', portion: '부드럽게 푹 익혀서' },
  { stage: 3, name: '흰살생선 구이 120g', portion: '기름·양념 최소화' },
  { stage: 3, name: '아보카도 반 개 & 두부', portion: '저탄수 자연식 복귀' },
];

export const REFEED_FORBIDDEN_FOODS = [
  { name: '밀가루 (라면·빵·면)', reason: '급격한 혈당 스파이크와 위장 팽만·부종 유발' },
  { name: '설탕·과일주스·단 음료', reason: '인슐린 급상승으로 리피딩 증후군 및 폭식 유발' },
  { name: '맵고 짠 자극적 배달음식', reason: '휴식 중이던 위 점막 손상 및 극심한 복통' },
  { name: '기름진 고기·튀김 과식', reason: '소화 효소 분비가 줄어든 상태에서 소화불량·설사' },
];

export const SAFETY_GUIDE_ITEMS = [
  {
    title: '01. 물단식 전해질 기준 (저나트륨혈증 예방)',
    body: '3일(72시간) 이상 단식 시 인슐린 저하로 신장이 나트륨과 수분을 빠르게 배출합니다. 맹물만 과도하게 마시면 두통·어지러움·무기력증이 오므로 하루 천일염·핑크솔트 3~5g, 저염소금(칼륨) 1~3g, 마그네슘 글리시네이트 300~400mg을 여러 번 나누어 보충합니다.',
  },
  {
    title: '02. 기립성 저혈압 & 아세톤 입냄새 대처',
    body: '48시간 이후 혈압·혈당 하강으로 일어설 때 눈앞이 핑 도는 기립성 저혈압이 흔합니다. 샤워·기상 시 천천히 움직이고 벽을 짚으세요. 호흡에서 나는 과일·아세톤 냄새는 케토시스 진입의 자연스러운 신호입니다.',
  },
  {
    title: '03. 제로콜라 · 아메리카노 · 애사비 허용 기준',
    body: '엄격한 물단식은 물과 무당 전해질만 허용합니다. 완화형에서는 블랙커피·무가당 차·희석한 애사비를 허용하지만, 제로 탄산음료의 감미료는 가짜 배고픔을 자극할 수 있어 장기 단식에서는 가급적 피합니다.',
  },
  {
    title: '04. 보식 기간 공식 & 리피딩 증후군 예방',
    body: '최소 단식 기간의 절반 이상(72시간 단식 = 최소 1.5~3일) 보식을 지킵니다. 1단계 유동식(사골국·미음·야채수) → 2단계 연식(반숙 계란·순두부·삶은 양배추) → 3단계 자연식 순서로 복귀하며 밀가루·당류·폭식을 피합니다.',
  },
  {
    title: '05. 단식 금기 대상자 및 즉시 중단 신호',
    body: '당뇨병 약물 복용자, 임산부·수유부, 성장기 청소년, 섭식장애 병력자, 저체중자는 장기 단식을 금지합니다. 가슴 통증·부정맥·실신 직전 어지러움·지속 구토가 나타나면 즉시 단식을 중단하고 진료를 받으세요.',
  },
];

export function activeSubItems(items) {
  return Array.isArray(items) ? items.filter((item) => item && !item.deleted_at) : [];
}

export function getMetabolicStage(elapsedHours) {
  const safeHours = Math.max(0, Number(elapsedHours) || 0);
  for (let i = METABOLIC_STAGES.length - 1; i >= 0; i -= 1) {
    if (safeHours >= METABOLIC_STAGES[i].minHours) {
      return METABOLIC_STAGES[i];
    }
  }
  return METABOLIC_STAGES[0];
}

export function getNextMetabolicStage(elapsedHours) {
  const safeHours = Math.max(0, Number(elapsedHours) || 0);
  return METABOLIC_STAGES.find((stage) => stage.minHours > safeHours) ?? null;
}

export function getElapsedHours(startedAt, endOrNowMs) {
  return Math.max(0, (endOrNowMs - startedAt) / 3_600_000);
}

export function formatDurationHms(durationMs) {
  const totalSec = Math.max(0, Math.floor(durationMs / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function roundHours1(hours) {
  return Math.round(Math.max(0, hours) * 10) / 10;
}

export function detectRedFlagSymptoms(symptoms) {
  const set = new Set(symptoms);
  return SYMPTOM_META.filter((item) => item.isRedFlag && set.has(item.code));
}

export function calculateElectrolyteTotals(session) {
  let count = 0;
  let sodium_g = 0;
  let potassium_g = 0;
  let magnesium_mg = 0;
  let water_ml = 0;

  for (const entry of activeSubItems(session?.electrolytes)) {
    sodium_g += Number(entry.sodium_g) || 0;
    potassium_g += Number(entry.potassium_g) || 0;
    magnesium_mg += Number(entry.magnesium_mg) || 0;
    water_ml += Number(entry.water_ml) || 0;
    if (entry.kind !== 'water') {
      count += 1;
    }
  }

  return {
    count,
    sodium_g: Math.round(sodium_g * 10) / 10,
    potassium_g: Math.round(potassium_g * 10) / 10,
    magnesium_mg: Math.round(magnesium_mg),
    water_ml: Math.round(water_ml),
  };
}

export function calculateRecommendedRefeedHours(actualFastHours) {
  if (actualFastHours < 24) {
    return {
      minHours: 4,
      idealHours: 8,
      riskLevel: 'low',
      summary: '24시간 미만 단식은 가벼운 저탄수 단백질 식사로 부드럽게 복귀하면 충분합니다.',
    };
  }
  if (actualFastHours < 48) {
    return {
      minHours: 12,
      idealHours: 24,
      riskLevel: 'low',
      summary: '최소 1~2끼는 국물·연식 위주로 천천히 먹고 당류·밀가루를 피하세요.',
    };
  }
  if (actualFastHours < 72) {
    return {
      minHours: Math.round(actualFastHours * 0.5),
      idealHours: Math.round(actualFastHours * 0.75),
      riskLevel: 'moderate',
      summary: '유동식(사골국·미음)으로 위를 깨운 뒤 1~2일간 연식과 저탄수 단백질을 늘려가세요.',
    };
  }
  return {
    minHours: Math.round(actualFastHours * 0.5),
    idealHours: Math.round(actualFastHours),
    riskLevel: 'high',
    summary:
      '72시간 이상 장기 단식 후에는 단식 기간의 50~100% 동안 3단계 보식을 지켜 리피딩 증후군을 예방해야 합니다.',
  };
}

export function calculateSnakeJuiceRecipe(liters) {
  const safeLiters = Math.max(0.5, Math.min(4, Number(liters) || 2));
  const scale = safeLiters / 2;
  return {
    liters: Math.round(safeLiters * 10) / 10,
    water_ml: Math.round(safeLiters * 1000),
    pinkSalt_g: Math.round(2.5 * scale * 10) / 10,
    potassiumChloride_g: Math.round(5.0 * scale * 10) / 10,
    bakingSoda_g: Math.round(4.5 * scale * 10) / 10,
    magnesiumGlycinate_mg: Math.round(350 * scale),
  };
}

export function formatKstDisplayDateTime(epochMs) {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(epochMs));
}

export function formatKstShortTime(epochMs) {
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(epochMs));
}

export function toDatetimeLocalKstValue(epochMs = Date.now()) {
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
  for (const p of parts) map[p.type] = p.value;
  const hh = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hh}:${map.minute}`;
}

export function createDemoSeedSessions() {
  const s1Start = Date.parse('2026-12-10T20:00:00+09:00');
  const s1End = Date.parse('2026-12-13T20:00:00+09:00');
  const s1RefeedDone = Date.parse('2026-12-15T12:00:00+09:00');

  const s2Start = Date.parse('2026-12-15T20:00:00+09:00');
  const s2End = Date.parse('2026-12-17T08:00:00+09:00');

  return [
    {
      id: 'seed-fast-36h-20261215',
      started_at: s2Start,
      ended_at: s2End,
      target_hours: 36,
      mode: 'water_only',
      status: 'fast_ended',
      start_weight_kg: 73.4,
      end_weight_kg: 72.1,
      electrolytes: [
        { id: 'el-seed-2a', at: s2Start + 14 * 3_600_000, kind: 'sodium', label: '천일염 1g + 미온수', sodium_g: 1, potassium_g: 0, magnesium_mg: 0, water_ml: 400 },
        { id: 'el-seed-2b', at: s2Start + 22 * 3_600_000, kind: 'snake_juice', label: '스네이크 주스 500ml', sodium_g: 1, potassium_g: 0.5, magnesium_mg: 0, water_ml: 500 },
        { id: 'el-seed-2c', at: s2Start + 28 * 3_600_000, kind: 'magnesium', label: '마그네슘 글리시네이트 200mg', sodium_g: 0, potassium_g: 0, magnesium_mg: 200, water_ml: 250 },
      ],
      check_ins: [
        { id: 'ci-seed-2a', at: s2Start + 24 * 3_600_000, weight_kg: 72.5, symptoms: ['hunger_wave', 'mental_clarity'], note: '24시간 넘기니 허기가 잦아들고 집중력이 올라옴' },
      ],
      refeed_completed: false,
      refeed_completed_at: null,
      refeed_meals: [
        { id: 'rf-seed-2a', at: s2End + 1_800_000, stage: 1, name: '사골국 250ml', portion: '건더기 없이 따뜻하게', tolerance: 'good' },
      ],
      note: '36시간 격일 물단식 완주. 1차 사골국 보식 진행 중',
      pidas_last_sent_stage: 'fast_ended',
      pidas_last_sent_at: s2End + 600_000,
      updated_at: s2End + 1_800_000,
      deleted_at: null,
    },
    {
      id: 'seed-fast-72h-20261210',
      started_at: s1Start,
      ended_at: s1End,
      target_hours: 72,
      mode: 'water_only',
      status: 'completed',
      start_weight_kg: 75.2,
      end_weight_kg: 72.9,
      electrolytes: [
        { id: 'el-seed-1a', at: s1Start + 16 * 3_600_000, kind: 'sodium', label: '히말라야 핑크솔트 1g', sodium_g: 1, potassium_g: 0, magnesium_mg: 0, water_ml: 500 },
        { id: 'el-seed-1b', at: s1Start + 24 * 3_600_000, kind: 'snake_juice', label: '스네이크 주스 500ml', sodium_g: 1, potassium_g: 0.5, magnesium_mg: 0, water_ml: 500 },
        { id: 'el-seed-1c', at: s1Start + 36 * 3_600_000, kind: 'magnesium', label: '마그네슘 글리시네이트 200mg', sodium_g: 0, potassium_g: 0, magnesium_mg: 200, water_ml: 250 },
      ],
      check_ins: [
        { id: 'ci-seed-1a', at: s1Start + 38 * 3_600_000, weight_kg: 73.8, ketone_mmol: 1.8, symptoms: ['keto_breath', 'dizziness'], note: '케톤 입냄새 시작, 소금물 보충 후 어지러움 완화' },
        { id: 'ci-seed-1b', at: s1Start + 60 * 3_600_000, weight_kg: 73.1, ketone_mmol: 3.1, symptoms: ['mental_clarity'], note: '48시간 이후 배고픔이 거의 사라지고 정신이 맑았음' },
      ],
      refeed_completed: true,
      refeed_completed_at: s1RefeedDone,
      refeed_meals: [
        { id: 'rf-seed-1a', at: s1End + 1_800_000, stage: 1, name: '사골국 250ml', portion: '건더기 없이 따뜻하게', tolerance: 'good' },
        { id: 'rf-seed-1b', at: s1End + 14_400_000, stage: 2, name: '반숙 계란 2개', portion: '소금 약간', tolerance: 'good' },
      ],
      note: '72시간 단식 + 2단계 보식까지 이상 없음',
      pidas_last_sent_stage: 'completed',
      pidas_last_sent_at: s1RefeedDone,
      updated_at: s1RefeedDone,
      deleted_at: null,
    },
  ];
}
