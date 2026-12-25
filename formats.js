// Liest E-Book-Dateien und liefert reinen Lesetext:
// {title, author, lang, blocks: [Absatz], chapters: [{t: Titel, b: Absatznummer, l: Ebene}], cover: Blob|null}
// Eine Überschrift beginnt im Text mit dem Zeichen \u0001.
import { unzipSync, unzlibSync } from './fflate.js'

export const H = '\u0001'
class BookError extends Error {}
const fail = m => { throw new BookError(m) }
const DRM = 'Diese Datei hat einen Kopierschutz (DRM) und lässt sich nur in der App des Händlers öffnen.'

const clean = s => (s ?? '').replace(/\u00ad|\u200b|\ufeff/g, '').replace(/[\s\u00a0]+/g, ' ').trim()
const norm = s => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const openTags = s => s.replace(/<(a|p|div|span|title|i|b|em|strong|td|h\d|script|style)\b([^<>]*?)\/>/gi, '<$1$2></$1>')

function parse(str, type = 'application/xhtml+xml') {
  const d = new DOMParser().parseFromString(str, type)
  return type === 'text/html' || !d.querySelector('parsererror') ? d : new DOMParser().parseFromString(openTags(str), 'text/html')
}
function decode(u8, hint) {
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8)
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8)
  const enc = hint ?? new TextDecoder('latin1').decode(u8.subarray(0, 600)).match(/(?:encoding|charset)=["']?([\w-]+)/i)?.[1]
  if (enc) try { return new TextDecoder(enc).decode(u8) } catch {}
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8) } catch { return new TextDecoder('windows-1252').decode(u8) }
}

// --- DOM → Absätze ---------------------------------------------------------
const BLOCK = new Set('address article aside blockquote body center dd div dl dt fieldset figcaption figure footer form header hr li main nav ol p pre section table tbody thead tr ul title subtitle epigraph poem stanza v cite text-author annotation empty-line'.split(' '))
const SKIP = new Set('head script style svg img image audio video math rt rp binary noscript template object iframe'.split(' '))

class Text {
  blocks = []; chapters = []; heads = []
  // Hängt ein Dokument an; gibt zu, bei welchem Absatz jedes Element beginnt
  add(root) {
    const at = new Map(), out = this
    let buf = '', head = 0
    const flush = () => {
      const s = clean(buf); buf = ''
      if (!s) return
      if (head) { out.heads.push({ t: s.slice(0, 120), b: out.blocks.length, l: head }); out.blocks.push(H + s) }
      else if (/[\p{L}\p{N}]/u.test(s)) out.blocks.push(s)
    }
    const walk = n => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3 || c.nodeType === 4) { buf += c.data; continue }
        if (c.nodeType !== 1) continue
        const tag = c.localName.toLowerCase()
        if (SKIP.has(tag)) { at.set(c, out.blocks.length); continue }
        const epubType = c.getAttribute('epub:type') ?? ''
        if (/noteref/.test(epubType)) continue
        if (tag === 'sup' && /^[\s[(]*[\d*†]+[\s\])]*$/.test(c.textContent)) continue
        if (tag === 'br') {
          buf += ' '
          let k = c.nextSibling; while (k && k.nodeType === 3 && !k.data.trim()) k = k.nextSibling
          if (k?.localName?.toLowerCase() === 'br') flush()
          continue
        }
        const hm = tag.match(/^h([1-6])$/)
        const isBlock = hm || BLOCK.has(tag)
        if (isBlock) flush()
        at.set(c, out.blocks.length)
        if (hm && !head) { head = +hm[1]; walk(c); flush(); head = 0 }
        else { walk(c); if (isBlock) flush(); else if (tag === 'td' || tag === 'th') buf += ' ' }
      }
    }
    walk(root); flush()
    return at
  }
  chapter(t, b, l = 0) {
    t = clean(t); if (!t) return
    b = Math.min(b, Math.max(0, this.blocks.length - 1))
    this.chapters.push({ t: t.slice(0, 120), b, l })
  }
  finish(meta) {
    if (!this.blocks.length) fail('In dieser Datei steckt kein lesbarer Text.')
    let ch = this.chapters.sort((a, b) => a.b - b.b).filter((c, i, a) => !i || c.b !== a[i - 1].b || c.t !== a[i - 1].t)
    if (ch.length < 2 && this.heads.length > ch.length) {
      const top = Math.min(...this.heads.map(h => h.l))
      ch = this.heads.filter(h => h.l <= top + 1).map(h => ({ ...h, l: h.l - top }))
    }
    for (const c of ch) { // Kapitelanfang ohne echte Überschrift im Markup
      const s = this.blocks[c.b]
      if (s && s[0] !== H && s.length < 120 && !/[.!?]$/.test(s.replace(/^[\dIVXLC]+\.$/, '')) && norm(s) && (norm(c.t).includes(norm(s)) || norm(s).includes(norm(c.t)))) this.blocks[c.b] = H + s
    }
    if (!ch.length || ch[0].b > 0) ch.unshift({ t: 'Anfang', b: 0, l: 0 })
    return { cover: null, ...meta, title: clean(meta.title) || 'Ohne Titel', author: clean(meta.author), lang: /^[a-z]{2,3}([-_][\w-]+)?$/i.test(clean(meta.lang)) ? clean(meta.lang).replace('_', '-') : 'de', blocks: this.blocks, chapters: ch }
  }
}

// --- EPUB ------------------------------------------------------------------
const byTag = (d, n) => [...d.getElementsByTagName('*')].filter(e => e.localName.toLowerCase() === n)
function resolve(base, href) {
  const [path, frag = ''] = href.split('#')
  let p; try { p = decodeURIComponent(path) } catch { p = path }
  const out = p ? base.split('/').slice(0, -1) : base.split('/')
  if (p) for (const s of p.replace(/^\//, () => (out.length = 0, '')).split('/')) s === '..' ? out.pop() : s !== '.' && out.push(s)
  let f; try { f = decodeURIComponent(frag) } catch { f = frag }
  return [out.join('/'), f]
}
async function epub(zip, name, step) {
  const lower = new Map(Object.keys(zip).map(k => [k.toLowerCase(), k]))
  const get = p => zip[p] ?? zip[lower.get(p.toLowerCase())]
  const enc = get('META-INF/encryption.xml')
  if (enc && [...decode(enc).matchAll(/EncryptionMethod[^>]*Algorithm="([^"]+)"/g)].some(m => /xmlenc|aes/i.test(m[1]))) fail(DRM)
  const box = get('META-INF/container.xml')
  const opfPath = (box && byTag(parse(decode(box), 'text/xml'), 'rootfile')[0]?.getAttribute('full-path')) || Object.keys(zip).find(k => /\.opf$/i.test(k))
  if (!opfPath || !get(opfPath)) fail('Dieses EPUB ist beschädigt: Das Inhaltsverzeichnis der Datei fehlt.')
  const opf = parse(decode(get(opfPath)), 'text/xml')
  const items = new Map(byTag(opf, 'item').map(e => [e.getAttribute('id'), { path: resolve(opfPath, e.getAttribute('href') ?? '')[0], type: e.getAttribute('media-type') ?? '', props: e.getAttribute('properties') ?? '' }]))
  const spine = byTag(opf, 'itemref').filter(e => e.getAttribute('linear') !== 'no').map(e => items.get(e.getAttribute('idref'))).filter(Boolean)

  // Inhaltsverzeichnis: EPUB 3 (nav) oder EPUB 2 (ncx)
  const toc = []
  const all = [...items.values()]
  const nav = all.find(i => /\bnav\b/.test(i.props)), ncx = all.find(i => /ncx/.test(i.type)) ?? all.find(i => /\.ncx$/i.test(i.path))
  if (nav && get(nav.path)) {
    const d = parse(decode(get(nav.path))), navs = byTag(d, 'nav')
    const el = navs.find(n => /toc/.test(n.getAttribute('epub:type') ?? n.getAttribute('role') ?? '')) ?? navs[0]
    const list = (ol, l) => { for (const li of ol?.children ?? []) {
      const a = [...li.children].find(c => /^(a|span)$/i.test(c.localName))
      if (a?.getAttribute('href')) toc.push({ t: a.textContent, to: resolve(nav.path, a.getAttribute('href')), l })
      list([...li.children].find(c => /^ol$/i.test(c.localName)), l + 1)
    } }
    if (el) list(byTag(el, 'ol')[0], 0)
  }
  if (!toc.length && ncx && get(ncx.path)) {
    const pt = (n, l) => { for (const c of n?.children ?? []) if (c.localName === 'navPoint') {
      const k = [...c.children]
      const src = k.find(x => x.localName === 'content')?.getAttribute('src')
      if (src) toc.push({ t: k.find(x => x.localName === 'navLabel')?.textContent, to: resolve(ncx.path, src), l })
      pt(c, l + 1)
    } }
    pt(byTag(parse(decode(get(ncx.path)), 'text/xml'), 'navmap')[0], 0)
  }

  const out = new Text()
  for (let i = 0; i < spine.length; i++) {
    if (i % 4 === 0) await step(i / spine.length)
    const raw = get(spine[i].path)
    if (!raw || /image|css|font/.test(spine[i].type)) continue
    const doc = parse(decode(raw)), start = out.blocks.length
    const at = out.add(doc.body ?? doc.documentElement)
    for (const c of toc) if (c.to[0].toLowerCase() === spine[i].path.toLowerCase()) {
      const el = c.to[1] && (doc.getElementById(c.to[1]) ?? doc.querySelector(`[name="${CSS.escape(c.to[1])}"]`))
      out.chapter(c.t, at.get(el) ?? start, c.l)
    }
  }
  const metaCover = byTag(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content')
  const cov = all.find(i => /cover-image/.test(i.props)) ?? items.get(metaCover) ?? all.find(i => /^image/.test(i.type) && /cover/i.test(i.path))
  const f = n => byTag(opf, n)[0]?.textContent
  return out.finish({ title: f('title') || name, author: byTag(opf, 'creator').map(e => clean(e.textContent)).join(', '), lang: f('language'),
    cover: cov && /^image/.test(cov.type) && get(cov.path) ? new Blob([get(cov.path)], { type: cov.type }) : null })
}

// --- MOBI, AZW, AZW3 -------------------------------------------------------
async function kindle(file, name, step) {
  const h = new DataView(await file.slice(78, 82).arrayBuffer()).getUint32(0)
  if (new DataView(await file.slice(h + 12, h + 14).arrayBuffer()).getUint16(0) !== 0) fail(DRM)
  const { MOBI } = await import('./mobi.js')
  let book
  try { book = await new MOBI({ unzlib: unzlibSync }).open(file) } catch (e) { console.warn(e); fail('Diese Kindle-Datei ist beschädigt oder nutzt eine unbekannte Variante.') }
  const toc = [], flat = (a, l) => { for (const c of a ?? []) { toc.push({ t: c.label, href: c.href, l }); flat(c.subitems, l + 1) } }
  flat(book.toc, 0)
  for (const c of toc) try { c.at = await book.resolveHref(c.href) } catch {}
  const out = new Text(), n = book.sections.length
  for (let i = 0; i < n; i++) {
    if (i % 4 === 0) await step(i / n)
    if (!book.sections[i].createDocument) continue
    const doc = await book.sections[i].createDocument(), start = out.blocks.length
    const at = out.add(doc.body ?? doc.documentElement)
    for (const c of toc) if (c.at?.index === i) {
      let el; try { el = c.at.anchor(doc) } catch {}
      out.chapter(c.t, at.get(el) ?? start, c.l)
    }
  }
  let cover = null; try { cover = await book.getCover() } catch {}
  const m = book.metadata, one = x => Array.isArray(x) ? x.join(', ') : x
  return out.finish({ title: m.title || name, author: one(m.author), lang: one(m.language), cover })
}

// --- FB2 -------------------------------------------------------------------
async function fb2(u8, name) {
  const d = new DOMParser().parseFromString(decode(u8), 'text/xml')
  if (d.querySelector('parsererror')) fail('Diese FB2-Datei ist beschädigt.')
  const out = new Text(), info = byTag(d, 'title-info')[0] ?? d
  const sec = (n, l) => { for (const c of n.children) {
    if (c.localName === 'title') { const t = clean([...c.children].map(p => p.textContent).join(' ') || c.textContent); if (t) { out.chapter(t, out.blocks.length + 1e9, l); out.chapters.at(-1).b = out.blocks.length; out.blocks.push(H + t) } }
    else if (c.localName === 'section') sec(c, l + 1)
    else { const w = d.createElement('div'); w.append(c.cloneNode(true)); w.querySelectorAll('a[type="note"]').forEach(a => a.remove()); out.add(w) }
  } }
  for (const b of byTag(d, 'body')) if (b.getAttribute('name') !== 'notes') sec(b, 0)
  const low = Math.min(...out.chapters.map(c => c.l), 9); out.chapters.forEach(c => c.l -= low)
  let cover = null
  const img = byTag(info, 'coverpage')[0]?.querySelector('*')
  const id = img && [...img.attributes].find(a => a.localName === 'href')?.value.slice(1)
  const bin = id && byTag(d, 'binary').find(b => b.getAttribute('id') === id)
  if (bin) try { cover = new Blob([Uint8Array.from(atob(bin.textContent.replace(/\s/g, '')), c => c.charCodeAt(0))], { type: 'image/jpeg' }) } catch {}
  const a = byTag(info, 'author')[0]
  const p = n => a && byTag(a, n)[0]?.textContent
  return out.finish({ title: byTag(info, 'book-title')[0]?.textContent || name, author: [p('first-name'), p('last-name')].filter(Boolean).join(' '), lang: byTag(info, 'lang')[0]?.textContent, cover })
}

// --- PDF -------------------------------------------------------------------
const script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s) })
async function pdf(u8, name, step) {
  if (!window.pdfjsLib) await script(new URL('./pdf.js', import.meta.url).href)
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.js', import.meta.url).href
  let doc
  try { doc = await pdfjsLib.getDocument({ data: u8, isEvalSupported: false }).promise }
  catch (e) { fail(e?.name === 'PasswordException' ? 'Dieses PDF ist mit einem Passwort geschützt.' : 'Dieses PDF ließ sich nicht öffnen.') }
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    if (i % 3 === 1) await step(i / doc.numPages)
    const page = await doc.getPage(i), { items } = await page.getTextContent()
    const lines = []; let cur = null
    for (const it of items) {
      if (!it.str && !it.hasEOL) continue
      const x = it.transform[4], y = it.transform[5], s = Math.hypot(it.transform[2], it.transform[3]) || it.height
      if (cur && Math.abs(cur.y - y) < Math.max(2, s * .5)) { cur.t += (x - cur.x2 > s * .18 && !/\s$/.test(cur.t) && !/^\s/.test(it.str) ? ' ' : '') + it.str; cur.x2 = x + it.width; if (it.str.trim()) cur.s = Math.max(cur.s, s) }
      else if (it.str.trim()) lines.push(cur = { t: it.str, x, y, s, x2: x + it.width })
    }
    pages.push(lines.map(l => ({ ...l, t: clean(l.t) })).filter(l => l.t)); page.cleanup()
  }
  // Kopf- und Fußzeilen: am Seitenrand, nur Zahlen oder auf vielen Seiten gleich
  const key = t => t.replace(/\d+/g, '#').toLowerCase(), seen = {}
  for (const p of pages) for (const l of new Set([p[0], p.at(-1)])) if (l) seen[key(l.t)] = (seen[key(l.t)] ?? 0) + 1
  const run = l => l && (/^[-–\s]*(\d+|[ivxlc]+)[-–\s]*$/i.test(l.t) || seen[key(l.t)] > Math.max(3, pages.length * .15))
  const sizes = {}
  for (const p of pages) { while (run(p[0])) p.shift(); while (run(p.at(-1))) p.pop(); for (const l of p) { const s = Math.round(l.s * 2) / 2; sizes[s] = (sizes[s] ?? 0) + l.t.length } }
  const body = +(Object.entries(sizes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0)
  if (!body) fail('Dieses PDF enthält nur Bilder von Seiten, keinen Text.')
  const out = new Text(), first = []
  let buf = '', big = 0
  const flush = () => { const s = clean(buf); if (s) { if (big) { out.heads.push({ t: s.slice(0, 120), b: out.blocks.length, l: 1 }); out.blocks.push(H + s) } else out.blocks.push(s) } buf = ''; big = 0 }
  for (const p of pages) {
    const left = Math.min(...p.map(l => l.x)), right = Math.max(...p.map(l => l.x2))
    const gaps = p.slice(1).map((l, i) => p[i].y - l.y).filter(g => g > 0).sort((a, b) => a - b), gap = gaps[gaps.length >> 1] ?? 0
    let mark = null
    p.forEach((l, i) => {
      const prev = p[i - 1], h = l.s > body * 1.18 && l.t.length < 140
      const brk = !!h !== !!big || (prev && prev.y - l.y > gap * 1.45) || (l.x - left > l.s * .8 && (!prev || prev.x - left < l.s * .5)) || (prev && prev.x2 < right - (right - left) * .2 && /[.!?:»“”"…]$/.test(prev.t))
      if (brk) flush()
      if (mark === null) mark = out.blocks.length
      big = h ? 1 : 0
      buf = /\p{L}[-\u00ad]$/u.test(buf) && /^\p{Ll}/u.test(l.t) ? buf.replace(/[-\u00ad]$/, '') + l.t : buf + ' ' + l.t
    })
    first.push(mark ?? out.blocks.length)
  }
  flush()
  try {
    const walk = async (a, l) => { for (const o of a ?? []) {
      const dest = typeof o.dest === 'string' ? await doc.getDestination(o.dest) : o.dest
      if (dest) { const pi = await doc.getPageIndex(dest[0]); let b = first[pi]
        for (let k = b; k < (first[pi + 1] ?? out.blocks.length) + 1; k++) if (out.blocks[k] && norm(o.title) && norm(out.blocks[k]).startsWith(norm(o.title))) { b = k; break }
        out.chapter(o.title, b, l) }
      await walk(o.items, l + 1)
    } }
    await walk(await doc.getOutline(), 0)
  } catch (e) { console.warn(e) }
  let cover = null
  try {
    const page = await doc.getPage(1), v = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: 360 / v.width })
    const c = Object.assign(document.createElement('canvas'), { width: 360, height: Math.round(vp.height) })
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
    cover = await new Promise(r => c.toBlob(r, 'image/jpeg', .8))
  } catch {}
  let m = {}; try { m = (await doc.getMetadata()).info } catch {}
  doc.destroy()
  return out.finish({ title: m.Title || name, author: m.Author, lang: m.Language, cover })
}

// --- Text und HTML ---------------------------------------------------------
function txt(u8, name) {
  const s = decode(u8).replace(/\r\n?/g, '\n'), out = new Text()
  const paras = /\n\s*\n/.test(s) ? s.split(/\n\s*\n/) : s.split('\n')
  for (const p of paras) {
    const t = clean(p.replace(/^#+\s/, '')); if (!/[\p{L}\p{N}]/u.test(t)) continue
    if (/^#+\s/.test(p) || (t.length < 60 && /^(kapitel|chapter|teil|part|prolog|epilog|vorwort|[ivxlc]+\.?$|\d+\.?$)/i.test(t))) { out.heads.push({ t, b: out.blocks.length, l: 1 }); out.blocks.push(H + t) }
    else out.blocks.push(t)
  }
  return out.finish({ title: name })
}
function html(u8, name) {
  const d = parse(decode(u8), 'text/html'), out = new Text()
  out.add(d.body)
  return out.finish({ title: d.title || name, author: d.querySelector('meta[name=author]')?.content, lang: d.documentElement.lang })
}

// Erkennt das Format am Inhalt, nicht an der Dateiendung
export async function readBook(file, onProgress = () => {}) {
  const step = async f => { onProgress(f); await new Promise(r => setTimeout(r)) }
  const name = file.name.replace(/(\.fb2)?\.[^.]+$/i, '').replace(/_/g, ' ')
  const ext = file.name.split('.').pop().toLowerCase()
  await step(0)
  const u8 = new Uint8Array(await file.arrayBuffer())
  if (!u8.length) fail('Diese Datei ist leer.')
  const magic = new TextDecoder('latin1').decode(u8.subarray(0, 1024))
  try {
    if (magic.slice(60, 68) === 'BOOKMOBI') return await kindle(file, name, step)
    if (magic.slice(60, 68) === 'TEXtREAd') fail('Dieses sehr alte Palm-Format lässt sich hier nicht lesen. Als EPUB oder AZW3 klappt es.')
    if (/^.?DRMION/.test(magic)) fail(DRM)
    if (magic.startsWith('CONT') || magic.startsWith('TPZ') || ext === 'kfx') fail('Das neue Kindle-Format KFX lässt sich hier nicht lesen. Als EPUB oder AZW3 klappt es.')
    if (magic.startsWith('PK')) {
      let zip; try { zip = unzipSync(u8, { filter: f => !/\.(ttf|otf|woff2?|mp3|mp4|m4a)$/i.test(f.name) }) } catch { fail('Diese Datei ist beschädigt und lässt sich nicht entpacken.') }
      const fb = Object.keys(zip).find(k => /\.fb2$/i.test(k))
      if (fb) return await fb2(zip[fb], name)
      if (Object.keys(zip).some(k => /\.opf$|container\.xml$/i.test(k))) return await epub(zip, name, step)
      fail('In diesem Archiv steckt kein E-Book.')
    }
    if (/%PDF-/.test(magic)) return await pdf(u8, name, step)
    if (/<FictionBook/i.test(magic)) return await fb2(u8, name)
    if (/<(!doctype html|html|body)/i.test(magic)) return html(u8, name)
    if (u8.subarray(0, 4096).includes(0) && !(u8[0] >= 0xfe && u8[1] >= 0xfe)) fail('Dieses Format kenne ich nicht. Es gehen EPUB, AZW3, AZW, MOBI, PRC, FB2, PDF, TXT und HTML.')
    return txt(u8, name)
  } catch (e) {
    if (e instanceof BookError) throw e
    console.error(e); throw new BookError('Diese Datei ließ sich nicht lesen. Vielleicht ist sie beschädigt.')
  }
}
