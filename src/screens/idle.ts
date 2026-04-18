import type { AppContext } from '../state'
import { buildHeader, buildFooter, DIVIDER, indent, wordWrap } from '../display'

export interface ScreenFrame {
  header: string
  body: string
}

export function renderIdle(ctx: AppContext): ScreenFrame {
  const header = buildHeader('CONVO COACH', 'READY')

  const status = ctx.statusMessage || 'Ready to listen'
  const bodyLines = [
    '',
    '  Convo Coach is standing by.',
    DIVIDER,
    '',
    indent(wordWrap(status)),
    '',
    '',
    buildFooter('tap: listen   double-tap: contacts'),
  ]

  return { header, body: bodyLines.join('\n') }
}
