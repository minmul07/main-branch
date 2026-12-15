# GitHub Actions CI

[CI 워크플로](../.github/workflows/ci.yml)는 `main` 대상 PR 생성·추가 커밋과 `main` push 시 실행됩니다. `workflow_dispatch`를 통한 수동 실행은 워크플로가 기본 브랜치에 등록된 뒤 사용할 수 있습니다. 작업 브랜치에 push만 하고 PR을 생성하지 않으면 자동 실행되지 않습니다.

- `Backend tests`: Ubuntu 환경에서 OCR 시스템 의존성(`tesseract-ocr`, `tesseract-ocr-eng`, `tesseract-ocr-kor`)을 설치한 뒤 Python 3.14와 uv로 `uv sync --locked`, `uv run --locked pytest`를 실행합니다.
- `Frontend checks`: Ubuntu 환경에서 Node 22 최신 패치로 `frontend/`의 `npm ci`, `npm test`, `npm run build`, `npm run lint`를 실행합니다.
- 두 job은 병렬로 실행하며 각각 제한 시간은 15분입니다. 같은 브랜치에서 새 실행이 시작되면 이전 실행은 취소됩니다.
- 의존성 설치에는 `uv.lock`과 `frontend/package-lock.json`을 사용하고 다운로드 캐시를 재사용합니다.
- CI가 실행된 뒤 GitHub Ruleset의 필수 검사에 `Backend tests`와 `Frontend checks`를 등록합니다. Ruleset 설정은 GitHub에서 별도로 수행합니다.
- 이 워크플로는 브라우저 화면 확인과 아래 Docker·fresh clone 검증을 포함하지 않습니다.

# 백엔드 테스트

저장소 루트에서 Python 3.14와 uv를 사용합니다.

```sh
uv sync --locked
uv run pytest
```

## 검증 기준

- `GET /health`가 HTTP 200과 `{"status":"ok"}`를 반환해야 합니다. 이 endpoint는 서버 응답만 확인하며 DB 연결을 확인하지 않습니다.
- SQLAlchemy를 통한 SQLite 연결에서 `SELECT 1`이 성공해야 합니다.
- SQLite에 기록하고 커밋한 데이터는 엔진을 새로 생성해 연결한 뒤에도 읽을 수 있어야 합니다.
- `get_db()` 종료 시 커밋하지 않은 변경은 롤백되어야 합니다.
- DB 테스트는 pytest의 `tmp_path` 아래에 임시 SQLite 파일을 사용하고, 사용 후 엔진을 해제합니다. 개발용 `backend/app.db`를 생성하거나 변경하지 않습니다.
- `DATABASE_PATH` 환경변수의 사용자 지정 경로가 엔진에 적용되고, 미지정 또는 빈 값이면 기존 `backend/app.db` 경로를 사용해야 합니다. import 시 설정을 읽으므로 별도 Python 프로세스에서 확인합니다.

- `backend/tests/conftest.py`가 모든 테스트에서 `database.engine`을 `tmp_path`의 임시 SQLite로 교체해 개발용 DB를 건드리지 않습니다. Subject API 테스트는 임시 DB에 필요한 테이블을 직접 만듭니다.

### 업로드 설정 (`backend/tests/test_config.py`)

- `UPLOAD_DIR`, `MAX_UPLOAD_SIZE_BYTES`, `OCR_MAX_WORKERS`, `CORS_ALLOWED_ORIGINS`가 미지정 또는 빈 값이면 기본값(`backend/uploads`, 104,857,600바이트, 2개, 로컬 Vite 5173 origin 두 개)을 사용해야 합니다. import 시 설정을 읽으므로 별도 Python 프로세스에서 확인합니다.
- 사용자 지정 값이 적용되고, CORS origin은 쉼표로 나눈 뒤 공백과 빈 항목을 제거해야 합니다.
- 최대 크기가 0, 음수, 정수가 아닌 값이면 `ValueError`가 발생해야 합니다.

### Subject Repository (`backend/tests/test_subject_repository.py`)

- 임시 SQLite 파일에 `init_db()`로 테이블을 만들고 개발용 DB를 사용하지 않습니다.
- 초기화를 다시 실행해도 기존 과목 데이터가 유지되어야 합니다.
- `create_subject`는 ID가 있는 Subject를 반환하고, 같은 이름도 별도 ID로 생성해야 합니다.
- `create_subject`는 자체적으로 commit하지 않아야 합니다. 생성 직후 별도 연결에서 조회하면 0건이어야 합니다.
- `list_subjects`는 데이터가 없으면 `[]`를, 있으면 ID 오름차순 목록을 반환해야 합니다.
- 목록 항목은 `id`, `name`, `document_count`를 포함합니다. 같은 이름의 과목과 반복 파일명·여러 주차 자료도 과목 ID별로 정확히 집계하고, 빈 과목은 0으로 유지해야 합니다. 여러 과목 조회의 SQL 실행 횟수가 1회인지 확인해 N+1 회귀를 막습니다.
- 호출자가 commit한 과목은 엔진을 해제하고 다시 연결해도 조회되어야 합니다.
- 생성 후 호출자가 rollback하면 과목이 저장되지 않아야 합니다.

### Document Repository (`backend/tests/test_document_repository.py`)

- 임시 SQLite 파일에 `init_db()`로 `subjects`·`documents` 테이블을 만들고 개발용 DB를 사용하지 않습니다.
- `create_document`는 ID와 현재 UTC `uploaded_at`이 채워진 Document를 반환하고, 자체적으로 commit하지 않아야 합니다. 호출자가 rollback하면 저장되지 않아야 합니다.
- `get_document`는 있는 ID면 Document를, 없는 ID면 `None`을 반환해야 합니다.
- `list_documents_by_subject`는 과목별로 분리된 ID 오름차순 목록을, 자료가 없으면 `[]`를 반환해야 합니다.
- 같은 파일명은 별도 Document로 저장되고, `stored_name` 중복은 거부되어야 합니다.
- `week_number` 0·음수, `file_size_bytes` 음수, `page_count` 0은 DB 제약으로 거부되고, `page_count`의 `NULL`은 허용되어야 합니다.
- 초기화를 다시 실행해도 기존 Subject·Document가 유지되고, 엔진을 다시 연결해도 조회되어야 합니다.
- `DocumentRead`는 `stored_name`을 노출하지 않고, `uploaded_at`을 `Z`로 끝나는 UTC ISO 8601로, `page_count`의 `null`을 그대로 직렬화해야 합니다.

### Page Repository (`backend/tests/test_page_repository.py`)

- 임시 SQLite 파일에 `init_db()`로 테이블을 만들고 개발용 DB를 사용하지 않습니다.
- `create_page`는 ID가 있는 Page를 반환하고 자체적으로 commit하지 않아야 합니다. 호출자가 rollback하면 저장되지 않아야 합니다.
- `save_page`는 없는 페이지면 새 Page를 생성해 `flush`하고 자체적으로 commit하지 않으며, 이미 있는 `(document_id, page_number)`면 기존 `Page.id`를 유지한 채 `text`만 갱신해야 합니다.
- `text`의 `NULL`(텍스트를 얻기 전)과 빈 문자열(텍스트 없음)이 저장 후에도 구분되어야 합니다.
- `get_page`는 자료 ID와 페이지 번호로 찾고 없으면 `None`을, `list_pages_by_document`는 자료별로 분리된 페이지 번호 오름차순 목록을, 페이지가 없으면 `[]`를 반환해야 합니다.
- 같은 자료의 페이지 번호 중복, 0·음수 페이지 번호, 없는 자료 ID는 DB 제약으로 거부되어야 합니다. 다른 자료의 같은 페이지 번호는 허용합니다.
- Page가 있는 Document를 단독으로 지우면 FK로 거부되고, `delete_pages_by_document`는 해당 자료의 페이지만 지워야 합니다.
- 호출자가 commit한 페이지는 엔진을 다시 연결해도 조회되어야 합니다.
- `pages` 테이블이 없는 #28 이전 스키마의 DB(과목·자료·메모 포함)에 `init_db`를 두 번 실행하면 `pages`가 추가되고 기존 행이 유지되어야 하며, 이후 추가한 페이지도 재실행 후 유지되어야 합니다.

### 페이지 텍스트 추출 (`backend/tests/test_text_extraction.py`)

- 임시 SQLite와 `tmp_path` 아래 업로드 디렉터리를 사용하며 개발용 DB·`backend/uploads`를 건드리지 않습니다. 다중 페이지 텍스트·빈 페이지·스캔 이미지 혼합 PDF는 `backend/tests/pdf_samples.py`의 `multi_page_pdf` 등으로 생성합니다.
- 여러 페이지 텍스트 PDF에서 물리 페이지 번호(`1..N`)와 저장된 `text`가 일치하고, 엔진을 다시 연결해도 유지되어야 합니다. 업로드 직후에는 `Page`가 자동 생성되지 않아 기존 업로드 계약을 유지합니다.
- 빈 페이지·스캔 페이지·공백만 있는 페이지와 이들이 섞인 혼합 PDF에서 추출 완료 후 `text`는 `""`로 저장되어 미추출(`None`)과 구분되고(`is_page_extracted` 참, `has_page_text` 거짓), NUL(`\x00`) 제거 정규화가 적용되어야 합니다.
- 없는 자료 ID(`DocumentNotFoundError`), 누락된 원본 파일(`DocumentFileNotFoundError`), 비PDF·손상·암호화·0페이지·`Document.page_count` 불일치(`InvalidPdfFileError`)는 실패하고 페이지를 저장하지 않아야 합니다.
- 중간 페이지 추출 예외나 DB 저장·`commit` 실패 시 전체 롤백되어 일부 페이지만 남지 않아야 합니다.
- 추출에 성공하면 실제 페이지 수를 초과하는 해당 자료의 기존 `Page`가 DB와 반환 목록에서 제거되어야 합니다. `page_count`가 기존에 설정된 경우와 `None`인 경우를 확인합니다. 커밋 실패 시 삭제된 행이 복구되어야 합니다.
- 반복 실행 시 기존 `Page.id`를 유지하며(사전에 `text=None`으로 존재하는 부분 행 포함), 이미 커밋된 유효한 `Page`가 있는 자료의 재실행이 실패해도 기존 유효 결과가 유실되지 않아야 합니다.
- `Document.page_count`가 `None`이었던 자료를 추출하면 실제 페이지 수로 갱신되고, 다른 자료·메모는 보존되며, 추출된 `Page`가 있는 자료는 `deletion.delete_document`로 정상 삭제되어야 합니다.
- Windows Python 3.14.7에서 `.venv\Scripts\pytest.exe` 231개가 통과했습니다(기존 Starlette/httpx 사용 중단 예정 경고 1건).

### PDF 처리 상태와 재시도 (`backend/tests/test_document_processing.py`)

- 실제 FastAPI lifespan의 작업 스레드로 `pending` → `processing` → `completed`를 확인합니다. 처리 중에도 업로드 `201`, 기존 메타데이터, 원본 Range `206`이 동작해야 합니다. 상태·재시도 API의 `404`, `409`, `422`와 삭제 시 상태 정리도 확인합니다.
- 텍스트·스캔·인라인 이미지·혼합·빈/공백·벡터·Form 페이지를 생성해 유형을 검증합니다. 이미지 리소스가 선언만 된 빈 페이지는 OCR 후보가 아니어야 합니다.
- 빈 주석 배열은 직접·간접 참조 모두 `blank`로, 비어 있지 않은 간접 주석 배열은 표시 단서가 없는 페이지에서 `unknown`으로 분류해야 합니다.
- 상태 조회·재시도는 SQLite 정수 최댓값에 해당하는 자료가 없으면 `404`, 최댓값을 초과하면 `422`를 반환해야 합니다.
- 삭제 커밋 실패로 격리한 원본을 복원하는 동안 워커가 파일 조회를 기다리고, 복원 후 처리를 완료해야 합니다. PDF 파싱 중에 삭제가 완료된 경우에는 분석 결과가 삭제된 작업이나 페이지를 다시 생성하면 안 됩니다.
- 원본 누락·손상, 중간 페이지 예외, DB에 페이지를 쓴 직후 예외를 주입합니다. 실패 시 기존 Page ID·텍스트를 보존하고 이번 결과가 롤백돼야 하며 재시도 성공 후 페이지 유형과 텍스트가 일치해야 합니다. 동시 작업 획득과 재시도에서 각각 한 요청만 상태를 변경하는지 확인합니다.
- 작업 획득 커밋 직후 프로세스가 중단된 DB를 다시 열고 `interrupted`와 수동 재시도, 대기 작업 자동 처리를 확인합니다. 삭제 후 SQLite가 ID를 재사용해도 이전 작업의 결과가 새 자료에 반영되면 안 됩니다.
- 기존 스키마에서 `init_db`를 반복 실행해 대기열을 추가하되 자료·텍스트·메모·기존 작업 상태를 유지하는지 확인합니다.
- Windows Python 3.14.7에서 백엔드 pytest 247개가 통과했습니다. 별도 임시 DB와 Uvicorn 프로세스로 실행 중 강제 종료 후 `interrupted` 전환, 대기 작업 자동 처리, 수동 재시도와 원본 Range `206`을 확인했습니다.

### 스캔 PDF OCR (`backend/tests/test_ocr.py`)

- `conftest.py`의 `fake_ocr`가 모든 테스트에서 OCR을 빈 결과로 대신한다. 그래서 `tesseract`가 없는 PC에서도 기존 테스트가 돈다. 실제 `tesseract`가 필요한 테스트에는 `@mark.real_ocr`를 붙이고, `tesseract`나 `OCR_LANGUAGES` 언어 데이터가 없으면 건너뛴다(`pytest -rs`로 확인). CI와 Docker에는 `tesseract`가 있어 실제로 실행된다.
- 인식 함수: OCR 대상 페이지가 없으면 `tesseract`를 찾지 않아야 한다. 실행 파일 없음·언어 데이터 없음은 `OcrUnavailableError`, 비정상 종료·시간 초과·열 수 없는 PDF는 `OcrFailedError`여야 한다. 끝의 폼 피드와 공백만 있는 결과는 정규화해야 한다. 글자를 그린 이미지만 있는 스캔 PDF를 실제 `tesseract`로 인식한다.
- 처리 흐름: 텍스트·이미지·빈·이미지 페이지가 섞인 PDF에서 `image` 페이지만 OCR에 넘기고, 결과는 `ocr_text`에만 저장하며 `text`는 바꾸지 않아야 한다. `mixed`·`text` 페이지는 OCR하지 않는다.
- 실패와 재시도: OCR 없음·실패 시 `ocr_unavailable`·`ocr_failed`로 실패하고 페이지를 쓰지 않아야 한다. 재시도 API `202` 후 완료와 OCR 결과 저장을 확인한다. 한 자료의 OCR 실패가 다른 자료 처리에 영향을 주지 않아야 한다.
- 실제 lifespan 작업 스레드로 스캔 PDF를 업로드해 `completed`, `page_kinds: ["image"]`, 인식된 `ocr_text`를 확인한다.
- `ocr_text`가 없는 #31 이전 `pages` 테이블에서 `init_db`를 두 번 실행해 컬럼이 추가되고 기존 텍스트가 유지되는지 확인한다.

### PDF 업로드 서비스 (`backend/tests/test_document_service.py`)

- 임시 SQLite와 `tmp_path` 아래 업로드 디렉터리를 사용하며 개발용 DB·`backend/uploads`를 건드리지 않습니다. 테스트 PDF는 `backend/tests/pdf_samples.py`가 코드로 생성합니다(텍스트 PDF, 이미지만 있는 스캔 PDF, 여러 페이지, 암호화, 0페이지).
- 업로드 성공 시 Document의 주차·파일명·실제 바이트 수·페이지 수·UTC 등록 시각이 맞고, 저장 파일 바이트가 업로드와 같아야 합니다.
- 스캔 PDF와 여러 페이지 PDF를 허용하고, 빈 파일·PDF 위장 파일·손상·잘린 파일·암호화(빈 비밀번호 포함)·0페이지 PDF를 거부해야 합니다. 거부 시 DB 행과 파일이 남지 않아야 합니다.
- 크기 상한과 같은 파일은 허용하고 1바이트라도 넘으면 거부해야 합니다.
- 없는 과목은 파일을 쓰기 전에 거부해야 합니다.
- 같은 파일을 반복 업로드하면 별도 Document와 별도 파일이 생겨야 합니다.
- 파일명은 경로 부분(`/`, `\`)을 제거하고 한글을 유지해야 하며, 빈 이름·`..`·구분자로 끝나는 이름·255자 초과를 거부해야 합니다. 경로 조작 이름으로도 업로드 디렉터리 밖에 파일이 생기면 안 됩니다.
- commit 실패와 파일 이동 실패를 재현했을 때 DB 행·임시 파일·최종 파일이 남지 않아야 합니다. 업로드 디렉터리를 만들 수 없으면 `StorageError`가 발생해야 합니다.
- 원본 파일이 사라진 Document는 원본 경로 조회 결과가 `None`이어야 합니다.

### Document API (`backend/tests/test_documents.py`)

- 임시 SQLite(`conftest.py`의 엔진)와 `tmp_path` 업로드 디렉터리를 `get_db`·`get_upload_settings` override로 주입하고, 테스트 후 override를 정리합니다.
- `POST /subjects` → `POST /documents` → 과목별 목록 → 단건 조회 → 원본 조회 흐름에서 201, 메타데이터 7개 필드, `Z`로 끝나는 시각, 실제 크기·페이지 수, 원본 바이트 일치와 `Content-Type`·`Content-Length`·`Content-Disposition`(한글 `filename*`, ASCII `filename`)을 확인합니다.
- Range 요청 `bytes=0-9`가 206과 `Content-Range`, 해당 바이트를 반환해야 합니다.
- 허용된 frontend origin에서 PDF 전체·Range 응답의 `Accept-Ranges`, `Content-Range`, `Content-Disposition` 노출과 Range preflight를 확인합니다. 허용되지 않은 origin에는 CORS 접근을 허용하지 않아야 합니다.
- 과목별 분리, ID 오름차순, 빈 목록 `[]`, 없는 과목·문서 404를 확인합니다.
- `subject_id`·`week_number`·Document ID의 누락, 빈 값, 0, 음수, 문자, `3.0`·`3.5` 같은 소수 형태가 422를 반환하고 저장되지 않아야 합니다.
- 빈 파일, PDF가 아닌 파일, 암호화, 0페이지, 잘린 PDF는 422이고 DB 행·파일이 남지 않아야 합니다. 스캔 PDF는 201입니다.
- 빈 파일명 422, 경로 조작 파일명은 정리되어 업로드 디렉터리 안에만 저장되어야 합니다. 같은 파일 반복 업로드는 별도 ID와 별도 파일을 만들어야 합니다.
- 실제 크기가 상한을 넘으면 413, `Content-Length`가 상한 + 여유분을 넘으면 업로드 서비스가 호출되기 전에 413이어야 합니다.
- 업로드 디렉터리를 만들 수 없으면 500, 원본 파일이 사라지면 메타데이터는 200이고 원본은 404여야 합니다.
- 엔진을 해제하고 다시 연결한 뒤 `init_db`를 재실행해도 Subject·Document 목록과 원본을 다시 조회할 수 있어야 합니다.
- 설정된 frontend origin의 CORS preflight는 허용되고, 그 밖의 origin에는 `Access-Control-Allow-Origin`이 없어야 합니다.

### Subject API (`backend/tests/test_subjects.py`)

- 과목이 없으면 `GET /subjects`가 200과 `[]`를 반환해야 합니다.
- 정상 `POST /subjects`는 201과 정수 `id`, `name`, `document_count: 0`을 반환하고, 이후 목록에 포함되어야 합니다. 업로드·자료 삭제 후 목록의 개수가 실제 등록 건수를 반영해야 합니다.
- 앞뒤 공백이 있는 이름은 제거된 값으로 저장·응답되어야 합니다.
- `name` 누락, `null`·숫자·배열, 빈 값, 공백만 있는 값, 101자는 422를 반환하고 저장되지 않아야 합니다. 100자는 성공해야 합니다.
- 같은 이름을 여러 번 생성할 수 있고, 서로 다른 ID가 발급되며 목록은 ID 오름차순이어야 합니다.
- 생성한 과목을 API와 별도의 세션으로 DB에서 조회할 수 있어야 합니다.

### 삭제 API (`backend/tests/test_deletion.py`)

- 임시 DB·업로드 디렉터리에서 과목·자료 삭제의 204, 없는 대상 404, 잘못된 ID 422, 자료가 있는 과목 409와 DELETE CORS를 확인합니다.
- 새 엔진으로 다시 연결해 삭제 영속성과 다른 과목·자료 보존, 원본이 이미 없는 자료의 삭제를 확인합니다.
- DB flush·commit, 파일 이동·제거·복원 실패와 복구 로그, 안전하지 않은 저장 경로·일반 파일이 아닌 원본 거부를 확인합니다.
- 페이지가 있는 자료와 과목을 삭제하면 해당 Page가 함께 지워지고 다른 과목 자료의 Page는 유지되어야 합니다.
- 동시 삭제 직렬화, 복원 경로가 점유된 경우의 보존과 외래 키에 의한 고아 자료 방지를 확인합니다. DB와 파일은 단일 원자적 트랜잭션이 아니며, 복구 및 수동 정리 절차는 [API 문서](API.md)를 따릅니다.
- Windows Python 3.14.7에서 `uv sync --locked` 성공 후 `uv run pytest` 156개가 통과했습니다(기존 Starlette/httpx 사용 중단 예정 경고 1건).

### 통합 검색 (`backend/tests/test_search.py`)

- PDF 묶음 조회에서 35·20·30·51건 자료를 35·50·50·1건씩 받고 같은 문서의 메모와 본문이 함께 정렬되는지 확인합니다. 내장 브라우저에서 19개 PDF의 결과가 39 → 87 → 125 → 172 → 222 → 234건으로 누적되고 마지막에 멈추는 것을 확인했습니다. 별도 검색에서 PDF 10개·115건을 불러오고 카드 두 개를 펼친 뒤 PDF 23쪽과 11쪽을 각각 열어 뒤로 갔을 때 115건, 펼친 카드 두 개, 스크롤 2,782px가 유지됐습니다.

- #49에서 PDF와 OCR 50건에 메모를 추가해 51·102건의 경계, 역순 조회와 중복·누락, 범위 밖 페이지, 메모만 존재할 때의 생성·수정·삭제와 특수문자를 검증합니다.
- 브라우저에서 긴 검색 결과를 아래로 스크롤해 검색창과 수업 목록 복귀 버튼이 함께 상단에 유지되고 하단 그라디언트 아래로 결과가 보이는지 확인합니다. 홈과 로고 크기를 비교하고 돋보기 버튼 왼쪽 X로 초기화한 뒤 로고를 눌러 홈으로 돌아갑니다.
- `SearchPanel.test.tsx`는 빈 결과, 하단 접근 시 요청 중복 방지, 실패 후 같은 offset 재시도, 51건인 PDF의 펼침 유지와 새 검색 초기화를 확인합니다. `App.search.test.tsx`와 `PdfViewer.test.tsx`는 홈 검색창의 제목·삽화 제거와 과목 목록 유지, 검색 전용 주소와 수업 목록 복귀, PDF에서 뒤로 갈 때 추가 요청 없이 두 묶음과 펼친 카드 두 개 및 스크롤 위치 복원, 같은 검색어 재제출 시 초기화, 메모 ID 전달과 여백·하단 시트에서 같은 쪽의 두 번째 메모에 초점이 가는지 확인합니다.

- 기존 테스트의 `create_all`만으로는 FTS5 색인이 만들어지지 않으므로, 이 테스트는 임시 SQLite를 `init_db`로 준비합니다. 개발용 `backend/app.db`는 바꾸지 않습니다.
- `GET /search`가 문서 ID, 페이지 ID, 페이지 번호, 파일명, 과목 ID·이름, 주차, 스니펫을 돌려주고, 영문 대소문자를 구분하지 않으며, 3글자 한글("미분을")과 2글자 한글("미분")을 모두 찾는지 확인합니다. 결과가 없으면 `items: []`, 텍스트가 없거나 `NULL`인 페이지는 건너뜁니다.
- 입력 검증: `q` 누락·빈 값·공백만은 422, `subject_id` 0과 `page` 0과 `limit` 0·51·101은 422입니다. `subject_id`로 과목 범위를 좁히고(없는 과목은 `items: []`), `limit`으로 개수를 제한합니다. `100%`, 따옴표, `_`가 일반 문자로 검색되고 SQL이나 FTS 문법으로 해석되지 않는지 확인합니다.
- `text`와 `ocr_text`: 두 칸 모두에서 일치해도 한 페이지는 한 번만 나오고 스니펫은 `text`가 우선입니다. `text`에 없고 `ocr_text`에만 있으면 OCR 쪽 스니펫을 쓰며, `text`가 빈 페이지의 OCR 글자와 2글자 이하 검색어의 OCR 검색도 확인합니다.
- 색인 동기화: `text`·`ocr_text` 수정이 검색에 반영되고 이전 글자는 사라지며, 페이지 삭제와 자료·과목 삭제 서비스가 색인도 지우는지 확인합니다. 저장이 rollback되면 색인에도 남지 않고, 자료 삭제가 중간에 실패해 rollback되면 검색 결과가 그대로 유지됩니다. 다른 자료의 결과는 영향을 받지 않습니다.
- 업그레이드·재색인: 옛 한 칸짜리 색인이 있는 DB에서 `init_db`가 새 구조(`text`, `ocr_text`)로 바꾸고 기존 페이지를 검색할 수 있게 하는지, `init_db`를 반복해도 색인이 중복되지 않는지, 색인이 비었을 때 `rebuild_search_index`가 복구하는지 확인합니다.
- 스니펫: 검색어 앞뒤 문맥과 생략 표시(`…`), `text`→`ocr_text`→앞부분 순서, 줄바꿈·연속 공백 정리를 단위 테스트합니다.
- 한국어 검색은 실제 SQLite `trigram`으로 확인했습니다. 3글자 이상은 부분 문자열로 찾고, 원문의 줄바꿈이나 연속 공백이 검색어와 다르면 찾지 못하는 한계도 같은 방식으로 확인했습니다. 한계의 설명은 [API 문서](API.md#검색-동작)에 있습니다.

# 프론트엔드 테스트

## 학습 화면 개편 (#47)

- Chrome에서 자료 목록을 접고 펼칠 때 PDF 3쪽과 페이지 간격 20px, 도구 중앙 정렬을 확인했다. 320, 375, 580, 581, 660, 741, 801px 폭에서 도구 버튼과 입력란이 겹치지 않았다.

- Chrome 1190×1260에서 24쪽 PDF의 3쪽을 열고 메모를 열고 닫았다. 페이지 폭이 547~867px로 변하는 동안 91프레임에서 인접 페이지 간격이 20px(오차 0.001px 미만)으로 유지되고 주소도 3쪽을 유지했다.

- Node 26.15.0에서 `npm ci`, `npm run build`, `npm run lint`를 통과했습니다. `npm test`는 11개 파일 100개 테스트가 3회 연속 통과했습니다.
- PDF별 검색 결과를 적용한 뒤 빌드와 린트, 11개 파일의 테스트 102개가 통과했습니다. 내장 브라우저에서 검색 결과 50건을 PDF 4개로 묶어 표시하고, 801px와 320px에서 더 보기와 접기를 확인했습니다. 펼친 결과에서 8페이지를 선택하면 같은 페이지의 원문과 메모가 열렸습니다.
- `UploadDialog.test.tsx`에서 파일 선택·드롭, 4×4 주차 팝업의 독립적인 닫기와 재선택, 방향키·Escape, 누락 방지 및 실패 항목 재전송을 검사합니다. `DocumentProcessingStatus.test.tsx`에서 2/8장일 때 25% 채움과 완료 후 표시 제거를 검사합니다.
- 내장 브라우저 801×1261에서 주차 팝업을 열어도 업로드 창 크기와 위치가 유지되고 팝업은 226×226px, 각 버튼은 46×46px로 표시됨을 확인했습니다. 320×568에서는 위쪽으로 열리고 16주차 선택 후 다시 열기와 Escape로 초점 복귀를 확인했습니다.
- 격리 Docker 서버에서 백엔드 테스트 303개를 통과했습니다. 이미지·텍스트 혼합 PDF로 OCR 대상 수와 완료 수, 종료 후 카운터 정리를 확인합니다. 내장 브라우저 360px에서 48쪽 스캔 PDF의 12주차 업로드를 확인하고, 1120px에서 OCR 중 PDF 열기와 진행 표시, 완료 후 일반 목록 복귀를 확인했습니다.
- `PdfViewer.test.tsx`에서 원문 선택 노드 재사용과 정리, 줄 끝 여백에서 선택 종료, 원문이 없거나 읽기 실패 시 캔버스 유지를 확인합니다. 내장 브라우저에서 한국어 여러 줄 드래그와 Ctrl+C 복사, 메모 전환 후 정렬을 확인했습니다. 격리 서버에 원문·스캔·90도 회전 원문을 섞은 PDF를 올려 두 원문은 선택되고 OCR로 인식한 이미지 글자는 선택되지 않음을 확인했습니다.
- `PdfViewer.test.tsx`에서 메모 목차의 페이지 정렬과 이동, 재조회 방지, 집중 모드, Page Up·Down, 좁은 화면 전환 시 배율과 초안 유지를 확인합니다.
- `PageNotes.test.tsx`에서 페이지를 바꾼 뒤 수정 내용을 복원하고 ⌘+Enter로 저장합니다. `SearchPanel.test.tsx`는 결과를 닫은 후 수신된 응답이 화면을 다시 열지 않는지 확인합니다.
- 2026-12-12 Windows 내장 브라우저에서 19쪽 PDF로 검색 결과에서 17쪽 열기, 16·19쪽 직접 이동, 집중 모드, 확대·너비 맞춤, 자료 목록과 메모 전환을 확인했습니다. 320~1440px에서 하단 시트와 페이지 옆 메모, 서랍과 고정 목록 사이를 전환하고 페이지 번호와 초안을 확인했습니다.
- 격리된 Docker 서버(프론트엔드 25147, 백엔드 28047)에서 임시 PDF를 열고 Ctrl+Enter로 메모 추가, 수정 중 닫기와 복원, 목차 이동, 삭제 확인과 초점 복귀를 검증했습니다. 실물 터치 기기와 macOS는 확인하지 않았습니다.

## #34 검증 기록 (2026-11-05)

- `docker compose run --rm --no-deps backend uv run --locked pytest`: 160개 통과(Python 3.14.10, 기존 Starlette/httpx 사용 중단 예정 경고 1건). 임시 DB에서 집계 정확성·단일 SQL·업로드 및 삭제 후 개수·오래된 목록의 삭제 보호를 검증했습니다.
- Windows Node 26.13.0에서 `npm.cmd test` 46개, `npm.cmd run build`, `npm.cmd run lint` 통과. 팝업의 추가 조회 없음·즉시 분기·정확한 이름 검증·409 전환을 API 모의 테스트로 확인했습니다.
- 실제 브라우저 확인은 수행하지 않았습니다.

- 자료 행의 점 3개 메뉴에서만 삭제 버튼이 표시되는지, 메뉴가 하나씩 열리고 바깥 클릭으로 닫히는지 확인합니다. `SubjectDocumentsPage.test.tsx`의 메뉴 테스트는 비동기 `act`로 목록 렌더링과 PDF 뷰어 모듈의 지연 로딩을 마친 뒤, 메뉴 전환과 바깥 클릭 후에도 선택한 PDF가 유지되는지 검증합니다. 삭제 취소 시 메뉴 버튼으로 초점이 돌아가는지도 확인합니다.

- 과목 삭제 팝업은 `document_count`로 즉시 분기하고, 팝업을 열 때 fetch 호출과 자료 확인용 로딩이 없는지 검증합니다. 빈 과목은 일반 확인, 자료가 있으면 과목명 입력을 즉시 표시합니다. 정확한 이름만 허용하고 앞뒤 공백·다른 이름은 거부하며 대상 이름은 굵게 표시합니다. 오래된 0건으로 삭제 시 409를 받으면 이름 입력으로 전환하고 정확한 이름으로 재시도합니다. 백엔드는 목록 조회 이후 업로드 시에도 이름 누락·불일치에 409로 보존, 이름 일치 시 모든 자료·원본 삭제와 다른 과목 보존, 중간 실패 시 전체 원본 복원을 검증합니다.

- 자료 처리 상태(#31, `DocumentProcessingStatus.test.tsx`): 완료 자료는 아무것도 표시하지 않고, 대기·처리 중에는 1초 간격으로 다시 조회하다 완료되면 조회를 멈추고 목록 갱신을 한 번만 요청해야 합니다. 실패 코드별 원인 문구와 알 수 없는 코드의 기본 문구를 확인합니다. 재시도 요청 중 버튼 비활성화와 중복 클릭 무시, `202` 후 재조회, `409` 시 현재 상태 재조회, `500` 시 안내 후 버튼 재활성화, 상태 조회 실패 시 "다시 확인", 삭제된 자료(`404`)는 표시하지 않음을 모의 API로 확인합니다. `SubjectDocumentsPage.test.tsx`는 기존 fetch 순서를 유지하도록 이 컴포넌트를 모의합니다.
- PDF 가로·세로 스크롤바의 위치 갱신과 마지막 스크롤 후 1초 뒤 자동 숨김을 확인합니다.
- 자료 목록을 접고 펼칠 때 버튼 상태, 키보드 초점과 목록 복원을 확인합니다.
- 과목 페이지 진입·복귀에 따라 화면 높이 전용 레이아웃이 적용되는지 확인합니다. 실제 화면에서는 긴 자료 목록이 페이지 전체가 아닌 목록 안에서 스크롤되는지 확인합니다.
- PDF.js를 모의하여 선택한 파일 URL, 페이지 입력과 이동 경계, 스크롤 시 현재 페이지 갱신, 확대 배율 입력과 검증, 확대·축소와 맞춤, Ctrl+휠·터치 핀치, 로딩 오류 재시도와 문서 해제를 확인합니다. 실제 PDF 렌더링과 기기별 제스처는 브라우저에서 별도로 확인합니다.
- 좁은 화면에서 과목 진입 즉시 자료 목록이 열리고, 자료 선택이나 Escape로 닫힌 뒤 “자료 목록” 버튼으로 다시 열리는지 확인합니다. 760px 이하에서는 두 패널 모두 오버레이로 열리고, 761px 이상에서는 자료 목록을 접거나 펼쳐도 메모가 페이지 옆 여백 모드를 유지해야 합니다.
- 페이지 메모(#39)는 `PdfViewer.test.tsx`에서 메모 API를 모의해 확인합니다. 초기 닫힘과 메모가 있는 페이지에만 개수 배지, 열면 페이지별 메모 여백과 현재 페이지 강조, 페이지 이동 시 강조 변경, 닫아도 PDF·메모를 다시 요청하지 않음을 검증합니다. 배지를 누르면 메모가 열리고 해당 페이지로 이동해 메모 묶음에 초점이 가는지 확인합니다. 여백 폭이 뷰어 폭의 40%로 240~320px 안에서 정해지고 크기 조절 손잡이가 없는지 검증합니다. 너비 맞춤에서 여백만큼 배율이 줄고 읽던 위치를 유지하는지, 760px 이하에서는 여백 대신 하단 시트가 열리고 배율이 그대로인지 확인합니다. 넓은 화면에서 메모를 닫으면 카드가 사라지는 동안 여백이 유지되다가 제거되고, 그 사이 다시 누르면 닫기가 취소되는지 확인합니다. 페이지 배율 전환 애니메이션은 jsdom에서 확인할 수 없어(Web Animations 미지원) 브라우저에서 열고 닫을 때 페이지 너비가 556px↔320px 사이를 약 220ms 동안 단계적으로 바뀌고 읽던 위치가 유지되는지 직접 확인했습니다. Escape는 여백의 새 메모 입력창에서는 입력창만 닫고(입력 내용 유지), 메모 묶음에서는 메모를 닫고 메모 버튼으로 초점을 돌려야 합니다. 좁은 화면에서 닫힌 메모를 배지로 열면 시트의 메모 묶음에 초점이 가고, 시트가 열린 채 현재 페이지 배지를 다시 눌러도 이후 페이지 이동이 그 페이지로 되돌아가지 않아야 합니다.
- `PageNotes.test.tsx`에서 fetch를 모의해 `useDocumentNotes`와 `PageNotes`를 함께 검증합니다. 문서 전체 메모를 한 번만 조회해 페이지별로 나누는지, 조회 실패 후 재시도, 입력창 내용(앞뒤 공백 제거)으로 추가, 추가 중 중복 제출 방지, 추가 결과가 불명확할 때 입력을 유지하고 목록을 다시 확인한 뒤에만 추가할 수 있는지 확인합니다. 여백 입력창은 필요할 때만 열리고 Escape 후에도 내용을 유지하며 추가 후 닫히는지, 점 3개 메뉴가 수정·삭제를 숨기고 있다가 열리며 Escape·바깥 클릭으로 닫히는지, 메뉴를 통한 수정 실패 시 입력 유지와 재시도, 확인 팝업을 통한 삭제와 재시도(취소 후 메뉴 버튼, 삭제 후 페이지 메모 묶음으로 초점 복귀)도 검증합니다. 시트가 다른 페이지를 보여도 페이지별 입력 내용이 유지되는지, 목록을 다시 확인하는 동안 열려 있던 메모 수정 내용이 유지되는지도 확인합니다.
- 격리 FastAPI와 Chrome에서 3쪽 PDF로 메모 추가·수정·삭제, 새로고침 후 수정과 삭제 결과 유지, 페이지 간 분리와 모바일 삭제 확인을 검증했습니다. Vitest 64개, 프론트엔드 빌드·린트와 Docker 내 메모 API 테스트 39개가 통과했습니다.
- 자료 검색(#32): `SearchPanel.test.tsx`에서 fetch를 모의해 확인합니다. 빈 검색어는 요청하지 않고 안내하며, 요청 중에는 `검색 중...`을 표시하고 버튼을 비활성화합니다. 검색어 앞뒤 공백을 제거하고 한글·특수문자를 안전하게 인코딩해 요청하는지, PDF별로 파일명과 과목·주차가 한 번만 표시되고 각 페이지에 번호와 문맥, 검색어 강조가 표시되는지 확인합니다. 파일명이 같아도 문서 ID로 구분하며 결과가 섞여 있어도 검색 순위와 건수를 유지하는지 검증합니다. PDF별로 처음 3건만 표시하고 개별로 펼치거나 접을 수 있는지, 펼친 첫 결과로 초점이 이동하고 선택한 페이지가 전달되는지 확인합니다. 결과 없음 문구, 실패 후 같은 검색어로 다시 시도, 결과 선택 시 선택한 항목 전달, 먼저 보낸 요청이 늦게 도착해도 최신 결과를 덮어쓰지 않는지, 빈 검색어가 이전 결과를 지우는지를 검증합니다.
- `App.search.test.tsx`에서 뷰어를 모의하고 실제 History API를 사용해 과목 목록과 두 PDF 사이의 뒤로 가기·앞으로 가기 순서, 중복 선택, 검색에서 진입한 페이지와 메모 복원, 직접 진입, 과목명 링크, 없는 문서의 주소 교체를 검사합니다. `PdfViewer.test.tsx`에서 메모가 닫힌 상태로도 시작 페이지를 복원하며 페이지와 메모 변경을 전달하는지 확인합니다.
- Windows 내장 브라우저에서 실제 강의자료 두 개로 홈 → 과목 → 첫 PDF 8페이지 → 둘째 PDF 경로를 왕복했습니다. 목록을 접은 상태에서 돌아와도 다시 펼쳐지며, 801px에서 새로고침과 검색 결과 진입, 375px에서 과목명 링크와 앞뒤 이동, 새 탭에서 복사한 주소의 8페이지 표시를 확인했습니다.
- 페이지 렌더링 실패 시 한 번 자동 재시도하고, 반복 실패 시 해당 페이지에서 수동 재시도할 수 있는지 확인합니다.

- API 응답을 모의하여 목록 로딩·오류·재시도·빈 목록, 직접 URL 접근, 생성 실패와 입력 유지, 중복 제출 방지 및 서버 ID 이동을 확인합니다.
- 과목 카드 메뉴가 하나씩 열리고 바깥 클릭으로 닫히는지 확인합니다. 과목·자료 삭제 확인과 취소, 키보드 초점 복귀 및 처리 중 중복 요청 방지를 확인합니다.
- 삭제 API의 204·404·409·422·500과 네트워크 오류, 목록 재조회 실패 및 재시도를 모의합니다. 삭제 성공 후 목록 갱신 실패, 선택한 자료의 뷰어 정리·다른 자료 유지, 늦은 목록 응답과 과목 전환을 확인합니다.
- 삭제 요청 완료 전에 과목을 떠났다가 돌아와도 현재 목록을 재조회하며, 이전 응답이 새 선택을 변경하지 않는지 확인합니다. 대화상자 버튼이 모두 비활성화된 동안에도 키보드 초점이 대화상자 안에 유지되어야 합니다.
- Windows Node 26 및 Docker Node 22.23.4에서 프론트엔드 테스트 41개·빌드·lint가 통과했습니다. 기존 PDF 뷰어 테스트가 기본 API 포트를 가정하므로 Docker 테스트에는 `VITE_API_BASE_URL=http://127.0.0.1:8000`을 지정했습니다.
- 격리 Docker 프로젝트 `issue27-ui-check`(backend 28027, frontend 25127)와 실제 브라우저에서 자료가 있는 과목의 409, PDF 표시 후 자료 삭제 204·뷰어 정리, 빈 과목 삭제 204, 새로고침 및 백엔드 재시작 후 삭제 유지와 다른 과목 보존을 확인했습니다. 삭제한 메타데이터·원본은 404이며 업로드 디렉터리는 비었습니다. 상세 기록은 [프론트엔드 문서](FRONTEND.md)를 참고합니다. fresh clone·macOS 및 브라우저 오류 주입은 미수행입니다.
- 실제 백엔드와 프론트엔드를 실행해 과목을 생성하고 새로고침한 뒤, 백엔드를 재시작하여 목록과 과목 페이지가 유지되는지 확인합니다. 백엔드 연결 실패 시 오류와 재시도를 확인합니다.

Node 22 최신 패치(22.22.2 이상)를 사용하고 `frontend/`에서 실행합니다.

```sh
npm ci
npm test
npm run build
npm run lint
```

## 검증 기준

- `VITE_API_BASE_URL` 설정 시 해당 주소를 사용하고, 미지정 또는 빈 값이면 `http://127.0.0.1:8000`을 사용해야 합니다. 테스트에서는 환경변수를 임시로 설정하고 복원합니다.
- TypeScript 검사와 Vite 빌드, Oxlint 검사가 성공해야 합니다.
- 실제 화면 확인에는 백엔드 실행이 필요합니다.

## 직접 검증 기록: 페이지 옆 메모 여백 (2026-11-24)

- Windows 11, Node 26.13.0, Python 3.14(`.venv`), Claude 내장 브라우저, 사용자가 실행 중인 `localhost:5173` 개발 서버·백엔드와 기존 19쪽 PDF로 확인했습니다. `npm test` 70개, `npm run build`, `npm run lint`, 백엔드 `pytest` 273개 통과(2개 건너뜀, 기존 Starlette/httpx 경고 1건)를 확인했습니다.
- 백엔드: 실행 중인 서버에서 `GET /documents/{id}/notes`가 메모가 없는 자료에 200 `[]`, 없는 자료에 404를 반환했습니다.
- 1400px 뷰포트: 메모를 열자 너비 맞춤 배율이 79%에서 54%로 바뀌고 320px 여백이 생겼습니다. 1·2쪽에 입력창으로 메모를 추가하자 각 카드가 해당 페이지 위쪽에 맞춰 표시되고 스크롤 시 함께 움직였습니다. 111%로 확대하자(스크롤 폭 1765px, 보이는 폭 1007px) 여백이 뷰어 오른쪽(1055~1375px)에 붙어 메모 카드가 PDF 위에 떴습니다. 메모를 닫자 1·2쪽 배지가 표시됐고, 확대 상태에서도 배지가 뷰어 안(1305~1347px)에 보였습니다. 2쪽 배지를 누르자 메모가 열리고 2쪽으로 이동해 `2페이지 메모` 묶음에 초점이 갔습니다.
- 700px 뷰포트: 여백 대신 하단 시트에 2쪽 메모와 입력창이 표시됐고, 시트에서 테스트 메모를 삭제하자 빈 상태 문구로 바뀌었습니다. 확인에 쓴 테스트 메모 2개는 모두 삭제해 원래 상태(메모 0개)로 되돌렸습니다.
- 콘솔에는 `NotesPanel.tsx` 삭제 직후 열린 페이지의 HMR 재로드 실패와 직접 호출한 없는 자료 404만 있었고, 새로고침 후 오류는 없었습니다. 터치 기기, 실제 모바일 브라우저, macOS와 Docker는 확인하지 않았습니다.

# Docker 검증

Docker 실행과 데이터 보존 규칙은 [Docker 문서](DOCKER.md)를 참고합니다. 호스트에 맞는 Python·Node가 없으면 테스트도 컨테이너에서 실행합니다.

```sh
docker compose config --quiet
docker compose run --rm --no-deps backend uv run --locked pytest
docker compose run --rm --no-deps frontend npm test
docker compose run --rm --no-deps frontend npm run build
docker compose run --rm --no-deps frontend npm run lint
```

### 백엔드 시작 시 DB 초기화

- 테스트 명령은 이미지의 기본 명령을 대체하므로 pytest만 실행하고 개발 DB를 초기화하지 않습니다. 새 격리 볼륨을 사용하려면 고유한 `COMPOSE_PROJECT_NAME`을 지정합니다.
- `docker compose up --build -d` 후 `docker compose ps`에서 서비스를 확인하고, 다음 명령으로 `subjects` 테이블이 준비됐는지 확인합니다.

  ```sh
  docker compose exec backend uv run python -c "from sqlalchemy import inspect; from backend.app.database import engine; assert 'subjects' in inspect(engine).get_table_names()"
  ```

- `POST /subjects`로 과목을 만들고 `GET /subjects`에서 확인합니다. `docker compose down` 후 같은 프로젝트를 다시 시작하고 해당 과목이 유지되는지 확인합니다. 이어서 `docker compose restart backend`를 실행하고 다시 `GET /subjects`를 호출해 데이터 보존과 초기화 재실행을 확인합니다.
- 실패 동작은 격리 프로젝트에서 다음 명령으로 확인합니다. 명령이 실패 상태로 끝나고 초기화 오류를 출력하며 Uvicorn은 시작하지 않아야 합니다.

  ```sh
  docker compose run --rm --no-deps -e DATABASE_PATH=/proc/issue18-check.db backend
  ```

- 검증 후에는 격리된 프로젝트의 리소스만 `docker compose down --volumes`로 제거합니다.

### PDF 업로드 영속성

- 고유한 `COMPOSE_PROJECT_NAME`으로 새 볼륨을 사용합니다. 로컬 개발 서버와 포트가 겹치면 `BACKEND_PORT`·`FRONTEND_PORT`를 바꿉니다.
- `docker compose up --build -d --wait` 후 위 테이블 확인 명령에서 `documents`도 목록에 있어야 합니다.
- `POST /subjects` → `POST /documents`(multipart)로 실제 PDF를 올려 201을 확인하고, `docker compose exec backend ls -la /data/uploads`에 UUID 이름의 파일이 생겼는지 확인합니다.
- `GET /documents?subject_id=…`, `GET /documents/{id}`, `GET /documents/{id}/file`(바이트 일치, `application/pdf`)을 확인합니다. 설정된 frontend origin의 CORS preflight가 허용되는지도 확인합니다.
- `docker compose down` 후 같은 프로젝트로 다시 `up`, 이어서 `docker compose restart backend` 후에도 목록·메타데이터·원본이 유지되어야 합니다.
- `FRONTEND_PORT`를 바꿔 `docker compose config`의 `CORS_ALLOWED_ORIGINS` 기본값이 같은 포트로 바뀌는지 확인합니다.

## fresh clone 검증

1. 검증 대상 변경을 포함한 커밋을 새로운 폴더에 clone하고 해당 작업 브랜치를 checkout합니다. clone에 `.env`, `.venv`, `frontend/node_modules`, 로컬 DB가 없는지 확인합니다. 기존 작업 폴더의 파일을 복사해 검증을 대신하지 않습니다.
2. 다른 실행 환경과 분리하려면 `COMPOSE_PROJECT_NAME`을 검증용 고유 이름으로 지정합니다. 기본 포트가 비어 있는 상태에서 `docker compose up --build`를 실행합니다.
3. `docker compose ps`에서 두 서비스가 healthy인지 확인합니다. `curl -fsS http://127.0.0.1:8000/health`가 `{"status":"ok"}`를 반환하고 frontend 루트 페이지가 HTTP 200인지 확인합니다.
4. 브라우저에서 `http://127.0.0.1:5173`을 열어 `Folio · 내 수업` 제목과 콘솔 오류 여부를 확인합니다. 검증용 clone에서 frontend 제목을 임시 변경하고 브라우저를 새로고침하지 않아도 반영되는지 확인한 후 복원합니다. backend에 임시 검증 endpoint를 추가해 자동 재시작 후 응답을 확인하고 복원합니다.
5. backend 컨테이너에서 SQLAlchemy로 `SELECT 1`을 실행하고 검증용 테이블·데이터를 `/data/app.db`에 기록합니다. `docker compose down` 후 같은 프로젝트로 다시 실행해 기록을 읽을 수 있는지 확인합니다. `/health` 결과를 DB 검증으로 대체하지 않습니다.
6. `BACKEND_PORT`와 `FRONTEND_PORT`를 다른 값으로 지정해 `docker compose config`의 포트와 기본 `VITE_API_BASE_URL`을 확인합니다. 명시적인 API URL도 반영되는지 확인합니다.
7. 검증한 커밋, Docker·Compose·Python·Node 버전과 실행 결과를 기록합니다. 검증용 프로젝트에 대해서만 `docker compose down --volumes`로 데이터를 정리합니다. Windows·macOS에서 직접 확인하지 않았다면 해당 검증은 미수행으로 보고합니다.

## 직접 검증 기록: Page 테이블 업그레이드 (2026-11-13)

- Windows 11, Docker Desktop(Engine 29.9.2), Compose 5.6.1, 검증 프로젝트 `mb028check`(backend만 실행)에서 확인했습니다.
- `main`(84cec11)으로 새 볼륨에서 `up --build -d --wait` 후 과목 생성, PDF 업로드(page_count 1), 1페이지 메모 생성. 테이블은 `documents`·`notes`·`subjects`이고 `pages`가 없음을 확인했습니다.
- 같은 볼륨에서 `feat/028-page-model`로 `down` 후 `up --build -d --wait`. 시작 시 `init_db`가 `pages` 테이블을 제약(`uq_pages_document_page_number`, `ck_pages_page_number_positive`, `documents` FK)과 함께 추가했고, 기존 과목·자료·메모 행과 원본 PDF 바이트(SHA-256)가 그대로 유지됐습니다.
- 페이지 1행을 넣고 `restart backend` 후에도 모든 행이 유지됐습니다. 이어서 `DELETE /documents/1`이 204를 반환하고 자료·메모·페이지 행과 `/data/uploads`의 원본이 함께 삭제됐습니다.
- 컨테이너 안 pytest, frontend 연동, macOS 실행은 수행하지 않았습니다. 검증 후 `mb028check` 프로젝트만 `down --volumes`로 정리했습니다.

## 직접 검증 기록: PDF 업로드 (2026-11-01)

- Windows 11, Docker Desktop(Engine 29.9.2), Compose 5.6.1, 검증 프로젝트 `issue17-check`, `BACKEND_PORT=18000`, `FRONTEND_PORT=15173`에서 확인했습니다.
- `docker compose config --quiet` 통과. 기본 `CORS_ALLOWED_ORIGINS`가 `FRONTEND_PORT`(5173, 3000, 15173)를 따르는 것을 확인했습니다.
- 컨테이너 pytest 127개 통과(기존 httpx 사용 중단 예정 경고 1건).
- 새 볼륨으로 `up --build -d --wait` 후 두 서비스 healthy, 테이블 `documents`·`subjects` 생성을 확인했습니다.
- HTTP로 과목 생성 → PDF 업로드 201(page_count 1) → 목록·원본 바이트 일치·`application/pdf`를 확인했고 `/data/uploads`에 UUID 파일 1개가 생성됐습니다. `127.0.0.1:15173` origin의 CORS 허용을 확인했습니다.
- `down` 후 `up`, `restart backend` 후에도 목록과 원본 바이트가 유지됐습니다. 검증 후 `issue17-check` 프로젝트만 `down --volumes`로 정리했습니다.
- fresh clone 검증과 macOS 실행은 수행하지 않았습니다.

## 직접 검증 기록 (2026-10-01)

- Linux x86_64, Docker 29.8.1, Compose 5.5.1, 컨테이너 Python 3.14.7 / uv 0.11.1 / Node 22.23.3에서 확인했습니다.
- 작업 브랜치와 스테이징 상태를 변경하지 않고 임시 저장소에 구현 스냅샷 `f3291dc0679e6ced09209984d179b2aa30a24c5e`를 커밋한 뒤, 그 저장소를 다시 fresh clone해 실행했습니다. 검증용 프로젝트는 `school-docker-check-kj2pan6g`입니다. `.env`, `.venv`, `frontend/node_modules`, 로컬 DB가 없는 상태에서 `docker compose up --build`가 성공했습니다.
- 두 서비스 healthy, 호스트에서 frontend HTTP 200과 `/health`의 HTTP 200·`{"status":"ok"}`를 확인했습니다. 브라우저의 `App` 표시, API 설정값, 초기 실행과 HMR 검증 중 콘솔 오류·경고 0건을 확인했습니다.
- frontend 제목 수정·복원이 페이지 새로고침 없이 HMR로 반영됐고, backend 임시 endpoint 추가·제거가 자동 재시작으로 반영됐습니다. 검증 후 임시 소스 변경은 모두 복원했습니다.
- `/data/app.db`에서 SQLAlchemy `SELECT 1`과 기록·커밋이 성공했습니다. `down` 후 `up --build --detach --wait`로 컨테이너를 재생성한 뒤 같은 기록과 두 서비스 healthy 상태를 확인했습니다.
- 기본값, 포트 변경, 명시적인 API URL, 빈 환경변수 처리를 `docker compose config`로 확인했습니다. Windows·macOS 직접 실행은 미검증입니다.
- 자료 업로드 변경 시 다중 파일 선택·드롭, 주차 검증, 파일별 성공·실패와 재시도, 실제 목록 갱신을 확인한다. 실제 브라우저와 서버에서 업로드 및 새로고침 후 목록도 확인한다.

## 직접 검증 기록: #31 OCR 사전 의존성 구성 (2026-11-20)

- Windows Python 3.14.7 (`uv 0.13.9`): `uv sync --locked` 후 `pypdfium2==5.15.2`·`pillow==13.0.0` 스모크 테스트(`text_pdf("Hello OCR")` → PNG `(1224, 1584)`, 15,584바이트)와 `uv run --locked pytest` 254개(기존 Starlette/httpx 사용 중단 예정 경고 1건) 통과를 확인했습니다. (단, Windows 샌드박스 내부에서는 `TestClient` 루프백 소켓 제약으로 인해 `TestClient` 비포함 테스트인 `test_text_extraction.py` 15개만 통과하고, 전체 254개는 일반 권한 실행에서 통과 확인)
- Docker (`python:3.14-slim-bookworm`, `uv:0.11.1`, Python 3.14.10): `docker compose config --quiet` 및 `docker compose build backend` 통과. 컨테이너 내부에서 `tesseract 5.3.0`(`leptonica-1.82.0`), 사용 가능 언어(`eng`, `kor`, `osd`), `pypdfium2` → `Pillow` → `tesseract stdin stdout -l eng` / `-l kor+eng` 스모크 테스트(`"Operating Systems"` 인식), 그리고 `docker compose run --rm --no-deps backend uv run --locked pytest` 254개(기존 경고 1건) 통과를 확인했습니다.
- 호스트 Windows `tesseract` 바이너리 실행, macOS 실행, 실제 한국어 스캔 이미지 OCR, GitHub Actions CI 실행, 그리고 #31 본 작업(OCR 서비스·상태 UI)은 이번 단계에서 수행하지 않았습니다.

## 직접 검증 기록: #31 OCR 처리와 상태 UI (2026-11-22)

- Linux Python 3.14 (`uv sync --locked`), Tesseract 5.3.4(`kor`, `eng`): `uv run pytest` 269개 통과(기존 Starlette/httpx 경고 1건). `OCR_LANGUAGES=zzz`로 언어 데이터가 없는 환경을 흉내 내면 `real_ocr` 테스트 2개만 건너뛰고 267개가 통과했다.
- Node 22.23.5: `npm test` 56개, `npm run build`, `npm run lint` 통과.
- 실제 서버(Uvicorn, 임시 DB): Noto Sans CJK로 만든 한국어·영어 2페이지 스캔 PDF를 업로드해 `completed`, `page_kinds: ["image", "image"]`를 확인했다. 2쪽 "페이지 교체 알고리즘 LRU"와 1쪽 둘째 줄 "상호 배제, 점유 대기, 비선점, 순환 대기"는 정확히 인식했다. 1쪽 첫 줄 "3주차 교착 상태(Deadlock)"는 기본 레이아웃 판별(`--psm 3`)에서 깨졌다([PDF 처리 문서](PDF_PROCESSING.md#ocr-31)의 한계 참고).
- `OCR_LANGUAGES=kor+zzz`로 서버를 실행하면 같은 PDF가 `failed`(`ocr_unavailable`)가 되었다. 기본 언어로 서버를 다시 시작해 재시도 `202` 후 `completed`와 `ocr_text` 저장을 확인했다. 텍스트 PDF는 같은 조건에서도 `completed`였다.
- 실제 브라우저(Chrome, Vite 개발 서버): 자료 목록에 "처리 실패: 서버에서 OCR을 사용할 수 없습니다."와 "다시 처리" 버튼이 표시되었다. 버튼을 누르면 "처리 대기 중"으로 바뀌었고, 완료 후 상태 표시가 사라졌다. 점 3개 메뉴 위치는 유지되었다.
- Windows Docker Desktop(`docker compose up --build`): 컨테이너 안 `uv run --locked pytest -rs` 269개 통과(`real_ocr` 포함, 건너뜀 없음). 같은 한국어·영어 스캔 PDF를 브라우저에서 업로드해 `completed`, `page_kinds: ["image", "image"]`를 확인했다. `/data/app.db`의 `ocr_text`에서 2쪽과 1쪽 둘째 줄은 정확히 인식되었고, 1쪽 첫 줄은 일부 깨졌다(`tEH (Deadlock)`, `3주차 교착`).
- Windows 호스트(Python 3.14.10): `uv run pytest` 267개 통과, `real_ocr` 2개 건너뜀(호스트에 `tesseract` 없음).
- 미검증: Windows·macOS 호스트에서 `tesseract` 직접 실행, 실제 강의 스캔본의 인식 정확도, GitHub Actions 실행.

## 페이지 메모 본문 전환 (#48)

임시 DB에서 기존 제목과 본문을 넣고 `init_db`를 두 번 실행해 페이지별 본문과 제목 열 제거를 확인한다. 메모 API의 제목 거부(422), 10,001자 본문 생성·수정 후 전체 내용 조회, 작성·수정란의 길이 제한 제거, 화면에서 수정 초안 복원과 삭제 확인을 검사한다.

## OCR #52

Windows Docker Desktop의 Linux 컨테이너(논리 CPU 16개, 메모리 약 7.8 GiB)에서 9,522,088바이트 강의자료 한 건을 사용했다. 36쪽 모두 이미지이며 원문은 저장소에 포함하지 않는다.

| 실행 조건 | 시간(초) | 컨테이너 최대 메모리(MiB) |
| --- | ---: | ---: |
| 변경 전 순차 처리(1b54471) | 21.00 | 270.5 |
| 작업 1개 | 22.22 | 171.4 |
| 작업 2개 | 13.03 | 266.2 |
| 작업 4개 | 6.88 | 435.1 |
| 작업 2개, 같은 페이지를 담은 100 MiB 시험 파일 | 12.46 | 363.9 |

- 매번 새 backend 컨테이너에 동일한 PDF를 읽기 전용으로 연결하고 `OCR_MAX_WORKERS`를 1, 2, 4로 바꾼다. 변경 후에는 Tesseract의 `OMP_THREAD_LIMIT=1`을 고정했다. 기본 언어는 kor+eng, 렌더링은 300 DPI다.
- Python에서 원본을 BytesIO로 읽고 `read_pdf_page_results`로 분류한 뒤 image 페이지 번호만 `recognize_pages`에 전달한다. 파일 읽기부터 반환까지 `time.perf_counter()` 차이를 재고 `/sys/fs/cgroup/memory.peak`를 2²⁰으로 나눈다. 업로드·DB 저장 시간은 제외했다. 페이지 번호로 정렬한 결과의 SHA-256 앞 12자리(`499477532ac0`)는 모두 일치했다.
- 100 MiB 시험은 pypdf로 같은 문서에 미참조 스트림을 추가해 정확히 104,857,600바이트로 맞췄다. 이 행은 생성 후 메모리에서 분류와 OCR만 재고 최대 메모리에는 생성 비용도 포함했다. 실제 고해상도 스캔의 메모리 상한을 보장하지 않는다.
- 각 조건은 1회 측정했다. 기존 최대 메모리와 비슷하면서 처리 시간을 약 38% 줄인 2개를 기본값으로 정했다. 100 MiB 입력도 이 환경에서 364 MiB 수준으로 처리돼 기존 업로드 한도를 두 배로 늘렸다. 메모리가 부족하면 작업 수를 1로 낮추거나 파일 상한을 줄인다.
- `test_documents.py`에서 50 MiB + 1바이트와 100 MiB의 201, 100 MiB + 1바이트의 413과 임시 파일 정리를 검사한다. `test_ocr.py`는 여러 문서의 동시 실행 제한, 역순 완료, 검색 페이지 번호, 실패·시간 초과 후 재시도를 검사한다. `App.search.test.tsx`는 OCR 결과 선택 시 주소와 뷰어 시작 페이지를, `UploadDialog.test.tsx`는 서버 설정에 관계없이 413 안내와 재시도를 확인한다.
