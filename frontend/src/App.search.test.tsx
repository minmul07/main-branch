import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import App from './App'

vi.mock('./components/PdfViewer', () => ({
  default: ({ documentId, initialPage, initialNoteId, initialNotesOpen, onReadingChange }: {
    documentId: number; initialPage?: number; initialNoteId?: number; initialNotesOpen: boolean; onReadingChange: (page: number, notes: boolean) => void
  }) => (
    <>
      <div data-testid="viewer" data-notes={initialNotesOpen} data-note-id={initialNoteId}>PDF {documentId} page {initialPage ?? '-'}</div>
      <button onClick={() => onReadingChange(9, true)}>9쪽 읽기</button>
    </>
  ),
}))
vi.mock('./components/DocumentProcessingStatus', () => ({ default: () => null }))

const ok = (data: unknown) => ({ ok: true, json: async () => data }) as Response
const subjects = [{ id: 7, name: '자료구조', document_count: 2 }]
const docs = [
  { id: 4, subject_id: 7, filename: 'week1.pdf', week_number: 1, file_size_bytes: 100, uploaded_at: '2026-11-01T00:00:00Z', page_count: 30 },
  { id: 5, subject_id: 7, filename: 'other.pdf', week_number: 6, file_size_bytes: 100, uploaded_at: '2026-11-01T00:00:00Z', page_count: 3 },
]
const hit = {
  document_id: 4, page_id: 130, page_number: 21, filename: 'week1.pdf',
  subject_id: 7, subject_name: '자료구조', week_number: 1, snippet: '…LINKED LISTS…',
}

beforeEach(() => {
  window.history.replaceState({}, '', '/')
  vi.restoreAllMocks()
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/search')) return ok({ items: [{ ...hit, source: 'note', page_id: null, note_id: 12 }], page: 1, total: 1, has_next: false })
    if (url.includes('/documents?subject_id=7')) return ok(docs)
    return ok(subjects)
  }))
})

async function searchAndChooseResult() {
  render(<App />)
  fireEvent.change(await screen.findByRole('searchbox', { name: '검색어' }), { target: { value: 'linked' } })
  fireEvent.click(screen.getByRole('button', { name: '검색' }))
  fireEvent.click(await screen.findByRole('button', { name: /week1\.pdf/ }))
}

test('choosing a search result opens its subject, document and page', async () => {
  await searchAndChooseResult()
  expect(window.location.pathname).toBe('/subjects/7/documents/4')
  expect(window.location.search).toBe('?page=21')
  expect((await screen.findByTestId('viewer')).getAttribute('data-note-id')).toBe('12')
  expect((await screen.findByTestId('viewer')).textContent).toBe('PDF 4 page 21')
})

test('an OCR hit opens the physical page in the viewer', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(ok(subjects)).mockResolvedValueOnce(ok({
    items: [{ ...hit, source: 'ocr' }], page: 1, total: 1, has_next: false,
  }))
  await searchAndChooseResult()
  expect((await screen.findByTestId('viewer')).textContent).toBe('PDF 4 page 21')
  expect(window.location.search).toBe('?page=21')
})

test('choosing another document afterwards stops forcing the searched page', async () => {
  await searchAndChooseResult()
  await screen.findByTestId('viewer')
  fireEvent.click(await screen.findByTitle('other.pdf'))
  expect(screen.getByTestId('viewer').textContent).toBe('PDF 5 page -')
  fireEvent.click(screen.getByTitle('week1.pdf'))
  expect(screen.getByTestId('viewer').textContent).toBe('PDF 4 page -')
})

async function traverse(direction: 'back' | 'forward') {
  await act(async () => {
    const changed = new Promise<void>(resolve => window.addEventListener('popstate', () => resolve(), { once: true }))
    window.history[direction]()
    await changed
  })
}

test('back and forward traverse the list and each PDF without inserting page or duplicate visits', async () => {
  render(<App />)
  fireEvent.click(await screen.findByRole('link', { name: '자료구조 과목 열기' }))
  const first = await screen.findByRole('link', { name: /week1.pdf/ })
  expect(first.getAttribute('href')).toBe('/subjects/7/documents/4')
  fireEvent.click(first)
  await screen.findByTestId('viewer')
  fireEvent.click(screen.getByText('9쪽 읽기'))
  fireEvent.click(first)
  expect(window.location.search).toBe('?page=9')
  fireEvent.click(screen.getByTitle('other.pdf'))
  expect(window.location.pathname).toBe('/subjects/7/documents/5')
  expect(window.location.search).toBe('')
  await traverse('back')
  expect(screen.getByTestId('viewer').textContent).toBe('PDF 4 page 9')
  expect(screen.getByTestId('viewer').dataset.notes).toBe('true')
  fireEvent.click(screen.getByRole('button', { name: '자료 목록 접기' }))
  await traverse('back')
  expect(window.location.pathname).toBe('/subjects/7')
  expect(screen.queryByTestId('viewer')).toBeNull()
  expect(document.getElementById('document-sidebar')?.hasAttribute('inert')).toBe(false)
  await traverse('back')
  expect(window.location.pathname).toBe('/')
  await traverse('forward')
  await screen.findByTitle('week1.pdf')
  expect(screen.queryByTestId('viewer')).toBeNull()
  await traverse('forward')
  expect(screen.getByTestId('viewer').textContent).toBe('PDF 4 page 9')
  await traverse('forward')
  expect(screen.getByTestId('viewer').textContent).toBe('PDF 5 page -')
})

test('home shows the search bar without a banner above the subject list', async () => {
  render(<App />)
  const panel = await screen.findByRole('region', { name: '자료 검색' })
  expect(panel.contains(screen.getByRole('search'))).toBe(true)
  expect(panel.querySelector('h2, .study-art')).toBeNull()
  expect(screen.queryByRole('button', { name: '내 수업 목록으로 돌아가기' })).toBeNull()
  expect(screen.getByRole('list', { name: '과목 목록' })).toBeTruthy()
})

test('the search form clears results and the Folio logo returns home', async () => {
  window.history.replaceState({}, '', '/search?q=linked')
  render(<App />)
  await screen.findByRole('list', { name: '“linked” 검색 결과' })
  expect(screen.queryByText('메모')).toBeNull()
  const reset = screen.getByRole('button', { name: '검색 초기화' })
  const submit = screen.getByRole('button', { name: '검색' })
  expect(reset.nextElementSibling).toBe(submit)
  expect(submit.querySelector('svg')).toBeTruthy()
  expect(screen.getByRole('search').firstElementChild).toBe(screen.getByRole('searchbox'))
  fireEvent.click(reset)
  expect(window.location.search).toBe('')
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('')
  expect(screen.queryByText('검색 결과')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Folio 홈' }))
  expect(screen.getByRole('list', { name: '과목 목록' })).toBeTruthy()
})

test('a search link replaces the library and provides a return button', async () => {
  window.history.replaceState({}, '', '/search?q=linked')
  render(<App />)
  await screen.findByRole('list', { name: '“linked” 검색 결과' })
  expect(screen.queryByRole('list', { name: '과목 목록' })).toBeNull()
  expect(screen.queryByRole('heading', { name: '강의자료 검색' })).toBeNull()
  expect(screen.getByRole('region', { name: '자료 검색' }).contains(
    screen.getByRole('button', { name: '내 수업 목록으로 돌아가기' }),
  )).toBe(true)
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('linked')
  fireEvent.click(screen.getByRole('button', { name: '내 수업 목록으로 돌아가기' }))
  expect(window.location.pathname).toBe('/')
  expect(screen.getByRole('list', { name: '과목 목록' })).toBeTruthy()
  expect(screen.queryByText('검색 결과')).toBeNull()
})

test('Back restores loaded batches, expanded documents and scroll without repeating the search', async () => {
  let intersect!: (entries: { isIntersecting: boolean }[]) => void
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof intersect) { intersect = callback }
    observe = vi.fn()
    disconnect = vi.fn()
  })
  const results = docs.flatMap(doc => Array.from({ length: 5 }, (_, i) => ({
    ...hit, document_id: doc.id, filename: doc.filename, page_number: i + 1,
    source: 'pdf', note_id: null, page_id: doc.id * 10 + i,
  })))
  const search = vi.fn((url: string) => {
    const offset = Number(new URL(url).searchParams.get('offset'))
    return ok({ items: results.slice(offset, offset + 5), page: null, total: 10, has_next: !offset })
  })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/search')) return search(url)
    return ok(url.includes('/documents?') ? docs : subjects)
  }))
  try {
    window.history.replaceState({}, '', '/search?q=linked')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '2건 더 보기 · week1.pdf' }))
    act(() => intersect([{ isIntersecting: true }]))
    fireEvent.click(await screen.findByRole('button', { name: '2건 더 보기 · other.pdf' }))
    document.documentElement.scrollTop = 875
    fireEvent.click(screen.getByRole('button', { name: /5페이지 .*week1.pdf/ }))
    await screen.findByTestId('viewer')
    document.documentElement.scrollTop = 0
    await traverse('back')
    expect(await screen.findByText('PDF 2개 · 10건')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^접기 ·/ })).toHaveLength(2)
    expect(document.documentElement.scrollTop).toBe(875)
    expect(search).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '검색' }))
    await screen.findByText('PDF 1개 · 5건 / 전체 10건')
    expect(screen.queryByRole('button', { name: /^접기 ·/ })).toBeNull()
    expect(search).toHaveBeenCalledTimes(3)
  } finally {
    document.documentElement.scrollTop = 0
    vi.unstubAllGlobals()
  }
})

test('search restores the query on Back and restores the hit and notes on Forward', async () => {
  await searchAndChooseResult()
  await screen.findByTestId('viewer')
  await traverse('back')
  expect(window.location.pathname + window.location.search).toBe('/search?q=linked')
  await screen.findByRole('list', { name: '“linked” 검색 결과' })
  expect(screen.queryByTestId('viewer')).toBeNull()
  await traverse('forward')
  expect(screen.getByTestId('viewer').textContent).toBe('PDF 4 page 21')
  expect(screen.getByTestId('viewer').dataset.notes).toBe('true')
})

test('a direct page link loads the PDF without opening notes and the subject link opens its list', async () => {
  window.history.replaceState({}, '', '/subjects/7/documents/4?page=6')
  render(<App />)
  const viewer = await screen.findByTestId('viewer')
  expect(viewer.textContent).toBe('PDF 4 page 6')
  expect(viewer.dataset.notes).toBe('false')
  expect(document.title).toContain('week1.pdf')
  fireEvent.click(screen.getByRole('link', { name: '자료구조 자료 목록' }))
  expect(window.location.pathname).toBe('/subjects/7')
  expect(screen.queryByTestId('viewer')).toBeNull()
  await traverse('back')
  expect(screen.getByTestId('viewer').textContent).toBe('PDF 4 page 6')
})

test('a missing document is replaced with its subject list without trapping Back', async () => {
  window.history.pushState({}, '', '/subjects/7/documents/99?page=2')
  render(<App />)
  await screen.findByTitle('week1.pdf')
  await waitFor(() => expect(window.location.pathname).toBe('/subjects/7'))
  expect(window.location.search).toBe('')
  expect(screen.queryByTestId('viewer')).toBeNull()
  await traverse('back')
  expect(window.location.pathname).toBe('/')
})
