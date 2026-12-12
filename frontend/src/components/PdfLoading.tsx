export default function PdfLoading() {
  return (
    <div className="pdf-loading" role="status">
      <div className="loading-paper" aria-hidden="true"><i /><i /><i /><i /></div>
      <span><span className="busy-ring" />PDF를 불러오는 중...</span>
    </div>
  )
}
