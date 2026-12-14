import type { MouseEvent } from 'react'

function positiveId(value: string | undefined | null) {
  if (!value || !/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function subjectPath(subjectId: number) {
  return `/subjects/${subjectId}`
}

export function documentPath(subjectId: number, documentId: number, page = 1) {
  return `${subjectPath(subjectId)}/documents/${documentId}${page > 1 ? `?page=${page}` : ''}`
}

export function readRoute() {
  const match = window.location.pathname.match(/^\/subjects\/(\d+)(?:\/documents\/(\d+))?\/?$/)
  const subjectId = positiveId(match?.[1])
  const documentId = subjectId && positiveId(match?.[2])
  const page = positiveId(new URLSearchParams(window.location.search).get('page'))
  return {
    subjectId, documentId,
    searchId: window.history.state?.searchId as string | undefined,
    searchQuery: window.location.pathname === '/search'
      ? new URLSearchParams(window.location.search).get('q')?.trim() ?? ''
      : null,
    initialPage: documentId && page ? page : undefined,
    noteId: positiveId(String(window.history.state?.noteId)),
    notesOpen: window.history.state?.notesOpen === true,
  }
}

// 새 탭, 새 창, 링크 복사는 브라우저의 기본 동작을 유지한다.
export function followInApp(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  event.preventDefault()
  return true
}

export function rememberReading(subjectId: number, documentId: number, page: number, notesOpen: boolean) {
  const current = readRoute()
  if (current.subjectId !== subjectId || current.documentId !== documentId) return
  const url = new URL(window.location.href)
  if (page > 1) url.searchParams.set('page', String(page))
  else url.searchParams.delete('page')
  if (url.href !== window.location.href || notesOpen !== current.notesOpen) {
    window.history.replaceState({ ...window.history.state, notesOpen, noteId: null }, '', url)
  }
}
