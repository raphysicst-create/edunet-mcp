# 성취수준 발견 경로와 지원 범위

## 2026-09-20 RC 변경

`1.1.0-rc.1`은 공식 성취수준 게시판을 추가합니다. 화면 메뉴 `57`은 API 게시판 `19`에 대응합니다. 공개 사이트 `CmnBoardTemplate.js`, `CmnBoardView.js`와 실제 응답에서 확인했습니다.

| 경로 | 계약 |
|---|---|
| 목록 | `POST https://api.edunet.net/main/cmnBoard/getCmnBoardPstList`; 고정 `bbsId=19`, 제목 검색, 학교급 필터, 최대 20개/페이지 |
| 상세 | `GET https://api.edunet.net/main/cmnBoard/getCmnBoardPstInfo/57/{pstId}`; 게시판·게시물·공개 상태 검증 |
| 첨부 | `atchFileInfoList`의 `pstId` 일치 확인 후 `fileRscId`로 기존 다운로드 API 주소 생성 |

학교급 값은 공식 설정 응답의 초등 `3`, 중등 `4`, 중·고등 `5`, 고등 `58`을 사용합니다. 코드에서 얻은 단서는 검색용이며 특정 학년이나 원문 코드 존재를 증명하지 않습니다. 일반 검색이 실패하거나 0건이어도 게시판을 조회합니다. `coverage.officialListing`은 목록 조건·페이지·성공 여부를 기록하고 일부 경로 실패는 `partial`로 표시합니다. 기존 `officialApiQueried`는 검색 API 호출 여부입니다.

신규 다운로드 허용 범위는 기존 공식 호스트의 `/KEDNCM/NCIC/tchboard/{숫자}/{영숫자·하이픈 파일명}`과 `/CNEDU/BBS/19_{게시물ID}_{8자리날짜}/{영숫자·하이픈 파일명}` 및 PDF/HWP/HWPX 확장자입니다. 실제 공식 첨부의 다운로드 응답에서 두 경로군을 확인했습니다. 10MiB 제한과 DNS·연결 주소·리디렉션·MIME 검증은 유지합니다. 알려진 초과 크기는 목록에서 `unsupported` 및 `DOWNLOAD_TOO_LARGE` 사유로 안내합니다.

아래는 기존 검색 경로와 과거 읽기 검증 기록입니다. 게시판 추가가 실제 문서 전체의 발견률·추출 정확도 통과를 뜻하지는 않습니다.

`search_edunet_achievement`는 기존 `search_edunet`을 변경하지 않고 공식 검색 API를 조합합니다. 원래 질의와 성취수준·성취기준·평가기준 변형을 최대 5개 사용하며, 검증된 평가자료(`evl_data`)·교육과정(`crclm`) 컬렉션도 최대 2회 조회합니다. 전체 발견 예산은 10초이고, 상세 메타데이터 조회는 중복 제거 후 상위 20건, 동시 4건으로 제한합니다. 첨부 파일 다운로드와 파서는 이 경로에서 실행하지 않습니다.

공식 검색 API의 컬렉션 코드는 [공식 안내](https://www.edunet.net/apiApply/semantic/489)와 저장소의 [v4.5 조사 기록](api-findings.md)에 근거합니다. 검색 결과에 제공된 공식 상세 URL에만 상세 어댑터를 적용합니다. 자료 ID와 URL의 ID가 다르거나 경로를 검증하지 못한 경우 출처를 유지하고 `detail_path_unverified` 경고를 반환합니다.

| 공식 상세 페이지 | 메타데이터 API | 검증 |
|---|---|---|
| `/clssStdDt/view/{menuId}/{id}` | `/main/clssStdDt/getClssStdDtInfo/{id}` | 2026-09-17 UTC, 자료 `2516662`, 제목과 첨부 4건 확인 |
| `/contsMvGllry/view/{menuId}/{id}` | `/main/conts/getContsData?contsId={id}&prgrmId=0` | 2026-09-17 UTC, 자료 `34345`, 제목과 첨부 8건 확인 |

위 두 API는 공개 사이트가 사용하는 비로그인 상세 API입니다. 재확인한 공식 자료는 [평가자료](https://www.edunet.net/clssStdDt/view/150/2516662?sbjtClsf=77433&srvcClsf=59599)와 [주제별 학습자료](https://www.edunet.net/contsMvGllry/view/154/34345)입니다. 이 표본 확인은 두 자료가 성취수준 golden 문서라는 뜻이 아닙니다. 초기 9건 조사 범위는 [접근성 기록](link-access-data.json)을 참조하세요.

메타데이터의 `fileUrl`을 신뢰하거나 다운로드하지 않습니다. 확인된 `fileRscId`로 `/main/fileRsc/downloadFile/{id}` 주소만 생성합니다. 읽기 단계에서 Worker가 이 공개 API의 임시 URL을 받아 허용 호스트·경로·연결 주소·크기를 다시 검사합니다. 서명된 임시 URL을 참조 토큰, 출력 또는 로그에 저장하지 않습니다. 파일명·명시 확장자가 다르면 형식을 `unknown`으로 표시하며, 명시 MIME이 없으면 확장자로 MIME을 만들어 채우지 않습니다.

후보 점수는 실제 제목·검색 발췌·상세 메타데이터·첨부 파일명의 성취 관련 표현, 코드 형태, 공식 평가자료 분류를 사용합니다. 요청한 학년·과목·수준을 그대로 후보의 힌트로 복사하지 않고 메타데이터에 존재하는 경우에만 채웁니다. `readCapability=possible`은 PDF/HWP 첨부를 찾았다는 뜻이며 실제 성취수준을 추출했다는 뜻이 아닙니다. HWPX는 초기 검증 단계에서 지원을 약속하지 않습니다.

검색 0건은 `not_found_in_official_index`로 반환합니다. API 장애는 `search_unavailable`, 일부 질의·메타데이터 실패는 `partial`입니다. 틀린 키로 받은 0건은 `search_authentication_failed`, 키 상태를 확인하지 못한 0건은 `search_zero_unverified` 경고로 구분합니다. `coverage`에 실제 시도한 질의와 registry 경로를 남깁니다. 인증 설정이 없어 API 호출 전에 실패하면 `officialApiQueried=false`이며 시도 목록도 비워 둡니다. 자료 ID와 상세 URL의 ID가 불일치하면 상세 경로를 조회한 것으로 기록하지 않습니다.

페이지는 각 질의의 동일한 공식 API 페이지를 합친 범위이며 전역 정렬 커서는 아닙니다. 합친 후보가 요청 개수 또는 후보 JSON 합계 96,000바이트를 넘으면 `partial`과 응답 제한 경고를 반환합니다. 다음 공식 페이지가 생략된 후보를 복구할 수 없으므로 이 경우 `nextPage`를 발급하지 않습니다. 검색 조건을 좁혀 다시 조회해야 합니다. API 전체 건수가 없고 다른 질의에서도 다음 페이지를 확인하지 못하면 `pagination`을 생략하고 `pagination_unknown` 경고를 반환합니다. API 자체의 결과 재정렬로 페이지 간 중복이 생길 가능성은 남아 있습니다. 확인된 상세 경로는 자료 ID로 중복 제거하고, 알 수 없는 과거 경로는 문서 식별자가 있을 수 있는 query를 보존합니다.

서명된 참조에는 자료 ID, UTF-8 기준 300바이트까지의 제목, 상세 URL만 포함합니다. 읽을 때 공식 메타데이터를 다시 조회하므로 발췌는 넣지 않습니다. 상세 URL은 잘라서 바꾸지 않으며, 참조 전체가 다음 읽기 입력의 한도를 넘으면 발급하지 않고 경고합니다. 사용자에게 보이는 후보 제목·발췌와 전체 응답 한도는 별도로 유지합니다.

`config/achievement-source-registry.json`의 버전과 검증일을 관리합니다. 마지막 검증에서 90일이 지났거나 검증일이 유효하지 않으면 운영자용 stderr 로그 `registry_check_overdue`를 프로세스당 한 번 남깁니다. 사용자가 조치할 수 없는 일이므로 도구 응답에는 경고를 넣지 않으며 자동 첨부 선택도 막지 않습니다. 상세 경로의 `enabled=false`는 해당 경로의 메타데이터 네트워크 조회도 중단하므로 registry만 독립적으로 rollback할 수 있습니다. 기존 검증 경로 외에는 구성 파일에 추가하는 것만으로 활성화되지 않습니다. 새 공식 어댑터와 테스트가 필요합니다. 확인하지 않은 목록 API, HTML 크롤러 또는 일반 검색엔진을 보조 경로로 가정하지 않습니다.

## 실제 읽기 경로 확인

2026-09-17 UTC에 공개 자료 `2516662`를 사용해 `createAchievementReader` → 실제 별도 자식 Worker → 안전한 다운로드 → 파서까지 확인했습니다. 검색 인증키는 사용하지 않았으며 테스트용 참조 서명키는 해당 실행에서만 메모리에 생성했습니다. 첨부가 학생용·해설용 PDF/HWP 4건이어서 첫 호출은 `attachment_selection_required`를 반환했습니다.

| 선택한 첨부 | 파일 ID | 결과 | 파서 | 확인 범위 |
|---|---|---|---|---|
| 학생용 평가지 PDF | `3595179` | `metadata_only`, 다운로드 성공 | kordoc 4.14.0 | 3,667ms, 구조화 레코드 0, 원문 블록 100개 반환, 다음 블록 있음 |
| 학생용 평가지 HWP | `3595178` | `metadata_only`, 다운로드 성공 | kordoc 4.14.0 | 1,982ms, 구조화 레코드 0, 원문 블록 83개 반환, 다음 블록 없음 |

두 형식 모두 문서 추출 완료를 반환했지만 성취수준 표 머리글을 확정하지 못하여 `TABLE_PROFILE_UNMATCHED`, `NO_ACHIEVEMENT_RECORDS` 경고를 남겼습니다. HWP는 확정할 수 없는 페이지 번호 대신 가능한 문단·표 위치를 사용한다는 `LOCATION_PRECISION` 경고도 반환했습니다. 각 필드의 구조화 수는 모두 0이며, 이 결과는 공개 파일의 다운로드·프로세스 격리·텍스트 파싱 연결 검증입니다. 성취수준 추출 정확도나 golden 품질 검증의 성공 사례로 계산하지 않습니다. 원문 전체나 서명된 임시 다운로드 URL은 검증 기록에 저장하지 않았습니다.
