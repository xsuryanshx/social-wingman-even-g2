# Test Suite Design — Convo Coach (Even G2)

## Overview

A full test suite for the Convo Coach app covering pure logic, backend API routes, and frontend fetch wrappers. No hardware or live API keys required — all external dependencies are mocked.

---

## Framework

**Vitest** (single framework for both `src/` and `server/`).

- Native ESM support (server uses `"type": "module"`)
- Built-in fake timers — critical for `TurnGate`'s `setTimeout` logic
- `vi.mock` / `vi.stubGlobal` for Anthropic SDK and `fetch`
- Single `vitest.workspace.ts` at the repo root
- `supertest` added as a dev dep to `server/` for Express route integration tests

**Commands:**
```bash
npm test                       # all tests
npm test --project frontend    # src/ only
npm test --project server      # server/ only
```

---

## File Layout

```
src/__tests__/
  audio-features.test.ts      # computeRMS, computeRMSDb, YIN pitch, spectral centroid, mean/median/stddev
  turn-manager.test.ts        # turn creation, speaker flip, interim tracking, toTranscript
  turn-gate.test.ts           # 2s silence timer, me-quiet guard, re-arm (fake timers)
  state.test.ts               # gestureFromEvent, createContext defaults
  speaker-classifier.test.ts  # LoudnessClassifier warmup/peak, FingerprintClassifier z-score
  backend-client.test.ts      # fetch wrapper shapes, error surfacing (fetch mocked via vi.stubGlobal)

server/__tests__/
  storage.test.ts             # slugify, saveConversation, getConversations, listContacts (temp dir)
  sanitize-turns.test.ts      # sanitizeTurns edge cases: empty, bad types, unknown speaker
  api.test.ts                 # Express routes via supertest (all 5 routes)
```

---

## Mocking Strategy

| Dependency | Approach |
|---|---|
| `@anthropic-ai/sdk` | `vi.mock('@anthropic-ai/sdk')` — stub `messages.create` returning a shaped fixture |
| `fetch` (backend-client) | `vi.stubGlobal('fetch', vi.fn())` per test group |
| File system (storage) | Real fs pointed at `os.tmpdir()` via `DATA_DIR` env override; cleaned in `afterEach` |
| `setTimeout` (turn-gate) | `vi.useFakeTimers()` + `vi.advanceTimersByTime()` |
| `ANTHROPIC_API_KEY` | `process.env.ANTHROPIC_API_KEY = 'sk-test-key'` in `beforeAll` |
| `VITE_BACKEND_URL` | `import.meta.env` stubbed via Vitest `define` in workspace config |

---

## Claims Tested

### Audio features (`src/audio-features.ts`)
- `computeRMS` of all-zero PCM → `0`
- `computeRMS` of full-scale sine → near `0.707`
- `computeRMSDb` of silence (rms ≤ 1e-6) → `-120`
- `computeRMSDb` of full-scale signal → near `0` dBFS
- `computePitchYIN` on a 200 Hz sine at 16 kHz → near `200`
- `computePitchYIN` on white noise → `0` (no clear pitch)
- `computeSpectralCentroid` on a low-frequency tone < high-frequency tone
- `median` of odd-length array → middle value
- `median` of even-length array → average of two middles
- `mean` and `stddev` math correctness

### Turn manager (`src/turn-manager.ts`)
- `ingestWord` final word → appended to `text`
- `ingestWord` interim word → stored in `interim`, not `text`
- Interim keeps longest seen (Deepgram revision behavior)
- Speaker flip on final word ends current turn and starts new one
- `unknown` speaker upgrades to known on next word
- `endCurrentTurn` flushes interim into text
- `toTranscript` formats `ME:`, `THEM:`, `SPK?:` labels correctly
- `reset` clears all turns
- `restoreFromCompaction` re-hydrates turns with correct `nextId`

### Turn gate (`src/turn-gate.ts`)
- `onThemTurnStarted` fires on first them-frame after re-arm
- `onThemTurnEnded` fires exactly once, 2s after last them-frame
- Does NOT fire if user is still speaking (me-quiet guard)
- Re-arms after fire — second them-turn produces a second fire
- `reset` cancels pending timer

### State (`src/state.ts`)
- `gestureFromEvent(CLICK_EVENT)` → `'tap'`
- `gestureFromEvent(DOUBLE_CLICK_EVENT)` → `'double_tap'`
- `gestureFromEvent(SCROLL_TOP_EVENT)` → `'scroll_up'`
- `gestureFromEvent(SCROLL_BOTTOM_EVENT)` → `'scroll_down'`
- `gestureFromEvent(undefined)` → `null`
- `createContext()` returns all expected fields with correct defaults

### Speaker classifier (`src/speaker-classifier.ts`)
- `LoudnessClassifier` during warmup → `isMe=true`, `confidence=0.3`
- After warmup, frame within GAP_DB of peak → `isMe=true`
- After warmup, frame far below peak → `isMe=false`
- `FingerprintClassifier` with no fingerprint → `isMe=false`, `confidence=0`
- `FingerprintClassifier` with matching fingerprint → `confidence >= 0.5`, `isMe=true`
- `FingerprintClassifier` with mismatched fingerprint → `isMe=false`
- `createClassifier('loudness', null)` → `LoudnessClassifier`
- `createClassifier('fingerprint', fp)` → `FingerprintClassifier`

### Backend client (`src/backend-client.ts`)
- `requestCoaching` sends `POST /api/coach` with correct body; returns typed response
- `compactContext` sends `POST /api/compact`
- `saveConversation` sends `POST /api/conversations`
- `listContacts` unwraps `data.contacts`
- `getFollowups` URL-encodes person name
- All wrappers throw on non-2xx response with message including status code

### Storage (`server/storage.ts`)
- `saveConversation` writes a JSON file under the correct slug path
- `getConversations` reads back records matching the person (case-insensitive)
- `getConversations` returns records sorted by date ascending
- `listContacts` aggregates count and picks latest date per contact
- `appendMemory` appends dated bullet lines to `memory.md`
- `readUserMemory` concatenates `user.md` and `memory.md`

### Sanitize turns (`server/index.ts` — `sanitizeTurns`)
- Empty array → `[]`
- Non-array input → `[]`
- Turns with blank text are filtered out
- Speaker defaults to `'unknown'` for unrecognized values
- Valid `me`/`them` speakers are preserved

### Backend API routes (`server/index.ts`)
- `GET /api/health` → `{ ok: true }`
- `POST /api/coach` with no body → `400`
- `POST /api/coach` with valid `recentTurns` → `200` with `{ heard, pointers, tone }`
- `POST /api/compact` with no `oldTurns` → returns `previousSummary` unchanged
- `POST /api/compact` with turns → calls Claude, returns `{ summary }`
- `POST /api/conversations` missing `person` → `400`
- `POST /api/conversations` missing `transcript` → `400`
- `POST /api/conversations` valid → `200` with `{ ok: true, summary }`
- `GET /api/contacts` → `200` with `{ contacts: [...] }`
- `GET /api/followups/:person` with no saved conversations → returns placeholder string
- `GET /api/followups/:person` with conversations → calls Claude, returns `{ followups }`

---

## Configuration Files to Create

| File | Purpose |
|---|---|
| `vitest.workspace.ts` | Workspace config with `frontend` and `server` projects |
| `vitest.config.ts` (server) | Server-specific config: node env, `server/__tests__/**` |
| `server/package.json` | Add `vitest`, `supertest`, `@types/supertest` to devDeps |
| Root `package.json` | Add `"test": "vitest"` script and `vitest` dev dep |

---

## Out of Scope

- `src/stt.ts` — Deepgram WebSocket; requires live network
- `src/main.ts` — bridge init and gesture routing; requires Even Hub SDK runtime
- `src/screens/*.ts` — glasses display rendering; requires hardware
- `src/hud.ts` — browser-only dev panel
- `src/enrollment.ts` — mic capture flow
- `server/coach.ts` prompt quality — LLM output is non-deterministic; we only test structure
