# edunet_mcp

## 프로젝트 기준
- 이 서버는 로컬 stdio 전용이다. 원격(Streamable HTTP·Vercel) 코드는 2026-12-22에 삭제했다. 다시 필요하면 `git show de7293b`에서 `src/remote-http.ts`와 `api/mcp.mjs`를 꺼내 본다.
- 새 도구를 등록할 때 입력·출력 스키마는 모듈 수준에서 `withCachedJsonSchema()`(`src/schema-cache.ts`)로 감싸 넘긴다. 안 감싸면 `tools/list`·호출마다 zod→JSON Schema 변환이 반복된다.
