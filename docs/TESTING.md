# 테스트와 검증

[GitHub Actions](../.github/workflows/ci.yml)는 `main` 대상 PR과 `main` push, 수동 실행에서 백엔드와 프런트엔드를 병렬로 검사합니다. 브라우저와 Docker는 변경 범위에 따라 직접 확인합니다.

## 백엔드 테스트

저장소 루트에서 Python 3.14와 uv를 사용합니다.

```sh
uv sync --locked
uv run --locked pytest -rs
```

DB 테스트는 임시 SQLite를 사용합니다. 기본 테스트는 OCR을 빈 결과로 대체합니다. `real_ocr` 테스트는 Tesseract 또는 `OCR_LANGUAGES`의 언어 데이터(기본 `kor+eng`)가 없으면 건너뜁니다. `-rs`로 사유를 확인합니다.

| 변경 영역 | 확인할 동작 |
| --- | --- |
| DB·API | 새 DB 초기화, 기존 데이터 보존, 재연결 후 조회, 잘못된 요청과 없는 자료 처리 |
| 업로드·삭제 | 파일별 `MAX_UPLOAD_SIZE_BYTES`(기본 100 MiB)까지 허용, 초과 시 413과 임시 파일 정리, 삭제 후 DB와 원본 파일 상태 |
| PDF·OCR | 텍스트와 스캔 페이지 처리, 대기 중인 문서 ID 오름차순으로 작업 할당, 원본 다운로드 |
| 검색·메모 | 원문·OCR·메모의 페이지 일치, 결과 추가 조회, 메모 수정·삭제 후 검색 반영 |

업로드 창은 동시에 최대 3건을 전송합니다. 서버의 문서 처리 수는 별도로 `OCR_MAX_WORKERS`(1~3, 기본 3)로 설정합니다. 서버 재시작 시 `processing`은 `failed`(오류 코드 `interrupted`)로 바뀝니다. 실패한 문서만 수동 재시도할 수 있으며 `pending`은 자동으로 처리됩니다.

세부 사례는 [백엔드 테스트](../backend/tests)와 [API 명세](API.md)를 참고합니다.

## 프론트엔드 테스트

[Node 환경](FRONTEND.md)을 준비한 뒤 저장소 루트에서 실행합니다.

```sh
cd frontend
npm ci
npm test
npm run build
npm run lint
```

### 브라우저 확인

변경한 흐름을 넓은 화면과 좁은 화면에서 확인합니다. 화면 전환 기준은 [프론트엔드 안내](FRONTEND.md)와 [뷰어 동작 원칙](READER.md)을 따릅니다.

1. 과목을 만들고 텍스트 PDF와 스캔 PDF를 올립니다. 업로드 실패 항목의 재전송과 자료 목록에서의 처리 실패 재시도를 각각 확인합니다.
2. 검색 결과에서 해당 페이지를 열고 뒤로 가기로 결과와 스크롤 위치가 복원되는지 확인합니다.
3. PDF 확대·축소, 목록 접기, 메모 열기, 창 크기 변경 후 읽던 위치를 확인합니다. 메모 초안 유지와 저장·수정·삭제 후 새로고침 결과도 확인합니다.
4. 대화상자의 키보드 초점과 Escape 동작, 요청 중 중복 제출 방지, 오류 후 입력 유지와 재시도를 확인합니다. 삭제는 검증용 자료로 진행합니다.

## Docker 검증

[Docker 환경](DOCKER.md)을 변경했다면 별도 `COMPOSE_PROJECT_NAME`으로 실행합니다. 새 설치 검증에는 로컬 설정·의존성·DB를 복사하지 않은 새 clone을 사용합니다.

```sh
docker compose config
docker compose up --build -d
docker compose ps
curl -fsS http://127.0.0.1:8000/health
```

- 두 서비스가 healthy이고 기본 포트에서 프론트엔드가 HTTP 200, 백엔드가 `{"status":"ok"}`를 반환하는지 확인합니다. DB 연결은 별도로 `SELECT 1`과 테이블 조회로 검사합니다.
- PDF를 올려 메모를 저장하고 `docker compose down` 후 같은 프로젝트에서 `docker compose up -d`로 재실행합니다. 백엔드 재시작 후에도 목록, 메모, 원본 파일이 유지되는지 확인합니다.
- 포트 변경 시 API 주소와 CORS 허용 출처를, 소스 마운트 변경 시 프론트엔드 HMR과 백엔드 자동 재시작을 확인합니다.
- 검증한 환경과 결과를 PR에 기록합니다. `docker compose down --volumes`는 데이터를 삭제하므로 검증용 프로젝트에서만 사용합니다.

## OCR #52

Windows Docker Desktop의 Linux 컨테이너(논리 CPU 16개, 메모리 약 7.8 GiB)에서 동시 처리 작업자 수에 따른 처리량을 비교했다. 네트워크를 끈 새 backend 컨테이너와 임시 DB를 조건별로 사용했다.

| OCR_MAX_WORKERS | PDF 4건 전체 시간 | 컨테이너 최대 메모리 | 동시 처리 문서 / Tesseract 최대 관측 수 |
| --- | ---: | ---: | ---: |
| 1 | 8.33초 | 202.1 MiB | 1 / 1 |
| 3 (기본) | 4.77초 | 353.8 MiB | 3 / 3 |

- `backend.tests.test_ocr.scanned_text_pdf`에 PROCESS SCHEDULING, DEADLOCK AVOIDANCE, PAGE 1~6을 세 줄로 그려 pypdf로 6쪽을 합친다. 같은 파일 4건을 FastAPI TestClient로 동시에 POST하고 모두 완료될 때까지 측정한다. 준비 시간은 제외하고 업로드·처리·DB 저장 시간을 포함했다.
- 약 40ms마다 상태 API를 확인하고 SQLite에서 한 번의 조회로 processing 행 수를 센다. /proc의 tesseract 프로세스 수와 cgroup의 memory.peak를 확인한다. 24쪽의 문서 ID·페이지 번호·OCR 본문을 정렬한 결과는 두 조건에서 동일했다.
- 위 수치는 최종 구현에서 각 조건을 1회 측정한 값이다. 여러 PDF의 처리 시간은 약 43% 줄었고 최대 메모리는 늘었다. 대용량 3건의 최대 메모리나 PDF 한 건의 속도 개선을 의미하지 않는다.
