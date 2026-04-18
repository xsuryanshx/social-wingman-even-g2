import 'dotenv/config'
import express from 'express'
import cors from 'cors'

import {
  appendMemory,
  getConversations,
  initStorage,
  listContacts,
  readUserMemory,
  saveConversation,
} from './storage.ts'
import {
  compactConversation,
  extractContactName,
  extractUserFacts,
  generateCoaching,
  generateFollowUps,
  summarizeConversation,
  type CoachTurn,
} from './coach.ts'

function sanitizeTurns(raw: unknown): CoachTurn[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((t): CoachTurn | null => {
      if (!t || typeof t !== 'object') return null
      const text = typeof (t as any).text === 'string' ? (t as any).text.trim() : ''
      if (!text) return null
      const label = typeof (t as any).label === 'string' ? (t as any).label : 'SPK?'
      const speaker = ((t as any).speaker as CoachTurn['speaker']) || 'unknown'
      return {
        text,
        label,
        speaker: speaker === 'me' || speaker === 'them' ? speaker : 'unknown',
      }
    })
    .filter((t): t is CoachTurn => t !== null)
}

const PORT = Number(process.env.PORT || 3001)

async function boot() {
  await initStorage()

  const app = express()
  app.use(cors())
  app.use(express.json({ limit: '2mb' }))

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true })
  })

  app.post('/api/coach', async (req, res) => {
    try {
      const body = req.body ?? {}
      const recentTurns = sanitizeTurns(body.recentTurns)
      if (!recentTurns.length) {
        res.status(400).json({ error: 'recentTurns required' })
        return
      }
      const summary = typeof body.summary === 'string' ? body.summary : ''
      const memory = await readUserMemory()
      const result = await generateCoaching({
        userMemory: memory,
        conversationSummary: summary,
        recentTurns,
      })
      res.json(result)
    } catch (err) {
      console.error('[api/coach]', err)
      res.status(500).json({ error: (err as Error).message })
    }
  })

  app.post('/api/compact', async (req, res) => {
    try {
      const body = req.body ?? {}
      const previousSummary = typeof body.previousSummary === 'string' ? body.previousSummary : ''
      const oldTurns = sanitizeTurns(body.oldTurns)
      if (!oldTurns.length) {
        res.json({ summary: previousSummary })
        return
      }
      const summary = await compactConversation(previousSummary, oldTurns)
      res.json({ summary })
    } catch (err) {
      console.error('[api/compact]', err)
      res.status(500).json({ error: (err as Error).message })
    }
  })

  app.post('/api/conversations', async (req, res) => {
    try {
      const { person, transcript } = req.body ?? {}
      if (typeof person !== 'string' || !person.trim()) {
        res.status(400).json({ error: 'person required' })
        return
      }
      if (typeof transcript !== 'string' || !transcript.trim()) {
        res.status(400).json({ error: 'transcript required' })
        return
      }

      let summary = ''
      try {
        summary = await summarizeConversation(transcript)
      } catch (err) {
        console.warn('[api/conversations] summary failed', err)
        summary = transcript.split(/\s+/).slice(0, 30).join(' ') + '...'
      }

      await saveConversation(person, transcript, summary)

      try {
        const existingMemory = await readUserMemory()
        const facts = await extractUserFacts(transcript, existingMemory)
        if (facts.length) await appendMemory(facts)
      } catch (err) {
        console.warn('[api/conversations] memory extraction failed', err)
      }

      res.json({ ok: true, summary })
    } catch (err) {
      console.error('[api/conversations]', err)
      res.status(500).json({ error: (err as Error).message })
    }
  })

  app.post('/api/extract-name', async (req, res) => {
    try {
      const { transcript } = req.body ?? {}
      if (typeof transcript !== 'string' || !transcript.trim()) {
        res.status(400).json({ error: 'transcript required' })
        return
      }
      const name = await extractContactName(transcript)
      res.json({ name })
    } catch (err) {
      console.error('[api/extract-name]', err)
      res.status(500).json({ error: (err as Error).message })
    }
  })

  app.get('/api/contacts', async (_req, res) => {
    try {
      const contacts = await listContacts()
      res.json({ contacts })
    } catch (err) {
      console.error('[api/contacts]', err)
      res.status(500).json({ error: (err as Error).message })
    }
  })

  app.get('/api/followups/:person', async (req, res) => {
    try {
      const person = req.params.person
      if (!person) {
        res.status(400).json({ error: 'person required' })
        return
      }
      const [conversations, memory] = await Promise.all([
        getConversations(person),
        readUserMemory(),
      ])
      if (!conversations.length) {
        res.json({ followups: [`No past conversations with ${person} yet.`] })
        return
      }
      const followups = await generateFollowUps(person, conversations, memory)
      res.json({ followups })
    } catch (err) {
      console.error('[api/followups]', err)
      res.status(500).json({ error: (err as Error).message })
    }
  })

  app.listen(PORT, () => {
    console.log(`[convo-coach server] listening on http://localhost:${PORT}`)
  })
}

boot().catch(err => {
  console.error('[convo-coach server] fatal:', err)
  process.exit(1)
})
