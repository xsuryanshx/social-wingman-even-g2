import type { AppContext } from '../state'
import type { ScreenFrame } from './idle'
import {
  buildHeader,
  buildFooter,
  DIVIDER,
  shortDate,
  truncate,
} from '../display'

const VISIBLE_ROWS = 5

export function renderRetrieval(ctx: AppContext): ScreenFrame {
  const header = buildHeader('CONVERSATIONS', `${ctx.contacts.length} PEOPLE`)

  if (ctx.contacts.length === 0) {
    const body = [
      '',
      '  No saved conversations yet.',
      DIVIDER,
      '',
      '  Start a conversation from',
      '  the Idle screen to build',
      '  your contact history.',
      buildFooter('double-tap: back'),
    ].join('\n')
    return { header, body }
  }

  const cursor = Math.min(ctx.contactsCursor, ctx.contacts.length - 1)
  const start = Math.max(0, Math.min(cursor - 2, ctx.contacts.length - VISIBLE_ROWS))
  const end = Math.min(ctx.contacts.length, start + VISIBLE_ROWS)

  const rows: string[] = []
  for (let i = start; i < end; i++) {
    const c = ctx.contacts[i]
    const marker = i === cursor ? '>' : ' '
    const name = truncate(c.name, 18).padEnd(20, ' ')
    const meta = `${c.count}x · ${shortDate(c.lastDate)}`
    rows.push(`  ${marker} ${name}${meta}`)
  }

  while (rows.length < VISIBLE_ROWS) rows.push('')

  const body = [
    ...rows,
    DIVIDER,
    buildFooter('scroll: move   tap: open   double-tap: back'),
  ].join('\n')

  return { header, body }
}
