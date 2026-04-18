/**
 * Thin fetch wrappers around the Convo Coach backend.
 * All endpoints return JSON; network errors are logged but surfaced as
 * thrown promises so the caller can decide what to show on the glasses.
 */

const BASE_URL: string = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001'

export interface CoachTurnPayload {
  speaker: 'me' | 'them' | 'unknown'
  label: string
  text: string
}

export interface CoachResponse {
  heard: string
  pointers: string[]
  tone: string
}

export interface CompactResponse {
  summary: string
}

export interface Contact {
  name: string
  lastDate: string
  count: number
}

export interface SaveResponse {
  ok: boolean
  summary: string
}

export interface FollowupsResponse {
  followups: string[]
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const url = `${BASE_URL}${path}`
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Backend ${path} failed: ${res.status} ${body}`)
  }
  return res.json() as Promise<T>
}

export function requestCoaching(params: {
  summary: string
  recentTurns: CoachTurnPayload[]
}): Promise<CoachResponse> {
  return request<CoachResponse>('/api/coach', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function compactContext(params: {
  previousSummary: string
  oldTurns: CoachTurnPayload[]
}): Promise<CompactResponse> {
  return request<CompactResponse>('/api/compact', {
    method: 'POST',
    body: JSON.stringify(params),
  })
}

export function saveConversation(
  person: string,
  transcript: string,
): Promise<SaveResponse> {
  return request<SaveResponse>('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ person, transcript }),
  })
}

export async function listContacts(): Promise<Contact[]> {
  const data = await request<{ contacts: Contact[] }>('/api/contacts')
  return data.contacts ?? []
}

export async function extractContactName(transcript: string): Promise<string> {
  const data = await request<{ name: string }>('/api/extract-name', {
    method: 'POST',
    body: JSON.stringify({ transcript }),
  })
  return data.name ?? ''
}

export async function getFollowups(person: string): Promise<string[]> {
  const data = await request<FollowupsResponse>(
    `/api/followups/${encodeURIComponent(person)}`,
  )
  return data.followups ?? []
}
