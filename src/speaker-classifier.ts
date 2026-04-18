import { computeRMSDb } from './audio-features'

export interface ClassifyResult {
  /** True when this audio frame is (probably) the wearer. */
  isMe: boolean
  /** 0..1 — how confident we are about the isMe label. */
  confidence: number
  /** Whether the frame contained voiced energy at all. */
  isSpeech: boolean
}

/** Frames below this dBFS are treated as silence/room noise. */
const SPEECH_FLOOR_DB = -55

/**
 * Two-speaker distance heuristic. No enrollment, no state the user has to
 * manage — the classifier watches the running peak loudness and treats
 * anything within GAP_DB of that peak as the wearer. Softer speech is
 * the other person.
 *
 * After WARMUP_FRAMES of voiced audio we start making real calls;
 * before that we provisionally say "me" with low confidence so early
 * words don't all get dumped into an "unknown" turn.
 */
export class LoudnessClassifier {
  private peakDb = -120
  private frameCount = 0

  private static readonly GAP_DB = 9
  private static readonly WARMUP_FRAMES = 8
  /** EMA factor for the rolling peak, so it slowly tracks level drift. */
  private static readonly PEAK_DRIFT = 0.005

  feedFrame(pcm: Float32Array): void {
    const db = computeRMSDb(pcm)
    if (db <= SPEECH_FLOOR_DB) return
    if (db > this.peakDb) this.peakDb = db
    this.peakDb = this.peakDb * (1 - LoudnessClassifier.PEAK_DRIFT) + db * LoudnessClassifier.PEAK_DRIFT
    this.frameCount++
  }

  classifyFrame(pcm: Float32Array): ClassifyResult {
    const db = computeRMSDb(pcm)
    const isSpeech = db > SPEECH_FLOOR_DB
    if (!isSpeech) return { isMe: false, confidence: 0, isSpeech: false }

    if (this.frameCount < LoudnessClassifier.WARMUP_FRAMES) {
      return { isMe: true, confidence: 0.3, isSpeech: true }
    }

    const gap = this.peakDb - db
    const isMe = gap <= LoudnessClassifier.GAP_DB
    const span = LoudnessClassifier.GAP_DB * 2
    const confidence = Math.max(0.1, Math.min(1, 1 - gap / span))
    return { isMe, confidence, isSpeech: true }
  }

  status(): string {
    if (this.peakDb <= -119) return 'waiting for speech'
    return `peak ${this.peakDb.toFixed(1)} dB`
  }

  reset(): void {
    this.peakDb = -120
    this.frameCount = 0
  }
}
