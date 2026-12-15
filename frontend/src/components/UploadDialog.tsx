import { Icon } from './StudyArt'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useDialogFocus } from '../hooks/useDialogFocus'
import type { DialogReturnFocusRef } from '../hooks/useDialogFocus'
import { uploadDocument } from '../documentsApi'

type Item = { id: number; file: File; week: string; status: 'waiting' | 'uploading' | 'success' | 'error'; error?: string }
type Props = { subjectId: number; returnFocusRef: DialogReturnFocusRef; onClose: () => void; onUploaded: () => void }
const weeks = Array.from({ length: 16 }, (_, index) => String(index + 1))

function WeekPicker({ item, open, disabled, onToggle, onSelect }: {
  item: Item; open: boolean; disabled: boolean; onToggle: (open: boolean) => void; onSelect: (week: string) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const label = `${item.file.name} 주차`
  const popupId = useId()
  useLayoutEffect(() => {
    const anchor = trigger.current
    const popup = grid.current
    if (!open || !anchor || !popup) return

    // The top layer keeps the picker inside the dialog's focus scope without clipping it to the file row.
    anchor.scrollIntoView?.({ block: 'nearest' })
    popup.popover = 'manual'
    popup.showPopover?.()
    const position = () => {
      const rect = anchor.getBoundingClientRect()
      const size = popup.offsetWidth
      const gap = 8
      const below = window.innerHeight - rect.bottom
      const above = below < size + gap * 2 && rect.top > below
      const top = above ? rect.top - size - gap : rect.bottom + gap
      popup.style.top = `${Math.max(gap, Math.min(top, window.innerHeight - size - gap))}px`
      popup.style.left = `${Math.max(gap, Math.min(rect.right - size, window.innerWidth - size - gap))}px`
      popup.style.transformOrigin = above ? 'bottom right' : 'top right'
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    popup.querySelectorAll('button')[Math.max(0, weeks.indexOf(item.week))]?.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      popup.hidePopover?.()
    }
  }, [open, item.week])

  return <>
    <div className="week-selector">
      <button type="button" ref={trigger} disabled={disabled} aria-expanded={open} aria-controls={open ? popupId : undefined}
        aria-label={`${label} ${item.week || '선택'}`} onClick={() => onToggle(!open)}>
        {item.week || '선택'}<Icon name="right" />
      </button>주차
    </div>
    {open && <div ref={grid} id={popupId} className="week-grid" role="group" aria-label={label} onKeyDown={(event) => {
        const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }
        const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
        const index = buttons.indexOf(event.target as HTMLButtonElement)
        if (event.key === 'Escape') {
          event.stopPropagation()
          onToggle(false)
          trigger.current?.focus()
        } else if (event.key in offsets) {
          event.preventDefault()
          buttons[index + offsets[event.key]]?.focus()
        }
      }}>
        {weeks.map((week) => <button type="button" key={week} aria-label={`${week}주차`}
          aria-pressed={week === item.week} onClick={() => {
            onSelect(week)
            onToggle(false)
            trigger.current?.focus()
          }}>{week}</button>)}
    </div>}
  </>
}

export default function UploadDialog({ subjectId, returnFocusRef, onClose, onUploaded }: Props) {
  const dialogRef = useDialogFocus(returnFocusRef)
  const inputRef = useRef<HTMLInputElement>(null)
  const nextId = useRef(0)
  const busy = useRef(false)
  const [picker, setPicker] = useState<number | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const allUploaded = !pending && items.length > 0 && items.every((item) => item.status === 'success')
  function close() {
    const backdrop = dialogRef.current?.parentElement
    if (!backdrop?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      onClose()
      return
    }
    backdrop.setAttribute('inert', '')
    const exit = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: 'forwards' })
    exit.onfinish = onClose
  }
  function add(files: FileList | File[]) {
    setPicker(null)
    const all = Array.from(files)
    const valid = all.filter((file) => /\.pdf$/i.test(file.name))
    setNotice(valid.length !== all.length ? 'PDF 파일만 추가할 수 있습니다.' : '')
    const added = valid.map((file): Item => ({ id: nextId.current++, file, week: '', status: 'waiting' }))
    setItems((current) => [...current, ...added])
  }
  function update(id: number, patch: Partial<Item>) { setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item)) }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy.current) return
    const targets = items.filter((item) => item.status !== 'success')
    if (!targets.length) return
    const missing = targets.find((item) => !item.week)
    if (missing) {
      setNotice('파일별로 주차를 선택해 주세요.')
      setPicker(missing.id)
      return
    }
    setPicker(null)
    busy.current = true; setPending(true); setNotice('')
    const queue = targets.values()
    async function uploadNext() {
      for (const item of queue) {
        update(item.id, { status: 'uploading', error: undefined })
        try { await uploadDocument(item.file, subjectId, item.week); update(item.id, { status: 'success' }); onUploaded() }
        catch (error) { update(item.id, { status: 'error', error: error instanceof TypeError ? '네트워크 오류: 저장 여부를 확인할 수 없습니다. 재시도하면 중복될 수 있습니다.' : error instanceof Error ? error.message : '업로드 실패' }) }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, targets.length) }, uploadNext))
    busy.current = false; setPending(false)
  }
  return <div className="subject-modal-backdrop" onClick={(event) => {
    if (picker !== null && !(event.target as Element).closest('.week-selector, .week-grid')) {
      if (event.target === event.currentTarget) dialogRef.current?.querySelector<HTMLButtonElement>('.week-selector [aria-expanded=true]')?.focus()
      setPicker(null)
    } else if (event.target === event.currentTarget && !pending) close()
  }}>
    <section ref={dialogRef} className="subject-modal upload-modal" role="dialog" aria-modal="true" aria-labelledby="upload-title" onKeyDown={(event) => { if (event.key === 'Escape' && !pending) {
      if (picker !== null) setPicker(null)
      else close()
    } }} tabIndex={-1}>
    <header className="subject-modal-header"><h2 id="upload-title">PDF 자료 추가</h2><button className="subject-modal-close" type="button" aria-label="팝업 닫기" disabled={pending} onClick={close}>×</button></header>
    <form onSubmit={submit}>
      <div className="upload-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!pending) add(e.dataTransfer.files) }}><Icon name="upload" /><strong>PDF를 여기에 놓으세요</strong><p>또는 기기에서 파일을 선택하세요</p><button type="button" disabled={pending} onClick={() => inputRef.current?.click()}>파일 선택하기</button><input ref={inputRef} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} /></div>
      {notice && <p role="alert">{notice}</p>}
      <ul className="upload-list">{items.map((item) => (
        <li key={item.id} className={item.status}>
          <span className="upload-name" title={item.file.name}>{item.file.name}</span>
          <WeekPicker item={item} open={picker === item.id} disabled={pending || item.status === 'success'}
            onToggle={(open) => setPicker(open ? item.id : null)}
            onSelect={(week) => { update(item.id, { week }); setNotice('') }} />
          <button type="button" aria-label={`${item.file.name} 제거`} disabled={pending}
            onClick={() => setItems((current) => current.filter((entry) => entry.id !== item.id))}><Icon name="close" /></button>
          <small role="status" key={item.status}>{item.status === 'uploading' ? '업로드 중' : item.status === 'success' ? '✓ 업로드 완료' : item.error || `${Math.max(1, Math.round(item.file.size / 1024)).toLocaleString()} KB`}</small>
        </li>
      ))}</ul>
      <div className="subject-create-actions">{allUploaded ? <button type="button" onClick={close}>닫기</button> : <><button type="button" className="subject-create-cancel" disabled={pending} onClick={close}>닫기</button><button type="submit" disabled={pending || !items.some((item) => item.status !== 'success')}>{pending ? <><span className="busy-ring" />업로드 중</> : '업로드'}</button></>}</div>
    </form>
  </section></div>
}
