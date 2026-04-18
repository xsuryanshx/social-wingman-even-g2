/**
 * In-page developer HUD that mirrors the glasses display and lets you
 * exercise gestures + see status without needing the simulator window.
 */

import type { Gesture } from './state'

export interface HudHandlers {
  onGesture: (g: Gesture) => void
}

export type BridgeStatus = 'waiting' | 'connected' | 'dev-mode'
export type BackendStatus = 'unknown' | 'ok' | 'error'
export type MicStatus = 'idle' | 'listening' | 'error'
export type TurnOwner = 'them' | 'me' | 'unknown'

export interface HudFrame {
  header: string
  body: string
}

export interface ClassifierHudState {
  status: string
  confidence: number
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  children: (HTMLElement | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue
    if (k === 'class') node.className = v
    else if (k === 'text') node.textContent = v
    else node.setAttribute(k, v)
  }
  for (const c of children) {
    if (typeof c === 'string') node.append(document.createTextNode(c))
    else node.append(c)
  }
  return node
}

export class Hud {
  private headerEl: HTMLElement
  private bodyEl: HTMLElement
  private bridgeChip: HTMLElement
  private backendChip: HTMLElement
  private micChip: HTMLElement
  private stateChip: HTMLElement
  private turnChip: HTMLElement
  private logEl: HTMLElement
  private envEl: HTMLElement

  private classifierStatusEl: HTMLElement
  private confidenceBar: HTMLElement

  private logs: string[] = []

  constructor(root: HTMLElement, handlers: HudHandlers) {
    while (root.firstChild) root.removeChild(root.firstChild)

    this.headerEl = el('div', { class: 'glass-header' })
    this.bodyEl = el('div', { class: 'glass-body' })
    this.bridgeChip = el('span', { class: 'chip', 'data-chip': 'bridge', text: 'bridge: waiting' })
    this.backendChip = el('span', { class: 'chip', 'data-chip': 'backend', text: 'backend: ?' })
    this.micChip = el('span', { class: 'chip', 'data-chip': 'mic', text: 'mic: idle' })
    this.stateChip = el('span', { class: 'chip', 'data-chip': 'state', text: 'state: idle' })
    this.turnChip = el('span', { class: 'chip', 'data-chip': 'turn', text: 'turn: —' })
    this.logEl = el('div', { class: 'log-box' })
    this.envEl = el('pre', { class: 'env-box' })

    const topbar = el('header', { class: 'hud-topbar' }, [
      el('div', { class: 'hud-brand' }, [
        el('span', { class: 'hud-dot' }),
        el('span', { text: 'Convo Coach · Dev HUD' }),
      ]),
      el('div', { class: 'hud-chips' }, [
        this.bridgeChip,
        this.backendChip,
        this.micChip,
        this.stateChip,
        this.turnChip,
      ]),
    ])

    const glass = el('div', { class: 'glass', role: 'img', 'aria-label': 'Glasses display preview' }, [
      this.headerEl,
      this.bodyEl,
    ])

    const glassWrap = el('section', { class: 'glass-wrap' }, [
      glass,
      el('div', { class: 'glass-caption', text: '576 × 288 · simulated glasses display' }),
    ])

    const gestures: Gesture[] = ['tap', 'double_tap', 'scroll_up', 'scroll_down']
    const gestureLabels: Record<Gesture, string> = {
      tap: 'Tap',
      double_tap: 'Double tap',
      scroll_up: '▲ Scroll up',
      scroll_down: '▼ Scroll down',
    }
    const gestureGrid = el('div', { class: 'btn-grid' })
    for (const g of gestures) {
      const btn = el('button', { 'data-gesture': g, text: gestureLabels[g] })
      btn.addEventListener('click', () => handlers.onGesture(g))
      gestureGrid.append(btn)
    }

    const gesturePanel = el('div', { class: 'panel' }, [
      el('h3', { text: 'Gestures' }),
      gestureGrid,
      el('p', { class: 'hint', text: 'From Idle: Tap → start listening · Double tap → contacts. From Live: Double tap → save. From Save: Tap → confirm.' }),
    ])

    this.classifierStatusEl = el('p', { class: 'hint', text: 'waiting for speech' })
    this.confidenceBar = el('div', { class: 'conf-fill' })
    const confidenceWrap = el('div', { class: 'conf-bar' }, [this.confidenceBar])

    const classifierPanel = el('div', { class: 'panel' }, [
      el('h3', { text: 'Speaker detection' }),
      el('div', { class: 'conf-row' }, [
        el('span', { class: 'conf-label', text: 'me confidence' }),
        confidenceWrap,
      ]),
      this.classifierStatusEl,
      el('p', { class: 'hint', text: 'Two-speaker distance heuristic: the loudest voice on the glasses mic is you, anything quieter is them. No setup needed.' }),
    ])

    const configPanel = el('div', { class: 'panel' }, [
      el('h3', { text: 'Config' }),
      this.envEl,
      el('p', { class: 'hint', text: 'Edit .env for the Deepgram key + backend URL, and server/.env for the Anthropic key. Restart dev servers after editing.' }),
    ])

    const logPanel = el('div', { class: 'panel' }, [
      el('h3', { text: 'Log' }),
      this.logEl,
    ])

    const side = el('aside', { class: 'hud-side' }, [gesturePanel, classifierPanel, configPanel, logPanel])
    const main = el('main', { class: 'hud-main' }, [glassWrap, side])

    root.append(el('div', { class: 'hud-shell' }, [topbar, main]))
  }

  paint(frame: HudFrame) {
    this.headerEl.textContent = frame.header
    this.bodyEl.textContent = frame.body
  }

  setBridge(status: BridgeStatus) {
    this.bridgeChip.textContent = `bridge: ${status}`
    this.bridgeChip.setAttribute('data-status', status)
  }

  setBackend(status: BackendStatus) {
    this.backendChip.textContent = `backend: ${status}`
    this.backendChip.setAttribute('data-status', status)
  }

  setMic(status: MicStatus) {
    this.micChip.textContent = `mic: ${status}`
    this.micChip.setAttribute('data-status', status)
  }

  setState(state: string) {
    this.stateChip.textContent = `state: ${state}`
  }

  setTurn(owner: TurnOwner) {
    const label = owner === 'me' ? 'you' : owner === 'them' ? 'them' : '—'
    this.turnChip.textContent = `turn: ${label}`
    this.turnChip.setAttribute('data-status', owner)
  }

  setClassifier(v: ClassifierHudState) {
    this.classifierStatusEl.textContent = v.status || 'waiting for speech'
    const pct = Math.max(0, Math.min(1, v.confidence)) * 100
    this.confidenceBar.style.width = `${pct.toFixed(0)}%`
  }

  setEnv(entries: Record<string, string>) {
    this.envEl.textContent = Object.entries(entries)
      .map(([k, v]) => `${k.padEnd(20, ' ')} ${v}`)
      .join('\n')
  }

  log(msg: string) {
    const stamp = new Date().toLocaleTimeString('en-US', { hour12: false })
    this.logs.unshift(`[${stamp}] ${msg}`)
    this.logs = this.logs.slice(0, 40)
    this.logEl.textContent = this.logs.join('\n')
  }
}

export function mountHud(handlers: HudHandlers): Hud {
  const root = document.getElementById('app') ?? document.body
  return new Hud(root, handlers)
}
