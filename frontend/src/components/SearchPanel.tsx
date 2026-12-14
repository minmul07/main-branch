import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Icon, StudyArt } from './StudyArt'
import { searchPages } from '../searchApi'
import type { SearchResponse, SearchResult } from '../types'

type SearchPanelProps = { onSelect: (result: SearchResult) => void }
type SearchState = 'idle' | 'loading' | 'ready' | 'error'

function highlight(text: string, query: string) {
  const index = text.toLowerCase().indexOf(query.toLowerCase())
  if (index < 0) return text
  const end = index + query.length
  return <>{text.slice(0, index)}<mark>{text.slice(index, end)}</mark>{text.slice(end)}</>
}

const labels = { pdf: 'PDF', ocr: 'OCR', note: '메모' }
const PREVIEW_SIZE = 3

function groupByDocument(results: SearchResult[]) {
  // 같은 이름의 자료도 구분하고, 자료와 페이지 모두 검색 순위를 유지한다.
  const groups = new Map<number, SearchResult[]>()
  for (const result of results) {
    const pages = groups.get(result.document_id)
    if (pages) pages.push(result)
    else groups.set(result.document_id, [result])
  }
  return groups
}

function DocumentResults({ pages, query, onSelect }: SearchPanelProps & { pages: SearchResult[], query: string }) {
  const [expanded, setExpanded] = useState(false)
  const firstExtra = useRef<HTMLButtonElement>(null)
  const doc = pages[0]
  const toggleLabel = expanded ? '접기' : `${pages.length - PREVIEW_SIZE}건 더 보기`
  const visible = expanded ? pages : pages.slice(0, PREVIEW_SIZE)

  useEffect(() => {
    if (expanded) firstExtra.current?.focus()
  }, [expanded])

  return (
    <li className="search-document">
      <header>
        <Icon name="file" />
        <div>
          <h3>{doc.filename}</h3>
          <span>{doc.subject_name} · {doc.week_number}주차</span>
        </div>
        <span className="count">{pages.length}건</span>
      </header>
      {visible.map((result, index) => (
        <button
          key={result.note_id === null ? `page-${result.page_id}` : `note-${result.note_id}`}
          ref={index === PREVIEW_SIZE ? firstExtra : undefined}
          type="button"
          className="search-result"
          aria-label={`${result.page_number}페이지 · ${labels[result.source]} · ${result.snippet} · ${doc.filename}`}
          onClick={() => onSelect(result)}
        >
          <span className="search-result-page"><b>{labels[result.source]}</b><span>{result.page_number}페이지</span></span>
          <span className="search-result-snippet">{highlight(result.snippet, query.replace(/\s+/g, ' '))}</span>
          <Icon name="right" />
        </button>
      ))}
      {pages.length > PREVIEW_SIZE && (
        <button
          type="button"
          className="search-more"
          aria-expanded={expanded}
          aria-label={`${toggleLabel} · ${doc.filename}`}
          onClick={() => setExpanded(!expanded)}
        >
          {toggleLabel}
          <Icon name="right" />
        </button>
      )}
    </li>
  )
}

type PanelProps = SearchPanelProps & {
  initialQuery?: string
  onSearch?: (query: string) => void
}

export default function SearchPanel({ initialQuery = '', onSearch, onSelect }: PanelProps) {
  const [input, setInput] = useState(initialQuery)
  const [submitted, setSubmitted] = useState(initialQuery)
  const [state, setState] = useState<SearchState>(initialQuery ? 'loading' : 'idle')
  const [response, setResponse] = useState<SearchResponse | null>(null)
  const results = response?.items ?? []
  const groups = groupByDocument(results)
  const [emptyQuery, setEmptyQuery] = useState(false)
  const request = useRef<AbortController | null>(null)
  const sentinel = useRef<HTMLDivElement>(null)

  function clear() {
    request.current?.abort()
    setInput('')
    setResponse(null)
    setState('idle')
    setEmptyQuery(false)
    if (initialQuery) onSearch?.('')
  }

  function run(query: string, offset = 0) {
    if (!offset) setResponse(null)
    setSubmitted(query)
    setState('loading')
    void load(query, offset)
  }

  async function load(query: string, offset: number) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const batch = await searchPages(query, offset, controller.signal)
      if (controller.signal.aborted) return
      setResponse(previous => offset && previous
        ? { ...batch, items: [...previous.items, ...batch.items] }
        : batch)
      setState('ready')
    } catch {
      if (!controller.signal.aborted) setState('error')
    }
  }

  useEffect(() => {
    if (initialQuery) void load(initialQuery, 0)
    return () => request.current?.abort()
  }, [initialQuery])

  useEffect(() => {
    const target = sentinel.current
    if (!target || state !== 'ready' || !response?.has_next) return
    let active = true
    const observer = new IntersectionObserver(entries => {
      if (!active || !entries.some(entry => entry.isIntersecting)) return
      active = false
      observer.disconnect()
      run(submitted, response.items.length)
    }, { rootMargin: '0px 0px 320px 0px' })
    observer.observe(target)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [state, response, submitted])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = input.trim()
    if (!query) {
      request.current?.abort()
      setEmptyQuery(true)
      setResponse(null)
      setState('idle')
      return
    }
    setEmptyQuery(false)
    if (onSearch && query !== initialQuery) onSearch(query)
    else run(query)
  }

  return (
    <section className="search-panel" aria-label="자료 검색">
      <div className="search-banner">
        <StudyArt />
        <h2>강의자료 검색</h2>
        <form className="search-form" role="search" onSubmit={submit}>
          <Icon name="search" />
          <input
            type="search"
            aria-label="검색어"
            placeholder="모든 수업의 PDF와 메모에서 검색"
            maxLength={100}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape') clear() }}
          />
          <button type="submit" disabled={state === 'loading' && !response}>검색</button>
        </form>
      </div>
      {state !== 'idle' && (
        <div className="result-heading">
          <strong>
            검색 결과
            {response && (
              <span>
                PDF {groups.size}개 · {results.length}건
                {response.total > results.length && ` / 전체 ${response.total}건`}
              </span>
            )}
          </strong>
          <button type="button" onClick={clear}><Icon name="close" />검색 초기화</button>
        </div>
      )}
      {emptyQuery && <p role="alert">검색어를 입력하세요.</p>}
      {response?.total === 0 && <p>“{submitted}”에 대한 결과가 없습니다.</p>}
      {results.length > 0 && (
        <ul className="search-results" aria-label={`“${submitted}” 검색 결과`}>
          {Array.from(groups, ([id, pages]) => (
            <DocumentResults key={id} pages={pages} query={submitted} onSelect={onSelect} />
          ))}
        </ul>
      )}
      {state === 'ready' && response?.has_next && <div ref={sentinel} aria-hidden="true" />}
      {state === 'loading' && <p role="status">{response ? '결과를 더 불러오는 중...' : '검색 중...'}</p>}
      {state === 'error' && (
        <div role="alert">
          {response ? '추가 결과를 불러오지 못했습니다.' : '검색하지 못했습니다.'}
          <button type="button" onClick={() => run(submitted, results.length)}>다시 시도</button>
        </div>
      )}
    </section>
  )
}
