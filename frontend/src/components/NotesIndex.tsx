import { useEffect, useRef } from 'react'
import type { DocumentNotes } from '../hooks/useDocumentNotes'
import { Icon } from './StudyArt'

type Props = {
  notes: DocumentNotes
  current: number
  onSelect: (page: number) => void
}

export default function NotesIndex({ notes, current, onSelect }: Props) {
  const menu = useRef<HTMLDetailsElement>(null)
  const pages = Array.from(notes.byPage.keys()).sort((a, b) => a - b)

  useEffect(() => {
    function outside(event: MouseEvent) {
      if (menu.current && !menu.current.contains(event.target as Node)) menu.current.open = false
    }
    document.addEventListener('click', outside)
    return () => document.removeEventListener('click', outside)
  }, [])

  if (!pages.length) return null
  return (
    <details className="notes-index" ref={menu}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }}
    >
      <summary title="메모가 있는 페이지" aria-label="메모가 있는 페이지"><Icon name="index" /></summary>
      <div className="notes-index-panel">
        <h3>메모가 있는 페이지</h3>
        {pages.map((page) => {
          const items = notes.byPage.get(page)!
          const preview = (items[0].content || items[0].title).slice(0, 100)
          return <button type="button" key={page} aria-label={`${page}페이지 ${preview} ${items.length}개`} aria-current={page === current ? 'page' : undefined}
            onClick={() => {
              if (menu.current) menu.current.open = false
              onSelect(page)
            }}>
            <b>{page}페이지</b>
            <span>{preview}</span>
            <small>{items.length}개</small>
          </button>
        })}
      </div>
    </details>
  )
}
