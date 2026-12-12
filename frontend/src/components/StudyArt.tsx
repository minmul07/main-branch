const paths = {
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.5 15.5 21 21',
  close: 'm6 6 12 12M6 18 18 6',
  right: 'm9 6 6 6-6 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  file: 'M5 4a1 1 0 0 1 1-1h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM13 3v6h6M9 13h6m-6 4h4',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 14v4q0 2 2 2h12q2 0 2-2v-4',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  focus: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  restore: 'M9 4v5H4m11-5v5h5m0 6h-5v5m-6 0v-5H4',
  pen: 'm15 5 4 4M4 20l4.5-1L21 6.5 17.5 3 5 15.5 4 20ZM14 20h6',
  notes: 'M5 4h14a1 1 0 0 1 1 1v9l-6 6H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM14 20v-6h6M8 9h8m-8 4h3',
  index: 'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
}

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.2 : 1.8} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

export function Brand() {
  return <span className="brand">
    <svg aria-hidden="true" width="34" height="34" viewBox="0 0 36 36">
      <path fill="#a4c1d8" d="M2 8q0-2 2-2l11 3q3 1 3 4v19L4 28q-2-.5-2-3Z"/>
      <path fill="#365f85" d="M18 13q0-3 3-4l11-3q2 0 2 2v17q0 2-2 3l-14 4Z"/>
      <path fill="#648eb2" d="M18 31 9 24V3l7 5q2 1 2 5Z"/>
      <path fill="#e6aa63" d="M24 4.5 29 3v14l-2.5-1.4L24 18Z"/>
    </svg>
    <b>Folio</b>
  </span>
}

// A folded page, a ruled notebook and a pencil share the colours of the workspace.
export function StudyArt() {
  return <svg className="study-art" aria-hidden="true" viewBox="0 0 300 184" fill="none">
    <ellipse cx="147" cy="160" rx="115" ry="10" fill="#bdd1e1" opacity=".55"/>
    <path d="M55 130C-8 90 27 39 67 62s-22 51-16 5C58 22 154 11 202 50s96 71 54 92" stroke="#8eafc9" strokeDasharray="4 5" strokeWidth="1.6"/>
    <g transform="rotate(-12 148 105)">
      <rect x="65" y="51" width="147" height="99" rx="10" fill="#345975"/>
      <rect x="65" y="45" width="147" height="99" rx="10" fill="#638cb1"/>
      <path d="M76 45v99" stroke="#446d91" strokeWidth="3"/>
    </g>
    <g transform="rotate(9 150 90)">
      <path d="M115 32h73l24 24v83q0 6-6 6h-91q-7 0-7-7V39q0-7 7-7Z" fill="#a7bfd5"/>
      <path d="M113 26h73l24 24v83q0 6-6 6h-91q-7 0-7-7V33q0-7 7-7Z" fill="white"/>
      <path d="M186 26v19q0 5 5 5h19" fill="#d1e3f1"/>
      <path d="M124 51h38" stroke="#436e92" strokeWidth="7" strokeLinecap="round"/>
      <path d="M124 72h66m-66 13h55m-55 13h62m-62 13h36" stroke="#d5e1eb" strokeWidth="5" strokeLinecap="round"/>
      <path d="M124 85h38" stroke="#efca89" strokeWidth="8" strokeLinecap="round"/>
    </g>
    <g transform="rotate(37 227 95)">
      <rect x="214" y="34" width="17" height="91" rx="5" fill="#d9a062"/>
      <path d="M214 53h6v70h-6Z" fill="#efcb90"/>
      <path d="M214 49h17v6h-17Z" fill="#3c5b74"/>
      <path d="M214 123h17l-8.5 20Z" fill="#f2dcbb"/>
      <path d="m219 135 3.5 8 3.5-8Z" fill="#314f66"/>
    </g>
    <path fill="#deac68" d="M70 13q2 14 14 16-12 2-14 16-2-14-14-16 12-2 14-16"/>
    <path fill="#6c95b5" d="M259 107q1 10 11 12-10 2-11 12-2-10-11-12 9-2 11-12"/>
    <circle cx="225" cy="26" r="4" fill="#d59871"/><circle cx="48" cy="120" r="5" fill="#739cb8"/>
  </svg>
}
