import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FocusEvent, FormEvent, KeyboardEvent } from 'react'
import { Icon } from './StudyArt'
import type { NoteEdit } from '../hooks/useDocumentNotes'
import type { Note } from '../types'

type Props = {
  note: Note
  busy: boolean
  edit?: NoteEdit
  onEdit: (draft: NoteEdit | null) => void
  onSave: (title: string, content: string) => Promise<void>
  onDelete: (trigger: HTMLButtonElement) => void
}

export default function NoteItem({ note, busy, edit, onEdit, onSave, onDelete }: Props) {
  const editing = Boolean(edit)
  const { title, content } = edit ?? note
  const focusEdit = useRef(false)
  const [error, setError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const titleInput = useRef<HTMLInputElement>(null)
  const contentInput = useRef<HTMLTextAreaElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(false)

  useLayoutEffect(() => {
    if (editing && focusEdit.current) contentInput.current?.focus()
    focusEdit.current = false
  }, [editing])

  useLayoutEffect(() => {
    if (!editing && restoreFocus.current && !busy) {
      menuButton.current?.focus()
      restoreFocus.current = false
    }
  }, [editing, busy])

  useEffect(() => {
    if (!menuOpen) return
    function closeOutside(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('click', closeOutside)
    return () => document.removeEventListener('click', closeOutside)
  }, [menuOpen])

  // Escape closes only the menu (not the whole notes panel); tabbing out of it closes it too.
  function handleMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    setMenuOpen(false)
    menuButton.current?.focus()
  }

  function handleMenuBlur(event: FocusEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false)
  }

  function startEdit() {
    setMenuOpen(false)
    setError('')
    focusEdit.current = true
    onEdit({ title: note.title, content: note.content })
  }

  function finishEdit() {
    restoreFocus.current = true
    onEdit(null)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!title.trim()) {
      setError('메모 제목을 입력하세요.')
      titleInput.current?.focus()
      return
    }

    setError('')
    try {
      await onSave(title.trim(), content)
      finishEdit()
    } catch {
      setError('메모를 저장하지 못했습니다. 다시 시도하세요.')
    }
  }

  return (
    <li className="note-item" data-note-id={note.id} tabIndex={-1}>
      {editing ? (
        <form className="note-item-editor" onSubmit={save} onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || busy) return
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            event.currentTarget.requestSubmit()
          }
        }}>
          <label>제목<input ref={titleInput} aria-label="메모 제목" value={title} maxLength={100} disabled={busy} onChange={(event) => onEdit({ title: event.target.value, content })} /></label>
          <label>내용<textarea ref={contentInput} aria-label="메모 내용" value={content} maxLength={10000} rows={4} disabled={busy} onChange={(event) => onEdit({ title, content: event.target.value })} /></label>
          {error && <p role="alert">{error}</p>}
          <div className="note-item-actions">
            <button type="button" disabled={busy} onClick={finishEdit}>취소</button>
            <button type="submit" className="note-primary-action" aria-label="저장" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
          </div>
        </form>
      ) : (
        <>
          <div className="note-item-header">
            <h4>{note.title}</h4>
            <div className="note-item-menu" ref={menuRef} onKeyDown={handleMenuKey} onBlur={handleMenuBlur}>
              <button
                ref={menuButton}
                type="button"
                className="note-item-menu-toggle"
                aria-label={`${note.title} 메뉴`}
                aria-haspopup="true"
                aria-expanded={menuOpen}
                disabled={busy}
                onClick={() => setMenuOpen((open) => !open)}
              ><Icon name="more" /></button>
              {menuOpen && <div className="note-item-menu-content">
                <button type="button" aria-label={`${note.title} 수정`} onClick={startEdit}><Icon name="pen" />수정</button>
                <button type="button" className="danger" aria-label={`${note.title} 삭제`} onClick={() => { setMenuOpen(false); onDelete(menuButton.current!) }}><Icon name="trash" />삭제</button>
              </div>}
            </div>
          </div>
          {note.content && <p className="note-item-body">{note.content}</p>}
        </>
      )}
    </li>
  )
}
