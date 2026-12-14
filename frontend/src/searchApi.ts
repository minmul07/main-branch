import { API_BASE_URL } from './config'
import type { SearchResponse } from './types'

export async function searchPages(query: string, page: number): Promise<SearchResponse> {
  const params = new URLSearchParams({ q: query, page: String(page) })
  const response = await fetch(`${API_BASE_URL}/search?${params}`)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}