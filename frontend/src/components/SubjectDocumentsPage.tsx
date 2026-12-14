import PdfLoading from './PdfLoading'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { listDocuments } from '../documentsApi'
import { Brand, Icon, StudyArt } from './StudyArt'
import UploadDialog from './UploadDialog'
import DeleteDialog from './DeleteDialog'
import DocumentProcessingStatus from './DocumentProcessingStatus'
import { documentPath, followInApp, rememberReading, subjectPath } from '../navigation'
import type { MockDocument, Subject } from '../types'

const PdfViewer = lazy(() => import('./PdfViewer'))

function SidebarIcon() {
  return <svg className="sidebar-morph-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path className="sidebar-morph-arrow" d="M16 9l-3 3 3 3"/></svg>
}

type SubjectDocumentsPageProps = {
  subject: Subject
  selectedDocumentId: number | null
  initialPage?: number
  initialNoteId?: number | null
  initialNotesOpen?: boolean
  onBack: () => void
  onSelectDocument: (documentId: number | null, replace?: boolean) => void
}

function SubjectDocumentsPage({
  subject,
  selectedDocumentId,
  initialPage,
  initialNoteId,
  initialNotesOpen = false,
  onBack,
  onSelectDocument,
}: SubjectDocumentsPageProps) {
  const [documents, setDocuments] = useState<MockDocument[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [deleting, setDeleting] = useState<MockDocument | null>(null)
  const [openMenuId, setOpenMenuId] = useState<number | null>(null)
  useEffect(() => {
    if (openMenuId === null) return
    function closeOutside(event: globalThis.MouseEvent) {
      if (!(event.target instanceof Element) || !event.target.closest('[data-document-menu]')) setOpenMenuId(null)
    }
    document.addEventListener('click', closeOutside)
    return () => document.removeEventListener('click', closeOutside)
  }, [openMenuId])
  const deleteFocus = useRef<HTMLElement | null>(null)
  const alive = useRef(true)
  const listVersion = useRef(0)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => {
    function reconcile() { setAttempt((n) => n + 1) }
    window.addEventListener('deletion-settled', reconcile)
    return () => window.removeEventListener('deletion-settled', reconcile)
  }, [])
  const [uploading, setUploading] = useState(false)
  const [compact, setCompact] = useState(() => window.matchMedia?.('(max-width: 1040px)').matches ?? false)
  const [desktopCollapsed, setDesktopCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  useEffect(() => {
    function resetSidebar() {
      setDrawerOpen(false)
      setOpenMenuId(null)
      setDesktopCollapsed(false)
    }
    window.addEventListener('popstate', resetSidebar)
    return () => window.removeEventListener('popstate', resetSidebar)
  }, [])
  const collapsed = compact ? !drawerOpen && selectedDocumentId !== null : desktopCollapsed
  const modalDrawer = compact && drawerOpen && selectedDocumentId !== null
  useLayoutEffect(() => {
    const query = window.matchMedia?.('(max-width: 1040px)')
    if (!query) return
    function update(event: MediaQueryListEvent) {
      setCompact(event.matches)
      setDrawerOpen(false)
    }
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const addRef = useRef<HTMLButtonElement>(null)
  const collapseRef = useRef<HTMLButtonElement>(null)
  const expandRef = useRef<HTMLButtonElement>(null)
  const toggledRef = useRef(modalDrawer)
  useLayoutEffect(() => {
    if (toggledRef.current) {
      (collapsed ? expandRef : collapseRef).current?.focus()
      toggledRef.current = false
    }
  }, [collapsed])
  const prepareResize = useRef<(() => void) | null>(null)
  function toggleSidebar() {
    toggledRef.current = true
    setOpenMenuId(null)
    if (compact) setDrawerOpen(!drawerOpen)
    else {
      prepareResize.current?.()
      setDesktopCollapsed(!desktopCollapsed)
    }
  }
  useEffect(() => {
    let current = true
    const version = ++listVersion.current
    listDocuments(subject.id).then((items) => {
      if (current && version === listVersion.current) {
        setDocuments(items); setState('ready')
      }
    }).catch(() => { if (current && version === listVersion.current) setState('error') })
    return () => { current = false }
  }, [subject.id, attempt])
  async function refreshDocuments() {
    const version = ++listVersion.current
    const items = await listDocuments(subject.id)
    if (!alive.current || version !== listVersion.current) return
    setDocuments(items); setState('ready')
  }
  const listButton = collapsed && <button ref={expandRef} className="sidebar-show" type="button" aria-label="자료 목록 펼치기" aria-controls="document-sidebar" aria-expanded={false} onClick={toggleSidebar}><SidebarIcon />자료 목록</button>
  const selectedDocument = documents.find((document) => document.id === selectedDocumentId)
  useEffect(() => {
    // 삭제한 자료의 과거 방문 기록도 새 기록을 만들지 않고 목록으로 정정한다.
    if (state === 'ready' && selectedDocumentId !== null && !selectedDocument) onSelectDocument(null, true)
  }, [state, selectedDocumentId, selectedDocument, onSelectDocument])
  useEffect(() => {
    document.title = selectedDocument ? `${selectedDocument.filename} · ${subject.name} · Folio` : `Folio · ${subject.name}`
  }, [subject.name, selectedDocument])

  const listError = state === 'error' && (
    <div role="alert">자료를 불러오지 못했습니다. <button type="button" onClick={() => {
      setState('loading')
      setAttempt((n) => n + 1)
    }}>다시 시도</button></div>
  )

  function formatFileSize(bytes: number) {
    const kilobytes = bytes / 1024
    return kilobytes >= 1024
      ? `${(kilobytes / 1024).toFixed(2)} MB`
      : `${Math.round(kilobytes)} KB`
  }

  function formatUploadDate(uploadedAt: string) {
    return new Intl.DateTimeFormat('ko-KR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(uploadedAt))
  }

  return (
    <section className={selectedDocumentId === null ? "subject-page choosing" : "subject-page"} aria-labelledby="subject-page-title">
      <header className="subject-page-header" inert={modalDrawer}>
        <button className="subject-page-back" aria-label="내 수업" title="내 수업" type="button" onClick={onBack}>
          <Brand /><span>내 수업</span>
        </button>
        <Icon name="right" />
        <h1 id="subject-page-title" title={subject.name}>
          {selectedDocumentId === null ? subject.name : (
            <a href={subjectPath(subject.id)} aria-label={`${subject.name} 자료 목록`} onClick={(event) => {
              if (!followInApp(event)) return
              setDesktopCollapsed(false)
              onSelectDocument(null)
            }}>{subject.name}</a>
          )}
        </h1>
        {selectedDocument && <>
          <Icon name="right" />
          <div className="document-titlebar">
            <h2 id="document-details-title" title={selectedDocument.filename}>{selectedDocument.filename}</h2>
            <div className="document-info">
              <button type="button" aria-label="자료 정보" aria-describedby="document-metadata"><Icon name="info" /></button>
              <dl className="document-metadata" id="document-metadata">
                <div>
                  <dt>파일명</dt>
                  <dd>{selectedDocument.filename}</dd>
                </div>
                <div>
                  <dt>주차</dt>
                  <dd>{selectedDocument.week_number}주차</dd>
                </div>
                <div>
                  <dt>크기</dt>
                  <dd>{formatFileSize(selectedDocument.file_size_bytes)}</dd>
                </div>
                <div>
                  <dt>페이지 수</dt>
                  <dd>{selectedDocument.page_count === null ? '확인 전' : `${selectedDocument.page_count}페이지`}</dd>
                </div>
                <div>
                  <dt>추가 일시</dt>
                  <dd>{formatUploadDate(selectedDocument.uploaded_at)}</dd>
                </div>
              </dl>
            </div>
          </div>
        </>}
        {!selectedDocument && listButton}
      </header>

      {uploading && <UploadDialog subjectId={subject.id} returnFocusRef={addRef} onClose={() => setUploading(false)} onUploaded={() => setAttempt((n) => n + 1)} />}
      {deleting && <DeleteDialog kind="documents" id={deleting.id} name={deleting.filename} returnFocusRef={deleteFocus} onClose={() => setDeleting(null)} onDeleted={() => { setDocuments((items) => items.filter((item) => item.id !== deleting.id)) }} onRefresh={refreshDocuments} />}
      <div className={`subject-page-layout${collapsed ? ' sidebar-collapsed' : ''}`}>
        <div className="document-sidebar-container">
        {modalDrawer && <div className="document-drawer-backdrop" aria-hidden="true" onClick={toggleSidebar} />}
        <aside role={modalDrawer ? 'dialog' : undefined} aria-modal={modalDrawer || undefined} onKeyDown={(event) => {
          if (event.key === 'Escape' && openMenuId !== null) {
            setOpenMenuId(null)
            event.stopPropagation()
          } else if (modalDrawer && event.key === 'Escape') {
            event.stopPropagation()
            toggleSidebar()
          }
        }} id="document-sidebar" className="document-sidebar" aria-labelledby="document-sidebar-title" inert={collapsed}>
          <div className="document-heading">
            <h2 id="document-sidebar-title">자료 목록</h2>
            <span className="count">{documents.length}</span>
            <button ref={collapseRef} className="sidebar-toggle" type="button" aria-label="자료 목록 접기" title="자료 목록 접기" aria-controls="document-sidebar" aria-expanded={!collapsed} onClick={toggleSidebar}><SidebarIcon /></button>
          </div>
          <button ref={addRef} className="document-add" type="button" aria-label="자료 추가" onClick={() => setUploading(true)}><Icon name="plus" />PDF 자료 추가</button>
          {state === 'loading' && <p role="status"><span className="busy-ring" /> 자료를 불러오는 중…</p>}
          {!collapsed && listError}
          {state === 'ready' && documents.length === 0 && <p>등록된 자료가 없습니다.</p>}
          <ul className="document-list" aria-label={`${subject.name} 자료 목록`}>
            {state === 'ready' && documents.map((document) => (
              <li key={document.id}>
                <a
                  className="document-row"
                  href={documentPath(subject.id, document.id)}
                  aria-current={selectedDocumentId === document.id ? 'page' : undefined}
                  onClick={(event) => {
                    if (!followInApp(event)) return
                    if (document.id !== selectedDocumentId) onSelectDocument(document.id)
                    if (compact) {
                      toggledRef.current = true
                      setDrawerOpen(false)
                    }
                  }}
                >
                  <span className="pdf-file-icon" aria-hidden="true"><Icon name="file" /></span>
                  <span title={document.filename}>{document.filename}</span>
                  <span>{document.week_number}주차{document.page_count && <span aria-hidden="true"> · {document.page_count}페이지</span>}</span>
                </a>
                <div className="notebook-info document-menu" data-document-menu>
                  <button type="button" className="notebook-info-toggle" aria-label={`${document.filename} 메뉴`} aria-haspopup="dialog" aria-expanded={openMenuId === document.id} aria-controls={openMenuId === document.id ? `document-menu-${document.id}` : undefined} onClick={() => setOpenMenuId((current) => current === document.id ? null : document.id)}><Icon name="more" /></button>
                  {openMenuId === document.id && <div className="notebook-info-content" id={`document-menu-${document.id}`} role="dialog" aria-label={`${document.filename} 메뉴`}>
                    <button type="button" aria-label={`${document.filename} 삭제`} onClick={(event) => { deleteFocus.current = event.currentTarget.parentElement?.previousElementSibling as HTMLElement; setOpenMenuId(null); setDeleting(document) }}><Icon name="trash" />삭제</button>
                  </div>}
                </div>
                <DocumentProcessingStatus documentId={document.id} filename={document.filename} onCompleted={() => { refreshDocuments().catch(() => {}) }} />
              </li>
            ))}
          </ul>
        </aside>
        </div>

        <section inert={modalDrawer} className="document-details" aria-labelledby={selectedDocument ? "document-details-title" : undefined} aria-label={selectedDocument ? undefined : "자료 본문"}>
          {selectedDocument ? (
            <div className="document-viewer-box">
              <Suspense fallback={<>{listButton}<PdfLoading /></>}>
                <PdfViewer
                  key={selectedDocument.id}
                  listButton={listButton}
                  prepareResize={prepareResize}
                  documentId={selectedDocument.id}
                  showNotes
                  initialPage={initialPage}
                  initialNotesOpen={initialNotesOpen}
                  initialNoteId={initialNoteId}
                  onReadingChange={(page, open) => rememberReading(subject.id, selectedDocument.id, page, open)}
                />
              </Suspense>
            </div>
          ) : selectedDocumentId !== null && state === 'loading' ? (
            <div className="document-viewer-box"><PdfLoading /></div>
          ) : (
            <div className="document-placeholder">
              {collapsed && listError}
              <StudyArt />
              {state === 'ready' && <>
                <h2>{documents.length ? '읽을 자료를 선택하세요' : '첫 강의자료를 추가해 보세요'}</h2>
                <p>{documents.length ? 'PDF를 읽으며 페이지마다 메모를 남길 수 있어요.' : '수업 자료를 주차별로 정리하고 검색할 수 있어요.'}</p>
                {collapsed && <button type="button" onClick={toggleSidebar}>자료 목록 열기</button>}
              </>}
            </div>
          )}
        </section>
      </div>
    </section>
  )
}

export default SubjectDocumentsPage
