import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'
import {
  STTEngine,
  GlassBridgeSource,
  MicrophoneSource,
  type AudioSource,
  type STTState,
  type STTTranscript,
} from 'even-toolkit/stt'

/**
 * Thin wrapper around even-toolkit's STTEngine (configured for Deepgram).
 *
 * Audio path: glasses mic (GlassBridgeSource) or browser mic → STTEngine → Deepgram.
 * Turn detection: `onUtteranceEnd` fires 2 s after the last final Deepgram segment,
 * which is used as the coaching trigger instead of local speaker classification.
 */

export type STTSource = 'glass-bridge' | 'microphone'
export type STTStatus = 'idle' | 'loading' | 'listening' | 'error'

export interface STTSegment {
  text: string
  isFinal: boolean
}

export interface STTHandlers {
  onSegment?: (seg: STTSegment) => void
  /** Fires 2 s after the last final transcript — use as the coaching trigger. */
  onUtteranceEnd?: () => void
  onState?: (s: STTStatus) => void
  onError?: (msg: string) => void
  /** Raw PCM frames from the mic, before they go to Deepgram. Use for local classification. */
  onAudioFrame?: (pcm: Float32Array, sampleRate: number) => void
}

export function installGlassBridgeShim(sdkBridge: EvenAppBridge): void {
  ;(window as any).__evenBridge = {
    rawBridge: sdkBridge,
    onEvent: (cb: (event: any) => void) => sdkBridge.onEvenHubEvent(cb),
  }
}

const TARGET_SAMPLE_RATE = 16000
const UTTERANCE_END_MS = 2000

function mapState(s: STTState): STTStatus {
  switch (s) {
    case 'listening': return 'listening'
    case 'loading': return 'loading'
    case 'error': return 'error'
    default: return 'idle'
  }
}

export class StreamingSTT {
  private engine: STTEngine | null = null
  private handlers: STTHandlers = {}
  private stopped = false
  private utteranceTimer: ReturnType<typeof setTimeout> | null = null
  private audioUnsub: (() => void) | null = null

  constructor(
    private opts: {
      apiKey: string
      source: STTSource
      language?: string
    },
  ) {}

  on(h: STTHandlers): void {
    this.handlers = { ...this.handlers, ...h }
  }

  async start(): Promise<void> {
    if (!this.opts.apiKey || this.opts.apiKey.startsWith('your-')) {
      const msg = 'VITE_DEEPGRAM_API_KEY is not set — add a real key to .env'
      this.handlers.onError?.(msg)
      this.handlers.onState?.('error')
      throw new Error(msg)
    }

    this.stopped = false

    const source: AudioSource = this.opts.source === 'glass-bridge'
      ? new GlassBridgeSource()
      : new MicrophoneSource()

    // Fan audio frames out to whoever wants them (e.g. the loudness classifier).
    // The STTEngine also subscribes internally — both listeners receive the same PCM.
    if (this.handlers.onAudioFrame) {
      this.audioUnsub = source.onAudioData((pcm, sampleRate) => {
        if (!this.stopped) this.handlers.onAudioFrame?.(pcm, sampleRate)
      })
    }

    this.engine = new STTEngine({
      provider: 'deepgram',
      source,
      apiKey: this.opts.apiKey,
      language: this.opts.language ?? 'en',
      mode: 'streaming',
      continuous: true,
      vad: false,
      sampleRate: TARGET_SAMPLE_RATE,
    })

    this.engine.onTranscript((t: STTTranscript) => {
      if (this.stopped) return
      const text = (t.text ?? '').trim()
      if (!text) return
      const isFinal = !!t.isFinal
      this.handlers.onSegment?.({ text, isFinal })

      if (isFinal) {
        // Reset the 2-second utterance-end timer on every final word.
        if (this.utteranceTimer) clearTimeout(this.utteranceTimer)
        this.utteranceTimer = setTimeout(() => {
          this.utteranceTimer = null
          if (!this.stopped) this.handlers.onUtteranceEnd?.()
        }, UTTERANCE_END_MS)
      }
    })

    this.engine.onStateChange(s => {
      if (this.stopped) return
      this.handlers.onState?.(mapState(s))
    })

    this.engine.onError(e => {
      if (this.stopped) return
      this.handlers.onError?.(e.message)
    })

    try {
      await this.engine.start()
    } catch (err) {
      const msg = (err as Error).message || 'stt engine failed to start'
      this.handlers.onError?.(msg)
      this.handlers.onState?.('error')
      this.cleanup()
      throw err
    }
  }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    if (this.utteranceTimer) {
      clearTimeout(this.utteranceTimer)
      this.utteranceTimer = null
    }
    try { this.audioUnsub?.() } catch {}
    this.audioUnsub = null
    try { this.engine?.stop() } catch {}
    this.handlers.onState?.('idle')
  }

  dispose(): void {
    this.stop()
    this.cleanup()
    this.handlers = {}
  }

  private cleanup(): void {
    try { this.engine?.dispose() } catch {}
    this.engine = null
  }
}
