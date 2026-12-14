from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.orm import Session

# trigram 색인은 3글자 이상만 찾을 수 있어서, 그보다 짧은 검색어는 LIKE로 찾는다.
MIN_FTS_LENGTH = 3
SNIPPET_RADIUS = 30


@dataclass(frozen=True)
class SearchHit:
    source: str
    note_id: int | None
    page_id: int | None
    document_id: int
    page_number: int
    filename: str
    subject_id: int
    subject_name: str
    week_number: int
    snippet: str


def _window(content: str | None, query: str) -> str | None:
    """content에서 검색어를 찾아 앞뒤 글자를 한 줄로 자른다. 없으면 None이다."""
    flat = " ".join((content or "").split())
    query = " ".join(query.split())
    index = flat.lower().find(query.lower())
    if index < 0:
        return None
    start = max(0, index - SNIPPET_RADIUS)
    end = min(len(flat), index + len(query) + SNIPPET_RADIUS)
    return ("…" if start > 0 else "") + flat[start:end] + ("…" if end < len(flat) else "")


def make_snippet(page_text: str | None, ocr_text: str | None, query: str) -> str:
    """스니펫 기준: 1) text에서 찾으면 text 2) 없으면 ocr_text 3) 둘 다 못 찾으면 글이 있는 쪽의 앞부분.

    ocr_text가 NULL(OCR 안 한 페이지)이어도 text만으로 동작한다.
    """
    for content in (page_text, ocr_text):
        snippet = _window(content, query)
        if snippet is not None:
            return snippet
    for content in (page_text, ocr_text):
        flat = " ".join((content or "").split())
        if flat:
            return flat[: SNIPPET_RADIUS * 2]
    return ""


def _like_pattern(query: str) -> str:
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def search_pages(
    session: Session, query: str, *, subject_id: int | None = None, limit: int = 50,
    offset: int = 0, group_documents: bool = False,
) -> tuple[list[SearchHit], int]:
    """페이지와 메모의 ID를 정렬하고 요청 범위에 해당하는 본문만 가져온다."""
    params = {"limit": limit + int(group_documents), "offset": offset, "pattern": _like_pattern(query)}
    subject_filter = ""
    if subject_id is not None:
        subject_filter = " AND d.subject_id = :subject_id"
        params["subject_id"] = subject_id

    if len(query) >= MIN_FTS_LENGTH:
        params["match"] = '"' + query.replace('"', '""') + '"'
        page_join = "JOIN page_fts ON page_fts.rowid = p.id"
        condition = "page_fts MATCH :match"
        rank = "page_fts.rank"
    else:
        page_join = ""
        condition = r"p.text LIKE :pattern ESCAPE '\' OR p.ocr_text LIKE :pattern ESCAPE '\'"
        rank = "0"

    # 한 자료의 최고 순위로 묶음을 정렬하고, 묶음 안에서는 기존 순위를 유지한다.
    score = "min(score) OVER (PARTITION BY document_id)" if group_documents else "score"
    sql = rf"""
        WITH matches AS (
            SELECT p.document_id, p.page_number, p.id AS page_id, NULL AS note_id,
                   d.week_number, {rank} AS score
            FROM pages p {page_join}
            JOIN documents d ON d.id = p.document_id
            WHERE ({condition}){subject_filter}
            UNION ALL
            SELECT n.document_id, n.page_number, NULL, n.id, d.week_number, 0
            FROM notes n JOIN documents d ON d.id = n.document_id
            WHERE n.page_number IS NOT NULL AND n.content LIKE :pattern ESCAPE '\'{subject_filter}
        ), selected AS (
            SELECT *, {score} AS document_score FROM matches
            ORDER BY document_score, week_number, document_id, score, page_number, note_id
            LIMIT :limit OFFSET :offset
        )
        SELECT totals.total, m.*, d.filename, d.subject_id, s.name AS subject_name,
               p.text, p.ocr_text, n.content
        FROM (SELECT count(*) AS total FROM matches) totals
        LEFT JOIN selected m ON true
        LEFT JOIN documents d ON d.id = m.document_id
        LEFT JOIN subjects s ON s.id = d.subject_id
        LEFT JOIN pages p ON p.id = m.page_id
        LEFT JOIN notes n ON n.id = m.note_id
        ORDER BY m.document_score, m.week_number, m.document_id, m.score, m.page_number, m.note_id
    """
    rows = session.execute(text(sql), params).all()
    if group_documents and len(rows) > limit:
        # 한 건을 미리 읽어 마지막 자료가 잘리면 통째로 다음 요청으로 넘긴다.
        # 첫 자료만으로 상한을 넘는 경우에는 상한만큼 반환해 계속 진행한다.
        following = rows.pop()
        if rows[0].document_id != following.document_id:
            while rows[-1].document_id == following.document_id:
                rows.pop()
    hits = []
    for row in rows:
        if row.document_id is None:
            continue
        if row.note_id is not None:
            source = "note"
            snippet = make_snippet(row.content, None, query)
        else:
            source = "pdf" if query.lower() in (row.text or "").lower() else "ocr"
            content = row.text if source == "pdf" else row.ocr_text
            snippet = make_snippet(content, None, query)
        hits.append(SearchHit(
            source=source,
            note_id=row.note_id,
            page_id=row.page_id,
            document_id=row.document_id,
            page_number=row.page_number,
            filename=row.filename,
            subject_id=row.subject_id,
            subject_name=row.subject_name,
            week_number=row.week_number,
            snippet=snippet,
        ))
    return hits, rows[0].total
