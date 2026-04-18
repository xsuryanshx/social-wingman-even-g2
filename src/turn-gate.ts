/**
 * Decides when a "them turn" is actually over so we can fire coaching
 * exactly once per turn.
 *
 * Rule (consumer-visible):
 *   • Coach fires 2 s after the other person last made voiced audio,
 *     but only if the user has also been quiet for ≥ 300 ms at that
 *     instant (so we don't stomp the pointers while the user is
 *     formulating their reply).
 *   • Re-arms when we see another "them" frame — i.e. one fire per
 *     actual conversational beat, regardless of micro-pauses.
 */

export interface TurnGateFrame {
  timeMs: number
  isMe: boolean
  isSpeech: boolean
}

export interface TurnGateConfig {
  /** Silence after a "them" frame that counts as the end of their turn. */
  themSilenceMs?: number
  /** Minimum time since the user's last voiced frame before we'll fire. */
  meQuietMs?: number
}

export interface TurnGateHandlers {
  /**
   * Fires once per them-turn, `themSilenceMs` after the last them-frame,
   * once the user is also quiet.
   */
  onThemTurnEnded?: () => void
  /**
   * Fires the first time a them-frame is seen after we last re-armed.
   * Useful for HUD status + to clear stale pointer-paint deferrals.
   */
  onThemTurnStarted?: () => void
}

export class TurnGate {
  private themSilenceMs: number
  private meQuietMs: number
  private handlers: TurnGateHandlers

  private lastThemSpeechAt = 0
  private lastMeSpeechAt = 0
  private inThemTurn = false
  private firedForThisTurn = false
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(cfg: TurnGateConfig & TurnGateHandlers = {}) {
    this.themSilenceMs = cfg.themSilenceMs ?? 2000
    this.meQuietMs = cfg.meQuietMs ?? 2000
    this.handlers = { onThemTurnEnded: cfg.onThemTurnEnded, onThemTurnStarted: cfg.onThemTurnStarted }
  }

  feedFrame(f: TurnGateFrame): void {
    if (!f.isSpeech) {
      this.maybeScheduleFire(f.timeMs)
      return
    }

    if (f.isMe) {
      this.lastMeSpeechAt = f.timeMs
    } else {
      this.lastThemSpeechAt = f.timeMs
      if (!this.inThemTurn) {
        this.inThemTurn = true
        this.firedForThisTurn = false
        this.handlers.onThemTurnStarted?.()
      }
    }

    this.maybeScheduleFire(f.timeMs)
  }

  /** Drop any pending timer; useful when the user leaves live mode. */
  reset(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.lastThemSpeechAt = 0
    this.lastMeSpeechAt = 0
    this.inThemTurn = false
    this.firedForThisTurn = false
  }

  private maybeScheduleFire(nowMs: number): void {
    if (!this.inThemTurn || this.firedForThisTurn) return
    const themSilentFor = nowMs - this.lastThemSpeechAt
    if (themSilentFor < 0) return

    // Time until both conditions will be satisfied (conservatively).
    const meQuietFor = nowMs - this.lastMeSpeechAt
    const msUntilThem = Math.max(0, this.themSilenceMs - themSilentFor)
    const msUntilMe = Math.max(0, this.meQuietMs - meQuietFor)
    const wait = Math.max(msUntilThem, msUntilMe)

    if (this.timer) clearTimeout(this.timer)
    if (wait === 0) {
      this.fire()
    } else {
      this.timer = setTimeout(() => this.tickCheck(), wait)
    }
  }

  private tickCheck(): void {
    this.timer = null
    if (!this.inThemTurn || this.firedForThisTurn) return
    const now = Date.now()
    const themSilentFor = now - this.lastThemSpeechAt
    const meQuietFor = now - this.lastMeSpeechAt
    if (themSilentFor >= this.themSilenceMs && meQuietFor >= this.meQuietMs) {
      this.fire()
    } else {
      // Conditions shifted (e.g. the user is still speaking) — reschedule.
      const msUntilThem = Math.max(0, this.themSilenceMs - themSilentFor)
      const msUntilMe = Math.max(0, this.meQuietMs - meQuietFor)
      const wait = Math.max(msUntilThem, msUntilMe, 50)
      this.timer = setTimeout(() => this.tickCheck(), wait)
    }
  }

  private fire(): void {
    this.firedForThisTurn = true
    this.inThemTurn = false
    this.handlers.onThemTurnEnded?.()
  }
}
