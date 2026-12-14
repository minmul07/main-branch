import { API_BASE_URL } from './config'
import type { SearchResponse } from './types'

export async function searchPages(query: string, offset: number, signal: AbortSignal): Promise<SearchResponse> {
  const params = new URLSearchParams({ q: query, offset: String(offset) })
  const response = await fetch(`${API_BASE_URL}/search?${params}`, { signal })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}