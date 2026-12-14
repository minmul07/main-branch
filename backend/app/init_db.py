from sqlalchemy import Engine, inspect, select, text
from sqlalchemy.dialects.sqlite import insert

import backend.app.models  # noqa: F401  모델을 Base.metadata에 등록
from backend.app.database import Base, engine
from backend.app.models.document import Document
from backend.app.models.document_processing import DocumentProcessing
from backend.app.services.search_index import ensure_search_index


def init_db(target_engine: Engine = engine) -> None:
    Base.metadata.create_all(target_engine)
    with target_engine.begin() as connection:
        # create_all은 기존 테이블에 컬럼을 추가하지 않으므로 #31 이전 DB에 ocr_text를 추가한다.
        page_columns = {column["name"] for column in inspect(connection).get_columns("pages")}
        if "ocr_text" not in page_columns:
            connection.execute(text("ALTER TABLE pages ADD COLUMN ocr_text TEXT"))
        if "title" in {column["name"] for column in inspect(connection).get_columns("notes")}:
            # 자동 번호를 제외한 제목은 본문 앞에 보존한다.
            connection.execute(text("""
                UPDATE notes
                SET content = title || CASE WHEN content = '' THEN '' ELSE char(10) || content END
                WHERE trim(title) != '' AND title != content
                  AND (page_number IS NULL OR title NOT REGEXP
                       ('^' || page_number || '페이지 메모 [1-9][0-9]*$'))
            """))
            connection.execute(text("ALTER TABLE notes DROP COLUMN title"))
        ensure_search_index(connection)
        documents_without_job = select(Document.id).where(
            ~select(DocumentProcessing.document_id)
            .where(DocumentProcessing.document_id == Document.id)
            .exists()
        )
        connection.execute(
            insert(DocumentProcessing)
            .from_select([DocumentProcessing.document_id], documents_without_job)
            .on_conflict_do_nothing(index_elements=[DocumentProcessing.document_id])
        )


if __name__ == "__main__":
    init_db()
