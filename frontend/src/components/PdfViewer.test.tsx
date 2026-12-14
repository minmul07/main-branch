import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import PdfViewer from './PdfViewer'

const { getDocument, getPage, destroy, cancel, listDocumentNotes, cancelText } = vi.hoisted(() => ({
  getDocument: vi.fn(), getPage: vi.fn(), destroy: vi.fn(), cancel: vi.fn(), cancelText: vi.fn(), listDocumentNotes: vi.fn(),
}))
vi.mock('pdfjs-dist', () => ({
  getDocument, GlobalWorkerOptions: {},
  TextLayer: class {
    textDivs: HTMLElement[] = []
    cancel = cancelText
    render: () => Promise<void>
    constructor({ container, textContentSource }: { container: HTMLElement; textContentSource: string[] }) {
      this.render = async () => {
        for (const text of textContentSource) {
          const span = document.createElement('span')
          span.textContent = text
          container.append(span)
          this.textDivs.push(span)
        }
      }
    }
  },
}))
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'worker' }))
vi.mock('../notesApi', () => ({ listDocumentNotes }))

const note = (id: number, page: number, title: string) => ({
  id, document_id: 7, page_number: page, title, content: `${title} 내용`,
  created_at: '2026-11-24T01:00:00Z', updated_at: '2026-11-24T01:00:00Z',
})

function renderViewerWithNotes() {
  return render(<PdfViewer documentId={7} showNotes />)
}

function mockPage(streamTextContent = (): string[] => []) {
  return {
    userUnit: 1, streamTextContent,
    getViewport: ({ scale }: { scale: number }) => ({ scale, width: 100 * scale, height: 200 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel }),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  HTMLElement.prototype.scrollTo = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D)
  getPage.mockResolvedValue(mockPage())
  getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 2, getPage }), destroy })
  listDocumentNotes.mockResolvedValue([])
})

test('loads the selected PDF, navigates pages, and releases it', async () => {
  const { unmount } = render(<PdfViewer documentId={7} />)
  expect(getDocument).toHaveBeenCalledWith({
    url: 'http://127.0.0.1:8000/documents/7/file',
    cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, wasmUrl: '/pdfjs/wasm/',
    standardFontDataUrl: '/pdfjs/standard_fonts/', iccUrl: '/pdfjs/iccs/',
  })
  expect(await screen.findByText('/ 2')).toBeTruthy()
  expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('1')
  expect((screen.getByRole('button', { name: '이전' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '다음' }))
  expect(HTMLElement.prototype.scrollTo).toHaveBeenCalled()
  expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('2')
  await waitFor(() => expect(getPage).toHaveBeenCalledWith(2))
  expect((screen.getByRole('button', { name: '다음' }) as HTMLButtonElement).disabled).toBe(true)
  unmount()
  expect(destroy).toHaveBeenCalled()
})

test('keeps the original PDF text nodes while zooming and opening notes', async () => {
  const stream = vi.fn(() => ['원문 PDF 선택'])
  const page = mockPage(stream)
  getPage.mockImplementation(async (number) => number === 1 ? page : mockPage())
  const { unmount } = renderViewerWithNotes()
  const text = await screen.findByText('원문 PDF 선택')
  const surface = text.closest<HTMLElement>('.pdf-page-surface')!
  fireEvent.click(screen.getByRole('button', { name: '확대' }))
  expect(surface.style.getPropertyValue('--page-scale')).toBe('1.2')
  fireEvent.click(screen.getByRole('button', { name: '메모' }))
  expect(screen.getByText('원문 PDF 선택')).toBe(text)
  expect(stream).toHaveBeenCalledTimes(1)
  unmount()
  expect(cancelText).toHaveBeenCalled()
})

test('ends a drag in the right margin at the last word of the same line', async () => {
  getPage.mockResolvedValue(mockPage(() => ['첫 단어', '마지막', '다음 줄']))
  getDocument.mockReturnValueOnce({ promise: Promise.resolve({ numPages: 1, getPage }), destroy })
  render(<PdfViewer documentId={7} />)
  const start = await screen.findByText('첫 단어')
  const layer = start.closest('.pdf-text-layer')!
  layer.setAttribute('data-main-rotation', '0')
  const end = screen.getByText('마지막')
  vi.spyOn(end, 'getBoundingClientRect').mockReturnValue(new DOMRect(60, 20, 40, 12))
  vi.spyOn(screen.getByText('다음 줄'), 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 40, 80, 12))
  const selection = window.getSelection()!
  selection.setBaseAndExtent(start.firstChild!, 0, start.firstChild!, 1)
  fireEvent.mouseUp(layer, { button: 0, clientX: 130, clientY: 25 })
  expect(selection.focusNode).toBe(end.firstChild)
  expect(selection.focusOffset).toBe(3)
  selection.removeAllRanges()
})

test.each(['empty', 'failed'])('retains the canvas for %s native PDF text', async (mode) => {
  const stream = vi.fn(() => {
    if (mode === 'failed') throw new Error('no text')
    return []
  })
  getPage.mockResolvedValue(mockPage(stream))
  const { container } = render(<PdfViewer documentId={7} />)
  await waitFor(() => expect(stream).toHaveBeenCalled())
  expect(screen.getByLabelText('1페이지').getAttribute('data-painted')).toBe('true')
  expect(container.querySelector('.pdf-text-layer')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('updates the current page when the viewer scrolls', async () => {
  render(<PdfViewer documentId={7} />)
  await screen.findByText('/ 2')
  const area = screen.getByRole('region', { name: 'PDF 페이지' })
  const pages = area.querySelectorAll<HTMLElement>('[data-page]')
  vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 400 } as DOMRect)
  vi.spyOn(pages[0], 'getBoundingClientRect').mockReturnValue({ top: -600, bottom: -10 } as DOMRect)
  vi.spyOn(pages[1], 'getBoundingClientRect').mockReturnValue({ top: 10, bottom: 810 } as DOMRect)
  fireEvent.scroll(area)
  expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('2')
})

test('shows page notes in a margin beside each page without reloading the PDF', async () => {
  listDocumentNotes.mockResolvedValue([note(1, 2, '핵심 개념')])
  renderViewerWithNotes()
  const toggle = await screen.findByRole('button', { name: '메모' })
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
  expect(await screen.findByRole('button', { name: '2페이지 메모 1개 보기' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: '1페이지 메모 1개 보기' })).toBeNull()
  expect(screen.queryByRole('group', { name: '2페이지 메모' })).toBeNull()

  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-pressed')).toBe('true')
  const first = screen.getByRole('group', { name: '1페이지 메모' })
  const second = screen.getByRole('group', { name: '2페이지 메모' })
  expect(within(second).getByRole('heading', { name: '핵심 개념' })).toBeTruthy()
  expect(first.classList.contains('is-current')).toBe(true)
  expect(screen.queryByRole('button', { name: '2페이지 메모 1개 보기' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: '다음' }))
  expect(second.classList.contains('is-current')).toBe(true)
  expect(first.classList.contains('is-current')).toBe(false)

  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
  expect(screen.queryByRole('group', { name: '2페이지 메모' })).toBeNull()
  expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('2')
  expect(getDocument).toHaveBeenCalledTimes(1)
  expect(listDocumentNotes).toHaveBeenCalledTimes(1)
})

test('opens the notes of a page from its badge', async () => {
  listDocumentNotes.mockResolvedValue([note(1, 2, '핵심 개념'), note(2, 2, '예시')])
  renderViewerWithNotes()
  fireEvent.click(await screen.findByRole('button', { name: '2페이지 메모 2개 보기' }))
  expect(screen.getByRole('button', { name: '메모' }).getAttribute('aria-pressed')).toBe('true')
  // The notes can load before PDF.js has measured the first page.
  await waitFor(() => expect(screen.getByRole<HTMLInputElement>('textbox', { name: '페이지 번호' }).value).toBe('2'))
  expect(document.activeElement).toBe(screen.getByRole('group', { name: '2페이지 메모' }))
})

test('sizes the notes margin to the viewer width between 240px and 320px', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get')
  try {
    width.mockReturnValue(1000)
    renderViewerWithNotes()
    fireEvent.click(await screen.findByRole('button', { name: '메모' }))
    const content = screen.getByRole('region', { name: 'PDF 페이지' }).closest('.pdf-viewer-content') as HTMLElement
    expect(content.style.getPropertyValue('--memo-inset')).toBe('320px')
    expect(screen.queryByRole('separator')).toBeNull()
  } finally {
    width.mockRestore()
  }
})

test('preserves the reading position when the notes margin changes the fit width', async () => {
  const observers: (() => void)[] = []
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { observers.push(callback) }
    observe() {}
    disconnect() {}
  })
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(440)
  try {
    renderViewerWithNotes()
    await waitFor(() => expect(screen.getByLabelText('확대 배율').textContent).toBe('330%'))
    fireEvent.click(screen.getByRole('button', { name: '다음' }))
    const area = screen.getByRole('region', { name: 'PDF 페이지' })
    const page = area.querySelector<HTMLElement>('[data-page="2"]')!
    area.scrollTop = 1120
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ top: 0 } as DOMRect)
    vi.spyOn(page, 'getBoundingClientRect').mockImplementation(() => (
      parseFloat(page.style.width) > 300 ? { top: -220, height: 880 } : { top: -660, height: 440 }
    ) as DOMRect)

    fireEvent.click(screen.getByRole('button', { name: '메모' }))
    act(() => { observers.forEach((measure) => measure()) })

    // The scroll area keeps its width; each page row reserves the margin (minimum 240px),
    // so the fit width becomes 440 - 240 = 200px.
    const content = area.closest('.pdf-viewer-content') as HTMLElement
    expect(content.style.getPropertyValue('--memo-inset')).toBe('240px')
    expect(screen.getByLabelText('확대 배율').textContent).toBe('150%')
    expect(HTMLElement.prototype.scrollTo).toHaveBeenLastCalledWith({ top: 570 })

    fireEvent.click(screen.getByRole('button', { name: '메모' }))
    expect(content.style.getPropertyValue('--memo-inset')).toBe('0px')
    expect(screen.getByLabelText('확대 배율').textContent).toBe('330%')
  } finally {
    width.mockRestore()
    vi.unstubAllGlobals()
  }
})

test('uses a bottom sheet for the current page on a compact viewer', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  listDocumentNotes.mockResolvedValue([note(1, 2, '핵심 개념')])
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(440)
  try {
    renderViewerWithNotes()
    await waitFor(() => expect(screen.getByLabelText('확대 배율').textContent).toBe('330%'))
    const toggle = screen.getByRole('button', { name: '메모' })
    const sheet = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(sheet.hasAttribute('inert')).toBe(true)

    fireEvent.click(await screen.findByRole('button', { name: '2페이지 메모 1개 보기' }))
    expect(sheet.hasAttribute('inert')).toBe(false)
    expect(within(sheet).getByRole('heading', { name: '2페이지 메모' })).toBeTruthy()
    expect(within(sheet).getByRole('heading', { name: '핵심 개념' })).toBeTruthy()
    expect(document.querySelector('.pdf-page-margin')).toBeNull()
    const content = sheet.closest('.pdf-viewer-content') as HTMLElement
    expect(content.style.getPropertyValue('--memo-inset')).toBe('0px')
    expect(screen.getByLabelText('확대 배율').textContent).toBe('330%')

    fireEvent.click(within(sheet).getByRole('button', { name: '메모 닫기' }))
    expect(sheet.hasAttribute('inert')).toBe(true)
    expect(document.activeElement).toBe(toggle)
  } finally {
    width.mockRestore()
    vi.unstubAllGlobals()
  }
})

test('focuses the compact sheet from a badge and does not jump back after re-opening the current page', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  listDocumentNotes.mockResolvedValue([note(1, 2, '핵심 개념')])
  try {
    renderViewerWithNotes()
    fireEvent.click(await screen.findByRole('button', { name: '2페이지 메모 1개 보기' }))
    const pageInput = screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement
    await waitFor(() => expect(pageInput.value).toBe('2'))
    expect(document.activeElement).toBe(screen.getByRole('group', { name: '2페이지 메모' }))

    // The sheet is open and page 2 is current: its badge still moves focus to the sheet.
    screen.getByRole('button', { name: '메모' }).focus()
    fireEvent.click(screen.getByRole('button', { name: '2페이지 메모 1개 보기' }))
    expect(document.activeElement).toBe(screen.getByRole('group', { name: '2페이지 메모' }))

    // Later renders must not replay the badge request.
    fireEvent.click(screen.getByRole('button', { name: '이전' }))
    expect(pageInput.value).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: '메모' }))
    expect(pageInput.value).toBe('1')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('slides the notes margin out before closing, and reopening cancels the exit', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  try {
    renderViewerWithNotes()
    const toggle = await screen.findByRole('button', { name: '메모' })
    fireEvent.click(toggle)
    const content = screen.getByRole('group', { name: '1페이지 메모' }).closest('.pdf-viewer-content') as HTMLElement

    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(content.classList.contains('is-leaving')).toBe(true)
    expect(screen.getByRole('group', { name: '1페이지 메모' })).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('group', { name: '1페이지 메모' })).toBeNull())
    expect(content.classList.contains('is-leaving')).toBe(false)

    fireEvent.click(toggle)
    fireEvent.click(toggle)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(content.classList.contains('is-leaving')).toBe(false)
    expect(screen.getByRole('group', { name: '1페이지 메모' })).toBeTruthy()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('closes the notes with Escape, but Escape in the composer only closes the composer', async () => {
  renderViewerWithNotes()
  const toggle = await screen.findByRole('button', { name: '메모' })
  fireEvent.click(toggle)
  fireEvent.click(await screen.findByRole('button', { name: '1페이지에 메모 추가' }))
  const draft = screen.getByRole('textbox', { name: '1페이지 새 메모' })
  expect(document.activeElement).toBe(draft)
  fireEvent.change(draft, { target: { value: '남겨 둘 내용' } })
  fireEvent.keyDown(draft, { key: 'Escape' })
  expect(toggle.getAttribute('aria-pressed')).toBe('true')
  const add = screen.getByRole('button', { name: '1페이지에 메모 추가' })
  expect(document.activeElement).toBe(add)

  fireEvent.click(add)
  expect((screen.getByRole('textbox', { name: '1페이지 새 메모' }) as HTMLTextAreaElement).value).toBe('남겨 둘 내용')
  fireEvent.keyDown(screen.getByRole('textbox', { name: '1페이지 새 메모' }), { key: 'Escape' })
  fireEvent.keyDown(screen.getByRole('button', { name: '1페이지에 메모 추가' }), { key: 'Escape' })
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
  expect(document.activeElement).toBe(toggle)
})

test('offers retry when the PDF cannot be loaded', async () => {
  getDocument.mockReturnValueOnce({ promise: Promise.reject(new Error('failed')), destroy })
  render(<PdfViewer documentId={7} />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(await screen.findByText('/ 2')).toBeTruthy()
  expect(getDocument).toHaveBeenCalledTimes(2)
})

test('automatically retries a page render once after a transient failure', async () => {
  const renderPage = vi.fn().mockImplementationOnce(() => ({ promise: Promise.reject(new Error('temporary')), cancel }))
    .mockImplementation(() => ({ promise: Promise.resolve(), cancel }))
  getPage.mockImplementation(async (number: number) => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale }), render: number === 1 ? renderPage : () => ({ promise: Promise.resolve(), cancel }) }))
  render(<PdfViewer documentId={7} />)
  await waitFor(() => expect(renderPage).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByLabelText('1페이지').hasAttribute('hidden')).toBe(false)
})

test('offers page retry after two failed renders and recovers on retry', async () => {
  const renderPage = vi.fn().mockImplementationOnce(() => ({ promise: Promise.reject(new Error('failed')), cancel }))
    .mockImplementationOnce(() => ({ promise: Promise.reject(new Error('failed')), cancel }))
    .mockImplementation(() => ({ promise: Promise.resolve(), cancel }))
  getPage.mockImplementation(async (number: number) => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale }), render: number === 1 ? renderPage : () => ({ promise: Promise.resolve(), cancel }) }))
  render(<PdfViewer documentId={7} />)
  expect((await screen.findByRole('alert')).textContent).toContain('1페이지를 표시하지 못했습니다.')
  expect(renderPage).toHaveBeenCalledTimes(2)
  expect(screen.getByLabelText('1페이지').hasAttribute('hidden')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  await waitFor(() => expect(renderPage).toHaveBeenCalledTimes(3))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByLabelText('1페이지').hasAttribute('hidden')).toBe(false)
})

test('validates page input and jumps to a valid page', async () => {
  render(<PdfViewer documentId={7} />)
  await screen.findByText('/ 2')
  const input = screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement
  fireEvent.change(input, { target: { value: '2' } })
  fireEvent.submit(input.closest('form')!)
  expect(input.value).toBe('2')
  expect(HTMLElement.prototype.scrollTo).toHaveBeenCalled()
  for (const value of ['', '2.5', '0', '3']) {
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
    expect(input.value).toBe('2')
  }
})

test('changes zoom with buttons and control wheel', async () => {
  render(<PdfViewer documentId={7} />)
  await screen.findByText('/ 2')
  expect(screen.getByLabelText('확대 배율').textContent).toBe('100%')
  fireEvent.click(screen.getByRole('button', { name: '확대' }))
  expect(screen.getByLabelText('확대 배율').textContent).toBe('120%')
  fireEvent.click(screen.getByRole('button', { name: '축소' }))
  expect(screen.getByLabelText('확대 배율').textContent).toBe('100%')
  fireEvent.wheel(screen.getByRole('region', { name: 'PDF 페이지' }), { ctrlKey: true, deltaY: -100 })
  expect(screen.getByLabelText('확대 배율').textContent).toBe('122%')
})

test('edits zoom by click and rejects invalid values', async () => {
  render(<PdfViewer documentId={7} />)
  await screen.findByText('/ 2')
  fireEvent.click(screen.getByRole('button', { name: '확대 배율' }))
  let input = screen.getByRole('textbox', { name: '확대 배율' }) as HTMLInputElement
  expect(document.activeElement).toBe(input)
  fireEvent.change(input, { target: { value: '175%' } })
  fireEvent.submit(input.closest('form')!)
  expect(screen.getByRole('button', { name: '확대 배율' }).textContent).toBe('175%')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '확대 배율' }))
  expect(screen.getByRole('button', { name: '너비 맞춤' })).toBeTruthy()
  for (const value of ['', 'abc', '24', '401']) {
    fireEvent.click(screen.getByRole('button', { name: '확대 배율' }))
    input = screen.getByRole('textbox', { name: '확대 배율' }) as HTMLInputElement
    fireEvent.change(input, { target: { value } })
    fireEvent.blur(input)
    expect(screen.getByRole('button', { name: '확대 배율' }).textContent).toBe('175%')
  }
  fireEvent.click(screen.getByRole('button', { name: '확대 배율' }))
  input = screen.getByRole('textbox', { name: '확대 배율' }) as HTMLInputElement
  fireEvent.change(input, { target: { value: '200' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.getByRole('button', { name: '확대 배율' }).textContent).toBe('175%')
})

test('fits to viewport width and height', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(440)
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(440)
  try {
    render(<PdfViewer documentId={7} />)
    await waitFor(() => expect(screen.getByLabelText('확대 배율').textContent).toBe('330%'))
    expect(screen.getByRole('region', { name: 'PDF 페이지' }).classList.contains('pdf-fit-width')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '높이 맞춤' }))
    expect(screen.getByLabelText('확대 배율').textContent).toBe('150%')
    expect(screen.getByRole('region', { name: 'PDF 페이지' }).classList.contains('pdf-fit-width')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '너비 맞춤' }))
    expect(screen.getByLabelText('확대 배율').textContent).toBe('330%')
    fireEvent.click(screen.getByRole('button', { name: '축소' }))
    expect(screen.getByRole('button', { name: '너비 맞춤' })).toBeTruthy()
  } finally { width.mockRestore(); height.mockRestore() }
})

test('zooms with a two-finger pinch', async () => {
  render(<PdfViewer documentId={7} />)
  await screen.findByText('/ 2')
  const area = screen.getByRole('region', { name: 'PDF 페이지' })
  fireEvent.touchStart(area, { touches: [{ clientX: 0, clientY: 0 }, { clientX: 100, clientY: 0 }] })
  fireEvent.touchMove(area, { touches: [{ clientX: 0, clientY: 0 }, { clientX: 150, clientY: 0 }] })
  expect(screen.getByLabelText('확대 배율').textContent).toBe('150%')
  fireEvent.touchEnd(area, { touches: [] })
})

test('keeps a tall visible page current while the next page is outside the viewport', async () => {
  render(<PdfViewer documentId={7} />)
  await screen.findByText('/ 2')
  const area = screen.getByRole('region', { name: 'PDF 페이지' })
  const pages = area.querySelectorAll<HTMLElement>('[data-page]')
  vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 400 } as DOMRect)
  vi.spyOn(pages[0], 'getBoundingClientRect').mockReturnValue({ top: -800, bottom: 480 } as DOMRect)
  const nextBounds = vi.spyOn(pages[1], 'getBoundingClientRect').mockReturnValue({ top: 500, bottom: 1780 } as DOMRect)
  fireEvent.scroll(area)
  expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('1')
  expect((screen.getByRole('button', { name: '다음' }) as HTMLButtonElement).disabled).toBe(false)
  nextBounds.mockReturnValue({ top: 300, bottom: 1580 } as DOMRect)
  fireEvent.scroll(area)
  expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('2')
})

test.each([true, false])('focuses the matching note among several (compact=%s)', async (compact) => {
  vi.stubGlobal('matchMedia', () => ({ matches: compact, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  try {
    listDocumentNotes.mockResolvedValue([note(1, 2, '첫 메모'), note(2, 2, '검색한 메모')])
    render(<PdfViewer documentId={7} showNotes initialPage={2} initialNoteId={2} />)
    await waitFor(() => expect(document.activeElement?.getAttribute('data-note-id')).toBe('2'))
  } finally {
    vi.unstubAllGlobals()
  }
})

test('opens the notes at the requested initial page', async () => {
  listDocumentNotes.mockResolvedValue([note(1, 2, '핵심 개념')])
  render(<PdfViewer documentId={7} showNotes initialPage={2} />)
  const group = await screen.findByRole('group', { name: '2페이지 메모' })
  expect(screen.getByRole('button', { name: '메모' }).getAttribute('aria-pressed')).toBe('true')
  await waitFor(() => expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('2'))
  await waitFor(() => expect(document.activeElement).toBe(group))
})

test('restores a reading position independently of notes and reports subsequent changes', async () => {
  const onReadingChange = vi.fn()
  render(<PdfViewer documentId={7} showNotes initialPage={2} initialNotesOpen={false} onReadingChange={onReadingChange} />)
  await waitFor(() => expect(onReadingChange).toHaveBeenCalledWith(2, false))
  expect(onReadingChange).not.toHaveBeenCalledWith(1, false)
  fireEvent.click(screen.getByRole('button', { name: '이전' }))
  await waitFor(() => expect(onReadingChange).toHaveBeenLastCalledWith(1, false))
  fireEvent.click(screen.getByRole('button', { name: '메모' }))
  await waitFor(() => expect(onReadingChange).toHaveBeenLastCalledWith(1, true))
})

test('goes to the initial page even when notes are hidden', async () => {
  render(<PdfViewer documentId={7} initialPage={2} />)
  await screen.findByText('/ 2')
  await waitFor(() => expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('2'))
  expect(screen.queryByRole('button', { name: '메모' })).toBeNull()
})

test('ignores an initial page the PDF does not have', async () => {
  render(<PdfViewer documentId={7} showNotes initialPage={9} />)
  await screen.findByText('/ 2')
  expect((screen.getByRole('textbox', { name: '페이지 번호' }) as HTMLInputElement).value).toBe('1')
})
test('opens the note index in page order and jumps without refetching', async () => {
  listDocumentNotes.mockResolvedValue([note(1, 2, '그래프'), note(2, 1, '배열')])
  renderViewerWithNotes()
  fireEvent.click(await screen.findByLabelText('메모가 있는 페이지'))
  const choices = screen.getAllByRole('button', { name: /페이지 .* 내용 1개/ })
  expect(choices.map((button) => button.getAttribute('aria-label'))).toEqual(['1페이지 배열 내용 1개', '2페이지 그래프 내용 1개'])
  fireEvent.click(choices[1])
  await waitFor(() => expect(screen.getByRole<HTMLInputElement>('textbox', { name: '페이지 번호' }).value).toBe('2'))
  expect(document.activeElement).toBe(screen.getByRole('group', { name: '2페이지 메모' }))
  expect(listDocumentNotes).toHaveBeenCalledTimes(1)
})

test('focus mode and page keys leave text editing alone', async () => {
  renderViewerWithNotes()
  const focus = await screen.findByRole('button', { name: '집중 모드' })
  const area = screen.getByRole('region', { name: 'PDF 페이지' })
  const page = screen.getByRole<HTMLInputElement>('textbox', { name: '페이지 번호' })
  fireEvent.click(focus)
  fireEvent.keyDown(area, { key: 'PageDown' })
  expect(page.value).toBe('2')
  fireEvent.keyDown(page, { key: 'PageUp' })
  expect(page.value).toBe('2')
  fireEvent.keyDown(area, { key: 'PageUp' })
  expect(page.value).toBe('1')
  expect(focus.getAttribute('aria-pressed')).toBe('true')
  fireEvent.keyDown(area, { key: 'Escape' })
  expect(focus.getAttribute('aria-pressed')).toBe('false')
  expect(getDocument).toHaveBeenCalledTimes(1)
})

test('uses the new width and notes layout together on a narrow resize', async () => {
  let compact = false
  vi.stubGlobal('matchMedia', () => ({ matches: compact }))
  const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
  try {
    renderViewerWithNotes()
    fireEvent.click(await screen.findByRole('button', { name: '메모' }))
    fireEvent.click(screen.getByRole('button', { name: '다음' }))
    fireEvent.click(screen.getByRole('button', { name: '2페이지에 메모 추가' }))
    fireEvent.change(screen.getByLabelText('2페이지 새 메모'), { target: { value: '초안' } })
    compact = true
    width.mockReturnValue(390)
    fireEvent.resize(window)
    expect(document.querySelector('.pdf-page-margin')).toBeNull()
    expect(screen.getByLabelText('확대 배율').textContent).toBe('293%')
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '2페이지 새 메모' }).value).toBe('초안')
  } finally {
    width.mockRestore()
    vi.unstubAllGlobals()
  }
})
