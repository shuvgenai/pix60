// Pure, dependency-free (tested with `node --test`). Do not add imports here.

/** Blog markdown -> plain text for a speech engine: title first, no symbols, URLs or code. */
export function markdownToSpeech(title: string, md: string): string {
  const noCode = md.replace(/```[\s\S]*?```/g, '\n')
  const parts: string[] = []
  const t = title.trim()
  if (t) parts.push(/[.!?]$/.test(t) ? t : `${t}.`)

  for (const raw of noCode.split('\n')) {
    const trimmed = raw.trim()
    // Image slot placeholders, horizontal rules and table divider rows carry nothing to say.
    if (/^\[image:.*\]$/i.test(trimmed)) continue
    if (/^[-*_|:\s]{3,}$/.test(trimmed) && trimmed.includes('-')) continue

    let line = raw
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<https?:\/\/[^>\s]*>/g, '')
      .replace(/https?:\/\/\S+/g, '')
    const heading = /^\s*#{1,6}\s+/.test(line)
    line = line
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*>+\s?/, '')
      .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')
      .replace(/[*_`#>|~\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!line) continue
    parts.push(heading && !/[.!?:]$/.test(line) ? `${line}.` : line)
  }
  return parts.join(' ')
}

/** Split text into pieces of at most `max` chars, on sentence ends where possible (browsers cut long utterances). */
export function chunkForSpeech(text: string, max: number = 220): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []

  const pieces: string[] = []
  for (const sentence of clean.split(/(?<=[.!?])\s+/)) {
    if (sentence.length <= max) {
      pieces.push(sentence)
      continue
    }
    let cur = ''
    for (const word of sentence.split(' ')) {
      if (word.length > max) {
        // A single run longer than the limit (e.g. a long token): hard-split it.
        if (cur) { pieces.push(cur); cur = '' }
        for (let i = 0; i < word.length; i += max) pieces.push(word.slice(i, i + max))
      } else if (cur && cur.length + 1 + word.length > max) {
        pieces.push(cur)
        cur = word
      } else {
        cur = cur ? `${cur} ${word}` : word
      }
    }
    if (cur) pieces.push(cur)
  }

  const chunks: string[] = []
  let cur = ''
  for (const p of pieces) {
    if (cur && cur.length + 1 + p.length > max) {
      chunks.push(cur)
      cur = p
    } else {
      cur = cur ? `${cur} ${p}` : p
    }
  }
  if (cur) chunks.push(cur)
  return chunks
}
