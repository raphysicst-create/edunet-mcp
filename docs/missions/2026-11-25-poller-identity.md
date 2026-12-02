# 매분 폴러(Go-http-client/2.0) 정체 식별
상태: 완료(사용자 11-26 "나 아니라고"로 정리)
부서: dev
라운드: 1/2
검수: 통과(코드 검사 + 부서장 diff 전수·민감정보 검수, 구현 Codex와 다른 계열)
사람 결정: 1
총괄에게: 정체는 사실로 확인 못 함(지표 아니오, 근거 19건). Go MCP 클라이언트 1개가 사용자와 함께 움직이는 기기에서 돈 것으로 보임(LG U+ 기업망↔가정망↔SKT, JA4 동일). 카카오·클라우드·공개 등록부는 아님(사실). 사용자 기기 확인 1번 추천
갱신: 2026-11-25 23:31

## 브리프
사용자 원문(11-25): "edunet-mcp에 반복적으로 접속하는 Go-http-client의 정체를 식별해 줘. 기존 Vercel 로그에서 확인 가능한 정보를 우선 확보하고, 부족할 경우 MCP 엔드포인트에 임시 진단 로깅을 추가해. (수집 항목 11개, 분석 항목 7개) 기존 MCP 기능과 엔드포인트는 유지하고, 인증 토큰·쿠키·도구 호출 인자 등 민감정보는 기록하지 마. 확인된 사실과 추론을 구분해 보고하고, 정체를 확인하기 전까지 임의로 접속을 차단하지 마. Dev astra 6.0 extra high"
지표: 매분 폴러의 정체를 "확인된 사실"로 말할 수 있는가(예/아니오) + 근거 수.
완료 기준(고정):
1. 보고서의 사용자 분석 항목 7개가 모두 답(사실/추론 표시) 또는 "확인 불가 + 이유".
2. 사실로 적은 줄마다 근거 위치. 근거 없는 줄은 추론 표에만.
3. (2단계면) `npm test`·`npm run build:vercel` 통과, 로깅 켬/끔 MCP 응답 바이트 동일 테스트, 민감정보 미기록 테스트.
4. 차단 0, push·배포·Resume 0(`git log origin/main..HEAD`).
예산: 라운드 ≤2, Codex(astra xhigh) ≤20, Aside ≤4, 유료 API 0.
금지: 프로젝트 밖 수정, push·배포·Resume·차단·Vercel 설정 변경, .env, 민감정보 기록.

## 총괄 메모
- 2026-11-25 · 사용자 확인: 폴러는 사용자 기기가 아니다("나 아니야, 그때 일이 있었어"). 총괄 확인 사실: 사용자가 2026-09-21 09:00 Threads @g1_ai_teacher 글(Ddh0p1djUjw, 공유 7·리포스트 1)에 `edunet-mcp.vercel.app/api/mcp`를 "제가 만든 원격 mcp를 사용한다"로 공개했다(Aside 11-10 수집 posts.json). 추론: 그 글을 본 다른 사람(학교망·집망·휴대폰을 오가는 1인)이 Go 기반 MCP 클라이언트에 등록한 정상 사용자. 차단하지 않음, 지금은 사용자 Pause 상태.
- 2026-11-26 · 사용자 다시 확인 "이거 나 아니라고". 정체 = 공개 주소를 쓰는 다른 사용자(11-25 메모)로 마감. 남은 결정은 vercel-cpu 임무 한 곳(다시 켤지·Pro 유지)
- 2026-12-02 23:59 총괄 마감(주간 정리): 11-26 메모대로 마감된 임무인데 상태 줄이 대기로 남아 있어 총괄이 바꿈. 사용자 11-26 "로컬 전용" 결정으로 폴러 처리도 필요 없어짐.

## 라운드
### 라운드 1 (1단계 기존 기록 + 2단계 진단 로깅 준비) · Aside 1회 · Codex astra xhigh 1회
- 보고서: `docs/poller-identity-2026-11-25.md`(사실 F1~F19, 추론 I1~I8, 항목 7개). 원자료: `.scratch/poller/`(git 제외, 전체 IP는 `evidence.md`).
- Aside 1회(읽기 전용, 약 70분): Pro 전환 뒤 로그 2주 조회가 가능했다. 대시보드 facet 조회로 clientIp·ASN·JA4를 요청 ID별로 묶었다. 상세 패널에는 IP 칸이 없고, IP로 필터하는 기능은 Priority 잠금(402)이다.
- 공개 조회(부서장 Bash): KRNIC whois·APNIC RDAP·nslookup, PlayMCP 공개 API 전수(502), 공식 레지스트리·mcp.so·Glama. Smithery·PulseMCP는 API 키가 있어야 해서 확인하지 못했다.
- 로컬 점검: 이 PC 공인 IP·프로세스·예약 작업·go.mod·설정 파일·작업 폴더 grep. 이 PC는 폴러가 아님(사실 F18).
- 결과: 지표 **아니오**. clientInfo가 로그에 없다. 대신 "카카오·클라우드·공개 등록부가 아니다", "같은 Go 프로그램 하나가 사람의 이동 경로대로 망을 바꿨다"는 근거를 얻었다.
- 2단계 구현(Codex gpt-6-astra xhigh, workspace-write 1회): `src/diagnostic-log.ts`(새 파일, 허용 목록 방식), `src/remote-http.ts` +4줄, `tests/diagnostic-log.test.mjs`(16개), `docs/diagnostic-logging.md`.
- 코드 검사(부서장이 다시 돌림):
  - `npm test` → tests 261, pass 261, fail 0
  - `npm run build:vercel` → 종료 0, "Vercel function ready: 828 files"
  - `node --test tests/diagnostic-log.test.mjs` → pass 16
- 검수(부서장, 다른 계열): diff를 전부 읽었다.
  - remote-http 응답 경로는 바뀌지 않았다. 진단은 finish/close를 듣기만 하고, 예외는 try/catch로 삼킨다.
  - 본문은 허용 칸만 골라 담는다. arguments·params는 접근하지 않는다(tools/call은 `params.name`만).
  - 경로는 pathname만 담고, 문자열은 200자로 자르고 제어문자를 지운다.
- 판정:
  1. 항목 7개: **통과**(보고서 "사용자 분석 항목 7개").
  2. 사실마다 근거: **통과**. F1~F19에 파일·명령·화면 위치가 있고, 근거가 없는 해석은 I표에만 있다.
  3. 테스트·빌드·바이트 동일·민감정보: **통과**(위 명령 출력, CANARY 테스트).
  4. 차단 0·push/배포/Resume 0: **통과**. 차단·설정 변경을 하지 않았다. `git log origin/main..HEAD`는 아래 마감 절.
  - 북극성: 아니오(정체 미확정). 다음 사람 결정 1번이나 2번이 지표를 "예"로 바꾼다.
- 배운 것: Vercel CDN 로그 상세 패널에는 IP가 없다. 대시보드 facet 조회(clientIp × requestId × JA4)로 줄마다 IP를 붙일 수 있다. JA4가 같으면 IP가 바뀌어도 같은 프로그램으로 묶인다.

## 사람 결정 (추천 1번)
A. 폴러 정체를 사실로 만드는 방법
  1. **추천: 사용자가 자기 다른 기기를 확인한다**(집 PC, 노트북, 휴대폰). 11/22(일) 오후에 설치하거나 설정한 MCP 클라이언트·AI 앱·자동화 도구 중 커넥터에 `edunet-mcp.vercel.app`이 있는 것을 찾는다. 11/25 14:26쯤 끄거나 지운 앱도 떠올려 본다. 비용은 0이다. 근거: 가정망·SKT·회사망을 오가는 동일 TLS 지문, 같은 가정망에서 Windows 기본 curl로 이 주소를 두드린 기록(보고서 I4·I6).
  2. 1번으로 못 찾으면 진단 로깅을 배포하고 Resume한다(아래 "사용자 할 일"). 되돌릴 수 없는 이유: 외부 공개 배포이고, 유료 사용량이 늘 수 있다(폴러가 다시 오면 분당 함수 4회).
  3. 아무것도 하지 않는다. 폴러는 14:26 뒤로 오지 않았고 프로젝트는 Pause 상태다. 정체는 미확정으로 남는다.

### 사용자 할 일 (2번을 고를 때)
이 프로젝트는 GitHub 연동 자동 배포가 아니다. Vercel에서 "Connect Git Repository" 상태이고, 운영 배포는 CLI `vercel deploy`로 만들어졌다. 그래서 **push만으로는 배포되지 않는다.**
1. 데스크톱 터미널에서 `D:\workspace\projects\edunet_mcp`로 가서 `npx vercel@59.23.1 deploy --prod`를 실행한다. 폴더가 이미 기존 프로젝트에 link되어 있다(`.vercel/project.json`). 이 배포에는 앞 임무의 스키마 캐시(6322001)와 이번 진단 로깅이 함께 들어간다. GitHub push는 기록용일 뿐 배포와 상관없다.
2. Vercel 대시보드 → edunet-mcp → Settings → General → 맨 아래 "Pause Project" 칸(또는 위쪽 노란 배너)의 **Resume Project**를 누른다.
3. 폴러는 평일 08~21시에 돌았다. 그 시간에 Resume하고 5~10분 뒤 Logs → Function Invocations에서 `Go-http-client/2.0` POST 한 줄을 펼친다. 출력에 `mcp_diagnostic` JSON 줄이 보이면 총괄에게 "`--resume`으로 이어 달라"고 하면 된다. 부서장이 로그를 읽어 보고서를 마감한다. 30분 안에 Go 요청이 0건이면 폴러가 돌아오지 않은 것이다.
4. 끝나면 같은 자리에서 **Pause Project**를 다시 누른다. 로깅만 끄려면 Settings → Environment Variables에 `EDUNET_MCP_DIAGNOSTIC_LOG=0`을 넣고 다시 배포한다.

## 결정
- Codex를 1단계 결과 전에 띄웠다. Vercel 로그에는 본문이 없어 clientInfo를 원래 얻을 수 없다는 것을 앞 임무에서 알았기 때문이다(시간 절약). 되돌리기: 커밋 revert.
- 커밋하는 보고서는 IP 끝자리를 `x`로 가렸고, 사용자 쪽 접속망(학교·집 등)은 싣지 않았다. GitHub 저장소가 공개라 push하면 드러나고, 폴러 IP가 사용자 집 IP일 수 있다(추론 I6). 전체 값은 `.scratch/poller/evidence.md`(git 제외)에 있다. 되돌리기: 그 파일에서 옮겨 적으면 된다.
- 진단 로그는 Vercel 런타임 로그(비공개)에 x-vercel-forwarded-for 전체 값을 남긴다(사용자 지정 항목).

## 백로그
1. 앞 임무 백로그 3(매분 `remote_protocol_error`)은 진단 로깅으로 메서드를 보면 원인을 알 수 있다.
2. 정체 확인 뒤 진단 로깅 제거: `src/diagnostic-log.ts`·테스트·문서를 지우고 remote-http 4줄을 뺀다.
3. Smithery·PulseMCP 등록 여부는 API 키가 있어야 확인할 수 있다(필요하면 사용자 계정으로).

## 회고
① 산출물 기준: 정체 조사 보고서는 "무엇이 아닌가"(카카오·클라우드·등록부·이 PC)도 사실 줄로 세워야 다음 확인 범위가 좁아진다. 공개 저장소에 들어가는 문서는 IP를 가린다.
② 작업 방법: Vercel 로그 IP는 상세 패널이 아니라 대시보드 facet 조회(clientIp×requestId×JA4)로 얻는다. Pro면 2주까지 볼 수 있다. JA4가 같으면 IP가 바뀌어도 같은 프로그램이다. PlayMCP 공개 목록은 `GET playmcp.kakao.com/api/v1/mcps?page=N&sortBy=CREATED_AT&pageSize=50`으로 로그인 없이 전수 조회된다.
③ 브리프에 빠졌던 것: 폴러가 이미 멈췄는지(마지막 시각)를 첫 단계에서 확인하는 항목이 없었다. 멈췄다면 2단계 배포만으로는 증거가 다시 생기지 않을 수 있어, 사람 쪽 기기 확인을 먼저 두는 편이 싸다.
