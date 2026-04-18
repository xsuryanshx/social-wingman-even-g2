import Anthropic from '@anthropic-ai/sdk'
import type { ConversationRecord } from './storage.ts'

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5-20250929'
const MAX_TOKENS_COACH = 500
const MAX_TOKENS_EXTRACT = 400
const MAX_TOKENS_FOLLOWUPS = 600
const MAX_TOKENS_SUMMARY = 200
const MAX_TOKENS_COMPACT = 300
const MAX_TOKENS_NAME = 60

function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey || apiKey.startsWith('your-')) {
    throw new Error(
      'ANTHROPIC_API_KEY is not set. Put a real key in server/.env before calling Claude.',
    )
  }
  return new Anthropic({ apiKey })
}

function extractText(message: Anthropic.Messages.Message): string {
  return message.content
    .map(block => (block.type === 'text' ? block.text : ''))
    .join('')
    .trim()
}

function tryParseJson<T>(raw: string): T | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const cleaned = (fenced ? fenced[1] : raw).trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T
  } catch {
    return null
  }
}

export interface CoachResult {
  /** Short paraphrase of what the other speaker just said. */
  heard: string
  /** 2-3 short bullets the user can riff on — NOT a scripted line. */
  pointers: string[]
  /** One-word tone hint (warm | curious | confident | calm | playful | direct). */
  tone: string
}

const COACH_SYSTEM = `You are Convo Coach, a live conversation assistant whispering bullet-point cues to a user wearing smart glasses.

You see a transcript where each line is tagged with a speaker label:
- "ME:" is the user wearing the glasses.
- "SPK0:", "SPK1:", etc. are OTHER people the user is talking to.
- "SPK?:" means the speaker was not identified.

CRITICAL: You are advising the glasses wearer (ME) only. Every pointer must be something ME can say or do next in the conversation. Never generate suggestions for the other speaker. Never explain what the other person might do. All suggestions are first-person action cues for ME to follow.

The user has just heard a new beat from another speaker. You need to give them a handful of concise angles to explore next. Do NOT write a script — give pointers they can riff on in their own voice.

Rules:
- Output ONLY a JSON object, no prose, no markdown fences.
- Fields:
  - "heard": <=120 chars paraphrase of what the OTHER speaker just said.
  - "pointers": array of 2 to 3 short bullets, each <= 70 chars, no leading bullet glyph. Each is a topic/angle/question shape (e.g. "Dig into the hiring bottleneck", "Mirror back the frustration", "Ask what a good outcome looks like").
  - "tone": one of warm | curious | confident | calm | playful | direct.
- Keep pointers grounded in the transcript and anything known about the user.
- If the user has already said something, never suggest they repeat it.
- If the transcript is extremely thin, suggest opener angles (e.g. "Ask about their day", "Find shared context").`

export interface CoachTurn {
  speaker: 'me' | 'them' | 'unknown'
  /** Raw speaker tag like ME / SPK0 for preservation. */
  label: string
  text: string
}

export async function generateCoaching(params: {
  userMemory: string
  conversationSummary: string
  recentTurns: CoachTurn[]
}): Promise<CoachResult> {
  const client = getClient()
  const { userMemory, conversationSummary, recentTurns } = params

  const transcriptBlock = recentTurns.length
    ? recentTurns.map(t => `${t.label}: ${t.text}`).join('\n')
    : '(empty)'

  const userPrompt = [
    '<user_memory>',
    userMemory || '(no memory yet)',
    '</user_memory>',
    '',
    '<conversation_summary>',
    conversationSummary || '(no summary yet)',
    '</conversation_summary>',
    '',
    '<recent_turns>',
    transcriptBlock,
    '</recent_turns>',
    '',
    'Return the JSON now.',
  ].join('\n')

  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS_COACH,
    system: COACH_SYSTEM,
    messages: [{ role: 'user', content: userPrompt }],
  })
  const text = extractText(resp)
  const parsed = tryParseJson<Partial<CoachResult>>(text)
  if (!parsed) {
    console.warn('[coach] could not parse coaching JSON, raw:', text)
    return {
      heard: recentTurns[recentTurns.length - 1]?.text.slice(0, 120) ?? '',
      pointers: [
        'Ask a specific follow-up about what they just said',
        'Reflect back the feeling you heard',
      ],
      tone: 'curious',
    }
  }
  const pointers = Array.isArray(parsed.pointers)
    ? parsed.pointers
        .filter(p => typeof p === 'string' && p.trim().length > 0)
        .map(p => p.trim())
        .slice(0, 3)
    : []
  return {
    heard: (parsed.heard || '').trim(),
    pointers: pointers.length ? pointers : ['Ask one concrete question about what they said'],
    tone: (parsed.tone || '').trim(),
  }
}

const COMPACT_SYSTEM = `You compact the earlier portion of a live conversation into a brief running summary that a live coaching assistant can reuse later. Keep it dense, factual, and oriented around: topics covered, commitments made, emotional tone, and any open threads. Plain text, <= 500 chars, no markdown, no lists.`

export async function compactConversation(
  previousSummary: string,
  oldTurns: CoachTurn[],
): Promise<string> {
  if (oldTurns.length === 0) return previousSummary
  const client = getClient()
  const turnsBlock = oldTurns.map(t => `${t.label}: ${t.text}`).join('\n')
  const prompt = [
    '<previous_summary>',
    previousSummary || '(none yet)',
    '</previous_summary>',
    '',
    '<turns_to_fold_in>',
    turnsBlock,
    '</turns_to_fold_in>',
    '',
    'Return the new compact summary as plain text.',
  ].join('\n')
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS_COMPACT,
    system: COMPACT_SYSTEM,
    messages: [{ role: 'user', content: prompt }],
  })
  return extractText(resp).replace(/\s+/g, ' ').trim().slice(0, 800)
}

const SUMMARY_SYSTEM = `You summarize a conversation transcript in 1-2 short sentences that capture what was discussed and any commitments or next steps. Plain text only, no markdown.`

export async function summarizeConversation(transcript: string): Promise<string> {
  const client = getClient()
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS_SUMMARY,
    system: SUMMARY_SYSTEM,
    messages: [
      {
        role: 'user',
        content: `Summarize this conversation:\n\n${transcript.slice(0, 8000)}`,
      },
    ],
  })
  return extractText(resp).replace(/\s+/g, ' ').trim()
}

const EXTRACT_SYSTEM = `You extract concise, durable facts about the USER (the person wearing the glasses) from a conversation transcript. These facts go into a long-term memory file that will later be used to personalize coaching.

Rules:
- Only extract facts about the USER, not the other person. In the transcript the user is tagged "ME:".
- Each fact should be short (<= 100 chars), factual, and useful (preferences, interests, roles, commitments, things they are working on, people they know).
- Do NOT include transient conversational details.
- Output ONLY a JSON object with shape { "facts": string[] }. If nothing new is worth remembering, return { "facts": [] }.`

export async function extractUserFacts(transcript: string, existingMemory: string): Promise<string[]> {
  const client = getClient()
  const prompt = [
    '<existing_memory>',
    existingMemory || '(empty)',
    '</existing_memory>',
    '',
    '<transcript>',
    transcript.slice(0, 8000),
    '</transcript>',
    '',
    'Return the JSON now. Skip facts already covered by existing_memory.',
  ].join('\n')
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS_EXTRACT,
    system: EXTRACT_SYSTEM,
    messages: [{ role: 'user', content: prompt }],
  })
  const parsed = tryParseJson<{ facts?: string[] }>(extractText(resp))
  return parsed?.facts?.filter(f => typeof f === 'string' && f.trim().length) ?? []
}

const FOLLOWUPS_SYSTEM = `You are Convo Coach generating actionable follow-up ideas for the user's next interaction with a specific person.

Rules:
- Base every follow-up on what is in the conversation history + the user's memory.
- Each follow-up should be a concrete action or question the user can take ("Ask Sarah how the hiring plan landed", "Send the deck you promised").
- Keep each to one short sentence (<= 140 chars), prioritize what's most useful.
- Output ONLY a JSON object with shape { "followups": string[] } — 3 to 5 items.`

export async function generateFollowUps(
  person: string,
  conversations: ConversationRecord[],
  userMemory: string,
): Promise<string[]> {
  const client = getClient()

  const historyBlock = conversations.length
    ? conversations
        .map((c, i) => {
          const idx = i + 1
          const date = c.date.slice(0, 10)
          return `### Conversation ${idx} (${date})\nSummary: ${c.summary}\nTranscript: ${c.transcript.slice(0, 2000)}`
        })
        .join('\n\n')
    : '(no saved conversations yet)'

  const prompt = [
    `Person: ${person}`,
    '',
    '<user_memory>',
    userMemory || '(empty)',
    '</user_memory>',
    '',
    '<conversation_history>',
    historyBlock,
    '</conversation_history>',
    '',
    'Return the JSON now.',
  ].join('\n')

  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS_FOLLOWUPS,
    system: FOLLOWUPS_SYSTEM,
    messages: [{ role: 'user', content: prompt }],
  })

  const parsed = tryParseJson<{ followups?: string[] }>(extractText(resp))
  const items = parsed?.followups?.filter(f => typeof f === 'string' && f.trim().length) ?? []
  return items.slice(0, 5)
}

const EXTRACT_NAME_SYSTEM = `You extract the name of the OTHER person the user was speaking with from a conversation transcript.

Rules:
- The user wearing the glasses is tagged "ME:" in the transcript. Other speakers are tagged "THEM:", "SPK?:", etc.
- Look for any name mentioned or implied for the other person (e.g. "Hi Sarah", "nice to meet you John", "my name is Bhavin").
- Return ONLY their first name, or full name if clearly stated.
- If no name can be determined, return an empty string.
- Output ONLY a JSON object: { "name": string }`

export async function extractContactName(transcript: string): Promise<string> {
  const client = getClient()
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS_NAME,
    system: EXTRACT_NAME_SYSTEM,
    messages: [{ role: 'user', content: `Transcript:\n${transcript.slice(0, 4000)}\n\nReturn the JSON now.` }],
  })
  const parsed = tryParseJson<{ name?: string }>(extractText(resp))
  return parsed?.name?.trim() ?? ''
}
