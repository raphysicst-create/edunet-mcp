임시 `mcp_diagnostic` JSON 로그는 요청 종료(finish/close)에 stdout으로 한 줄 기록하며 시간·상태·경로·지정 헤더·인증/쿠키/세션 존재 여부와 허용한 JSON-RPC 식별 필드만 담습니다.
단일 JSON-RPC 필드는 최상위, 배치 원소는 `batch` 배열에 기록하며 문자열은 제어문자 제거 후 200자로 제한합니다.
Authorization·Cookie·세션 ID 값, 도구 arguments·나머지 params, 본문 원문·응답 본문·쿼리스트링은 기록하지 않습니다.
기본은 켬이며 `EDUNET_MCP_DIAGNOSTIC_LOG=0`(또는 대소문자 무관 false/off)으로 끕니다.
제거: `src/diagnostic-log.ts`, `tests/diagnostic-log.test.mjs`, 이 문서를 삭제하고 `src/remote-http.ts`의 diagnostic import·옵션·생성·recordBody 네 줄을 제거합니다.
