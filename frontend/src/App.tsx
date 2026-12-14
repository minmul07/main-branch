import { useEffect, useRef, useState } from 'react'
import { documentPath, followInApp, readRoute, subjectPath } from './navigation'
import { listSubjects, createSubject } from './subjectsApi'
import type { SearchResult, Subject } from './types'
import SubjectCreateForm from './components/SubjectCreateForm'
import SubjectDocumentsPage from './components/SubjectDocumentsPage'
import DeleteDialog from './components/DeleteDialog'
import { Brand, Icon } from './components/StudyArt'
import SearchPanel, { type SearchSnapshot } from './components/SearchPanel'

function App() {
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [adding, setAdding] = useState(false)
  const [openMenuId, setOpenMenuId] = useState<number | null>(null)
  const [route, setRoute] = useState(readRoute)
  const [savedSearch, setSavedSearch] = useState<SearchSnapshot | null>(null)
  const activeId = route.subjectId
  const addRef = useRef<HTMLButtonElement | null>(null)
  const [deleting, setDeleting] = useState<Subject | null>(null)
  const deleteFocus = useRef<HTMLElement | null>(null)
  const listVersion = useRef(0)
  const active = subjects.find((subject) => subject.id === activeId)

  useEffect(() => {
    let alive = true
    const version = ++listVersion.current
    listSubjects().then((data) => { if (alive && version === listVersion.current) { setSubjects(data); setState('ready') } })
      .catch(() => { if (alive && version === listVersion.current) setState('error') })
    return () => { alive = false }
  }, [attempt])
  useEffect(() => {
    function sync() {
      const next = readRoute()
      setRoute(next)
      setOpenMenuId(null)
      setAdding(false)
      setDeleting(null)
      if (next.subjectId === null) setAttempt((n) => n + 1)
    }
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])
  useEffect(() => {
    function reconcile() { setAttempt((n) => n + 1) }
    window.addEventListener('deletion-settled', reconcile)
    return () => window.removeEventListener('deletion-settled', reconcile)
  }, [])
  useEffect(() => {
    if (openMenuId === null) return
    function closeOutside(event: globalThis.MouseEvent) {
      if (!(event.target instanceof Element) || !event.target.closest('[data-subject-menu]')) setOpenMenuId(null)
    }
    document.addEventListener('click', closeOutside)
    return () => document.removeEventListener('click', closeOutside)
  }, [openMenuId])
  useEffect(() => {
    if (!active) document.title = route.searchQuery === null ? 'Folio · 내 수업' : 'Folio · 강의자료 검색'
  }, [active, route.searchQuery])

  function navigate(path: string, options: { replace?: boolean; notesOpen?: boolean; noteId?: number | null } = {}) {
    const { replace = false, notesOpen = false, noteId = null } = options
    if (replace) window.history.replaceState({ notesOpen, noteId }, '', path)
    else window.history.pushState({ notesOpen, noteId }, '', path)
    setRoute(readRoute())
    setOpenMenuId(null)
    setDeleting(null)
    if (path === '/') setAttempt((n) => n + 1)
  }
  async function refreshSubjects() {
    const version = ++listVersion.current
    const items = await listSubjects()
    if (version !== listVersion.current) return
    setSubjects(items)
    const currentId = readRoute().subjectId
    if (currentId !== null && !items.some((item) => item.id === currentId)) navigate('/', { replace: true })
  }
  async function create(name: string) {
    const subject = await createSubject(name)
    setSubjects((current) => [...current, subject])
    setAdding(false)
    navigate(subjectPath(subject.id))
  }
  function openSearch(query: string) {
    navigate(query ? `/search?${new URLSearchParams({ q: query })}` : '/search', { replace: !query })
    document.documentElement.scrollTop = 0
  }
  function openResult(result: SearchResult, snapshot: SearchSnapshot) {
    // 결과 본문은 메모리에만 두고 방문 기록에는 복원할 항목의 키만 남긴다.
    window.history.replaceState({ ...window.history.state, searchId: snapshot.id }, '')
    setSavedSearch(snapshot)
    navigate(documentPath(result.subject_id, result.document_id, result.page_number), { notesOpen: true, noteId: result.note_id })
  }
  return <main className={`notebooks${state === 'ready' && activeId !== null && active ? ' notebooks-subject' : ''}`}>
    {state === 'loading' ? <p role="status">과목을 불러오는 중입니다.</p> : state === 'error' ?
      <section role="alert"><p>과목을 불러오지 못했습니다.</p><button type="button" onClick={() => { setState('loading'); setAttempt((n) => n + 1) }}>다시 시도</button></section> :
      route.searchQuery !== null ? <>
        <header className="library-header">
          <button className="brand-home" type="button" aria-label="Folio 홈" onClick={() => navigate('/')}><Brand /></button>
        </header>
        <SearchPanel
          key={route.searchQuery}
          initialQuery={route.searchQuery}
          restored={savedSearch?.id === route.searchId ? savedSearch : null}
          onBack={() => navigate('/')}
          onSearch={openSearch}
          onSelect={openResult}
        />
      </> :
      activeId !== null ? active ?
        <SubjectDocumentsPage
          key={active.id}
          subject={active}
          selectedDocumentId={route.documentId}
          initialPage={route.initialPage}
          initialNotesOpen={route.notesOpen}
          initialNoteId={route.noteId}
          onBack={() => navigate('/')}
          onSelectDocument={(id, replace) => navigate(id === null ? subjectPath(active.id) : documentPath(active.id, id), { replace })}
        /> :
        <section className="subject-not-found"><h1>과목을 찾을 수 없습니다.</h1><button type="button" onClick={() => navigate('/')}>내 수업으로 돌아가기</button></section> :
      <>
        <header className="library-header">
          <Brand />
          <span className="library-total"><Icon name="file" />전체 자료 {subjects.reduce((sum, subject) => sum + subject.document_count, 0)}개</span>
        </header>
        <SearchPanel onSearch={openSearch} onSelect={openResult} />
        <header className="notebooks-header"><h1>내 수업</h1><span className="count">{subjects.length}</span><button ref={addRef} className="new-notebook" type="button" aria-expanded={adding} aria-controls="add-subject" onClick={() => setAdding(true)}><Icon name="plus" />수업 추가</button></header>
        {adding && <SubjectCreateForm onClose={() => setAdding(false)} onCreateSubject={create} returnFocusRef={addRef} />}
        {deleting && <DeleteDialog kind="subjects" id={deleting.id} name={deleting.name} documentCount={deleting.document_count} returnFocusRef={deleteFocus} onClose={() => setDeleting(null)} onDeleted={() => setSubjects((items) => items.filter((item) => item.id !== deleting.id))} onRefresh={refreshSubjects} />}
        {subjects.length === 0 && <div className="empty-library"><strong>등록된 과목이 없습니다.</strong><p>수업을 추가하고 주차별로 PDF를 모아 보세요.</p></div>}
        <ul className="notebook-grid" aria-label="과목 목록">{subjects.map((subject) => <li className={`notebook-card${openMenuId === subject.id ? ' has-open-menu' : ''}`} key={subject.id} data-cover={subject.id % 4}>
          <a className="notebook-card-link" href={subjectPath(subject.id)} aria-label={`${subject.name} 과목 열기`} onClick={(event) => { if (followInApp(event)) navigate(subjectPath(subject.id)) }} />
          <div className="notebook-card-top">
            <span className="book-cover" aria-hidden="true" />
            <div className="notebook-info" data-subject-menu onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setOpenMenuId(null)
                event.currentTarget.querySelector('button')?.focus()
              }
            }}>
              <button className="notebook-info-toggle" type="button" aria-label={`${subject.name} 메뉴`} aria-haspopup="dialog" aria-expanded={openMenuId === subject.id} aria-controls={openMenuId === subject.id ? `subject-menu-${subject.id}` : undefined} onClick={() => setOpenMenuId((current) => current === subject.id ? null : subject.id)}><Icon name="more" /></button>
              {openMenuId === subject.id && <div className="notebook-info-content" id={`subject-menu-${subject.id}`} role="dialog" aria-label={`${subject.name} 메뉴`}>
                <button type="button" onClick={() => { deleteFocus.current = document.querySelector(`[aria-controls="subject-menu-${subject.id}"]`); setOpenMenuId(null); setDeleting(subject) }}><Icon name="trash" />삭제</button>
              </div>}
            </div>
          </div>
          <div className="notebook-card-text"><h2 title={subject.name}>{subject.name}</h2><p>PDF 자료 {subject.document_count}개</p></div>
          <Icon name="arrow" />
        </li>)}</ul>
      </>}
  </main>
}
export default App
