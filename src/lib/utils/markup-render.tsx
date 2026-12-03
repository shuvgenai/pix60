/**
 * renderMarkup — renders *word* as italic styled span (for display in UI).
 * For plain-text uses (captions, server agents) import stripMarkup from './markup'.
 */

/** Convert *word* to <em> spans. Everything else renders as-is. */
export function renderMarkup(text: string): React.ReactNode {
  if (!text.includes('*')) return text
  const parts = text.split(/(\*[^*]+\*)/g)
  return (
    <>
      {parts.map((part, i) => {
        const match = part.match(/^\*([^*]+)\*$/)
        if (match) {
          return (
            <em key={i} style={{ fontStyle: 'italic', fontWeight: 600 }}>
              {match[1]}
            </em>
          )
        }
        return part
      })}
    </>
  )
}
