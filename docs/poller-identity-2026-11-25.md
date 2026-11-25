# 매분 폴러(Go-http-client/2.0) 정체 조사 — 2026-11-25

## 결론 (10줄)
1. 정체(어떤 프로그램·누구)는 **아직 사실로 확인하지 못했다.** Vercel 로그에는 요청 본문이 없어 clientInfo.name을 볼 수 없다.
2. 확인된 것: Go 표준 HTTP 클라이언트(UA·TLS 지문 JA4 일치)가 11/22(일)부터 11/25 14:26:30까지 매분 6건을 보냈다. 2주 동안 12,365건.
3. 발신지는 IP 3개, TLS 지문은 하나다: LG U+ 기업·일반망(BORANET, 평일 낮), LG U+ 가정용 초고속(Xpeed, 일요일·저녁), SK텔레콤 무선(5건).
4. 세 IP 모두 WHOIS 명의가 (주)엘지유플러스·에스케이텔레콤(주)이다. 카카오나 국내 클라우드 사업자 명의가 아니고, 역방향 DNS도 없다.
5. 공개 등록부(PlayMCP 공개 목록 502개, 공식 MCP 레지스트리, mcp.so, Glama)에는 edunet이 없다.
6. 매분 하는 일은 정상적인 MCP 접속 한 바퀴다(POST 200 → 202 → 약 1초 뒤 POST 200 둘 + OAuth 메타데이터 GET 404 둘). /api/mcp 응답은 모두 성공이고, 실패 뒤 재시도가 아니다.
7. GET/SSE 연결 유지는 없다. 서버는 GET에 405를 주고, 폴러는 GET /api/mcp를 보낸 적이 없으며, 함수 실행은 27~108ms였다.
8. 추론(확신 중간): 서버나 플랫폼이 아니라 **사람과 함께 움직이는 기기 하나에 깔린 Go MCP 클라이언트**다. 회사망·집망·휴대폰망을 오가고, 같은 집망에서 Windows 기본 curl(8.22.0)로 이 주소를 두드린 기록도 있다. 사용자 쪽 기기일 가능성이 가장 높다.
9. 이 PC는 아니다(사실): 지금 공인 IP가 다르고, 실행 중인 Go 프로그램이 없고, 설정 파일에 이 주소가 없다.
10. 다음 단계: 임시 진단 로깅(clientInfo 기록)을 커밋해 두었다(배포 안 함). 사람 결정은 맨 아래. 폴러는 14:26 뒤로 오지 않았다.

> 이 저장소는 GitHub 공개 저장소다. 그래서 IP는 끝자리를 가렸다(`x`). 전체 값은 `.scratch/poller/evidence.md`(git 제외)에 있다.

## 확인된 사실
근거 위치의 `aside-1.md`는 `.scratch/poller/aside-1.md`다. Vercel 대시보드를 읽기만 한 Aside 원문이고, 조회 기간은 Last 2 weeks(11/11 23:12~11/25 23:12 KST)다.

| # | 사실 | 근거 |
|---|---|---|
| F1 | Pro 전환 뒤 로그 기간은 최대 "Last 2 weeks"다. 가장 오래된 줄은 11/11 23:37이고, 2주 전체는 14,066줄이다. | aside-1.md 최종 답 1절 |
| F2 | UA `Go-http-client/2.0`은 12,365건이다. JA4 `t13d1312h2_f57a46bbacb6_f50d94e863eb`도 12,365건이다. | aside-1.md 2절 JA4 패싯 |
| F3 | Go 요청의 IP는 셋이다: 123.140.37.x(AS3786 LG DACOM) 9,409건, 119.70.238.x(AS17858 LG POWERCOMM) 2,951건, 211.234.192.x(AS9644 SK Telecom) 5건. 세 IP의 JA4가 같다. | aside-1.md 요약 절, clientIp×UA×JA4 facet |
| F4 | 123.140.37.x로 온 요청은 모두 Go다. 119.70.238.x로 온 것은 Go 2,951건과 `curl/8.22.0` 2건(GET /api/mcp 405)이다. | aside-1.md 2019·2111행 |
| F5 | 첫 6건 묶음은 11/22(일) 17:08 KST에 119.70.238.x에서 나왔다. 같은 날 14:04와 14:30에는 202가 빠진 5건이었다. | aside-1.md 3절 "가장 오래된 1분" |
| F6 | 11/25에는 07:58부터 분당 6건이 이어졌다. 12:23:29~13:39:28에는 끊겼고, 마지막은 14:26:30.561(123.140.37.x)이다. 그 뒤 Go 요청은 0건이다. 15:00 이후에도 claude-code 등의 200 응답은 있었다. | aside-1.md 4절 |
| F7 | 2주 로그에 503·402 줄은 0건이다. Pause나 정지로 거절된 요청은 이 로그에 남지 않는다. | aside-1.md 2절 Status Code |
| F8 | 1분 묶음의 순서(11/25 14:26)는 다음과 같다. | aside-1.md 3절 표 |
| | :29.309 POST /api/mcp 200 → :29.417 POST 202 → :30.520 GET `/.well-known/oauth-protected-resource/api/mcp` 404 → :30.522 POST 200 → :30.538 GET `/.well-known/oauth-protected-resource` 404 → :30.561 POST 200. 11/22 17:08 묶음도 같은 순서다. | |
| F9 | POST 실행 시간은 27~108ms, Active CPU는 27~89ms(표본 8줄)다. 함수 리전은 iad1, 엣지는 icn1이다. 패널에 "Hot (prewarmed), Cold Start 704ms~1.57s"가 표시됐다. | aside-1.md 3절 표 |
| F10 | 원격 핸들러는 POST만 처리하고 GET에는 405를 준다. 그래서 SSE 스트림이 열리지 않는다. | `src/remote-http.ts:125-128` |
| F11 | 폴러의 GET은 `.well-known` 두 경로뿐이다. 경로 패싯에서 두 경로가 각 2,083건으로, POST 202(2,108)와 거의 같다. | aside-1.md 2절 Request Path |
| F12 | WHOIS(KRNIC): 123.140.0.0/14의 기관명은 (주)엘지유플러스, 서비스명 BORANET이다. 119.64.0.0/13은 (주)엘지유플러스, Xpeed다. 211.234.192.0/24는 에스케이텔레콤(주), 네트워크 구분 INFRA다. 고객사 하위 할당은 없다. | `.scratch/poller/whois-krnic-*.txt` |
| F13 | 세 IP 모두 역방향 DNS 이름이 없다(Non-existent domain). | `nslookup <ip>` 출력 |
| F14 | PlayMCP 공개 목록을 API로 전수 조회했다(502/502). edunet·에듀넷·search_edunet·성취수준·raphysicst는 0건이다. | `.scratch/poller/playmcp-all-items.json` |
| F15 | 공식 MCP 레지스트리에서 "edunet"은 0건이다. io.github.raphysicst-create 이름으로는 8건(학습지도 MCP)이 있고, 모두 edunet 주소가 아니다. mcp.so는 0건이다. Glama는 0건이다("edinet" 유사어만 나옴). | `.scratch/poller/reg-*` |
| F16 | GitHub `raphysicst-create/edunet-mcp`는 공개 저장소다(만든 날 9/17, 별 3, 포크 0). origin/main의 문서·스크립트 7개에 `edunet-mcp.vercel.app`이 적혀 있다. | GitHub API, `git show origin/main:<file>` |
| F17 | Vercel 프로젝트는 Git에 연결되어 있지 않다. 운영 배포 출처는 `vercel deploy`(CLI)이고, 마지막 배포는 9/21이다. | `.scratch/cpu/aside-vercel-1.md` 프로젝트 화면 |
| F18 | 이 PC는 폴러가 아니다. 지금 공인 IP는 LG DACOM의 다른 주소다. 실행 중인 Go 바이너리가 없고, 비Microsoft 예약 작업도 없다. 작업 폴더(깊이 4)에 go.mod가 없고, 앱 설정 파일에 이 주소가 없다. `D:/workspace`에서 이 프로젝트를 빼면 이 주소를 적은 파일이 없다. Windows 기본 curl은 8.22.0이다. | `.scratch/poller/evidence.md` 로컬 점검, `grep -rIl edunet-mcp.vercel D:/workspace`(edunet_mcp 제외) 0건 |
| F19 | 2주 동안 Go가 아닌 /api/mcp 요청은 1,565건이다. claude-code 1,279, node 175(미국 클라우드, IP당 5건), codex-mcp-client 70, Claude-User 28 등이다. | aside-1.md 5절 |

## 추론
| # | 추론 | 근거 | 확신도 |
|---|---|---|---|
| I1 | 매분 POST 4건은 `initialize`(200) → `notifications/initialized`(202) → 목록 조회 2건(예: tools/list + prompts/list 또는 resources/list)이다. | 202는 Streamable HTTP에서 알림만 담은 POST의 응답이다. 200→202→200·200 순서(F8)다. 본문은 기록되지 않았다. | 높음 |
| I2 | GET 404 두 건은 MCP 인가 규격(RFC 9728 Protected Resource Metadata)의 탐색이다. 경로를 붙인 주소를 먼저, 뿌리 주소를 나중에 찾는다. 서버에 OAuth가 없어 404이고, 클라이언트는 무시하고 계속한다. | 경로 이름과 순서(F8). 목록 조회와 같은 순간(약 40ms 안)에 병렬로 나간다. | 높음 |
| I3 | 실패 뒤 재시도가 아니라 정해진 60초 주기로 새로 접속한다(세션을 유지하지 않는 클라이언트). | /api/mcp 응답이 모두 200·202이고, 초 단위 위치가 매분 :28~:30으로 고정이다(F8, 앞 임무 로그). | 높음 |
| I4 | 프로그램 하나가 기기 하나에서 돈다. 그 기기는 사람과 함께 회사(또는 학교 근처) LG U+ 기업망 ↔ 집 LG U+ 가정망 ↔ SKT 무선을 오간다. | IP는 바뀌어도 JA4가 하나다(F3). 일요일·저녁은 가정망, 평일 낮은 기업망(F5·F6)이다. 고객사 하위 할당이 없는 소비자·일반 회선이다(F12). | 중간 |
| I5 | 카카오 PlayMCP 같은 플랫폼의 서버가 아니다. | 플랫폼 서버라면 데이터센터 고정 IP에서 끊김 없이 돈다. 이 폴러는 가정망·무선망을 오가고 점심 무렵 76분 끊겼다(F6). 공개 목록에도 없다(F14). | 중간~높음 |
| I6 | 사용자 쪽 기기(집 PC, 노트북 또는 휴대폰)일 가능성이 가장 높다. | 같은 가정망 IP에서 Windows 기본 curl 8.22.0으로 이 주소를 두 번 두드렸다(F4, 이 PC의 curl과 같은 판). 시작이 일요일 오후다(F5). 이 주소를 아는 곳은 사용자 저장소·문서다(F16). | 중간 |
| I7 | 11/25 14:26에 멈춘 것은 그 기기 쪽 사정이다(앱 종료, 기기 끔·이동, 설정 제거). | 15:00 이후에도 다른 클라이언트는 200을 받았다(F6). 12:23~13:39 공백에는 정지(402)가 겹쳤을 수 있다. 402는 로그에 안 남는다(F7). | 낮음~중간 |
| I8 | 청구 CPU가 호출당 약 1.75s로 컸던 몫은 인스턴스 초기화(cold start 0.7~1.6s 표시)다. | F9 패널 값, 앞 임무 백로그 1과 들어맞는다. | 중간 |

## 사용자 분석 항목 7개
1. **IP의 WHOIS·ASN·Reverse DNS**: 답(사실). F3·F12·F13. AS3786·AS17858은 LG U+, AS9644는 SKT다. 고객사 하위 할당이 없고 역방향 DNS도 없다.
2. **카카오·국내 클라우드 소속인가**: 답(사실). 아니다. WHOIS 명의가 (주)엘지유플러스·에스케이텔레콤(주)이다(F12). LG U+ IDC에 입주한 서버일 가능성은 낮다고 본다(추론 I4·I5: 가정망·무선망을 오감).
3. **매분 6건의 순서**: 순서는 사실(F8), 메서드 대응은 추론(I1·I2). initialize → initialized → (병렬) PRM 탐색 2 + 목록 조회 2.
4. **같은 IP인가 여러 IP인가**: 답(사실). IP는 셋, TLS 지문은 하나다(F3). 한 묶음 안의 6건은 같은 IP였다(표본 2묶음).
5. **정상 초기화인가, 실패 뒤 재시도인가**: 상태 코드는 사실(모두 200·202), 해석은 추론 I3. 매분 새로 하는 정상 초기화이고, 재시도가 아니다.
6. **PlayMCP 등 플랫폼 등록 이력 교차 검증**: 공개 목록 기준 답(사실), 나머지는 확인 불가.
   - 등록 없음: PlayMCP 공개 502개, 공식 레지스트리, mcp.so, Glama(F14·F15).
   - 확인 불가: PlayMCP 비공개·심사 중 등록(로그인한 등록자만 보임), Smithery·PulseMCP(API 키 필요, 500·401·410 응답), 다른 사람 GitHub 저장소의 주소 언급(코드 검색은 로그인 필요, `gh` 없음).
7. **GET/SSE 연결 유지가 실행 시간을 늘렸는가**: 답(사실). 아니다. F10·F11·F9: GET /api/mcp는 405로 끝나고, 폴러는 보내지도 않았으며, POST 실행 시간은 27~108ms다. 실행 시간이 늘어난 원인은 SSE가 아니라 매분 새로 뜨는 함수 호출 4건이다(추론 I8: 초기화 비용).

수집 항목 11개 중 로그로 얻은 것은 IP·UA·HTTP method·경로·시각·상태 코드다. 로그로 얻지 못한 것은 clientInfo·_meta clientInfo·protocolVersion·JSON-RPC method·Accept·Content-Type·Origin·인증 헤더 여부로, 본문과 헤더가 로그에 없기 때문이다. 이 항목들은 2단계 진단 로깅이 기록한다.

## 2단계: 임시 진단 로깅 (커밋함, 배포 안 함)
- 코드: `src/diagnostic-log.ts`(새 파일), `src/remote-http.ts`(4줄 추가), `tests/diagnostic-log.test.mjs`(새 테스트 10개), `docs/diagnostic-logging.md`.
- 요청마다 stdout에 JSON 한 줄(`event: "mcp_diagnostic"`)을 쓴다. 담는 것:
  - 시각, durationMs, 상태 코드, HTTP method, 경로(쿼리 뺌)
  - x-vercel-forwarded-for, User-Agent, Accept, Content-Type, Origin, mcp-protocol-version 헤더
  - Authorization·Cookie·mcp-session-id는 있는지 여부만
  - JSON-RPC method, initialize의 protocolVersion·clientInfo(name·version·title), `_meta["io.modelcontextprotocol/clientInfo"]`·protocolVersion, tools/call의 도구 이름
- 허용 목록 방식이다. 인증·쿠키 값, arguments, 나머지 params, 본문, 쿼리스트링은 기록하지 않는다.
- 끄기: `EDUNET_MCP_DIAGNOSTIC_LOG=0`. 기본은 켬이다.
- 검증:
  - `npm test`: 261/261 통과(앞 245 + 새 16).
  - `npm run build:vercel`: 종료 0.
  - 켬/끔 응답 상태·본문 바이트 일치: initialize·initialized·tools/list·tools/call·GET 405·415.
  - CANARY(인증·쿠키·arguments·쿼리·세션·params) 로그 미포함.

## 정체를 사실로 만들 다음 단계 (사람 결정)
1. **추천: 사용자 기기 확인(5분, 비용 0).** 집 PC, 노트북, 휴대폰에서 11/22(일) 오후에 설치하거나 설정한 MCP 클라이언트·AI 앱·자동화 도구를 찾는다. 커넥터 목록에 `edunet-mcp.vercel.app`이 있는지 본다. 11/25 14:26 무렵 끄거나 지운 앱이 있었는지도 떠올려 본다. 찾으면 그 앱의 이름이 곧 정체다.
2. 1번으로 못 찾으면 진단 로깅을 배포하고 Resume한다. clientInfo.name·version과 x-vercel-forwarded-for가 로그에 남는다. 절차는 임무 기록 `docs/missions/2026-11-25-poller-identity.md`의 "사용자 할 일"에 있다. 다만 폴러가 14:26 뒤로 오지 않아 다시 안 올 수도 있다.
3. 차단(Firewall UA 규칙·토큰 요구)은 정체를 확인할 때까지 하지 않는다(사용자 지시).
