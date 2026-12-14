import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import SearchPanel from './SearchPanel'
import type { SearchResult } from '../types'

const ok = (items: SearchResult[], total = items.length, offset = 0) => ({
  ok: true, json: async () => ({ items, total, page: null, has_next: total > offset + items.length }),
}) as Response
const first: SearchResult = {
  source: 'pdf', note_id: null, document_id: 4, page_id: 130, page_number: 21, filename: 'week1.pdf',
  subject_id: 1, subject_name: '자료구조', week_number: 1,
  snippet: '…DOUBLY LINKED LISTS 1. Before the delete…',
}
const second: SearchResult = {
  source: 'pdf', note_id: null, document_id: 2, page_id: 3, page_number: 3, filename: 'week2.pdf',
  subject_id: 1, subject_name: '자료구조', week_number: 2,
  snippet: '…nodes linked in a row…',
}

beforeEach(() => { vi.restoreAllMocks() })

function search(query: string) {
  fireEvent.change(screen.getByRole('searchbox', { name: '검색어' }), { target: { value: query } })
  fireEvent.click(screen.getByRole('button', { name: '검색' }))
}
const requestedUrl = (fetchMock: ReturnType<typeof vi.fn>, call = 0) => new URL(fetchMock.mock.calls[call][0] as string)

test('asks for a query instead of searching when the input is blank', () => {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  render(<SearchPanel onSelect={() => {}} />)
  search('   ')
  expect(screen.getByRole('alert').textContent).toBe('검색어를 입력하세요.')
  expect(fetchMock).not.toHaveBeenCalled()
})

test('shows the searching state, then page results with location and context', async () => {
  let resolve!: (response: Response) => void
  const fetchMock = vi.fn().mockReturnValue(new Promise<Response>((r) => { resolve = r }))
  vi.stubGlobal('fetch', fetchMock)
  render(<SearchPanel onSelect={() => {}} />)
  search('  linked ')
  expect(screen.getByRole('status').textContent).toBe('검색 중...')
  expect((screen.getByRole('button', { name: '검색' }) as HTMLButtonElement).disabled).toBe(true)
  resolve(ok([first, second]))
  const list = await screen.findByRole('list', { name: '“linked” 검색 결과' })
  expect(screen.queryByRole('status')).toBeNull()
  expect(requestedUrl(fetchMock).pathname).toBe('/search')
  expect(requestedUrl(fetchMock).searchParams.get('q')).toBe('linked')
  const items = list.querySelectorAll('li')
  expect(items).toHaveLength(2)
  expect(items[0].textContent).toContain('week1.pdf')
  expect(items[0].textContent).toContain('자료구조 · 1주차')
  expect(within(items[0]).getByText('21페이지')).toBeTruthy()
  expect(items[0].textContent).toContain('DOUBLY LINKED LISTS')
  expect(items[0].querySelector('mark')?.textContent).toBe('LINKED')
})

test('groups interleaved pages by PDF id, preserving rank even for identical filenames', async () => {
  const other = { ...second, filename: first.filename }
  const later = { ...first, page_id: 90, page_number: 5 }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([first, other, later])))
  render(<SearchPanel onSelect={() => {}} />)
  search('linked')
  const groups = await screen.findAllByRole('listitem')
  expect(groups).toHaveLength(2)
  expect(screen.getByText('PDF 2개 · 3건')).toBeTruthy()
  expect(within(groups[0]).getByText(first.filename)).toBeTruthy()
  expect(within(groups[0]).getByText('2건')).toBeTruthy()
  expect(within(groups[0]).getAllByText(/페이지$/).map(node => node.textContent)).toEqual(['21페이지', '5페이지'])
  expect(within(groups[1]).getByText('3페이지')).toBeTruthy()
  expect(screen.queryByText(/더 보기/)).toBeNull()
})

test('expands one PDF, focuses the next match and opens the exact page', async () => {
  const pages = [1, 2, 3, 4, 5].map(n => ({ ...first, page_id: 100 + n, page_number: n }))
  const others = pages.map(p => ({ ...second, page_id: 1000 + p.page_number, page_number: p.page_number }))
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([...pages, ...others])))
  const onSelect = vi.fn()
  render(<SearchPanel onSelect={onSelect} />)
  search('linked')
  const more = await screen.findByRole('button', { name: '2건 더 보기 · week1.pdf' })
  expect(screen.queryByText('4페이지')).toBeNull()
  fireEvent.click(more)
  expect(more.getAttribute('aria-expanded')).toBe('true')
  expect(document.activeElement).toBe(screen.getByText('4페이지').closest('button'))
  fireEvent.click(screen.getByText('5페이지'))
  expect(onSelect).toHaveBeenCalledWith(pages[4], expect.any(Object))
  fireEvent.click(screen.getByRole('button', { name: '접기 · week1.pdf' }))
  expect(screen.queryByText('4페이지')).toBeNull()
  expect(more.getAttribute('aria-expanded')).toBe('false')
})

test('sends special characters and Korean in the query safely', async () => {
  const fetchMock = vi.fn().mockResolvedValue(ok([]))
  vi.stubGlobal('fetch', fetchMock)
  render(<SearchPanel onSelect={() => {}} />)
  search('a&b 한글')
  await screen.findByText('“a&b 한글”에 대한 결과가 없습니다.')
  expect(requestedUrl(fetchMock).searchParams.get('q')).toBe('a&b 한글')
})

test('shows a message when nothing matches', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([])))
  render(<SearchPanel onSelect={() => {}} />)
  search('elephant')
  expect(await screen.findByText('“elephant”에 대한 결과가 없습니다.')).toBeTruthy()
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.queryByRole('navigation')).toBeNull()
})

test('loads near the bottom once, retries at the same offset and preserves expanded groups', async () => {
  let intersect!: (entries: { isIntersecting: boolean }[]) => void
  const observe = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof intersect) { intersect = callback }
    observe = observe
    disconnect = vi.fn()
  })
  const notes = Array.from({ length: 51 }, (_, i) => ({
    ...first, source: 'note' as const, page_id: null, note_id: i + 1, snippet: `linked ${i}`,
  }))
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(ok([second], 52))
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(ok(notes.slice(0, 50), 52, 1))
    .mockResolvedValueOnce(ok([notes[50]], 52, 51))
    .mockResolvedValueOnce(ok([first]))
  vi.stubGlobal('fetch', fetchMock)
  const select = vi.fn()
  render(<SearchPanel onSelect={select} />)
  search('linked')
  await screen.findByText('PDF 1개 · 1건 / 전체 52건')
  expect(screen.queryByText('다음')).toBeNull()
  act(() => intersect([{ isIntersecting: false }]))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  act(() => {
    intersect([{ isIntersecting: true }])
    intersect([{ isIntersecting: true }])
  })
  await screen.findByRole('alert')
  expect(screen.getByText(second.filename)).toBeTruthy()
  fireEvent.click(screen.getByText('다시 시도'))
  fireEvent.click(await screen.findByText('47건 더 보기'))
  act(() => intersect([{ isIntersecting: true }]))
  await screen.findByText('PDF 2개 · 52건')
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: /메모 · linked 50 ·/ }))
  expect(select).toHaveBeenCalledWith(notes[50], expect.any(Object))
  expect(observe).toHaveBeenCalledTimes(2)
  search('new')
  await screen.findByText('PDF 1개 · 1건')
  expect(fetchMock.mock.calls.map((_, i) => requestedUrl(fetchMock, i).searchParams.get('offset')))
    .toEqual(['0', '1', '1', '51', '0'])
  vi.unstubAllGlobals()
})

test('shows a failure and retries the same query', async () => {
  const fetchMock = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(ok([first]))
  vi.stubGlobal('fetch', fetchMock)
  render(<SearchPanel onSelect={() => {}} />)
  search('linked')
  expect((await screen.findByRole('alert')).textContent).toContain('검색하지 못했습니다.')
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  await screen.findByRole('list', { name: '“linked” 검색 결과' })
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(requestedUrl(fetchMock, 1).searchParams.get('q')).toBe('linked')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('reports the chosen result', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([first, second])))
  const onSelect = vi.fn()
  render(<SearchPanel onSelect={onSelect} />)
  search('linked')
  fireEvent.click(await screen.findByRole('button', { name: /week2\.pdf/ }))
  expect(onSelect).toHaveBeenCalledTimes(1)
  expect(onSelect).toHaveBeenCalledWith(second, expect.any(Object))
})

test('ignores a slower earlier search that finishes after a newer one', async () => {
  let resolveFirst!: (response: Response) => void
  const fetchMock = vi.fn()
    .mockReturnValueOnce(new Promise<Response>((r) => { resolveFirst = r }))
    .mockResolvedValueOnce(ok([second]))
  vi.stubGlobal('fetch', fetchMock)
  render(<SearchPanel onSelect={() => {}} />)
  search('old')
  fireEvent.change(screen.getByRole('searchbox', { name: '검색어' }), { target: { value: 'new' } })
  fireEvent.submit(screen.getByRole('search'))
  await screen.findByRole('button', { name: /week2\.pdf/ })
  resolveFirst(ok([first]))
  await new Promise((r) => setTimeout(r, 0))
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('button', { name: /week1\.pdf/ })).toBeNull()
  expect(screen.getByRole('list', { name: '“new” 검색 결과' })).toBeTruthy()
})

test('blank search clears earlier results', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(ok([first])))
  render(<SearchPanel onSelect={() => {}} />)
  search('linked')
  await screen.findByRole('list')
  search('  ')
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.getByRole('alert').textContent).toBe('검색어를 입력하세요.')
})
test('closing search ignores a response that arrives later', async () => {
  let resolve!: (response: Response) => void
  const pending = new Promise<Response>((complete) => { resolve = complete })
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(pending))
  render(<SearchPanel onSelect={() => {}} />)
  search('linked')
  fireEvent.click(screen.getByRole('button', { name: '검색 초기화' }))
  await act(async () => { resolve(ok([first])); await pending })
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByRole('list')).toBeNull()
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('')
})
