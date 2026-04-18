import type { AppContext } from '../state'
import type { ScreenFrame } from './idle'
import { buildHeader, buildFooter, DIVIDER } from '../display'

export function renderSave(ctx: AppContext): ScreenFrame {
  const header = buildHeader('SAVE', 'WHO WAS IT?')

  const name = ctx.saveName.trim()
  const display = name ? name : '(detecting name…)'

  const body = [
    '',
    '  Who were you just talking to?',
    DIVIDER,
    '',
    `  > ${display}`,
    '',
    '',
    buildFooter('tap: confirm   scroll: skip'),
  ].join('\n')

  return { header, body }
}
