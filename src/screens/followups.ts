import type { AppContext } from '../state'
import type { ScreenFrame } from './idle'
import { buildHeader, buildFooter, DIVIDER, wordWrap } from '../display'

export function renderFollowUps(ctx: AppContext): ScreenFrame {
  const title = (ctx.selectedContact || 'FOLLOW-UPS').toUpperCase()
  const header = buildHeader(title, 'FOLLOW-UPS')

  if (ctx.followups.length === 0) {
    const body = [
      '',
      '  (no follow-ups yet…)',
      DIVIDER,
      '',
      '  Generating suggestions from',
      '  your past conversations.',
      '',
      buildFooter('double-tap: back'),
    ].join('\n')
    return { header, body }
  }

  const cursor = Math.min(ctx.followupsCursor, ctx.followups.length - 1)
  const visible = ctx.followups.slice(cursor, cursor + 2)

  const blocks: string[] = []
  visible.forEach((f, idx) => {
    const num = cursor + idx + 1
    const wrapped = wordWrap(f).slice(0, 2)
    blocks.push(`  ${num}. ${wrapped[0] ?? ''}`)
    if (wrapped[1]) blocks.push(`     ${wrapped[1]}`)
  })

  while (blocks.length < 5) blocks.push('')

  const body = [
    ...blocks.slice(0, 5),
    DIVIDER,
    buildFooter(`scroll: next  ·  ${cursor + 1}/${ctx.followups.length}  ·  double-tap: back`),
  ].join('\n')

  return { header, body }
}
