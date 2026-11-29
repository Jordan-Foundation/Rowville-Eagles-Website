import { describe, expect, it } from 'vitest'
import { plainText, simpleMarkdown } from '@/lib/simple-markdown'
import { STARTER_FAQS, needsFilling, slugify } from '@/site/faqs'
import { STARTER_GUIDE } from '@/site/guide-content'

describe('simple formatting (FAQs and the guide)', () => {
  it('paragraphs, line breaks, bold and safe links', () => {
    expect(simpleMarkdown('One **two**\nthree\n\n[Guide](/portal-guide#x)')).toBe('<p>One <strong>two</strong><br>three</p><p><a href="/portal-guide#x">Guide</a></p>')
    expect(simpleMarkdown('[site](https://example.com)')).toBe('<p><a href="https://example.com" target="_blank" rel="noopener">site</a></p>')
  })
  it('never lets HTML or unsafe links through', () => {
    expect(simpleMarkdown('<script>x</script> [bad](javascript:alert(1))')).toBe('<p>&lt;script&gt;x&lt;/script&gt; [bad](javascript:alert(1))</p>')
    expect(simpleMarkdown('![x](https://evil.example/a.png)')).not.toMatch(/<img/)
  })
  it('steps, lists, headings and pictures', () => {
    expect(simpleMarkdown('### How\n1. Tap **Go**\n2. Done')).toBe('<h3>How</h3><ol><li>Tap <strong>Go</strong></li><li>Done</li></ol>')
    expect(simpleMarkdown('- a\n- b')).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(simpleMarkdown('![Signing in](/guide/getting-started.jpg)')).toBe('<figure><img src="/guide/getting-started.jpg" alt="Signing in" loading="lazy"><figcaption>Signing in</figcaption></figure>')
    expect(plainText('### Hi\n**Bold** [link](/x) ![pic](/guide/a.jpg)')).toBe('Hi\nBold link ')
  })
})

describe('FAQs', () => {
  it('questions waiting for Management stay hidden', () => {
    expect(needsFilling('[Management to fill in.]')).toBe(true)
    expect(needsFilling('By card in the portal.')).toBe(false)
    expect(STARTER_FAQS.filter((f) => needsFilling(f.answer)).map((f) => f.question)).toEqual(['What is your refund / cancellation policy?', 'How much does registration cost?'])
  })
  it('the portal comes first, and its first question links to the guide', () => {
    expect(STARTER_FAQS[0]).toMatchObject({ category: 'portal', question: 'How do I use the player portal?' })
    expect(STARTER_FAQS[0].answer).toMatch(/\(\/portal-guide\)/)
  })
  it('share links are made from the question', () => {
    expect(slugify('How do shirt numbers work?')).toBe('how-do-shirt-numbers-work')
    expect(slugify('I didn’t get my activation email.')).toBe('i-didnt-get-my-activation-email')
    expect(new Set(STARTER_FAQS.map((f) => slugify(f.question))).size).toBe(STARTER_FAQS.length)
  })
})

describe('portal guide', () => {
  it('has the 22 sections in order, each with a unique link', () => {
    expect(STARTER_GUIDE).toHaveLength(22)
    expect(STARTER_GUIDE[0].slug).toBe('getting-started')
    expect(STARTER_GUIDE[21].slug).toBe('getting-help')
    expect(new Set(STARTER_GUIDE.map((s) => s.slug)).size).toBe(22)
  })
  it('sections for features that can be switched off are tied to them', () => {
    const tied = Object.fromEntries(STARTER_GUIDE.filter((s) => s.feature !== 'none').map((s) => [s.slug, s.feature]))
    expect(tied).toEqual({ 'match-reflections': 'reflections', 'foundation-plus': 'fplus', 'player-development-report': 'fplus', 'refer-a-friend': 'referrals' })
  })
  it('every picture it uses is one the screenshot script makes', () => {
    const made = ['getting-started', 'joining-the-eagles', 'one-on-one', 'holiday-camps', 'shop', 'your-home-screen', 'add-to-phone', 'your-family-account', 'notifications-and-settings']
    const used = STARTER_GUIDE.flatMap((s) => [...s.body.matchAll(/!\[[^\]]*\]\(\/guide\/([a-z-]+)\.jpg\)/g)].map((m) => m[1]))
    expect(used.every((u) => made.includes(u))).toBe(true)
  })
})
