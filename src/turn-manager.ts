import type { STTSegment } from './stt'

export type Speaker = 'me' | 'them' | 'unknown'

/**
 * A turn is one uninterrupted stretch of speech from a single speaker.
 * Speaker attribution is decided OUTSIDE the manager (by the loudness
 * classifier timeline lookup in main.ts) and passed in via `ingestSegment`.
 *
 * `text` holds the committed/final text so far; `interim` is the current
 * non-final tail Deepgram is still refining. `endedAt` gets set when the
 * turn is explicitly ended (by the TurnGate's 2s silence trigger, or when
 * the speaker flips on a final segment).
 */
export interface Turn {
  id: number
  speaker: Speaker
  text: string
  interim: string
  startedAt: number
  endedAt: number | null
}

export interface TurnManagerEvents {
  onChange?: () => void
  onTurnEnded?: (turn: Turn) => void
  onTurnStarted?: (turn: Turn) => void
}

function normalizeSpace(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

export class TurnManager {
  private turns: Turn[] = []
  private nextId = 1
  private events: TurnManagerEvents

  constructor(events: TurnManagerEvents = {}) {
    this.events = events
  }

  list(): ReadonlyArray<Turn> {
    return this.turns
  }

  current(): Turn | null {
    const t = this.turns[this.turns.length - 1]
    return t && t.endedAt === null ? t : null
  }

  lastEnded(): Turn | null {
    for (let i = this.turns.length - 1; i >= 0; i--) {
      if (this.turns[i].endedAt !== null) return this.turns[i]
    }
    return null
  }

  labelFor(speaker: Speaker): string {
    if (speaker === 'me') return 'ME'
    if (speaker === 'them') return 'THEM'
    return 'SPK?'
  }

  /**
   * Ingest a transcript segment (interim or final) with an already-decided
   * speaker tag.
   *
   * Deepgram's streaming semantics: interim segments grow until an
   * `is_final` message locks that portion in and the next utterance starts
   * fresh. We mirror that by updating `interim` on non-finals and appending
   * to `text` on finals.
   */
  ingestSegment(seg: STTSegment, speaker: Speaker): void {
    const now = Date.now()
    const text = (seg.text || '').trim()
    if (!text) return

    let cur = this.current()

    if (cur && seg.isFinal && cur.speaker !== 'unknown' && speaker !== 'unknown' && cur.speaker !== speaker) {
      this.endCurrent(now)
      cur = null
    }

    if (!cur) {
      cur = {
        id: this.nextId++,
        speaker,
        text: '',
        interim: '',
        startedAt: now,
        endedAt: null,
      }
      this.turns.push(cur)
      this.events.onTurnStarted?.(cur)
    } else if (cur.speaker === 'unknown' && speaker !== 'unknown') {
      cur.speaker = speaker
    }

    if (seg.isFinal) {
      cur.text = normalizeSpace([cur.text, text].filter(Boolean).join(' '))
      cur.interim = ''
    } else {
      cur.interim = text
    }

    this.events.onChange?.()
  }

  /** Called by the turn gate (2s of them-silence). Ends the active turn. */
  endCurrentTurn(): void {
    const cur = this.current()
    if (!cur) return
    if (cur.interim && !cur.text.endsWith(cur.interim)) {
      cur.text = normalizeSpace([cur.text, cur.interim].filter(Boolean).join(' '))
    }
    cur.interim = ''
    this.endCurrent(Date.now())
  }

  reset(): void {
    this.turns = []
    this.nextId = 1
    this.events.onChange?.()
  }

  /** Re-hydrate the turn list after a compaction drop. */
  restoreFromCompaction(turns: Turn[]): void {
    this.turns = turns.map(t => ({ ...t }))
    this.nextId = (this.turns[this.turns.length - 1]?.id ?? 0) + 1
    this.events.onChange?.()
  }

  /** Plain-text transcript with speaker labels, for backend prompts + saving. */
  toTranscript(): string {
    return this.turns
      .filter(t => t.text.trim())
      .map(t => `${this.labelFor(t.speaker)}: ${t.text}`)
      .join('\n')
  }

  private endCurrent(at: number): void {
    const cur = this.current()
    if (!cur || cur.endedAt !== null) return
    cur.endedAt = at
    this.events.onTurnEnded?.(cur)
    this.events.onChange?.()
  }
}
