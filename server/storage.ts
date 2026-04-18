import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const DATA_DIR = path.join(__dirname, 'data')
const CONVERSATIONS_DIR = path.join(DATA_DIR, 'conversations')
const USER_MD = path.join(DATA_DIR, 'user.md')
const MEMORY_MD = path.join(DATA_DIR, 'memory.md')

export interface ConversationRecord {
  person: string
  date: string
  transcript: string
  summary: string
}

export interface ContactSummary {
  name: string
  lastDate: string
  count: number
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'unknown'
}

async function ensureDirs(): Promise<void> {
  await fs.mkdir(CONVERSATIONS_DIR, { recursive: true })
}

async function ensureFile(p: string, seed: string): Promise<void> {
  try {
    await fs.access(p)
  } catch {
    await fs.writeFile(p, seed, 'utf8')
  }
}

export async function initStorage(): Promise<void> {
  await ensureDirs()
  await ensureFile(USER_MD, '# About Me\n- Name: (fill me in)\n- Role: (fill me in)\n- Style: (fill me in)\n')
  await ensureFile(MEMORY_MD, '# Learned Facts\n')
}

export async function readUserMemory(): Promise<string> {
  await initStorage()
  const user = await fs.readFile(USER_MD, 'utf8').catch(() => '')
  const mem = await fs.readFile(MEMORY_MD, 'utf8').catch(() => '')
  return `${user.trim()}\n\n${mem.trim()}`.trim()
}

export async function appendMemory(facts: string[]): Promise<void> {
  if (!facts.length) return
  await initStorage()
  const today = new Date().toISOString().slice(0, 10)
  const lines = facts.map(f => `- ${today}: ${f.trim()}`).filter(l => l.length > 6)
  if (!lines.length) return
  await fs.appendFile(MEMORY_MD, '\n' + lines.join('\n'), 'utf8')
}

export async function saveConversation(
  person: string,
  transcript: string,
  summary: string,
): Promise<ConversationRecord> {
  await initStorage()
  const date = new Date().toISOString()
  const record: ConversationRecord = {
    person: person.trim(),
    date,
    transcript: transcript.trim(),
    summary: summary.trim(),
  }
  const stamp = date.replace(/[:.]/g, '-')
  const file = path.join(CONVERSATIONS_DIR, `${slugify(person)}-${stamp}.json`)
  await fs.writeFile(file, JSON.stringify(record, null, 2), 'utf8')
  return record
}

export async function getConversations(person: string): Promise<ConversationRecord[]> {
  await initStorage()
  const files = await fs.readdir(CONVERSATIONS_DIR)
  const wanted = person.trim().toLowerCase()
  const records: ConversationRecord[] = []
  for (const f of files) {
    if (!f.endsWith('.json')) continue
    try {
      const raw = await fs.readFile(path.join(CONVERSATIONS_DIR, f), 'utf8')
      const rec: ConversationRecord = JSON.parse(raw)
      if (rec.person?.toLowerCase() === wanted) records.push(rec)
    } catch (err) {
      console.warn('[storage] skipped unreadable file', f, err)
    }
  }
  records.sort((a, b) => a.date.localeCompare(b.date))
  return records
}

export async function listContacts(): Promise<ContactSummary[]> {
  await initStorage()
  const files = await fs.readdir(CONVERSATIONS_DIR)
  const byName = new Map<string, ContactSummary>()
  for (const f of files) {
    if (!f.endsWith('.json')) continue
    try {
      const raw = await fs.readFile(path.join(CONVERSATIONS_DIR, f), 'utf8')
      const rec: ConversationRecord = JSON.parse(raw)
      const name = rec.person?.trim()
      if (!name) continue
      const existing = byName.get(name)
      if (!existing) {
        byName.set(name, { name, lastDate: rec.date, count: 1 })
      } else {
        existing.count += 1
        if (rec.date > existing.lastDate) existing.lastDate = rec.date
      }
    } catch (err) {
      console.warn('[storage] skipped unreadable file', f, err)
    }
  }
  return Array.from(byName.values()).sort((a, b) => b.lastDate.localeCompare(a.lastDate))
}
