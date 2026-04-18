/**
 * Shared display helpers for the 576x288 G2 glasses screen.
 *
 * The display uses a monospace font where each character is 8px wide and
 * roughly 26px tall, so the screen is approximately 72 columns x 11 rows.
 * We wrap to a narrower column width to leave breathing room + padding.
 */

export const SCREEN_WIDTH = 576
export const SCREEN_HEIGHT = 288
export const CHAR_WIDTH = 8
export const COLUMNS = SCREEN_WIDTH / CHAR_WIDTH
export const WRAP_WIDTH = 58
export const HEADER_HEIGHT = 28
export const FOOTER_HEIGHT = 22
export const BODY_HEIGHT = SCREEN_HEIGHT - HEADER_HEIGHT - FOOTER_HEIGHT

/** Word-wrap a string to WRAP_WIDTH columns and indent each line by 2 spaces. */
export function wordWrap(text: string, width: number = WRAP_WIDTH): string[] {
  if (!text) return ['']
  const paragraphs = text.split('\n')
  const out: string[] = []
  for (const para of paragraphs) {
    if (!para.trim()) {
      out.push('')
      continue
    }
    const words = para.split(/\s+/)
    let line = ''
    for (const word of words) {
      if (line.length + word.length + (line ? 1 : 0) > width) {
        if (line) out.push(line)
        if (word.length > width) {
          // Break a word that is longer than the whole line.
          let w = word
          while (w.length > width) {
            out.push(w.slice(0, width))
            w = w.slice(width)
          }
          line = w
        } else {
          line = word
        }
      } else {
        line = line ? `${line} ${word}` : word
      }
    }
    if (line) out.push(line)
  }
  return out
}

export function indent(lines: string[], spaces = 2): string {
  const pad = ' '.repeat(spaces)
  return lines.map(l => `${pad}${l}`).join('\n')
}

/** Build a standard two-part header: left title + right status text, padded to COLUMNS. */
export function buildHeader(left: string, right: string = ''): string {
  const L = left.toUpperCase()
  const R = right.toUpperCase()
  const gap = Math.max(1, COLUMNS - L.length - R.length)
  return `${L}${' '.repeat(gap)}${R}`
}

/** Build a footer help strip. */
export function buildFooter(hint: string): string {
  return `  ${hint}`
}

/** Horizontal divider matching WRAP_WIDTH. */
export const DIVIDER = `  ${'─'.repeat(WRAP_WIDTH)}`

/** Pad a body string with newlines so it fills a consistent vertical slot. */
export function padBody(body: string, totalLines = 7): string {
  const lines = body.split('\n')
  while (lines.length < totalLines) lines.push('')
  return lines.slice(0, totalLines).join('\n')
}

/** Truncate a string with an ellipsis if it exceeds `max` characters. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return text.slice(0, Math.max(0, max - 1)) + '…'
}

/** Format a date as a short human-friendly label. */
export function shortDate(iso: string): string {
  try {
    const d = new Date(iso)
    const m = d.toLocaleString('en-US', { month: 'short' })
    return `${m} ${d.getDate()}`
  } catch {
    return iso.slice(0, 10)
  }
}
