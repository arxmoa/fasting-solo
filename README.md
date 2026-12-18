# Fasting Solo — 단일 레포 장기 단식 트래커 (Zero-Build ESM PWA)

`arxmoa/extended-fasting`의 단식·전해질·보식·`pidas-bridge/v1` 기능을 기반으로, `EternalOlive/speaking-matrix` 스타일의 **빌드 없는(Zero-Build) 단일 레포 구조**로 재설계하고 동기화 엔진의 구조적 약점을 개선한 웹앱입니다.

---

## 핵심 아키텍처 & 개선점

1. **Zero-Build Native ESM 단일 레포**
   - `npm install`·번들러 없이 `index.html`, `styles/main.css`, `src/*.js`만으로 GitHub Pages에 바로 호스팅됩니다.
   - GitHub Pages 주소(`https://<owner>.github.io/<repo>/`)에서 접속 시 동기화 설정의 `owner` / `repo`가 자동 입력됩니다.
2. **데이터 커밋 시 재배포 차단 (`paths` 화이트리스트)**
   - `docs/workflows/deploy.yml`을 `.github/workflows/deploy.yml`로 복사해 두면, `data/YYYY-MM.json` 동기화 커밋이 쌓여도 GitHub Pages가 재배포되지 않습니다.
3. **업그레이드된 GitHub LWW 동기화 (`src/lib/ghSync.js`)**
   - **`cache: 'no-store'` 강제:** 409 충돌 재시도 시 브라우저 캐시(구 SHA)로 인한 연쇄 실패 차단.
   - **No-op `PUT` 생략:** 병합 결과가 원격과 동일하면 `PUT`을 건너뛰어 빈 커밋이 쌓이지 않습니다.
   - **하위 배열 합집합(Union) 병합:** PC·모바일 동시 기록 시 `electrolytes`, `check_ins`, `refeed_meals`가 덮어씌워지지 않고 `id` 기준으로 병합(Soft Delete 포함)됩니다.
   - **월 경계 보호 (`dirtyMonths + 당월 + 직전월`):** 12월 31일 시작 → 1월 2일 종료 같은 월 경계 단식도 누락 없이 동기화되며, 새 기기용 **전체 이력 불러오기 (`data/*`)**를 지원합니다.
   - **403 Rate Limit vs 토큰 만료 분리** 및 **409 지수 백오프 재시도(300ms → 800ms)**.
   - **선택적 자동 동기화:** 12초 디바운스 Push + 탭 복귀(`visibilitychange`) Pull.
4. **완전한 `pidas-bridge/v1` 호환 & 기존 백업 호환**
   - `extended-fasting-backup/v1` 스키마를 유지하므로 기존 `extended-fasting` 백업 JSON을 그대로 복원할 수 있습니다.
   - 1차 전송(`fast_ended`)과 보식 완료 후 2차 Upsert(`completed`)에 동일한 KST 기반 `idempotency_key`를 사용합니다.

---

## 3단계 실행 가이드

### 1. GitHub Pages 배포 워크플로 활성화 (권장)
데이터 커밋 시 재배포를 막기 위해 `docs/workflows/deploy.yml`을 `.github/workflows/deploy.yml`로 복사해 푸시한 뒤,  
**Settings → Pages → Source: GitHub Actions**를 선택합니다.  
(간단하게 쓰려면 **Deploy from a branch → `main` / `/(root)`**로도 즉시 동작합니다.)

### 2. Fine-grained PAT 연결 (PC ↔ 모바일 동기화)
1. [GitHub Fine-grained PAT](https://github.com/settings/personal-access-tokens/new) 생성
   - **Repository access:** Only select repositories → `fasting-solo` 1개만 선택
   - **Permissions → Contents:** `Read and write`
2. 웹앱 **동기화·가이드** 탭에서 PAT 입력 → **설정·토큰 저장** → **연결 테스트**

> **프라이버시 참고:** GitHub Free 플랜에서 GitHub Pages를 사용하려면 저장소가 Public이어야 하므로 `data/YYYY-MM.json`도 공개됩니다. 건강 기록을 비공개로 유지하고 싶다면 저장소를 Private으로 전환(GitHub Pro 또는 Cloudflare Pages 연동)하거나, 동기화 대상 레포 이름만 별도 Private 저장소로 지정해 사용할 수 있습니다.

### 3. 로컬 실행 및 테스트
```bash
# 로컬 정적 서버 실행 (아무 정적 서버나 가능)
npx serve .

# Node.js 내장 테스트 실행 (외부 패키지 불필요)
node --test tests/*.test.mjs
```
