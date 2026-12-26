import { describe, expect, it, vi } from 'vitest'
import { getSchema } from '@tiptap/core'
import { fromMarkdown, notesFromFiles } from '../../src/account/fromMarkdown'
import { toMarkdown } from '../../src/account/markdown'
import { noteExtensions } from '../../src/notes/noteExtensions'
import { MAX_TITLE_LENGTH, NOTE_LIMIT_BYTES } from '../../src/notes/pageModel'

const schema = getSchema(noteExtensions({ createTask: () => null }))

interface N { type: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: N[] }

/** Every doc any test looks at goes through here: it must pass the schema check. */
function checked(json: string): N {
  const node = schema.nodeFromJSON(JSON.parse(json))
  node.check()
  return JSON.parse(json)
}

/** A compact view of a doc: `type[attrs](children)`, text as "…" followed by its marks. */
function view(n: N): string {
  if (n.type === 'text') {
    const marks = (n.marks ?? []).map((m) => (m.type === 'link' ? `link=${m.attrs?.href}` : m.type))
    return JSON.stringify(n.text) + (marks.length ? `<${marks.join(',')}>` : '')
  }
  const a = n.attrs ?? {}
  const short =
    n.type === 'heading' ? a.level :
    n.type === 'codeBlock' ? a.language :
    n.type === 'orderedList' ? a.start :
    n.type === 'taskItem' ? (a.checked ? 'x' : ' ') :
    n.type === 'noteLink' ? a.pageId : undefined
  const name = { paragraph: 'p', heading: 'h', bulletList: 'ul', orderedList: 'ol', listItem: 'li', taskList: 'tl', taskItem: 'ti', blockquote: 'q', codeBlock: 'code', horizontalRule: 'hr', hardBreak: 'br', noteLink: 'note', table: 'table', tableRow: 'tr', tableHeader: 'th', tableCell: 'td' }[n.type] ?? n.type
  return name + (short === undefined || short === null ? '' : `:${short}`) + (n.content ? `(${n.content.map(view).join(' ')})` : '')
}
const show = (json: string) => (checked(json).content ?? []).map(view).join(' ')
const ids: Record<string, string> = { Cebu: 'id-cebu', 'my_note *v2*': 'id-odd', 'C# tips': 'id-cs' }
const linkTo = (t: string) => ids[t] ?? null
const md = (s: string) => show(fromMarkdown(s, linkTo))

describe('blocks', () => {
  it.each([
    ['headings', '# a\n\n###### f\n\nSetext\n---', 'h:1("a") h:6("f") h:2("Setext")'],
    ['bullets and nesting', '- a\n  - b\n    1. c\n- d', 'ul(li(p("a") ul(li(p("b") ol:1(li(p("c")))))) li(p("d")))'],
    ['ordered start', '7. a\n8. b', 'ol:7(li(p("a")) li(p("b")))'],
    ['tight tasks', '- [ ] a\n- [x] b\n- [X] c', 'tl(ti: (p("a")) ti:x(p("b")) ti:x(p("c")))'],
    ['loose tasks', '- [ ] a\n\n- [x] b', 'tl(ti: (p("a")) ti:x(p("b")))'],
    ['mixed list splits', '- a\n- [ ] b\n- c', 'ul(li(p("a"))) tl(ti: (p("b"))) ul(li(p("c")))'],
    ['mixed ordered keeps numbering', '3. a\n4. [x] b\n5. c', 'ol:3(li(p("a"))) tl(ti:x(p("b"))) ol:5(li(p("c")))'],
    ['empty task', '- [ ] \n- [x] ', 'tl(ti: (p) ti:x(p))'],
    ['empty task with a nested list', '- [ ] \n  - c\n\n- [x]\n\n  d', 'tl(ti: (p ul(li(p("c")))) ti:x(p("d")))'],
    ['ordered from zero', '0. a\n1. b', 'ol:0(li(p("a")) li(p("b")))'],
    ['a box inside code is not a task', '- ```\n  [ ]\n  ```', 'ul(li(p code("[ ]")))'],
    ['footnotes stay as written', 'a [^1] b[^note]\n\n[^1]: the *note*', 'p("a [^1] b[^note]") p("[^1]: the " "note"<italic>)'],
    ['empty item', '-\n- a', 'ul(li(p) li(p("a")))'],
    ['item starting with a heading', '- # h', 'ul(li(p h:1("h")))'],
    ['item starting with a list', '- - a', 'ul(li(p ul(li(p("a")))))'],
    ['item starting with code', '- ```\n  c\n  ```', 'ul(li(p code("c")))'],
    ['item with two paragraphs', '- a\n\n  b', 'ul(li(p("a") p("b")))'],
    ['quote', '> a\n>\n> - b', 'q(p("a") ul(li(p("b"))))'],
    ['empty quote', '>', 'q(p)'],
    ['fenced code', '```ts\nconst a = 1\n\n  b **x**\n```', 'code:ts("const a = 1\\n\\n  b **x**")'],
    ['indented code', '    a\n    b', 'code("a\\nb")'],
    ['empty code', '```\n```', 'code'],
    ['rule', 'a\n\n***\n\nb', 'p("a") hr p("b")'],
    ['soft line break', 'a\nb \n  c', 'p("a b c")'],
    ['hard breaks', 'a  \nb\\\nc', 'p("a" br "b" br "c")'],
    ['table', '| a | **b** |\n|---|---|\n| 1 |  |\n| [[Cebu|c]] | x \\| y |', 'table(tr(th(p("a")) th(p("b"<bold>))) tr(td(p("1")) td(p)) tr(td(p(note:id-cebu)) td(p("x | y"))))'],
    ['image', '![a map](https://x.test/m.png)', 'p("a map"<link=https://x.test/m.png>)'],
    ['image without alt', '![](http://x.test/m.png)', 'p("http://x.test/m.png"<link=http://x.test/m.png>)'],
    ['local image', 'see ![a map](img/m.png) ![](m.png)', 'p("see a map")'],
    ['linked image', '[![badge](http://x.test/b.svg)](http://x.test/)', 'p("badge"<link=http://x.test/>)'],
    ['inline html', 'a <b>x</b> <br/> c<BR>d', 'p("a <b>x</b> " br " c" br "d")'],
    ['block html', '<div>\n**x**<br>\ny\n</div>', 'p("<div>" br "**x**" br "y" br "</div>")'],
    ['br alone', '<br>', 'p(br)'],
    ['link definitions vanish', '[r][ref]\n\n[ref]: http://r.test', 'p("r"<link=http://r.test>)'],
  ])('%s', (_name, input, want) => expect(md(input)).toBe(want))
})

describe('marks', () => {
  it.each([
    ['all', '**b** __b2__ *i* _i2_ ~~s~~ `c`', 'p("b"<bold> " " "b2"<bold> " " "i"<italic> " " "i2"<italic> " " "s"<strike> " " "c"<code>)'],
    ['nested', '***bi*** **a *b* c**', 'p("bi"<bold,italic> " " "a "<bold> "b"<bold,italic> " c"<bold>)'],
    ['same mark twice', '**a __b__ c**', 'p("a b c"<bold>)'],
    ['code drops other marks', '**`x`** *~~`y`~~*', 'p("x"<code> " " "y"<code>)'],
    ['code in a link keeps the link', '[`x`](http://u.test) [a `b`](http://u.test)', 'p("x"<link=http://u.test> " " "a b"<link=http://u.test>)'],
    ['allowed links', '[h](HTTPS://a.test) [m](mailto:a@b.test) <http://c.test> d@e.test', 'p("h"<link=HTTPS://a.test> " " "m"<link=mailto:a@b.test> " " "http://c.test"<link=http://c.test> " " "d@e.test"<link=mailto:d@e.test>)'],
    ['other links keep text', '[a](javascript:alert(1)) [b](Page%20x.md) [c](#top) [d](&#106;avascript:x) [e](ftp://x)', 'p("a b c d e")'],
    ['empty label', '[](http://a.test)', 'p("http://a.test"<link=http://a.test>)'],
  ])('%s', (_name, input, want) => expect(md(input)).toBe(want))
})

describe('entities and escapes', () => {
  it.each([
    ['named and numeric once', '&amp; &lt;b&gt; &quot; &#35; &#x41; &nbsp;|', 'p("& <b> \\" # A \u00a0|")'],
    ['not twice', '&amp;amp; &#38;amp; \\&amp;', 'p("&amp; &amp; &amp;")'],
    ['unknown stays', '&bogus; & x &#0;', 'p("&bogus; & x \ufffd")'],
    ['escapes', '\\# x 1\\. \\*a\\* \\\\ \\[', 'p("# x 1. *a* \\\\ [")'],
    ['exporter leads', '\\# h\n\n1\\. x\n\n\\- y\n\n\\> z', 'p("# h") p("1. x") p("- y") p("> z")'],
    ['code keeps them', '`&amp; \\#`\n\n```\n&amp; \\#\n```', 'p("&amp; \\\\#"<code>) code("&amp; \\\\#")'],
    ['in a url', '[a](http://x.test/?a=1&amp;b=2)', 'p("a"<link=http://x.test/?a=1&b=2>)'],
    ['in a heading and a cell', '# A &amp; B\n\n|c &amp; d|\n|---|', 'h:1("A & B") table(tr(th(p("c & d"))))'],
  ])('%s', (_name, input, want) => expect(md(input)).toBe(want))
})

describe('wiki links', () => {
  it.each([
    ['resolved', 'go [[Cebu]] now', 'p("go " note:id-cebu " now")'],
    ['alone', '[[Cebu]]', 'p(note:id-cebu)'],
    ['two together', '[[Cebu]][[Cebu]]', 'p(note:id-cebu note:id-cebu)'],
    ['alias and section', '[[Cebu|the island]] [[Cebu#Food]] [[Cebu#Food|eat]]', 'p(note:id-cebu " " note:id-cebu " " note:id-cebu)'],
    ['title with a hash', '[[C# tips]]', 'p(note:id-cs)'],
    ['markdown characters', '**[[my_note *v2*]]**', 'p(note:id-odd)'],
    ['unknown keeps its text', 'a [[No *such* one|x]] &b', 'p("a [[No *such* one|x]] &b")'],
    ['embed of a note', '![[Cebu]] ![[pic.png]]', 'p(note:id-cebu " ![[pic.png]]")'],
    ['not in code', '`[[Cebu]]`\n\n```\n[[Cebu]]\n```\n\n    [[Cebu]]', 'p("[[Cebu]]"<code>) code("[[Cebu]]") code("[[Cebu]]")'],
    ['not in html or urls', '<i a="[[Cebu]]">\n\n[x](http://a.test/[[Cebu]])', 'p("<i a=\\"[[Cebu]]\\">") p("x"<link=http://a.test/[[Cebu]]>)'],
    ['escaped', '\\[[Cebu]]', 'p("[[Cebu]]")'],
    ['in a list and heading', '# [[Cebu]]\n\n- [ ] [[Cebu]]', 'h:1(note:id-cebu) tl(ti: (p(note:id-cebu)))'],
    ['private use characters survive', 'a \ue0000\ue001 b', 'p("a \ue0000\ue001 b")'],
  ])('%s', (_name, input, want) => expect(md(input)).toBe(want))
  it('without linkTo the text stays', () => expect(show(fromMarkdown('[[Cebu]]'))).toBe('p("[[Cebu]]")'))
})

describe('file handling and safety', () => {
  it('empty input is one empty paragraph', () => {
    for (const s of ['', '  \n\n ', '\ufeff', '---\na: 1\n---\n', '[r]: http://x.test']) {
      expect(checked(fromMarkdown(s))).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
    }
  })
  it('BOM, CRLF and front matter', () => {
    expect(md('\ufeff---\r\ntitle: T\r\ntags:\r\n  - a\r\n---\r\n# h\r\n\r\n```\r\na\r\nb\r\n```\r\n')).toBe('h:1("h") code("a\\nb")')
  })
  it('only a block at the very start is front matter', () => {
    expect(md('a\n\n---\nb: 1\n---')).toBe('p("a") hr h:2("b: 1")')
    expect(md('---\n\na\n\n---')).toBe('hr p("a") hr')
    expect(md('---\n---\nx')).toBe('p("x")')
  })
  it('deep nesting falls back to plain lines instead of overflowing', () => {
    for (const s of ['>'.repeat(20000) + ' x\n[[Cebu]]', '> '.repeat(300) + 'x\n[[Cebu]]']) {
      const doc = checked(fromMarkdown(s, linkTo))
      expect(doc.content!.map((n) => n.type)).toEqual(['paragraph', 'paragraph'])
      expect(view(doc.content![1])).toBe('p(note:id-cebu)')
    }
  })
  it('reasonable nesting is kept', () => expect(md('> > > > x')).toBe('q(q(q(q(p("x")))))'))
})

// ---- round trip with our exporter ----

const t = (text: string, ...marks: string[]): N => ({ type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) })
const a = (text: string, href: string, ...marks: string[]): N => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }, ...marks.map((type) => ({ type }))] })
const p = (...content: N[]): N => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' })
const h = (level: number, ...content: N[]): N => ({ type: 'heading', attrs: { level }, content })
const li = (...content: N[]): N => ({ type: 'listItem', content })
const ul = (...content: N[]): N => ({ type: 'bulletList', content })
const ol = (start: number, ...content: N[]): N => ({ type: 'orderedList', attrs: { start }, content })
const ti = (checkedBox: boolean, ...content: N[]): N => ({ type: 'taskItem', attrs: { checked: checkedBox }, content })
const tl = (...content: N[]): N => ({ type: 'taskList', content })
const q = (...content: N[]): N => ({ type: 'blockquote', content })
const code = (language: string | null, text: string): N => ({ type: 'codeBlock', attrs: { language }, ...(text ? { content: [t(text)] } : {}) })
const hr: N = { type: 'horizontalRule' }
const br: N = { type: 'hardBreak' }
const note = (pageId: string): N => ({ type: 'noteLink', attrs: { pageId } })

const canon = (content: N[]) => JSON.stringify(schema.nodeFromJSON({ type: 'doc', content }).toJSON())
const titles: Record<string, string> = Object.fromEntries(Object.entries(ids).map(([title, id]) => [id, title]))

describe('round trip through toMarkdown', () => {
  it.each<[string, N[]]>([
    ['headings', [1, 2, 3, 4, 5, 6].map((l) => h(l, t(`h${l}`)))],
    ['marks', [p(t('b', 'bold'), t(' '), t('i', 'italic'), t(' '), t('s', 'strike'), t(' '), t('c', 'code'))]],
    ['combined marks', [p(t('all', 'bold', 'italic', 'strike'))]],
    ['links', [p(a('x', 'https://a.test/p?q=1&r=2'), t(' '), a('y', 'mailto:a@b.test', 'bold', 'italic'))]],
    ['lists', [ul(li(p(t('a')), ul(li(p(t('b'))))), li(p(t('c')), p(t('d')))), p(t('x')), ol(4, li(p(t('e')), ol(1, li(p(t('f'))))), li(p(t('g'))))]],
    ['task lists', [tl(ti(false, p(t('a')), tl(ti(true, p(t('b'))))), ti(true, p(t('c'))), ti(false, p()), ti(true, p()))]],
    ['empty task with a nested list', [tl(ti(false, p(), tl(ti(true, p(t('a'))))), ti(true, p(), ul(li(p(t('b'))))))]],
    ['ordered from zero', [ol(0, li(p(t('a'))))]],
    ['adjacent lists of different kinds', [ul(li(p(t('a')))), tl(ti(false, p(t('b')))), ul(li(p(t('c'))))]],
    ['quote', [q(p(t('a')), ul(li(p(t('b')))), q(p(t('c'))))]],
    ['empty quote', [q(p())]],
    ['code blocks', [code('js', 'a\n\n```\n  b'), code(null, 'x'), code(null, '')]],
    ['code in a list', [ul(li(p(t('a')), code('py', 'x = 1\n\ny = 2')))]],
    ['rules', [hr, p(t('a')), hr]],
    ['hard break', [p(t('a'), br, t('b', 'bold'), br, t('c'))]],
    ['escaped leads', [p(t('# a')), p(t('> b')), p(t('- c')), p(t('+ d')), p(t('* e')), p(t('12. f')), p(t('---'))]],
    ['note links', [p(note('id-cebu'), t(' and '), note('id-odd'), note('id-cs')), h(2, note('id-cebu')), tl(ti(false, p(note('id-cebu'))))]],
    ['empty doc', [p()]],
  ])('%s', (_name, content) => {
    const out = fromMarkdown(toMarkdown(JSON.stringify({ type: 'doc', content }), new Map(), (id) => titles[id] ?? null), linkTo)
    checked(out)
    expect(out).toBe(canon(content))
  })

  // What does not come back. Each row pins today's behaviour; the reason is Markdown's or the exporter's.
  it.each<[string, N[], string]>([
    ['Markdown has no underline; the exporter drops it', [p(t('u', 'underline'))], 'p("u")'],
    ['an empty paragraph is just a blank line', [p(t('a')), p(), p(t('b'))], 'p("a") p("b")'],
    ['exporter writes both lists with "-", so they are one list', [ul(li(p(t('a')))), ul(li(p(t('b'))))], 'ul(li(p("a")) li(p("b")))'],
    ['a trailing hard break is nothing', [p(t('a'), br)], 'p("a")'],
    ['emphasis cannot end in a space', [p(t('a ', 'bold'), t('b'))], 'p("a"<bold> " b")'],
    ["a task item's link to its task is not in Markdown", [tl({ type: 'taskItem', attrs: { checked: true, taskId: 'T1' }, content: [p(t('a'))] })], 'tl(ti:x(p("a")))'],
    ['exporter: inline characters are not escaped', [p(t('2 *not* italic'))], 'p("2 " "not"<italic> " italic")'],
    ['exporter: an entity in text is not escaped', [p(t('write &amp; here'))], 'p("write & here")'],
    ['exporter: a paragraph of ``` opens a fence that swallows the rest', [p(t('```')), p(t('after'))], 'code("\\nafter")'],
    ['exporter: four leading spaces become code', [p(t('    four'))], 'code("four")'],
    ['exporter: "[x]: y" is read as a link definition and vanishes', [p(t('[x]: y')), p(t('after'))], 'p("after")'],
    ['exporter: a literal <br> becomes a break', [p(t('<br>'))], 'p(br)'],
    ['exporter: a literal backslash escape is consumed', [p(t('\\*'))], 'p("*")'],
    ['exporter: "1)" is not escaped', [p(t('1) a'))], 'ol:1(li(p("a")))'],
    ['exporter: a line after a hard break is not escaped', [p(t('a'), br, t('- b'))], 'p("a") ul(li(p("b")))'],
    ['exporter: a hard break splits a heading', [h(1, t('a'), br, t('b'))], 'h:1("a") p("b")'],
    ['exporter: a closing # is not escaped', [h(1, t('C #'))], 'h:1("C")'],
    ['exporter: a backtick in inline code', [p(t('a`b', 'code'))], 'p("a"<code> "b`")'],
    ['exporter: a space in a link address', [p(a('x', 'http://a.test/b c'))], 'p("[x](" "http://a.test/b"<link=http://a.test/b> " c)")'],
  ])('%s', (_name, content, want) => {
    expect(show(fromMarkdown(toMarkdown(JSON.stringify({ type: 'doc', content }))))).toBe(want)
  })
})

// ---- files ----

const f = (path: string, text = 'x') => ({ path, text })
const none = () => null
const tree = async (files: { path: string; text: string }[], existing: (t: string) => string | null = none) => {
  const out = await notesFromFiles(files, existing)
  const seen = new Map<string, string>()
  for (const n of out.notes) {
    checked(n.content)
    expect(seen.has(n.key)).toBe(false)
    if (n.parentKey !== null) expect(seen.has(n.parentKey)).toBe(true)
    seen.set(n.key, n.parentKey === null ? n.title : `${seen.get(n.parentKey)}/${n.title}`)
  }
  return { ...out, paths: out.notes.map((n) => seen.get(n.key)), body: (title: string) => show(out.notes.find((n) => n.title === title)!.content), key: (title: string) => out.notes.find((n) => n.title === title)!.key }
}
const HEX = '0123456789abcdef0123456789abcdef'
const HEX2 = 'ffffffffffffffffffffffffffffffff'

describe('notesFromFiles', () => {
  it('titles: front matter, file name, Notion id, limits', async () => {
    expect((await tree([f('a.md', '---\ntitle: "My \\"T\\""\n---\nx')])).paths).toEqual(['My "T"'])
    expect((await tree([f('a.md', "---\ntitle: 'It''s'\n---\nx")])).paths).toEqual(["It's"])
    expect((await tree([f('a.md', '---\ntitle:\n---\nx')])).paths).toEqual(['a'])
    expect((await tree([f(`Trip ${HEX}.md`)])).paths).toEqual(['Trip'])
    expect((await tree([f('Cap.MARKDOWN')])).paths).toEqual(['Cap'])
    expect((await tree([f('  .md')])).paths).toEqual(['Untitled'])
    expect((await tree([f(`${'y'.repeat(MAX_TITLE_LENGTH + 5)}.md`)])).notes[0].title).toHaveLength(MAX_TITLE_LENGTH)
  })
  it('drops a first heading that repeats the title', async () => {
    expect((await tree([f('T.md', '# T\n\nbody')])).body('T')).toBe('p("body")')
    expect((await tree([f('T.md', '# T')])).body('T')).toBe('p')
    expect((await tree([f('T.md', '# Other\n\nbody')])).body('T')).toBe('h:1("Other") p("body")')
    expect((await tree([f('T.md', 'a\n\n# T')])).body('T')).toBe('p("a") h:1("T")')
  })
  it('.txt is plain lines, with links', async () => {
    const r = await tree([f('n.txt', '\ufeff# not a heading\r\n\r\n**raw** [[Cebu]]\r\n'), f('Cebu.md')])
    expect(r.body('n')).toBe(`p("# not a heading") p p("**raw** " note:${r.key('Cebu')})`)
  })
  it('nests by folder, sorted numerically and without case', async () => {
    const r = await tree([f('A/B.md'), f('b 10.md'), f('b 2.md'), f('A.md'), f('A/a.md'), f('A/B/C.md'), f('B 3.md')])
    expect(r.paths).toEqual(['A', 'A/a', 'A/B', 'A/B/C', 'b 2', 'B 3', 'b 10'])
  })
  it('a folder without a file becomes an empty note', async () => {
    const r = await tree([f('x.md'), f('Dir/y.md'), f(`Gone ${HEX}/z.md`)])
    expect(r.paths).toEqual(['Dir', 'Dir/y', 'Gone', 'Gone/z', 'x'])
    expect(r.body('Dir')).toBe('p')
  })
  it('drops common top folders that have no file, repeatedly', async () => {
    expect((await tree([f('notes/Root.md'), f('notes/Root/Child.md')])).paths).toEqual(['Root', 'Root/Child'])
    expect((await tree([f('a/b/c.md'), f('a/b/d.md')])).paths).toEqual(['c', 'd'])
    expect((await tree([f('a.md'), f('a/b/c.md')])).paths).toEqual(['a', 'a/b', 'a/b/c'])
  })
  it('matches Notion folders, with or without ids', async () => {
    const r = await tree([f(`Home ${HEX}.md`), f('Home/Sub.md'), f(`Twin ${HEX}.md`, 'one'), f(`Twin ${HEX2}.md`, 'two'), f(`Twin ${HEX2}/Kid.md`)])
    expect(r.paths).toEqual(['Home', 'Home/Sub', 'Twin', 'Twin', 'Twin/Kid'])
    expect(show(r.notes.find((n) => n.key === r.notes[4].parentKey)!.content)).toBe('p("two")')
  })
  it('links: imported by title or file name or path, then the account, else text', async () => {
    const r = await tree(
      [f('a.md', '[[beta title]] [[B FILE]] [[Dir/b file|z]] [[Old]] [[Nope]]'), f('Dir/b file.md', '---\ntitle: Beta Title\n---\n')],
      (title) => (title === 'Old' ? 'acct1' : null),
    )
    const k = r.key('Beta Title')
    expect(r.body('a')).toBe(`p(note:${k} " " note:${k} " " note:${k} " " note:acct1 " [[Nope]]")`)
  })
  it('the import wins over the account', async () => {
    const r = await tree([f('a.md', '[[b]]'), f('b.md')], () => 'acct')
    expect(r.body('a')).toBe(`p(note:${r.key('b')})`)
  })
  it('an oversized note fails, its children move up and links to it become text', async () => {
    const big = 'word '.repeat(NOTE_LIMIT_BYTES / 5 + 10)
    const r = await tree([f('Top.md'), f('Top/Big.md', big), f('Top/Big/Kid.md', '[[Big]]'), f('huge.md', 'z'.repeat(NOTE_LIMIT_BYTES * 5))])
    expect(r.failed).toBe(2)
    expect(r.paths).toEqual(['Top', 'Top/Kid'])
    expect(r.body('Kid')).toBe('p("[[Big]]")')
  })
  it('exactly the limit is allowed', async () => {
    const overhead = new TextEncoder().encode(fromMarkdown('a')).length - 1
    expect((await tree([f('n.txt', 'a'.repeat(NOTE_LIMIT_BYTES - overhead))])).failed).toBe(0)
    expect((await tree([f('n.txt', 'a'.repeat(NOTE_LIMIT_BYTES - overhead + 1))])).failed).toBe(1)
  })
  it('a file that cannot be converted is counted, not thrown', async () => {
    const r = await tree([f('bad.md', '[[x]]'), f('ok.md')], () => { throw new Error('boom') })
    expect(r.failed).toBe(1)
    expect(r.paths).toEqual(['ok'])
  })
  it('nothing in, nothing out', async () => expect(await notesFromFiles([], none)).toEqual({ notes: [], failed: 0 }))
  it('hands the event loop back between files, and gives the same result', async () => {
    const files = Array.from({ length: 300 }, (_, i) => f(`n${String(i).padStart(3, '0')}.md`, `# h\n\n[[n${String((i + 1) % 300).padStart(3, '0')}]]`))
    const still = vi.spyOn(performance, 'now').mockReturnValue(0)
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const atOnce = await notesFromFiles(files, none)
    expect(timers).not.toHaveBeenCalled()
    let clock = 0
    still.mockImplementation(() => (clock += 10))
    let turns = 0
    const progress: [number, number][] = []
    const ticker = setInterval(() => turns++, 0)
    const sliced = await notesFromFiles(files, none, (done, total) => progress.push([done, total]))
    clearInterval(ticker)
    expect(timers.mock.calls.length).toBeGreaterThan(1)
    expect(turns).toBeGreaterThan(0)
    expect(sliced).toEqual(atOnce)
    atOnce.notes.forEach((n) => checked(n.content))
    expect(progress).toHaveLength(300)
    expect(progress.at(-1)).toEqual([300, 300])
    vi.restoreAllMocks()
  })
})

describe('real-world samples', () => {
  it('Obsidian', async () => {
    const r = await tree([
      f('Vault/Daily/2026-12-22.md', [
        '---', 'tags: [daily]', 'aliases:', '  - today', '---', '## Plan', '- [ ] Call [[People/Ana|Ana]] #work', '- [x] ==Pay== rent', '\t- with cash',
        '', '> [!note] Remember', '> Pack the %%secret%% charger.', '', '![[scan.png]]', 'See [[Ana#Phone]] and [[Missing]].^abc123',
      ].join('\n')),
      f('Vault/People/Ana.md', '# Ana\n\n[site](https://ana.test)'),
    ])
    expect(r.paths).toEqual(['Daily', 'Daily/2026-12-22', 'People', 'People/Ana'])
    const ana = r.key('Ana')
    expect(r.body('2026-12-22')).toBe(
      `h:2("Plan") tl(ti: (p("Call " note:${ana} " #work")) ti:x(p("==Pay== rent") ul(li(p("with cash"))))) ` +
      `q(p("[!note] Remember Pack the %%secret%% charger.")) p("![[scan.png]] See " note:${ana} " and [[Missing]].^abc123")`,
    )
    expect(r.body('Ana')).toBe('p("site"<link=https://ana.test>)')
  })
  it('Notion', async () => {
    const r = await tree([
      f(`Export/Trip ${HEX}.md`, [
        '# Trip', '', 'Status: Planning', '', `[Packing](Trip%20${HEX}/Packing%20${HEX2}.md)`, '', '<aside>', '💡 Bring cash', '</aside>', '',
        '| Day | Plan |', '| --- | --- |', '| 1 | Swim |', '', `![Untitled](Trip%20${HEX}/Untitled.png)`, '', '- [ ]  Book **flights**',
      ].join('\n')),
      f(`Export/Trip ${HEX}/Packing ${HEX2}.md`, '# Packing\n\n1. Socks'),
    ])
    expect(r.paths).toEqual(['Trip', 'Trip/Packing'])
    expect(r.body('Trip')).toBe(
      'p("Status: Planning") p("Packing") p("<aside>" br "💡 Bring cash" br "</aside>") table(tr(th(p("Day")) th(p("Plan"))) tr(td(p("1")) td(p("Swim")))) p("Untitled") tl(ti: (p("Book " "flights"<bold>)))',
    )
    expect(r.body('Packing')).toBe('ol:1(li(p("Socks")))')
  })
})

describe('pictures that came along', () => {
  const at = (address: string) => (address.endsWith('.png') ? address : null)
  const pics = (s: string) =>
    (checked(fromMarkdown(s, linkTo, at)).content ?? []).map((n) => (n.type === 'noteImage' ? `pic:${n.attrs?.imageId}${n.attrs?.alt ? `=${n.attrs.alt}` : ''}` : view(n))).join(' ')
  it.each([
    ['on its own', '![a *map*](m.png)', 'pic:m.png=a *map*'],
    ['between text', 'see ![](m.png) and\n![[n.png|300]] end', 'p("see") pic:m.png p("and") pic:n.png p("end")'],
    ['in a heading, under it', '# Day ![](m.png)', 'h:1("Day ") pic:m.png'],
    ['a heading that is only a picture', '# ![](m.png)', 'pic:m.png'],
    ['in a cell', '| a | b |\n|---|---|\n| ![](m.png) | c |', 'table(tr(th(p("a")) th(p("b"))) tr(td(noteImage) td(p("c"))))'],
    ['one that did not come along', '![gone](m.gif) ![[n.gif]]', 'p("gone ![[n.gif]]")'],
    ['on the web', '![w](https://x.test/m.gif)', 'p("w"<link=https://x.test/m.gif>)'],
    ['inside code', '`![[m.png]]`', 'p("![[m.png]]"<code>)'],
  ])('%s', (_name, source, expected) => expect(pics(source)).toBe(expected))
  it('in lists and quotes', () => {
    for (const s of ['- ![](m.png)', '- [ ] a ![](m.png)', '> ![](m.png)', '1. a\n   ![](m.png)']) expect(fromMarkdown(s, linkTo, at)).toContain('"imageId":"m.png"')
  })

  it('are found from the folder of the note, from the top, or by name', async () => {
    const paths = ['Vault/Trip/img/my map.png', 'Vault/files/Scan.PNG', 'Vault/a%20b.png']
    const text = ['![](img/my%20map.png)', '![](../files/scan.png)', '![](/Vault/files/Scan.PNG)', '![[scan.png]]', '![](..\\files\\Scan.PNG)', '![](../a%20b.png)', '![](https://x.test/scan.png)', '![](nope.png)'].join('\n\n')
    const { notes } = await notesFromFiles([{ path: 'Vault/Trip/Day.md', text }], () => null, undefined, paths)
    const found = [...notes.at(-1)!.content.matchAll(/"imageId":"([^"]+)"/g)].map((m) => m[1])
    expect(found).toEqual([paths[0], paths[1], paths[1], paths[1], paths[1], paths[2]])
  })
})

describe('tables to Markdown and back', () => {
  const p = (text?: string) => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })
  const c = (type: string, content: unknown[], attrs?: object) => ({ type, content, ...(attrs ? { attrs } : {}) })
  const out = (...rows: unknown[][]) => toMarkdown(JSON.stringify({ type: 'doc', content: [p('before'), { type: 'table', content: rows.map((content) => ({ type: 'tableRow', content })) }] }), undefined, (id) => id)

  it('writes a table that reads back the same', () => {
    const md = out(
      [c('tableHeader', [p('Name')]), c('tableHeader', [p('Note')])],
      [c('tableCell', [p('a|b')]), c('tableCell', [{ type: 'paragraph', content: [{ type: 'noteLink', attrs: { pageId: 'Cebu' } }] }])],
      [c('tableCell', [p()]), c('tableCell', [p('- not a list')])],
    )
    expect(md).toBe('before\n\n| Name | Note |\n| --- | --- |\n| a\\|b | [[Cebu]] |\n|  | \\- not a list |\n')
    expect(show(fromMarkdown(md, linkTo))).toBe('p("before") table(tr(th(p("Name")) th(p("Note"))) tr(td(p("a|b")) td(p(note:id-cebu))) tr(td(p) td(p("- not a list"))))')
  })
  it('keeps every row as wide as the table when cells are merged, and lines within a cell', () => {
    const md = out(
      [c('tableCell', [p('wide')], { colspan: 2, rowspan: 1 }), c('tableCell', [p('tall')], { colspan: 1, rowspan: 2 })],
      [c('tableCell', [p('1'), p('2')]), c('tableCell', [p('3')])],
    )
    expect(md).toContain('| wide |  | tall |\n| --- | --- | --- |\n| 1<br>2 | 3 |  |')
  })
})
