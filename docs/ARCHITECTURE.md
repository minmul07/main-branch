# 아키텍처 초안

## 목적과 범위

[Notion의 제품 정의](https://app.notion.com/p/3e9c6339ee0f818d83cbf3f662fbdd72)와 [PROJECT.md](PROJECT.md)를 바탕으로 P0 구현의 큰 구조와 담당 경계를 정리한다. 팀 협의를 위한 초안이며, 상세 필드·스키마·처리 방식은 담당자가 설계한 뒤 함께 확정한다.

핵심 흐름은 **과목·주차별 PDF 등록 → 텍스트 추출/OCR → 페이지 단위 검색 → 원문 페이지 확인 → 메모 작성**이다. 한 사람이 자기 컴퓨터에서 브라우저로 사용하는 로컬 웹 앱을 기준으로 한다. OCR과 실패 재시도는 P0 범위에 포함한다.

React 프론트엔드와 FastAPI·SQLite 백엔드에서 과목, PDF 자료, 페이지 메모를 관리한다. PDF 자료는 업로드 후 페이지 텍스트를 추출하며 처리 상태 조회와 재시도를 제공한다. API 계약은 [API.md](API.md), 실행 환경과 검증 기준은 [DOCKER.md](DOCKER.md)와 [TESTING.md](TESTING.md)를 참고한다.

## 기본 구조

```text
React
  ↓ REST API
FastAPI
  ├─ PDF Service
  │    └─ pdfplumber/pypdf → 필요한 페이지 OCR (Tesseract)
  ├─ Subject/Note Service
  │    └─ 과목·메모 관리
  ├─ Search Service
  │    └─ SQLite FTS5
  └─ Repository
       └─ SQLite (SQLAlchemy)
```

원본 PDF는 로컬 파일로 보관하고, 과목·자료 정보와 페이지 텍스트·메모는 SQLite에 저장한다. 프론트엔드는 REST API를 통해 데이터를 이용하고 PDF.js로 원문을 표시한다.

| 구성 요소 | 책임 |
| --- | --- |
| React | 과목·자료 목록, 검색, 원문 열람, 메모 편집, 처리 상태 표시 |
| FastAPI | 요청·응답과 입력 검증, 서비스 연결 |
| PDF Service | PDF 등록·조회·삭제, 페이지 텍스트 추출, OCR과 처리 상태 관리 |
| Subject/Note Service | 과목 관리와 페이지별 메모 CRUD |
| Search Service | 페이지 텍스트 색인과 검색 결과 생성 |
| Repository | 서비스에서 사용하는 SQLite 데이터 접근 |

PDF 처리 라이브러리는 pypdf를 사용한다. 업로드 단계에 필요한 PDF 구조 검증, 암호화 여부, 페이지 수 확인을 지원하고 페이지 텍스트 추출도 제공한다. 순수 Python 패키지라 Docker 이미지에 시스템 라이브러리를 추가하지 않아도 된다. OCR(#31) 준비 단계에서는 MIT 라이선스 호환성과 유지보수를 고려해 `pypdfium2`(페이지 렌더링, Apache-2.0/BSD-3-Clause), `Pillow`(이미지 변환, MIT-CMU), 시스템 `tesseract-ocr`(`eng`, `kor`, Apache-2.0)를 사용하며 Python 표준 라이브러리 `subprocess`로 직접 호출해 AGPL(`PyMuPDF`), GPL(`poppler-utils`), 추가 래퍼(`pytesseract`) 의존성을 피한다. PDF 처리 순서와 장애 복구는 [PDF 처리 문서](PDF_PROCESSING.md)를 참고한다.

## 담당 역할과 협업 경계

| 담당 영역 | 담당자 | 협업 경계 |
| --- | --- | --- |
| frontend | 한예승 | API 계약을 기준으로 화면과 PDF·메모 흐름 연결 |
| PDF/backend | 주승현 | PDF 처리와 백엔드 기반, 데이터 모델 상세 설계 |
| Subject/Note | 강서영 | 과목·메모 기능 구현, PDF 담당자와 모델 연결 협의 |
| Search/integr. | 어승경 | FTS5 검색과 전체 흐름 통합, PDF 담당자와 색인 연결 협의 |

공통 모델과 API 계약을 변경할 때는 영향을 받는 담당자와 먼저 맞춘다. 검색 결과에서 원문 페이지와 메모로 이어지는 식별자는 frontend·PDF·Search·Note 담당자가 함께 확인한다.

## 최소 데이터 관계

```text
Subject
  └─ Document
       └─ Page
            └─ Note
```

- `Document`는 어느 `Subject`에 속하는지와 몇 주차 자료인지 기록한다. 이 초안에서는 주차를 Document의 정보로 표현한다.
- `Page`는 어느 Document의 페이지인지, `page_number`와 추출한 `text`를 가진다.
- `Note`는 특정 Page에 연결한다.
- 페이지 번호는 1부터 시작하는 원본 PDF의 물리 페이지 순서를 기준으로 한다.

별도 Week 모델의 필요성, ID 타입, 나머지 필드와 제약, 페이지별 메모 개수, 삭제 정책은 상세 설계에서 협의한다. 작업 이력이나 P1·P2 모델은 이 초안에서 확정하지 않는다.

## 구현된 Subject 데이터 계층

| 위치 | 책임 |
| --- | --- |
| `backend/app/models/subject.py` | `Subject` 모델. `subjects` 테이블에 정수 자동 생성 PK `id`와 `String(100)`, `nullable=False`인 `name`을 둔다. 과목명 중복을 허용한다. |
| `backend/app/repositories/subject.py` | `create_subject(session, name) -> Subject`는 검증된 이름으로 생성하고 `flush`로 ID를 확보한 객체를 반환한다. commit하지 않는다. `list_subjects(session) -> list[Subject]`는 ID 오름차순으로 반환하고 데이터가 없으면 `[]`를 반환한다. |
| `backend/app/init_db.py` | 모델을 등록한 뒤 `Base.metadata.create_all`로 테이블을 준비한다. 이미 있는 테이블과 데이터는 유지한다. |

- 이름의 앞뒤 공백 제거, 타입 검사, 1~100자 길이 검증은 API 요청 스키마가 담당한다. Repository는 검증된 이름을 전달받는다.
- Repository는 전달받은 Session만 사용한다. 생성 작업의 commit과 예외 시 rollback은 API Router가 담당한다.
- 테이블은 저장소 루트에서 `uv run python -m backend.app.init_db`로 준비한다. 앱 시작이나 import만으로 테이블을 만들지 않는다. Docker 절차는 [DOCKER.md](DOCKER.md#테이블-초기화)를 참고한다.
- 이번 단계는 새 DB의 초기 테이블 생성까지다. 스키마 마이그레이션, 기존 DB 초기화, 다른 모델의 FK·cascade는 후속 작업이다.

## 업로드 설정

`backend/app/config.py`가 import 시 환경변수를 읽어 업로드 관련 설정을 제공한다. 미지정 또는 빈 값이면 기본값을 사용한다.

| 변수 | 기본값 | 용도 |
| --- | --- | --- |
| `UPLOAD_DIR` | `backend/uploads` | 원본 PDF 저장 루트. Git에서 제외한다. |
| `MAX_UPLOAD_SIZE_BYTES` | `104857600` (100 MiB) | 업로드 1건의 최대 바이트 수. 양의 정수가 아니면 시작 시 오류. |
| `OCR_MAX_WORKERS` | `3` | 백엔드 프로세스당 PDF 처리 스레드 수(1~3). 스레드마다 문서 한 건을 맡는다. 업로드 요청은 별도로 최대 3건까지 처리한다. |
| `CORS_ALLOWED_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | 쉼표로 구분한 허용 origin. frontend 포트를 바꾸면 함께 변경한다. |

저장 서비스와 `/documents` API가 `UPLOAD_DIR`·`MAX_UPLOAD_SIZE_BYTES`를, `main.py`의 CORS 미들웨어가 `CORS_ALLOWED_ORIGINS`를 사용한다. Docker에서는 `UPLOAD_DIR=/data/uploads`로 `backend_data` 볼륨에 저장한다([DOCKER.md](DOCKER.md#업로드-파일)).

## 구현된 Document 데이터 계층

#17에서 모델·Repository·응답 스키마를 추가했다. 아래 업로드 서비스와 `/documents` API가 이 계층을 사용한다.

| 위치 | 책임 |
| --- | --- |
| `backend/app/models/document.py` | `Document` 모델. `documents` 테이블에 아래 필드를 둔다. 주차는 별도 Week 테이블 없이 `week_number`로 표현한다. |
| `backend/app/repositories/document.py` | `create_document(session, ...)`는 `flush`로 ID를 확보한 객체를 반환하고 commit하지 않는다. `get_document(session, id)`는 없으면 `None`, `list_documents_by_subject(session, subject_id)`는 ID 오름차순 목록(없으면 `[]`)을 반환한다. |
| `backend/app/schemas/document.py` | `DocumentRead` 응답 스키마. `stored_name`을 노출하지 않는다. |
| `backend/app/init_db.py` | `Document`를 등록해 `create_all` 재실행 시 기존 `subjects` 데이터를 유지한 채 `documents` 테이블을 추가한다. |

| 필드 | 타입·제약 | 의미 |
| --- | --- | --- |
| `id` | 정수 PK, 자동 생성 | Document ID |
| `subject_id` | 정수, `subjects.id` FK, 인덱스 | 소속 과목 |
| `week_number` | 정수, `> 0` | 주차 |
| `filename` | `String(255)` | 사용자에게 보여 줄 원본 파일명 |
| `stored_name` | `String(64)`, unique | 업로드 디렉터리 안의 서버 생성 파일명. 응답에 노출하지 않는다. |
| `uploaded_at` | `DateTime(timezone=True)`, 기본값 현재 UTC | 서버가 기록한 등록 시각. 원본 파일 수정 시각과 다르다. |
| `file_size_bytes` | 정수, `>= 0` | 서버가 실제로 확인한 바이트 수 |
| `page_count` | 정수 또는 `NULL`, `NULL`이 아니면 `> 0` | 페이지 수. 확인 전 상태는 `NULL`로 두고 0으로 대체하지 않는다. 현재 업로드 흐름은 동기적으로 확인하므로 성공 응답은 1 이상이다. |

- SQLite는 시간대를 저장하지 않으므로 `uploaded_at`은 항상 UTC로 기록하고, `DocumentRead`가 시간대 없는 값을 UTC로 해석해 `Z`로 끝나는 ISO 8601 문자열로 응답한다.
- SQLite 연결마다 `PRAGMA foreign_keys=ON`으로 FK를 강제한다. 과목 존재 여부는 업로드 서비스에서도 확인해 404로 처리한다. 삭제 cascade는 추가하지 않았다.
- `week_number`·`page_count`의 양수 조건은 API 검증과 별도로 DB CHECK 제약으로도 막는다.
- commit·rollback은 Repository가 아니라 파일 저장과 DB 기록을 함께 조율하는 서비스가 담당한다.

## 구현된 PDF 업로드 서비스

`backend/app/services/documents.py`가 업로드 1건의 검증·저장·DB 기록과 트랜잭션 경계를 소유한다. Router(`backend/app/routers/documents.py`)는 이 서비스를 호출하고 예외를 HTTP 상태로 바꾸는 역할만 맡는다.

`upload_document(session, *, upload_dir, max_size_bytes, subject_id, week_number, filename, file)`의 처리 순서:

1. 과목 존재 확인. 없으면 `SubjectNotFoundError`(→ 404).
2. 표시용 파일명 정리. `/`·`\` 앞의 경로를 버리고 출력 불가 문자와 앞뒤 공백을 제거한다. 빈 이름, `.`, `..`, 255자 초과는 `InvalidFilenameError`(→ 422).
3. `upload_dir` 생성. 실패하면 `StorageError`(→ 500).
4. `upload_dir` 안의 임시 파일(`.upload-*.tmp`)에 1 MiB 단위로 복사하며 누적 크기를 센다. 상한을 넘으면 즉시 중단하고 `UploadTooLargeError`(→ 413). 파일 전체를 메모리에 올리지 않는다.
5. PDF 검증. 빈 파일, 앞 1024바이트에 `%PDF-` 헤더가 없는 파일, pypdf 파싱 실패, 암호화(빈 비밀번호 포함), 0페이지는 `InvalidPdfError`(→ 422). 확장자와 Content-Type은 판단에 쓰지 않는다. 텍스트가 없는 스캔 PDF도 유효하면 허용하며 OCR은 하지 않는다.
6. UUID로 `stored_name`을 만들고 임시 파일을 `os.replace`로 최종 이름으로 옮긴다.
7. Repository로 Document를 만들고 commit한다.

어느 단계에서든 예외가 나면 rollback하고 임시 파일과 최종 파일을 삭제한 뒤 예외를 다시 던진다. 따라서 정상적인 예외 경로에서는 미완료 DB 행, 임시 파일, 참조되지 않는 최종 파일이 남지 않는다.

`get_document_file_path(upload_dir, document)`는 저장된 `stored_name`으로만 경로를 만들고, 파일이 없거나 `upload_dir` 밖을 가리키면 `None`을 반환한다(→ 원본 endpoint 404).

### Router와 설정 주입

- `get_upload_settings()` dependency가 `config.UPLOAD_DIR`·`MAX_UPLOAD_SIZE_BYTES`를 `UploadSettings`로 묶어 endpoint에 전달한다. 테스트는 `app.dependency_overrides`로 임시 디렉터리와 상한을 명시적으로 주입한다.
- FastAPI는 endpoint 실행 전에 multipart 본문 전체를 임시 파일로 받는다. 그래서 `UploadSizeLimitRoute`가 본문을 읽기 전에 `Content-Length`가 상한 + 64 KiB(폼 필드·경계 여유분)를 넘는 요청을 413으로 거부한다. `Content-Length`가 없거나 여유분 안이면 서비스의 실제 바이트 검사가 최종 판단한다.
- 폼·쿼리·경로의 정수는 `IntegerString` 타입으로 정수 형태 문자열만 받고, `Form/Query/Path(gt=0)`로 양수를 검사한다. `Annotated[..., Form(gt=0)]` 형태로 써야 제약이 적용된다.
- 원본은 Starlette `FileResponse`로 반환한다. `Content-Length`, `Accept-Ranges`, Range 요청(206/416)과 한글 파일명의 RFC 5987 `filename*`을 처리한다.
- `main.py`가 `CORSMiddleware`로 `CORS_ALLOWED_ORIGINS`만 허용한다.

### 한계와 정리 방침

- 파일시스템과 SQLite는 하나의 원자적 트랜잭션이 아니다. 프로세스가 강제 종료되면 `.upload-*.tmp` 임시 파일이나, 최종 파일 이동 후 commit 전에 종료된 경우 DB 행이 없는 최종 파일이 남을 수 있다. commit 후에는 행과 파일이 모두 있다.
- 남은 파일은 서버를 멈춘 상태에서 정리한다. `.upload-*.tmp`는 언제나 삭제해도 되고, 그 밖의 일반 업로드 파일은 `documents.stored_name`에 없는 경우에만 삭제한다. `.delete-*.pdf` 격리 파일은 이 기준으로 제거하지 않고 [삭제 복구 정책](API.md#파일-실패와-복구)에 따라 Document ID를 대조하여 복원하거나 제거한다. 자동 정리 daemon은 이번 범위에서 만들지 않는다.
- pypdf는 검증할 때 파일을 메모리로 읽는다. 파일 크기 상한은 원본에 적용되며 파싱, 이미지 렌더링, 동시 요청으로 실제 메모리 사용량은 더 클 수 있다.

## 구현된 Page 데이터 계층

#28에서 Document에 속하는 PDF 물리 페이지와 페이지별 텍스트를 저장할 모델·Repository를 추가했다. 텍스트 추출(#29), 처리 상태(#30), OCR(#31), 검색 색인(#32)이 이 계층을 공유한다.

| 위치 | 책임 |
| --- | --- |
| `backend/app/models/page.py` | `Page` 모델. `pages` 테이블에 아래 필드를 둔다. |
| `backend/app/repositories/page.py` | `create_page(session, *, document_id, page_number, text=None)`는 `flush`로 ID를 확보한 객체를 반환하고 commit하지 않는다. `save_page(session, *, document_id, page_number, text=None)`는 기존 `(document_id, page_number)` 행이 있으면 `Page.id`를 유지한 채 `text`만 갱신해 `flush`하고 없으면 `create_page`를 호출한다. `get_page(session, document_id, page_number)`는 없으면 `None`, `list_pages_by_document(session, document_id)`는 페이지 번호 오름차순 목록(없으면 `[]`)을 반환한다. `delete_pages_by_document(session, document_id)`는 자료의 페이지를 모두 지우고 commit하지 않는다. |
| `backend/app/init_db.py` | `Page`를 등록해 `create_all` 실행 시 기존 테이블·행을 유지한 채 `pages` 테이블을 추가한다. |

| 필드 | 타입·제약 | 의미 |
| --- | --- | --- |
| `id` | 정수 PK, 자동 생성 | Page ID. 검색 색인 등이 페이지를 가리킬 때 사용할 수 있다. |
| `document_id` | 정수, `documents.id` FK | 소속 자료 |
| `page_number` | 정수, `> 0` | 원본 PDF의 물리 페이지 순서. 1부터 시작한다. |
| `text` | `Text` 또는 `NULL` | 페이지 텍스트. 의미는 아래와 같다. |
| `ocr_text` | `Text` 또는 `NULL` | `image` 페이지의 OCR 결과(#31). `NULL`은 OCR하지 않은 페이지, 빈 문자열은 OCR했지만 글자를 찾지 못한 페이지다. |

- `(document_id, page_number)`에 unique 제약(`uq_pages_document_page_number`)을 두어 같은 자료의 페이지 번호 중복을 DB에서 막는다. 이 제약의 인덱스가 자료별 조회에도 쓰이므로 `document_id` 단독 인덱스는 두지 않는다. 다른 자료끼리는 같은 페이지 번호를 쓸 수 있다.
- `text`가 `NULL`이면 아직 텍스트를 얻지 않은(추출·OCR 전) 페이지이고, 빈 문자열이면 처리했지만 텍스트가 없는 페이지다. OCR 후보와 문서의 처리 상태는 별도 `document_processing` 행에 기록한다. [PDF 처리 문서](PDF_PROCESSING.md)
- `page_number`가 `Document.page_count` 이하인지는 DB 제약으로 강제하지 않는다. 추출 작업(#29)이 원본 PDF의 물리 페이지 범위를 기준으로 `Page`를 생성하고 정리한다.
- Repository는 전달받은 Session만 사용하고 commit·rollback은 호출하는 서비스가 담당한다. 같은 페이지를 다시 처리할 때 중복 생성하지 않도록 `save_page`로 기존 `Page.id`를 유지한 채 갱신한다.

### Note·삭제·검색과의 경계

- `Note`는 `document_id`와 `page_number`로 페이지를 가리키며 `pages.id` FK를 갖지 않는다. 텍스트 추출 전에도 원문 페이지에 메모를 쓸 수 있도록 기존 Note 구조를 유지했다. 두 테이블은 `(document_id, page_number)`로 연결된다.
- FK를 강제하므로 Page가 있는 Document는 Page를 먼저 지워야 삭제할 수 있다. `services/deletion.py`는 자료마다 Note → Page → Document 순으로 같은 트랜잭션에서 지우고, 실패하면 모두 rollback한다. DB cascade는 추가하지 않았다.
- `delete_pages_by_document`는 SQL 일괄 삭제라 ORM 이벤트가 실행되지 않는다. 대신 FTS5 색인(#32)은 `pages` 테이블의 SQLite trigger로 동기화하므로 SQL 일괄 삭제에서도 색인이 함께 지워진다. 삭제 서비스는 같은 트랜잭션에서 Page를 지우므로 삭제가 실패해 rollback되면 색인도 그대로 돌아간다.

### 기존 DB 업그레이드

`init_db`는 기존 행과 PDF 파일을 유지하면서 `pages`와 `document_processing` 등 누락된 테이블을 추가하고, 작업이 없는 자료를 대기열에 등록한다. Docker 컨테이너는 시작할 때 자동으로 실행하고, Docker 없이 실행할 때는 저장소 루트에서 `uv run python -m backend.app.init_db`를 실행한다. 기존 테이블의 컬럼을 바꿔야 하는 변경이 생기면 `create_all`로는 반영되지 않으므로 별도 업그레이드 절차가 필요하다. #31의 `pages.ocr_text`는 `init_db`가 컬럼이 없을 때만 `ALTER TABLE pages ADD COLUMN ocr_text TEXT`로 추가하며, 기존 행은 `NULL`(OCR 안 함)이 된다.

## 구현된 페이지 텍스트 추출 서비스

#29에서 업로드된 PDF 원본에서 물리 페이지별 텍스트를 추출해 `pages` 테이블에 저장하는 서비스(`backend/app/services/text_extraction.py`)를 추가했다. #30의 작업 스레드는 공통 읽기·저장 경로를 재사용하며 추출 텍스트와 페이지 유형을 함께 반영한다.

| 함수·예외 | 책임 |
| --- | --- |
| `extract_document_pages(session, document_id, *, upload_dir)` | `Document`와 원본 파일을 검증하고 모든 페이지의 텍스트를 추출한다. 한 트랜잭션에서 `save_page`로 텍스트를 저장·갱신하고 해당 자료에서 실제 페이지 수를 초과하는 `Page`를 삭제한다. 커밋 후 물리 페이지 `1..N`의 `list[Page]`를 페이지 번호 오름차순으로 반환한다. |
| `read_pdf_page_texts(path)` | 앞 1024바이트 `%PDF-` 헤더, 비암호화 여부, 1페이지 이상 여부를 확인한 뒤 `pypdf`로 물리 페이지 순서대로 텍스트를 추출·정규화한다. |
| `read_pdf_page_results(path)` / `save_document_page_texts(...)` | 처리 작업이 원본 텍스트·페이지 유형을 읽고, 호출자가 관리하는 트랜잭션 안에서 텍스트를 반영한다. |
| `normalize_extracted_text(raw_text)` | `None`을 `""`로 변환하고 NUL(`\x00`)을 제거하며, 공백·줄바꿈만 있는 텍스트는 `""`로 통일한다. |
| `is_page_extracted(page)` / `has_page_text(page)` | #30 상태·OCR 판별 연계 헬퍼. `is_page_extracted`는 `page.text is not None`(추출 완료 여부), `has_page_text`는 공백 이외 텍스트 유무를 반환한다. |
| `DocumentNotFoundError` / `DocumentFileNotFoundError` / `InvalidPdfFileError` | 모두 `TextExtractionError` 하위 예외다. 각각 `Document` 없음, 원본 파일 없음·경로 이탈, 비PDF·암호화·0페이지·파싱/페이지 추출 실패·`Document.page_count` 불일치를 구분한다. |

- **빈 결과(`""`)와 미추출(`None`)·실패 구분**: 텍스트가 없는 빈 페이지·공백 페이지·스캔 이미지 페이지의 추출 결과는 `""`이다. OCR 후보는 페이지 유형으로 판별한다. 추출 전 페이지는 `None`, 파싱·추출 오류는 `InvalidPdfFileError` 예외로 구분한다.
- **원자성과 재실행·기존 유효 결과 보존**: `read_pdf_page_texts()`로 전체 페이지 텍스트를 먼저 읽은 뒤 DB에 반영하고, DB 반영·`commit` 중 예외가 나면 `rollback`한다. 따라서 중간 페이지 추출 실패나 DB 오류 시 부분 결과만 저장되지 않으며, 이미 커밋된 유효한 `Page` 결과나 다른 자료·메모도 유실되지 않는다. 반복 실행 시에는 `save_page`가 기존 `(document_id, page_number)` 행을 제자리 갱신해 `Page.id`를 유지하고 중복 생성을 막는다.
- **누락된 `page_count` 보정**: `Document.page_count`가 `None`인 자료를 추출하면 실제 페이지 수로 함께 갱신하고, 이미 값이 있는데 실제 PDF 페이지 수와 다르면 `InvalidPdfFileError`로 거부한다.

## Document 후속 처리 경계

후속 기능은 다음 연결 지점을 사용한다.

| 후속 작업 | 현재 상태와 연결 지점 |
| --- | --- |
| 페이지 텍스트 추출·처리 상태·재시도 | 업로드 후 백엔드 작업 스레드에서 실행한다. [PDF 처리 문서](PDF_PROCESSING.md) |
| OCR 및 상태 UI | 구현(#31). 작업 스레드가 `image` 페이지를 OCR해 `Page.ocr_text`에 저장한다. 자료 목록은 처리 상태 API로 대기·처리 중·실패 원인을 표시하고 재시도를 요청한다. [PDF 처리 문서](PDF_PROCESSING.md#ocr-31) |
| FTS5 검색 | 구현(#32). `pages`의 `text`·`ocr_text`를 `page_fts`에 색인하고 `GET /search`로 조회한다. 자세한 내용은 아래 [검색 색인](#검색-색인-32)을 참고한다. |
| Subject·Document 삭제 | `services/deletion.py`가 `BEGIN IMMEDIATE`로 삭제를 직렬화하고 Repository의 단건 삭제·flush 및 commit/rollback을 관리한다. 과목은 자료가 있으면 409로 거부한다. 자료는 원본을 격리한 뒤 행을 commit하고 격리 파일을 제거한다. 실패·강제 종료·수동 복구 정책은 [API.md](API.md#파일-실패와-복구)를 따른다. 자료마다 Note → Page → Document 순으로 같은 트랜잭션에서 삭제한다. |
| frontend 연결·PDF.js 뷰어 | 구현(#19, #22). frontend는 `/documents` API를 호출하고 PDF.js는 `GET /documents/{id}/file`을 읽는다. CORS는 `CORS_ALLOWED_ORIGINS`로 허용하고 `Content-Disposition`을 노출한다. |
| 중복 업로드 판별 | 하지 않는다. 같은 파일도 별도 Document로 저장한다. |
| 남은 파일 자동 정리 | 하지 않는다. 강제 종료 시 남은 파일의 수동 정리 기준은 위 [한계와 정리 방침](#한계와-정리-방침)을 따른다. |

## 검색 색인 (#32)

페이지 텍스트를 SQLite FTS5로 색인해 `GET /search`가 페이지와 메모를 함께 반환한다. 메모는 `pages` 행이 없어도 찾도록 `notes`에서 직접 읽는다. 두 조회의 ID를 `UNION ALL`로 합쳐 한 SQL 문에서 전체 건수와 정렬된 범위를 구한 뒤 해당 본문만 가져온다. PDF 묶음 조회는 자료별 최소 BM25 값을 윈도 함수로 구하고 상한보다 한 건 더 읽어 마지막 자료가 중간에 잘리는지 판단한다. 별도 메모 색인이나 스키마 변경은 없다. 색인은 `backend/app/services/search_index.py`, 조회는 `backend/app/repositories/search.py`와 `backend/app/routers/search.py`가 맡는다.

| 항목 | 내용 |
| --- | --- |
| 색인 표 | `page_fts`. FTS5 가상 표이며 칸은 `pages`와 같은 `text`, `ocr_text` 두 개다. `rowid`는 `pages.id`와 같다. 토크나이저는 `trigram`이다. |
| 동기화 | `pages`의 INSERT, `text`·`ocr_text` UPDATE, DELETE trigger가 같은 트랜잭션에서 `page_fts`를 갱신한다. 페이지 저장이 rollback되면 색인도 함께 취소된다. 칸이 `NULL`이면 빈 문자열로 색인한다. |
| 기존 DB 업그레이드 | `init_db`가 `ensure_search_index`를 호출해 표와 trigger를 만들고, 아직 색인되지 않은 기존 페이지를 채운다. 여러 번 실행해도 안전하며 기존 과목·자료·메모·PDF는 바꾸지 않는다. 칸 구조가 다른 옛 색인 표가 있으면 지우고 새로 만든다. |
| 재색인 | 색인이 어긋났다고 의심되면 저장소 루트에서 `uv run python -m backend.app.services.search_index`를 실행한다. 색인을 모두 지우고 `pages`의 현재 내용으로 처음부터 다시 만든다. 원본 데이터는 바꾸지 않는다. |
| 삭제 | Page 삭제는 trigger가 색인을 함께 지운다. 삭제 서비스가 자료·과목을 지울 때도 같은 규칙이 적용되며, 삭제가 실패해 rollback되면 색인도 그대로다. |

한국어 검색은 `trigram` 때문에 3글자 이상은 부분 문자열로 찾고, 1~2글자는 `LIKE`로 찾는다. 형태소 분석은 하지 않으며 자세한 동작과 한계는 [API.md](API.md#검색-동작)를 따른다.

## 다음 합의 사항

- 주승현이 최소 관계를 바탕으로 모델과 PDF 처리 방식을 구체화하고 강서영·어승경과 연결 지점을 확인한다.
- 팀에서 [API 계약 초안](API.md)의 요청·응답과 미정 항목을 합의한다.
- 구현 검증은 “3주차 PDF 개념 검색 → 해당 페이지 열기 → 메모 작성” 흐름과 OCR·실패 재시도를 기준으로 한다.

## 페이지 메모 본문 전환 (#48)

기존 DB는 백업 후 SQLite 3.35 이상에서 `uv run python -m backend.app.init_db`로 갱신한다. 기존 페이지 번호와 일치하는 `N페이지 메모 M` 형식은 자동 제목으로 간주한다. 그 외 제목은 본문과 같지 않으면 첫 줄에 보존하고 `notes.title` 열을 삭제한다. 메모 ID와 문서 및 페이지 연결은 유지된다. 합친 본문이 10,000자를 초과해도 그대로 저장하고 수정할 수 있다.
