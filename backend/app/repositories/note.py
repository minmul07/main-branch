from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.app.models.note import Note


def create_note(
    session: Session,
    *,
    document_id: int,
    page_number: int,
    content: str,
) -> Note:
    note = Note(
        document_id=document_id,
        page_number=page_number,
        content=content,
    )
    session.add(note)
    session.flush()
    return note


def get_note(session: Session, note_id: int) -> Note | None:
    return session.get(Note, note_id)


def list_notes_by_page(session: Session, document_id: int, page_number: int) -> list[Note]:
    return list(
        session.scalars(
            select(Note)
            .where(Note.document_id == document_id, Note.page_number == page_number)
            .order_by(Note.id)
        )
    )


def list_notes_by_document(session: Session, document_id: int) -> list[Note]:
    # 페이지 옆 메모 여백은 자료의 모든 메모를 한 번에 받아 페이지별로 나눈다.
    return list(
        session.scalars(
            select(Note)
            .where(Note.document_id == document_id)
            .order_by(Note.page_number, Note.id)
        )
    )


def update_note(session: Session, note: Note, *, content: str) -> Note:
    note.content = content
    session.flush()
    return note


def delete_note(session: Session, note: Note) -> None:
    session.delete(note)
    session.flush()


def delete_notes_by_document(session: Session, document_id: int) -> None:
    # 자료를 삭제하기 전에 그 자료의 메모를 모두 지운다.
    session.execute(delete(Note).where(Note.document_id == document_id))