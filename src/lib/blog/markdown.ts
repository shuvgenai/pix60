/**
 * Minimal, safe Markdown -> HTML for blog posts. Supports: ## / ### headings,
 * paragraphs, **bold**, *italic*, [links](https://...), ![alt](url) images,
 * - / 1. lists, > quotes, --- rules, simple | tables |, and [image: ...] slots.
 * All text is HTML-escaped first, so raw HTML in the source can never render.
 * No imports: usable on the server (public pages) and in the browser (editor).
 */

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const safeUrl = (u: string) => (/^https?:\/\/[^\s"<>]+$/i.test(u) || /^\/[^\s"<>]*$/.test(u) ? u : '')

function emphasis(escaped: string): string {
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
}

/**
 * Inline formatting. Links and images are built as finished HTML, sealed behind
 * placeholders, and only substituted back at the very end — so no later regex
 * pass (bold/italic) ever runs over generated tags or attribute values.
 */
function inline(raw: string): string {
  const sealed: string[] = []
  const seal = (html: string) => `\u0000${sealed.push(html) - 1}\u0000`

  // Placeholder marker can never come from the source text.
  let t = esc(raw.replace(/\u0000/g, ''))

  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, url: string) => {
    const u = safeUrl(url.replace(/&amp;/g, '&'))
    const altText = alt.replace(/[*[\]]/g, '')
    return u ? seal(`<img src="${esc(u)}" alt="${altText}" loading="lazy" />`) : altText
  })
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, label: string, url: string) => {
    const u = safeUrl(url.replace(/&amp;/g, '&'))
    return u
      ? seal(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${emphasis(label)}</a>`)
      : emphasis(label)
  })

  t = emphasis(t)
  // Tokens may nest (image inside a link label) but only ever reference earlier ones.
  const unseal = (s: string): string =>
    s.replace(/\u0000(\d+)\u0000/g, (_m, n: string) => unseal(sealed[Number(n)] ?? ''))
  return unseal(t)
}

export function slugifyHeading(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) { i++; continue }

    // image slot placeholder (not filled yet)
    const slot = trimmed.match(/^\[image:\s*(.*)\]$/i)
    if (slot) {
      out.push(`<div class="image-slot">Image needed: ${esc(slot[1])}</div>`)
      i++; continue
    }

    const h = trimmed.match(/^(#{2,4})\s+(.+)$/)
    if (h) {
      const level = h[1].length
      out.push(`<h${level} id="${slugifyHeading(h[2])}">${inline(h[2])}</h${level}>`)
      i++; continue
    }

    if (/^---+$/.test(trimmed)) { out.push('<hr />'); i++; continue }

    if (trimmed.startsWith('>')) {
      const q: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++ }
      out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`)
      continue
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^[-*]\s+/, '')); i++ }
      out.push(`<ul>${items.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`)
      continue
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^\d+\.\s+/, '')); i++ }
      out.push(`<ol>${items.map(x => `<li>${inline(x)}</li>`).join('')}</ol>`)
      continue
    }

    // table: header row, separator row, body rows
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim())
      const head = cells(lines[i])
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i++ }
      out.push(
        `<table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>` +
        `<tbody>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`,
      )
      continue
    }

    // paragraph: consecutive plain lines
    const p: string[] = []
    while (
      i < lines.length && lines[i].trim() &&
      !/^(#{2,4}\s|[-*]\s|\d+\.\s|>|---+$|\||\[image:)/.test(lines[i].trim())
    ) { p.push(lines[i].trim()); i++ }
    if (p.length === 0) { out.push(`<p>${inline(lines[i])}</p>`); i++; continue }
    out.push(`<p>${inline(p.join(' '))}</p>`)
  }

  return out.join('\n')
}
