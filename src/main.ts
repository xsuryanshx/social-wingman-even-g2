import {
  waitForEvenAppBridge,
  TextContainerProperty,
  CreateStartUpPageContainer,
  TextContainerUpgrade,
  type EvenAppBridge,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk'

import {
  AppState,
  createContext,
  gestureFromEvent,
  type AppContext,
  type Gesture,
} from './state'
import { renderIdle, type ScreenFrame } from './screens/idle'
import { renderLive } from './screens/live'
import { renderSave } from './screens/save'
import { renderRetrieval } from './screens/retrieval'
import { renderFollowUps } from './screens/followups'
import {
  StreamingSTT,
  installGlassBridgeShim,
  type STTSource,
} from './stt'
import { TurnManager, type Speaker, type Turn } from './turn-manager'
import { LoudnessClassifier } from './speaker-classifier'
import {
  compactContext,
  extractContactName,
  getFollowups,
  listContacts,
  requestCoaching,
  saveConversation,
  type CoachTurnPayload,
} from './backend-client'
import { mountHud } from './hud'

const HEADER_ID = 1
const BODY_ID = 2
const BRIDGE_TIMEOUT_MS = 3000
const BACKEND_URL: string = import.meta.env.VITE_BACKEND_URL || 'http://localhost:3001'

const RECENT_TURN_WINDOW = 8
const COMPACT_TRIGGER = 12
const COMPACT_KEEP_RECENT = 6
const COACH_MIN_INTERVAL_MS = 1500


function renderFor(ctx: AppContext): ScreenFrame {
  switch (ctx.state) {
    case AppState.Idle:
      return renderIdle(ctx)
    case AppState.LiveCoaching:
      return renderLive(ctx)
    case AppState.SaveConvo:
      return renderSave(ctx)
    case AppState.Retrieval:
      return renderRetrieval(ctx)
    case AppState.FollowUps:
      return renderFollowUps(ctx)
  }
}

function maskKey(value: string | undefined): string {
  if (!value) return '(unset)'
  if (value.startsWith('your-')) return '(placeholder)'
  if (value.length <= 8) return '***'
  return value.slice(0, 4) + '…' + value.slice(-4)
}

async function waitForBridgeOrTimeout(ms: number): Promise<EvenAppBridge | null> {
  return await Promise.race([
    waitForEvenAppBridge(),
    new Promise<null>(resolve => setTimeout(() => resolve(null), ms)),
  ])
}

async function pingBackend(): Promise<boolean> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/health`)
    return res.ok
  } catch {
    return false
  }
}

async function main() {
  const ctx: AppContext = createContext()
  let stt: StreamingSTT | null = null
  let sttSource: STTSource = 'glass-bridge'
  let bridge: EvenAppBridge | null = null
  const classifier = new LoudnessClassifier()
  let lastSpeaker: Speaker = 'unknown'
  let coachingInFlight = false
  let pendingCoachRequest = false
  let lastCoachAt = 0
  let compactInFlight = false

  const turnManager = new TurnManager({
    onChange: () => syncTurnsToCtx(),
    onTurnStarted: (t) => hud.log(`turn#${t.id} start`),
    onTurnEnded: (t) => {
      hud.log(`turn#${t.id} end: ${t.text.slice(0, 60)}`)
      scheduleCompactionIfNeeded()
    },
  })

  const hud = mountHud({
    onGesture: (g: Gesture) => handleGesture(g),
  })

  hud.setEnv({
    'VITE_DEEPGRAM_API_KEY': maskKey(import.meta.env.VITE_DEEPGRAM_API_KEY),
    'VITE_BACKEND_URL': BACKEND_URL,
  })
  hud.log('HUD mounted, booting…')
  hud.setTurn('unknown')

  const refreshBackend = async () => {
    const ok = await pingBackend()
    hud.setBackend(ok ? 'ok' : 'error')
    if (!ok) hud.log(`backend unreachable at ${BACKEND_URL}`)
  }
  void refreshBackend()
  setInterval(refreshBackend, 10000)

  hud.log('waiting for EvenAppBridge…')
  bridge = await waitForBridgeOrTimeout(BRIDGE_TIMEOUT_MS)

  if (bridge) {
    hud.setBridge('connected')
    hud.log('bridge ready — running on glasses/simulator')
    installGlassBridgeShim(bridge)
    sttSource = 'glass-bridge'

    try {
      const page = new CreateStartUpPageContainer({
        containerTotalNum: 2,
        textObject: [
          new TextContainerProperty({
            containerID: HEADER_ID,
            containerName: 'header',
            xPosition: 0,
            yPosition: 0,
            width: 576,
            height: 28,
            borderWidth: 1,
            borderColor: 8,
            borderRadius: 0,
            paddingLength: 4,
            content: renderFor(ctx).header,
            isEventCapture: 0,
          }),
          new TextContainerProperty({
            containerID: BODY_ID,
            containerName: 'body',
            xPosition: 0,
            yPosition: 28,
            width: 576,
            height: 260,
            borderWidth: 0,
            borderColor: 5,
            borderRadius: 0,
            paddingLength: 4,
            content: renderFor(ctx).body,
            isEventCapture: 1,
          }),
        ],
      })
      const createResult = await bridge.createStartUpPageContainer(page)
      hud.log(`createStartUpPageContainer → ${createResult}`)
    } catch (err) {
      hud.log(`createStartUpPageContainer failed: ${(err as Error).message}`)
    }

    bridge.onEvenHubEvent((event: EvenHubEvent) => {
      const evt = event.textEvent ?? event.listEvent
      const gesture = gestureFromEvent(evt?.eventType)
      if (gesture) handleGesture(gesture)
    })
  } else {
    hud.setBridge('dev-mode')
    hud.log('no glasses bridge detected — dev mode (browser mic fallback)')
    sttSource = 'microphone'
  }

  await paint()

  async function paint() {
    const frame = renderFor(ctx)
    hud.paint(frame)
    hud.setState(ctx.state)
    hud.setTurn(ctx.turnOwner)
    hud.setClassifier({ status: ctx.classifierStatus, confidence: ctx.classifierConfidence })
    if (!bridge) return
    try {
      await bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: HEADER_ID,
          containerName: 'header',
          content: frame.header,
          contentOffset: 0,
          contentLength: frame.header.length,
        }),
      )
      await bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: BODY_ID,
          containerName: 'body',
          content: frame.body,
          contentOffset: 0,
          contentLength: frame.body.length,
        }),
      )
    } catch (err) {
      hud.log(`paint failed: ${(err as Error).message}`)
    }
  }

  function setState(next: AppState, mutate?: (c: AppContext) => void) {
    ctx.state = next
    mutate?.(ctx)
    void paint()
  }

  function syncTurnsToCtx() {
    ctx.turns = [...turnManager.list()].map(t => ({ ...t }))
    const cur = turnManager.current()
    if (cur) {
      ctx.turnOwner = cur.speaker === 'me' ? 'me' : cur.speaker === 'them' ? 'them' : 'unknown'
    } else {
      ctx.turnOwner = 'unknown'
    }
    if (ctx.state === AppState.LiveCoaching) void paint()
  }

  async function runCoaching() {
    if (coachingInFlight) {
      pendingCoachRequest = true
      return
    }
    if (ctx.state !== AppState.LiveCoaching) return
    const payload = buildCoachPayload()
    if (!payload.length) return

    const now = Date.now()
    if (now - lastCoachAt < COACH_MIN_INTERVAL_MS) {
      pendingCoachRequest = true
      return
    }
    coachingInFlight = true
    lastCoachAt = now
    try {
      const resp = await requestCoaching({
        summary: ctx.liveSummary,
        recentTurns: payload,
      })
      if (ctx.state !== AppState.LiveCoaching) return
      ctx.pointers = (resp.pointers ?? []).slice(0, 3)
      ctx.liveTone = resp.tone ?? ''
      ctx.pointersUpdatedAt = Date.now()
      ctx.pendingPointers = null
      hud.log(`pointers updated (${ctx.pointers.length})`)
      await paint()
    } catch (err) {
      hud.log(`coaching failed: ${(err as Error).message}`)
      if (ctx.state === AppState.LiveCoaching && !ctx.pointers.length) {
        ctx.pointers = ['(coaching offline — is the server running?)']
        await paint()
      }
    } finally {
      coachingInFlight = false
      if (pendingCoachRequest) {
        pendingCoachRequest = false
        void runCoaching()
      }
    }
  }

  function buildCoachPayload(): CoachTurnPayload[] {
    const allTurns = ctx.turns.filter(t => t.text.trim())
    const recent = allTurns.slice(-RECENT_TURN_WINDOW)
    return recent.map(t => ({
      speaker: t.speaker === 'me' ? 'me' : t.speaker === 'them' ? 'them' : 'unknown',
      label: turnManager.labelFor(t.speaker),
      text: t.text,
    }))
  }

  async function scheduleCompactionIfNeeded() {
    if (compactInFlight) return
    const turns = ctx.turns.filter(t => t.text.trim())
    if (turns.length < COMPACT_TRIGGER) return
    const olderTurns = turns.slice(0, turns.length - COMPACT_KEEP_RECENT)
    if (!olderTurns.length) return
    compactInFlight = true
    hud.log(`compacting ${olderTurns.length} old turn(s)…`)
    try {
      const payload: CoachTurnPayload[] = olderTurns.map(t => ({
        speaker: t.speaker === 'me' ? 'me' : t.speaker === 'them' ? 'them' : 'unknown',
        label: turnManager.labelFor(t.speaker),
        text: t.text,
      }))
      const res = await compactContext({
        previousSummary: ctx.liveSummary,
        oldTurns: payload,
      })
      ctx.liveSummary = res.summary
      const keep = [...turnManager.list()].slice(olderTurns.length)
      turnManager.restoreFromCompaction(keep as Turn[])
      hud.log(`summary updated (${ctx.liveSummary.length} chars)`)
    } catch (err) {
      hud.log(`compact failed: ${(err as Error).message}`)
    } finally {
      compactInFlight = false
    }
  }

  async function startLive() {
    turnManager.reset()
    classifier.reset()
    lastSpeaker = 'unknown'
    ctx.pointers = []
    ctx.liveTone = ''
    ctx.liveSummary = ''
    ctx.turnOwner = 'unknown'
    ctx.classifierConfidence = 0
    ctx.classifierStatus = classifier.status()
    ctx.pointersUpdatedAt = 0
    ctx.pendingPointers = null
    setState(AppState.LiveCoaching)

    if (!stt) {
      const apiKey = import.meta.env.VITE_DEEPGRAM_API_KEY || ''
      hud.log(`starting STT via ${sttSource}`)
      stt = new StreamingSTT({ apiKey, source: sttSource, language: 'en' })
      stt.on({
        onState: (s) => hud.setMic(s === 'listening' ? 'listening' : s === 'error' ? 'error' : 'idle'),
        onError: (msg) => hud.log(`stt error: ${msg}`),
        onAudioFrame: (pcm) => {
          classifier.feedFrame(pcm)
          const result = classifier.classifyFrame(pcm)
          if (result.isSpeech) {
            lastSpeaker = result.isMe ? 'me' : 'them'
            ctx.classifierConfidence = result.confidence
            ctx.classifierStatus = classifier.status()
            hud.setClassifier({ status: ctx.classifierStatus, confidence: ctx.classifierConfidence })
          }
        },
        onSegment: (seg) => {
          if (ctx.state === AppState.LiveCoaching) {
            // Tag each segment with whoever was loudest during it.
            // Loud = glasses wearer (close mic); quiet = the other person.
            turnManager.ingestSegment(seg, lastSpeaker)
          } else if (ctx.state === AppState.SaveConvo) {
            // Show interim updates in real time; tap-to-confirm uses whatever is shown
            ctx.saveName = seg.text.trim().replace(/[.!?]+$/, '')
            void paint()
          }
        },
        onUtteranceEnd: () => {
          if (ctx.state !== AppState.LiveCoaching) return
          if (lastSpeaker !== 'them') {
            hud.log(`2 s silence — last speaker was ${lastSpeaker}, skipping coaching`)
            return
          }
          hud.log('2 s silence after THEM — firing coaching')
          turnManager.endCurrentTurn()
          void runCoaching()
        },
      })
    }

    try {
      await stt.start()
      hud.setMic('listening')
    } catch (err) {
      hud.log(`STT start failed: ${(err as Error).message}`)
      hud.setMic('error')
      setState(AppState.Idle, c => {
        c.statusMessage = 'Mic failed. Check permissions/connection.'
      })
    }
  }

  /** Fully tears down STT. Call when leaving SaveConvo or abandoning a session. */
  function shutdownSTT() {
    if (stt) {
      try { stt.stop() } catch (err) { hud.log(`stt.stop: ${(err as Error).message}`) }
      stt.dispose()
      stt = null
    }
    hud.setMic('idle')
  }

  async function autoExtractName(transcript: string) {
    if (!transcript.trim()) return
    try {
      const name = await extractContactName(transcript)
      if (ctx.state === AppState.SaveConvo && name) {
        ctx.saveName = name
        hud.log(`extracted name: ${name}`)
        void paint()
      }
    } catch (err) {
      hud.log(`name extraction failed: ${(err as Error).message}`)
    }
  }

  async function doSave() {
    shutdownSTT()
    const person = ctx.saveName.trim()
    const transcript = turnManager.toTranscript().trim()
    if (!person || !transcript) {
      setState(AppState.Idle, c => {
        c.statusMessage = person ? 'Nothing to save.' : 'Saved as unnamed.'
      })
      return
    }
    try {
      await saveConversation(person, transcript)
      hud.log(`saved conversation with ${person}`)
      setState(AppState.Idle, c => {
        c.statusMessage = 'Saved conversation with ' + person + '.'
      })
    } catch (err) {
      hud.log(`save failed: ${(err as Error).message}`)
      setState(AppState.Idle, c => {
        c.statusMessage = 'Save failed - backend offline?'
      })
    }
  }

  async function openContacts() {
    setState(AppState.Retrieval, c => {
      c.contacts = []
      c.contactsCursor = 0
    })
    try {
      const contacts = await listContacts()
      ctx.contacts = contacts
      ctx.contactsCursor = 0
      hud.log(`loaded ${contacts.length} contact(s)`)
      await paint()
    } catch (err) {
      hud.log(`listContacts failed: ${(err as Error).message}`)
      ctx.statusMessage = 'Could not reach backend.'
      setState(AppState.Idle)
    }
  }

  async function openFollowUps() {
    const contact = ctx.contacts[ctx.contactsCursor]
    if (!contact) return
    setState(AppState.FollowUps, c => {
      c.selectedContact = contact.name
      c.followups = []
      c.followupsCursor = 0
    })
    try {
      const followups = await getFollowups(contact.name)
      ctx.followups = followups
      ctx.followupsCursor = 0
      await paint()
    } catch (err) {
      hud.log(`getFollowups failed: ${(err as Error).message}`)
      ctx.followups = ['(failed to generate follow-ups - backend offline?)']
      await paint()
    }
  }

  function handleGesture(g: Gesture) {
    hud.log(`gesture: ${g} (state=${ctx.state})`)
    switch (ctx.state) {
      case AppState.Idle:
        if (g === 'tap') void startLive()
        else if (g === 'double_tap') void openContacts()
        return

      case AppState.LiveCoaching:
        if (g === 'double_tap') {
          hud.log('coaching ended, extracting contact name…')
          const transcript = turnManager.toTranscript()
          setState(AppState.SaveConvo, c => { c.saveName = '' })
          void autoExtractName(transcript)
        }
        return

      case AppState.SaveConvo:
        if (g === 'tap') void doSave()
        else if (g === 'scroll_down' || g === 'scroll_up') {
          shutdownSTT()
          setState(AppState.Idle, c => {
            c.statusMessage = 'Skipped saving.'
          })
        }
        return

      case AppState.Retrieval:
        if (g === 'tap') void openFollowUps()
        else if (g === 'double_tap') setState(AppState.Idle)
        else if (g === 'scroll_down') {
          if (ctx.contacts.length) {
            ctx.contactsCursor = Math.min(
              ctx.contacts.length - 1,
              ctx.contactsCursor + 1,
            )
            void paint()
          }
        } else if (g === 'scroll_up') {
          ctx.contactsCursor = Math.max(0, ctx.contactsCursor - 1)
          void paint()
        }
        return

      case AppState.FollowUps:
        if (g === 'double_tap') {
          setState(AppState.Retrieval)
        } else if (g === 'scroll_down') {
          if (ctx.followups.length) {
            ctx.followupsCursor = Math.min(
              ctx.followups.length - 1,
              ctx.followupsCursor + 1,
            )
            void paint()
          }
        } else if (g === 'scroll_up') {
          ctx.followupsCursor = Math.max(0, ctx.followupsCursor - 1)
          void paint()
        }
        return
    }
  }

}

main().catch(err => {
  console.error('[convo-coach] fatal:', err)
})
