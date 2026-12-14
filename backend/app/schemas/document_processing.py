from pydantic import BaseModel, ConfigDict, Field

from backend.app.models.document_processing import PageKind, ProcessingErrorCode, ProcessingStatus


class OcrProgress(BaseModel):
    completed: int
    total: int


class DocumentProcessingRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    document_id: int
    status: ProcessingStatus
    error_code: ProcessingErrorCode | None = None
    page_kinds: list[PageKind] | None = None
    ocr_progress: OcrProgress | None = Field(default=None, exclude_if=lambda value: value is None)
