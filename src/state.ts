import { OsEventTypeList } from '@evenrealities/even_hub_sdk'
import type { Turn } from './turn-manager'

export enum AppState {
  Idle = 'idle',
  LiveCoaching = 'live',
  SaveConvo = 'save',
  Retrieval = 'retrieval',
  FollowUps = 'followups',
}

export type Gesture =
  | 'tap'
  | 'double_tap'
  | 'scroll_up'
  | 'scroll_down'

export function gestureFromEvent(eventType: OsEventTypeList | undefined): Gesture | null {
  switch (eventType) {
    case OsEventTypeList.CLICK_EVENT:
      return 'tap'
    case OsEventTypeList.DOUBLE_CLICK_EVENT:
      return 'double_tap'
    case OsEventTypeList.SCROLL_TOP_EVENT:
      return 'scroll_up'
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      return 'scroll_down'
    default:
      return null
  }
}

/**
 * Runtime state bundle that rides alongside the high-level `AppState`.
 * Screens mutate the pieces they care about; `main.ts` owns the instance.
 */
export interface AppContext {
  state: AppState

  // Live coaching
  turns: Turn[]
  /** Stable pointers — only refreshed on a THEM turn-end + 2s silence. */
  pointers: string[]
  liveTone: string
  liveSummary: string
  turnOwner: 'them' | 'me' | 'unknown'
  /** Most recent classifier confidence, 0..1. */
  classifierConfidence: number
  classifierStatus: string
  pointersUpdatedAt: number
  /** Coach response that arrived while ME was still speaking — held until ME pauses. */
  pendingPointers: { pointers: string[]; tone: string } | null

  // Save flow
  saveName: string

  // Contacts / follow-ups
  contacts: Array<{ name: string; lastDate: string; count: number }>
  contactsCursor: number
  selectedContact: string | null
  followups: string[]
  followupsCursor: number

  statusMessage: string
}

export function createContext(): AppContext {
  return {
    state: AppState.Idle,
    turns: [],
    pointers: [],
    liveTone: '',
    liveSummary: '',
    turnOwner: 'unknown',
    classifierConfidence: 0,
    classifierStatus: '',
    pointersUpdatedAt: 0,
    pendingPointers: null,
    saveName: '',
    contacts: [],
    contactsCursor: 0,
    selectedContact: null,
    followups: [],
    followupsCursor: 0,
    statusMessage: '',
  }
}
