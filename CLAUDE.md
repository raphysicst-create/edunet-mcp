# edunet_mcp

## 프로젝트 기준
- 원격 MCP(`api/mcp.mjs` → `src/remote-http.ts`)는 HTTP 요청마다 `createServer()`를 새로 만든다. 새 도구를 등록할 때 입력·출력 스키마는 모듈 수준에서 `withCachedJsonSchema()`(`src/schema-cache.ts`)로 감싸 넘긴다. 안 감싸면 요청마다 zod→JSON Schema 변환이 반복된다(2026-11-25 프로파일: 서버 활성 CPU의 53%).
- 원격 CPU 변화는 `npm run build && node scripts/measure-remote-cpu.mjs --baseline <전.json>`로 오프라인에서 잰다(에듀넷 실호출 0). Windows 잡음이 ±20%대라 전·후를 번갈아 두 번 이상 잰다.
- Vercel 사용량은 Observability(함수 실행당 CPU)와 Usage 일별(호출당 청구 CPU)이 35배까지 달랐다(2026-11-25: 50ms 대 1.75s). 사용량 문제는 Usage 일별 호출 수부터 본다.
