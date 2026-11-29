/**
 * Tiny, safe formatting for text Management writes (FAQs, the portal guide): blank line = new paragraph,
 * line break kept, **bold**, [link text](/path or https://…), lines starting "1." or "-" become lists.
 * Everything else is escaped, so no HTML can be injected.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inline(s: string) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(((?:\/|https:\/\/|mailto:|tel:)[^)\s]*)\)/g, (_m, text: string, href: string) => {
      const external = href.startsWith('https://')
      return `<a href="${href}"${external ? ' target="_blank" rel="noopener"' : ''}>${text}</a>`
    })
}

export function simpleMarkdown(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block): string => {
      const lines = block.split('\n')
      // ![caption](/guide/picture.jpg) on its own line → a picture with its caption
      const img = lines.length === 1 ? lines[0].match(/^!\[([^\]]*)\]\(((?:\/guide\/|\/media\/)[^)\s]+)\)$/) : null
      if (img) return `<figure><img src="${img[2]}" alt="${esc(img[1])}" loading="lazy"><figcaption>${esc(img[1])}</figcaption></figure>`
      // "### Heading" starts a small heading; the rest of the block carries on below it
      if (/^###\s/.test(lines[0])) {
        const rest = lines.slice(1).join('\n')
        return `<h3>${inline(lines[0].replace(/^###\s+/, ''))}</h3>${rest ? simpleMarkdown(rest) : ''}`
      }
      if (lines.every((l) => /^\d+\.\s/.test(l))) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\.\s/, ''))}</li>`).join('')}</ol>`
      if (lines.every((l) => /^[-•]\s/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^[-•]\s/, ''))}</li>`).join('')}</ul>`
      return `<p>${lines.map(inline).join('<br>')}</p>`
    })
    .join('')
}

/** Plain text (for search): formatting and link targets removed. */
export const plainText = (text: string) => text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '').replace(/^###\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
