# Vercel Active CPU 원인 조사·수정
상태: 중단(사용자 11-26 로컬 전용 결정)
부서: dev
라운드: 1/2
검수: 차단(실패 1: 기준3 감소 22~30%로 50% 미달, 브리프대로 숫자 적고 마감)
사람 결정: 2
총괄에게: 원인은 11/22부터 매분 접속하는 외부 Go 클라이언트(30일 CPU의 약 86%). 코드 수정은 요청당 CPU만 22~30% 줄여 청구액엔 효과 작음(추정). 폴러 처리(결정 A)가 핵심
갱신: 2026-11-25 12:35
## 브리프
사용자 원문(11-25): "vercel 사용량 꽉찼대 확인해봐 해결방법도" → 해결안 1번(edunet-mcp 원인 조사·수정, 무료) "1번 ㄱㄱ".
지표: Vercel 팀 Fluid Active CPU 최근 30일 5h 28m / 4h(137%) → 4h 아래. edunet-mcp 4h 34m(83.6%).
완료 기준(고정):
1. 원인 후보마다 근거(로그 줄 수·경로별 횟수·프로파일 숫자). 근거 없는 것은 "추정".
2. 수정 뒤 `npm test`·`npm run build:vercel` 통과, search_edunet 입출력 계약 유지.
3. 측정 스크립트로 수정 전후 호출당 CPU(처리 시간) 감소, 원인 경로 기준 50% 이상.
4. 사용자 결정 묶음(배포 여부, 기능을 줄이는 선택지).
예산: 라운드 ≤2, Codex ≤30, 유료 API 0, 에듀넷 실호출 ≤30.
금지: 배포·push·Vercel 설정 변경·.env 읽기.

## 총괄 메모
- 2026-12-02 23:59 총괄 마감(주간 정리): 사용자 11-26 "로컬 전용" 결정으로 CPU 줄이기 목표가 없어져 마감. 남은 사람 일(Vercel edunet-mcp 프로젝트 삭제 또는 Pause 유지, Pro 요금제 유지)은 BOARD 대기 줄에 있음. 로컬 커밋 4개는 push 안 함. 상태 줄은 총괄이 바꿈.

## 라운드
### 조사 (11-25 11:35~)
- 로컬 측정(`.scratch/cpu/probe.mjs`, 실제 Vercel 핸들러 + 가짜 에듀넷 XML 응답, 요청 종류별 200회): 따뜻한 인스턴스 요청당 CPU 평균 initialize 3.7ms · tools/list 4.4ms · search_edunet 3.8ms(클라이언트 쪽 fetch CPU 포함). 콜드 import 140~190ms. `createServer()` 단독 0.9ms/회(500회 평균). CPU 프로파일 상위는 zod 432ms/600요청(0.7ms/요청), undici 154ms.
- 성취수준 읽기 경로(`read_edunet_achievement` → `gateway.run`): 읽기 1회마다 새 Node 프로세스 fork + 워커가 파서(kordoc·pdfjs) import + 첨부 전체 다운로드 + 전체 파싱(PDF는 `restorePdfRulingSpans`로 한 번 더). 합성 3KB PDF로도 import 297ms + 파싱 126ms = 423ms CPU(maxRSS 119MB), HWP 218ms. 커서로 다음 쪽을 읽을 때도 같은 일을 처음부터 되풀이한다(`read-service.ts:104-108`, 캐시 없음).
- Vercel Observability(Aside, 최근 12시간 · Production): `/api/mcp` 935회, Active CPU 60s(호출당 평균 64ms, P75 69ms), 오류 0%, 메모리 평균 198MB. 5분 구간당 ~20회(08:00 KST부터 계단식 증가). 로그 상세 6줄: 호출당 Duration 33~102ms, Active CPU 33~96ms, 함수 리전 iad1.
- Vercel Usage 30일 edunet-mcp(Aside 일별 막대, 원문 `.scratch/cpu/aside-vercel-1.md`): 호출 10,937회 · Active CPU 4h37m.

| 기간 | 호출 | Active CPU | 호출당 |
|---|---|---|---|
| 10/26~11/21 (27일) | 2,883 (하루 15~259) | 하루 18초~2분50초 | - |
| 11/22 | 1,517 | 45m39s | 1.8s |
| 11/23 | 3,119 | 1h31m | 1.75s |
| 11/24 | 2,725 | 1h20m | 1.76s |
| 11/25(진행 중) | 693 | 20m39s | 1.79s |

  → 11/22~11/25 합 3h57m = 30일 4h37m의 약 86%. 배포는 9/21이 마지막(Production `dpl_8VdwcSHP3…`)이라 코드 변경 탓이 아니다.
- 급증 트래픽의 정체(로그 1시간 50줄+): 매분 :28~:29초에 같은 6건. POST /api/mcp 200 · POST 202 · POST 200 · POST 200 · GET `/.well-known/oauth-protected-resource` 404 · GET `/.well-known/oauth-protected-resource/api/mcp` 404. UA 전부 `Go-http-client/2.0`, 국가 KR. 즉 MCP 클라이언트가 매분 새로 접속(initialize → initialized → 목록 조회)하는 폴링이다. 하루 함수 호출 최대 5,760회. 어떤 서비스인지는 확인 못 함(추정: 11/22 전후로 이 주소를 등록한 외부 MCP 플랫폼·디렉터리의 상태 점검. 한국발 Go 클라이언트).
- 설명 안 되는 차이(확인 못 함): 함수 실행 1건의 Active CPU는 33~96ms(Observability)인데 Usage는 호출당 약 1.75초다. 같은 날 Observability 12시간 60s vs Usage 11/25 20m39s. 추정: 요청 처리 밖의 인스턴스 초기화(콜드 스타트) CPU가 Usage에만 잡힌다. 로컬 새 프로세스 부팅 CPU는 Node 단독 49ms, `api/mcp.mjs` import 포함 255ms(8회 평균), 부팅 때 JS 182파일 2.1MB(대부분 MCP SDK·zod).
- 로컬 서버 쪽만 잰 요청당 CPU(`.scratch/cpu/client.mjs`, 300회 평균): initialize 2.09ms · initialized 2.08ms · tools/list 4.95ms · search_edunet 5.68ms. CPU 프로파일(`.scratch/cpu/prof2`): 활성 CPU 2.8s 중 1.49s(53%)가 `createServer → registerTool → standardSchemaToJsonSchema`(zod→JSON Schema 변환, 요청마다 반복), 그중 1.35s가 성취수준 도구 스키마.
- 원인 정리: ① 직접 원인 = 11/22부터 매분 접속하는 외부 Go 클라이언트(근거: 일별 표, 로그 6줄 패턴). ② 요청당 함수 CPU의 절반 = 요청마다 반복되는 스키마 변환(근거: 프로파일 53%). ③ 호출당 Usage 1.75s 중 대부분은 요청 처리 밖(추정: 콜드 스타트) — 코드 수정으로 줄일 수 있는 몫은 ②와 부팅 일부뿐이다. ④ 성취수준 읽기(요청마다 fork·전체 파싱)는 무겁지만 30일 사용량의 원인이라는 근거는 없다(11/21 전 하루 CPU ≤2분50초).

### 라운드 1 (구현 Codex gpt-6.1-sol workspace-write 1회 · 검수 부서장 diff 전수)
- 변경: `src/schema-cache.ts`(새, 53줄: 스키마 객체·방향·target별 JSON Schema 변환 결과를 프로세스당 1회 계산, 호출마다 `structuredClone`으로 돌려줌, 검증은 원래 zod), `src/server.ts`·`src/achievement/register.ts`(registerTool에 모듈 수준 래핑 스키마), `tests/schema-cache.test.mjs`(새 9개: tools/list 변경 전후 바이트 일치 3조합, 잘못된 입력 오류 6종 일치, 원래 변환이 두 번째 서버부터 0회, 캐시 오염 불가), `scripts/measure-remote-cpu.mjs`(새, 227줄).
- 코드 검사: `npm test` → tests 245 · pass 245 · fail 0(변경 전 236/236). `npm run build:vercel` → 종료 0, "Vercel function ready: 827 files, 71.35 MiB".
- 측정(`scripts/measure-remote-cpu.mjs`, 오프라인·에듀넷 실호출 0, 서버 프로세스 CPU, 묶음 평균의 중앙값). 출처 JSON 키 `measurements.<kind>.cpuMsPerRequest`:

| 요청 | Codex 전 | Codex 후 | 감소 | A/B1 전 | A/B1 후 | 감소 |
|---|---|---|---|---|---|---|
| initialize | 2.45 | 1.87 | 23.5% | 2.22 | 1.44 | 35.3% |
| initialized | 1.56 | 1.66 | -6.4% | 1.78 | 1.03 | 42.0% |
| tools/list | 3.02 | 1.98 | 34.4% | 2.91 | 2.13 | 26.8% |
| search_edunet | 3.18 | 2.19 | 31.1% | 2.91 | 1.63 | 44.1% |
| poll cycle(4요청 평균) | 2.20 | 1.72 | **21.9%** | 2.06 | 1.45 | **29.9%** |

  파일: `docs/cpu-measurements/2026-11-25-codex-{before,after}.json`(N=300·R=3), `2026-11-25-ab1-{before,after}.json`(N=500·R=5, 같은 시간대에 전·후 번갈아). A/B 2회차는 Bash 10분 제한에 끊겨 버렸다(소스는 변경 후 상태로 복원 확인: `cmp` 일치). 같은 요청을 고친 적 없는 `initialized`가 두 측정에서 -6%·+42%로 갈려 이 PC(Windows 타이머 15.6ms, 다른 작업 동시 실행)의 측정 잡음은 ±20%대다. 별도 프로브(`.scratch/cpu/client.mjs` 300회)에서는 tools/list 4.95→2.35ms(-53%), search 5.68→1.98ms(-65%).
- 판정(부서장 검수, 구현 Codex와 다른 계열):
  1. 원인 근거: **통과** — 위 조사 절의 일별 표·로그 6줄 패턴·프로파일 53%. 추정은 "추정"으로 표시.
  2. 테스트·빌드·계약: **통과** — 245/245, build:vercel 0, tools/list·오류 응답 바이트 일치 테스트. diff는 registerTool 스키마 인자 교체뿐이고 이름·설명·핸들러 불변.
  3. 원인 경로 50% 감소: **실패** — poll cycle 21.9%·29.9%. 브리프대로 숫자를 적고 마감.
  4. 결정 묶음: **통과** — 아래 "사람 결정".
  - 북극성: 아니오(대부분). 요청당 함수 CPU(≈50ms)를 줄였지만 청구 CPU는 호출당 ≈1.75초라 이 수정만으로는 4시간 아래로 못 돌린다(추정). 지표를 움직이는 것은 폴러 처리(사람 결정 A).
- 2라운드를 열지 않은 이유: 남은 로컬 CPU를 더 짜내도 청구 CPU의 수 % 이하만 움직인다(표본 맞추기에 가까움, LEADS 2.4).

## 사람 결정 (묶음, 추천 1번)
A. 매분 폴러(Go-http-client/2.0, KR) 처리 — 11/22 이후 사용량의 약 86%
  1. **추천**: 11/22 전후로 `https://edunet-mcp.vercel.app/api/mcp` 주소를 등록한 곳(MCP 플랫폼·디렉터리·에이전트 서비스)이 있는지 사용자가 확인하고, 있으면 등록을 내리거나 점검 주기를 줄인다. 되돌릴 수 없는 이유: 외부 서비스 계정 조작.
  2. 짚이는 곳이 없으면 Vercel Firewall 사용자 규칙으로 `/api/mcp`에 오는 UA `Go-http-client/2.0` 차단. Vercel 설정 변경이라 사람 몫. 부작용: 같은 UA의 정상 클라이언트도 막힌다.
  3. 원격 MCP에 토큰 요구(공개 접근 기능 축소).
  참고(추정): Usage가 최근 30일 합계라면 폴러를 오늘 멈춰도 11/22~11/24분(약 3h36m)이 30일 창에서 빠질 때(12/22~12/24)까지 4시간 근처에 머문다.
B. 이번 커밋 배포(push + Vercel 재배포)
  1. **추천**: 배포. 도구 계약 동일(테스트로 확인), 요청당 함수 CPU 22~30% 감소. 단 청구 CPU에 대한 효과는 작다(추정).
  2. 보류: A만 먼저 하고 효과를 본다.
C. 6시간 헬스체크(GitHub Actions) — 바꾸지 않음 추천. 하루 4회 × 함수 3호출 = 12호출로 폴러(하루 최대 5,760)의 0.2%.

## 결정
- 성취수준 읽기 결과 캐시(커서 이어 읽기마다 fork·전체 파싱 반복 제거)는 30일 사용량의 원인이라는 근거가 없어 이번에 하지 않음(11/21 전 하루 CPU ≤2분50초). 되돌리기: 해당 없음.
- Codex가 요청 없이 만든 별도 임무 기록 `docs/missions/2026-11-25-schema-cache.md`는 총괄 집계에 중복 임무로 잡혀 지움(사본 `.scratch/cpu/codex-1-mission-copy.md`, 미추적 파일).
- 측정 JSON은 `.scratch`(git 제외)에서 `docs/cpu-measurements/`로 복사해 커밋.

## 백로그
1. 청구 CPU(호출당 ≈1.75s)와 함수 CPU(≈50ms)의 차이 원인 확인: Observability "Cold Start %"는 Pro 잠금. 폴러 차단 뒤 일별 Active CPU/호출을 다시 읽으면 가설(초기화 비용) 검증 가능.
2. 성취수준 읽기 결과를 프로세스 안에서 짧게 재사용(커서 이어 읽기 때 fork·다운로드·파싱 반복 제거). 합성 3KB PDF로도 읽기 1회 423ms CPU.
3. 매분 `remote_protocol_error`와 `responseMode: 'json' drops…` 경고: 폴러 요청 3건이 modern 경로로 들어가 요청마다 `createMcpHandler`를 만든다. 로그 소음 + 요청당 생성 비용. 로컬 재현(2024-11-05·2025-03-26·2025-06-18)에서는 안 나옴.

## 회고
① 산출물 기준: 서버리스 CPU 사용량 조사는 플랫폼의 "요청당 CPU"(Observability)와 "청구 CPU"(Usage 일별)를 둘 다 읽고 호출당 값으로 나눠 비교한다. 이번엔 50ms 대 1.75초로 35배 차이라, 코드 최적화의 상한이 처음부터 정해져 있었다.
② 작업 방법: 원인 찾기는 Usage 일별 막대 → 급증 시작일 → 그 시간대 로그 UA·주기 순서가 빨랐다(급증일 11/22, 배포 9/21 → 외부 트래픽). Aside 그래프 툴팁 읽기는 스크린샷이 자주 시간 초과돼 1시간 넘게 걸렸다; 과제 문장에 "일별 표·로그 상세 6줄만"처럼 범위를 좁혀 주면 줄어든다. Windows `process.cpuUsage()` 측정은 ±20%대 잡음이 있어 전·후를 같은 시간대에 번갈아 재야 한다.
③ 브리프에 빠졌던 것: "원인 경로 50%"를 로컬 처리 CPU로 정의했는데, 청구 지표와의 환산(호출당 청구 CPU)을 먼저 재는 단계가 없었다. 첫 단계로 "Usage 일별 호출·CPU 표"를 두면 수정 목표를 처음부터 맞게 잡는다.
