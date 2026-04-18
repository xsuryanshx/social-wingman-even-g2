import type { AppContext } from '../state'
import type { ScreenFrame } from './idle'
import {
  buildFooter,
  buildHeader,
  DIVIDER,
  indent,
  truncate,
  wordWrap,
} from '../display'

export function renderLive(ctx: AppContext): ScreenFrame {
  const turnLabel =
    ctx.turnOwner === 'me' ? 'YOUR TURN' :
    ctx.turnOwner === 'them' ? 'THEIR TURN' :
    'LISTENING'
  const header = buildHeader('LIVE', turnLabel)

  // Show the most recent turn (any speaker) — we no longer classify me/them
  const lastTurn = ctx.turns.length > 0 ? ctx.turns[ctx.turns.length - 1] : null
  const curText = lastTurn ? joinText(lastTurn.text, lastTurn.interim) : ''
  const transcriptBlock = curText
    ? indent(wordWrap(truncate(curText, 180)).slice(-2))
    : '  (waiting for someone to speak…)'

  const pointerLines = ctx.pointers.length
    ? ctx.pointers
        .slice(0, 3)
        .flatMap(p => wordWrap(`• ${p}`).map((l, i) => (i === 0 ? l : `  ${l}`)))
    : ['(waiting for their turn to end…)']
  const pointersBlock = indent(pointerLines.slice(0, 4))

  const toneLine = ctx.liveTone ? `  tone · ${ctx.liveTone}` : ''

  const body = [
    '  TRANSCRIPT',
    transcriptBlock,
    DIVIDER,
    '  POINTERS',
    pointersBlock,
    toneLine,
    buildFooter('double-tap: end + save'),
  ]
    .filter(line => line !== '')
    .join('\n')

  return { header, body }
}


function joinText(finalText: string, interim: string): string {
  if (!finalText && !interim) return ''
  if (!interim) return finalText
  if (!finalText) return interim
  return `${finalText} ${interim}`
}
