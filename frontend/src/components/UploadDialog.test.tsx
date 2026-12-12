import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import UploadDialog from './UploadDialog'

afterEach(() => vi.unstubAllGlobals())

test('selects weeks separately using the 4 × 4 picker and submits the selected values', async () => {
  const request = vi.fn().mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', request)
  const onClose = vi.fn()
  const { container } = render(<UploadDialog subjectId={1} returnFocusRef={{ current: null }} onClose={onClose} onUploaded={vi.fn()} />)
  const files = ['a.pdf', 'b.pdf'].map((name) => new File(['data'], name))
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files } })
  fireEvent.click(screen.getByRole('button', { name: '업로드' }))
  expect(request).not.toHaveBeenCalled()
  const grid = within(screen.getByRole('group', { name: 'a.pdf 주차' }))
  expect(grid.getAllByRole('button')).toHaveLength(16)
  const first = grid.getByRole('button', { name: '1주차' })
  fireEvent.keyDown(first, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(grid.getByRole('button', { name: '5주차' }))
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(onClose).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'a.pdf 주차 선택' }))
  fireEvent.click(document.activeElement!)
  fireEvent.click(grid.getByRole('button', { name: '16주차' }))
  fireEvent.click(screen.getByRole('button', { name: 'b.pdf 주차 선택' }))
  fireEvent.click(within(screen.getByRole('group', { name: 'b.pdf 주차' })).getByRole('button', { name: '1주차' }))
  fireEvent.click(screen.getByRole('button', { name: '업로드' }))
  await waitFor(() => expect(screen.getAllByText(/업로드 완료/)).toHaveLength(2))
  expect(request.mock.calls.map(([, init]) => init.body.get('week_number'))).toEqual(['16', '1'])
})

test('uploads separately and retries only failures', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, status: 422 }).mockResolvedValueOnce({ ok: true })
  vi.stubGlobal('fetch', fetchMock)
  const done = vi.fn()
  const { container } = render(<UploadDialog subjectId={7} returnFocusRef={{ current: null }} onClose={() => {}} onUploaded={done} />)
  fireEvent.drop(screen.getByText('PDF를 여기에 놓으세요'), {
    dataTransfer: { files: [new File(['a'], 'a.pdf'), new File(['b'], 'b.pdf')] },
  })
  for (const [file, week] of [['a.pdf', 2], ['b.pdf', 3]]) {
    fireEvent.click(screen.getByRole('button', { name: `${file} 주차 선택` }))
    const grid = within(screen.getByRole('group', { name: `${file} 주차` }))
    fireEvent.click(grid.getByRole('button', { name: `${week}주차` }))
  }
  fireEvent.submit(container.querySelector('form')!)
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1))
  expect((fetchMock.mock.calls[0][1].body as FormData).get('subject_id')).toBe('7')
  await waitFor(() => expect((container.querySelector('button[type=submit]') as HTMLButtonElement).disabled).toBe(false))
  fireEvent.submit(container.querySelector('form')!)
  await waitFor(() => expect(done).toHaveBeenCalledTimes(2))
  expect(fetchMock).toHaveBeenCalledTimes(3)
  expect((fetchMock.mock.calls[2][1].body as FormData).get('week_number')).toBe('3')
  await waitFor(() => expect(screen.queryByRole('button', { name: '업로드' })).toBeNull())
  const close = screen.getByRole('button', { name: '닫기' })
  expect(close.classList.contains('subject-create-cancel')).toBe(false)
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [new File(['c'], 'c.pdf')] } })
  expect(screen.getByRole('button', { name: '업로드' })).toBeTruthy()
})
