# Convo Coach — Even Realities G2

Real-time conversation assistant for the **Even Realities G2** smart glasses.

Tap your temple touchpad mid-conversation and Convo Coach will:

1. Stream the glasses' mic audio to Deepgram for live transcription.
2. Feed the rolling transcript to an AI coach (Anthropic Claude) that suggests your next move, tone, and tactic in near-real-time.
3. Save the conversation under a contact name so you can pull up AI-generated follow-ups before your next chat with that person.

The glasses only render text containers — all logic runs on the phone WebView + a local Node backend on your machine.

---

## Architecture at a Glance

```
┌──────────────┐   Bluetooth   ┌──────────────────────────┐   HTTPS   ┌──────────────────┐
│ G2 Glasses   │ ◄───────────► │ Phone (Even Realities    │ ◄───────► │ Deepgram         │
│ 576×288 OLED │               │ App + WebView running    │           │ (streaming STT)  │
│ 4-mic array  │               │ this Vite app)           │           └──────────────────┘
└──────────────┘               │                          │   HTTP    ┌──────────────────┐
                               │                          │ ◄───────► │ Local Node server│
                               └──────────────────────────┘           │ + Anthropic API  │
                                                                      └──────────────────┘
```

| Layer            | Folder    | What it does                                                                  |
| ---------------- | --------- | ----------------------------------------------------------------------------- |
| Glasses frontend | `src/`    | Vite + TypeScript web app. Bridges to the G2 via `@evenrealities/even_hub_sdk`. |
| Local backend    | `server/` | Express + Anthropic Claude. Handles coaching prompts, conversation storage, follow-ups. |

The frontend reaches the backend at `VITE_BACKEND_URL` (default `http://localhost:3001`). Because the WebView on your phone has to hit your laptop, both devices must be on the same Wi-Fi.

---

## Features

- **Live coaching** — Tap once in Idle. Mic opens, transcript streams via Deepgram, Claude returns a suggested next line, tone label, and tactic tag.
- **Save conversations** — Double-tap during coaching to stop listening and tag the conversation with a contact name (you can dictate the name). Stored as markdown in `server/data/conversations/<Person>/`.
- **Contacts & follow-ups** — Double-tap from Idle to browse saved contacts. Tap one to get AI-generated follow-up questions based on prior history plus learned facts from `server/data/memory.md`.
- **Dev HUD** — A floating on-screen panel (browser only) mirrors the glasses display, shows mic / bridge / backend status, and streams a log.
- **No-glasses dev mode** — If `EvenAppBridge` doesn't appear within 3s, the app falls back to the browser's `getUserMedia` mic so you can iterate without hardware.

---

## Gestures

All input comes from the G2 temple touchpad (or the R1 ring — same events).

| Screen      | Tap                      | Double tap                  | Swipe up / down        |
| ----------- | ------------------------ | --------------------------- | ---------------------- |
| Idle        | Start live coaching      | Open Contacts (retrieval)   | —                      |
| Live        | —                        | Stop + go to Save screen    | —                      |
| Save        | Confirm save             | —                           | Skip saving → Idle     |
| Retrieval   | Open follow-ups          | Back to Idle                | Move cursor through contacts |
| Follow-ups  | —                        | Back to Retrieval           | Scroll through suggestions  |

State machine lives in [src/state.ts](src/state.ts); gesture routing in [src/main.ts](src/main.ts).

---

## Prerequisites

- **Node** 18+
- **Even Realities App** installed on your phone, paired with G2 glasses
- **Deepgram** API key — [console.deepgram.com](https://console.deepgram.com)
- **Anthropic** API key — [console.anthropic.com](https://console.anthropic.com)
- Your laptop and phone on the **same Wi-Fi network**

### Useful CLIs

```bash
# Install the Even Hub CLI + simulator as dev dependencies (already in package.json)
npm install

# Or install globally if you prefer `evenhub` / `evenhub-simulator` on your PATH
npm install -g @evenrealities/evenhub-cli @evenrealities/evenhub-simulator
```

---

## First-time setup

```bash
# 1. Install frontend deps
npm install

# 2. Install backend deps
cd server && npm install && cd ..
```

### Configure env vars

Frontend — [.env](.env) at the repo root:

```
VITE_DEEPGRAM_API_KEY=<your deepgram api key>
VITE_BACKEND_URL=http://localhost:3001
```

Backend — [server/.env](server/.env):

```
ANTHROPIC_API_KEY=<your anthropic api key>
ANTHROPIC_MODEL=claude-sonnet-4-5-20250929
PORT=3001
```

> The Deepgram key is exposed to the browser (unavoidable with client-side streaming). For anything beyond local/hackathon use, proxy Deepgram through the backend too.

---

## Running it

You always need **two terminals**: one for the backend, one for the Vite dev server.

### Terminal 1 — Backend

```bash
cd server
npm run dev         # tsx watch index.ts on http://localhost:3001
```

Sanity check: `curl http://localhost:3001/api/health` should return `{"ok":true}`.

### Terminal 2 — Frontend

```bash
npm run dev         # vite on http://localhost:5173
```

Now choose how to preview / run:

#### Option A — Browser (no glasses, fastest loop)

Open `http://localhost:5173`. You'll see the Dev HUD. The bridge chip will say `dev-mode` (expected), mic falls back to your laptop mic. Use the HUD buttons to fire gestures.

#### Option B — On-device simulator

```bash
npx evenhub-simulator http://localhost:5173
```

Renders the exact 576×288 glasses canvas. Great for verifying containers don't overflow.

#### Option C — Real glasses via QR sideload

1. Find your laptop's LAN IP (e.g. `192.168.1.100`).
2. Make sure the backend URL in [.env](.env) uses that IP (not `localhost`), otherwise the phone WebView can't reach it:
   ```
   VITE_BACKEND_URL=http://192.168.1.100:3001
   ```
   Restart the Vite dev server after editing.
3. Generate a QR:
   ```bash
   npx evenhub qr --url "http://192.168.1.100:5173"
   # or: npm run qr -- "http://192.168.1.100:5173"
   ```
4. In the **Even Realities App** on your phone → developer / sideload → scan the QR.
5. Put the glasses on. You should see `CONVO COACH | tap to start`. Tap the temple pad to begin.

> If the backend is on a different machine or you want to expose it without changing IPs, run it through `ngrok http 3001` and point `VITE_BACKEND_URL` at the ngrok URL.

---

## Packaging for distribution

```bash
npm run build               # outputs to dist/
npm run pack                # evenhub pack app.json dist -o convo-coach.ehpk
```

Then upload `convo-coach.ehpk` to the Even Hub developer portal (or sideload it directly).

[app.json](app.json) already declares the required permissions:

- `g2-microphone` — capture conversation audio
- `network` (whitelist `*`) — reach Deepgram + your backend

---

## Project layout

```
even-g2/
├── app.json                 # Even Hub manifest (package ID, permissions, version)
├── index.html               # Vite entry
├── vite.config.ts
├── .env                     # Deepgram key + backend URL (git-ignore this!)
├── src/
│   ├── main.ts              # Bridge init, gesture routing, state transitions
│   ├── state.ts             # AppState enum, AppContext, gesture mapping
│   ├── stt.ts               # Deepgram WebSocket + glasses audio pipe + browser fallback
│   ├── backend-client.ts    # Fetch wrappers for the Node server
│   ├── display.ts           # Glasses text-layout helpers
│   ├── hud.ts               # Browser dev HUD (mic / bridge / backend / log)
│   └── screens/
│       ├── idle.ts          # “Tap to start” screen
│       ├── live.ts          # Transcript + AI suggestion + tone/tactic
│       ├── save.ts          # Name-this-conversation screen
│       ├── retrieval.ts     # Contacts list
│       └── followups.ts     # AI follow-ups per contact
├── server/
│   ├── index.ts             # Express app, /api routes
│   ├── coach.ts             # Claude prompts: coaching, summary, follow-ups, fact extraction
│   ├── storage.ts           # Markdown-on-disk persistence
│   ├── .env                 # Anthropic key + model + port (git-ignore this!)
│   └── data/
│       ├── memory.md        # Learned facts about YOU, appended across sessions
│       ├── user.md          # Static profile info (optional, edit manually)
│       └── conversations/   # <Person>/<timestamp>.md entries
└── wireframe.html           # Original HTML mockups of the 4 glasses screens
```

---

## Backend API (reference)

Base URL: `http://localhost:3001`.

| Method | Path                        | Body / params                              | Returns                                            |
| ------ | --------------------------- | ------------------------------------------ | -------------------------------------------------- |
| GET    | `/api/health`               | —                                          | `{ ok: true }`                                     |
| POST   | `/api/coach`                | `{ transcript, conversationSoFar? }`       | `{ suggestion, tone, tactic }`                     |
| POST   | `/api/conversations`        | `{ person, transcript }`                   | `{ ok: true, summary }` (also updates `memory.md`) |
| GET    | `/api/contacts`             | —                                          | `{ contacts: [{ name, lastDate, count }] }`        |
| GET    | `/api/followups/:person`    | —                                          | `{ followups: string[] }`                          |

The frontend's [src/backend-client.ts](src/backend-client.ts) wraps all of these.

---

## Troubleshooting

- **HUD shows `backend error`** — Either the Node server isn't running, or your phone is hitting `localhost` instead of your LAN IP. See Option C above.
- **Mic chip stuck on `idle` after tap** — Deepgram key missing or invalid. Check browser devtools console / HUD log.
- **`coaching failed` in live view** — Backend can't reach Anthropic. Verify `server/.env` and look at the backend terminal for the Anthropic error.
- **Bridge timeout in dev-mode** — Expected when opening directly in a desktop browser; the WebView bridge only exists inside the Even Realities App or simulator.
- **Container oversize error** — `createStartUpPageContainer` returned `2`. Something exceeded 1,000 chars. Live transcript is clipped to the last 1,500 chars before rendering — shouldn't normally happen.
- **Packaged `.ehpk` rejected** — Check [app.json](app.json): `package_id` must be reverse-DNS (lowercase, no hyphens), `version` must be strict semver, and `permissions` must be an array of objects, not a map.

---

## Credits & References

- Even Hub SDK docs — <https://hub.evenrealities.com/docs>
- SDK npm — [`@evenrealities/even_hub_sdk`](https://www.npmjs.com/package/@evenrealities/even_hub_sdk)
- G2 community notes — <https://github.com/nickustinov/even-g2-notes>
- Proven STT-on-G2 pattern — <https://github.com/nickustinov/stt-even-g2>
- Deepgram streaming API — <https://developers.deepgram.com/reference/streaming>
- Anthropic Messages API — <https://docs.anthropic.com/en/api/messages>
