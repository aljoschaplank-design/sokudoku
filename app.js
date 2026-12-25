import * as S from './store.js'
import * as E from './echo.js'
import { training, emptyGym, mergeGym } from './train.js'

const H = '\u0001' // kennzeichnet Überschriften, siehe formats.js

const $ = id => document.getElementById(id), root = document.documentElement
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const el = (sel, p = document) => p.querySelector(sel), els = (sel, p = document) => [...p.querySelectorAll(sel)]

// --- Einstellungen ---------------------------------------------------------
const P = { wpm: 300, n: 1, pause: 1, size: 100, font: 'Literata', paper: 'auto', orp: true, ramp: true, mode: 'focus', echo: false, echoMin: 4, echoAI: true, echoSeen: false, log: [], gym: emptyGym(), ...S.ls.get('prefs', {}) }
const extra = { 'EB Garamond': 'EB+Garamond:wght@400..600', 'Atkinson Hyperlegible': 'Atkinson+Hyperlegible:wght@400;700' }, fonts = new Set()
function needFont(f) { if (!extra[f] || fonts.has(f)) return; fonts.add(f); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = `https://fonts.googleapis.com/css2?family=${extra[f]}&display=swap`; l.onload = () => document.fonts.load(`500 40px "${f}"`).then(relayout); document.head.append(l) }
function applyPrefs() {
  needFont(P.font)
  root.style.setProperty('--rf', `"${P.font}",Georgia,serif`)
  if (P.paper === 'auto') delete root.dataset.paper; else root.dataset.paper = P.paper
  $('wpm').innerHTML = `${P.wpm}<small>W/Min</small>`
  $('sWpm').value = P.wpm; $('oWpm').value = `${P.wpm} Wörter/Min`; $('sSize').value = P.size; $('oSize').value = P.size + ' %'
  $('sOrp').checked = P.orp; $('sRamp').checked = P.ramp
  $('echoB').classList.toggle('on', P.echo)
  for (const g of els('.seg[data-k]')) for (const b of g.children) b.setAttribute('aria-pressed', String(P[g.dataset.k]) === b.dataset.v)
  for (const b of $('mode').children) b.setAttribute('aria-pressed', P.mode === b.dataset.v)
  for (const id of ['sWpm', 'sSize']) fill($(id))
}
const fill = r => r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%')
function pref(k, v) { P[k] = v; applyPrefs(); S.savePrefs(P); if (B) { if (k === 'pause') timing(); if (k === 'mode' || k === 'size' || k === 'font') relayout(); else draw() } }

// --- Meldungen -------------------------------------------------------------
let toastT, toastEnd
function toast(msg, label, act, ms = 6000, end) {
  clearTimeout(toastT); toastEnd?.(); toastEnd = end
  const t = $('toast'), b = el('button', t); el('span', t).textContent = msg; b.hidden = !label; b.textContent = label ?? ''
  b.onclick = () => { toastEnd = null; t.hidden = true; clearTimeout(toastT); act() }
  t.hidden = false; toastT = setTimeout(() => { t.hidden = true; const e = toastEnd; toastEnd = null; e?.() }, ms)
}
const dur = min => min < 1 ? 'unter 1 Min.' : min < 60 ? `${Math.round(min)} Min.` : `${Math.floor(min / 60)} Std. ${Math.round(min % 60)} Min.`

// --- Regal -----------------------------------------------------------------
const cloths = ['#5a1028', '#1d4a55', '#3a3f48', '#7a4a16', '#27407c', '#5b2f58']
const tint = b => cloths[[...b.title].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7) % cloths.length]
const frac = b => Math.min(1, (S.pos[b.id]?.i ?? 0) / Math.max(1, b.words - 1))
const cover = b => b.cover?.startsWith('data:image/') ? `<img src="${esc(b.cover)}" alt="">` : `<span class="g"><span>${esc(b.title)}</span><small>${esc(b.author)}</small></span>`
let editing = false, hidden = new Set()
const sorted = () => [...S.books.values()].filter(b => !hidden.has(b.id)).sort((a, b) => Math.max(S.pos[b.id]?.t ?? 0, b.added) - Math.max(S.pos[a.id]?.t ?? 0, a.added))
const icon = { up: '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>' }

function library() {
  if (!$('reader').hidden || gym?.open()) return
  gym?.overview()
  const L = sorted(), b = L[0], waiting = !b && S.cloud.state === 'wait' && !!window.claude
  $('shelfHead').hidden = !b; if (!b) editing = false
  $('edit').setAttribute('aria-pressed', editing); $('edit').textContent = editing ? 'Fertig' : 'Bearbeiten'
  $('grid').innerHTML = L.map(b => `<div class="it"><button data-open="${esc(b.id)}" aria-label="${esc(b.title)} lesen"><span class="cov"><span style="--c:${tint(b)}">${cover(b)}</span><span class="foil"></span></span><h3>${esc(b.title)}</h3><p>${frac(b) >= 1 ? 'Ausgelesen' : S.pos[b.id]?.i ? Math.max(1, Math.round(frac(b) * 100)) + ' % gelesen' : 'Neu'}</p><span class="pr" style="display:block"><i style="width:${frac(b) * 100}%"></i></span></button>${editing ? `<button class="del" data-del="${esc(b.id)}" aria-label="${esc(b.title)} löschen"><span>×</span></button>` : ''}</div>`).join('')
  $('store').textContent = { wait: '', on: b ? 'Bücher und Lesestellen sind privat in deinem Konto gesichert.' : '', off: b ? 'Bücher und Lesestellen liegen gerade nur in diesem Browser. Lösche die Browserdaten nicht.' : '', full: 'Der Speicher in deinem Konto ist voll. Neue Bücher bleiben nur auf diesem Gerät. Lösche ältere Bücher, um Platz zu schaffen.' }[S.cloud.state]
  hero(b, waiting)
}
function hero(b, waiting) {
  const p = b ? frac(b) : 0, go = $('heroGo'), alt = $('heroAlt')
  if (!waiting) go.hidden = alt.hidden = false
  if (b) {
    $('heroT').textContent = b.title
    const lv = E.level(P.log)
    $('heroP').textContent = [b.author, p >= 1 ? 'ausgelesen' : 'noch ' + dur(b.words * (1 - p) / P.wpm)].filter(Boolean).join(', ') + (lv ? (p >= 1 ? '. ' : ' ') + `Dein Tempo mit Verständnis: etwa ${lv} W/Min.` : '')
    go.textContent = p >= 1 ? 'Von vorn lesen' : S.pos[b.id]?.i ? 'Weiterlesen' : 'Lesen'
    go.onclick = $('heroBook').onclick = () => open(b.id)
    $('heroBook').setAttribute('aria-label', b.title + ' lesen')
    excerpt(b, p)
    alt.innerHTML = icon.up + 'E-Book hochladen'; alt.onclick = pick
  } else {
    if (waiting) return
    S.ls.set('hero', null); titelbild.set(KAFKA, 0)
    $('heroT').textContent = 'Leg dein erstes Buch ein'
    $('heroP').textContent = 'Die Datei wird auf deinem Gerät gelesen. Gesichert wird nur der Text mit deiner Lesestelle.'
    go.innerHTML = icon.up + 'E-Book hochladen'; go.onclick = $('heroBook').onclick = pick; $('heroBook').setAttribute('aria-label', 'E-Book hochladen')
    alt.textContent = 'Mit Kafka ausprobieren'; alt.onclick = sample
  }
}
const KAFKA = 'Als Gregor Samsa eines Morgens aus unruhigen Träumen erwachte, fand er sich in seinem Bett zu einem ungeheueren Ungeziefer verwandelt.'.split(' ')
async function excerpt(b, p, t) { // die nächsten Wörter dieses Buchs; für den nächsten Start gemerkt
  const at = S.pos[b.id]?.i ?? 0, key = b.id + ':' + at, old = S.ls.get('hero', null)
  let words = old?.key === key ? old.words : null
  if (!words) {
    try { t ??= tokens((await S.text(b.id)).text) } catch { return }
    if (B || at !== (S.pos[b.id]?.i ?? 0) || sorted()[0]?.id !== b.id) return
    words = t.W.slice(Math.min(at, Math.max(0, t.W.length - 20)), at + 40)
  }
  titelbild.set(words, p); S.ls.set('hero', { key, words, p, t: b.title, line: $('heroP').textContent, go: $('heroGo').textContent })
}
function range(t, a, z, m0, m1, ids) { // Wörter als HTML, [m0,m1) markiert
  let s = ''
  for (let k = a; k < z; k++) { if (k > a && !t.G[k]) s += t.start(k) ? '<br>' : ' '
    const w = esc(t.W[k]); s += k >= m0 && k < m1 ? `<mark class="rub" style="background:none">${w}</mark>` : ids ? `<span data-i="${k}">${w}</span>` : w }
  return s
}

let gym
const pick = () => $('file').click()
$('file').onchange = async e => { const f = [...e.target.files]; e.target.value = ''; await take(f) }
async function take(files) {
  let last, ok = 0
  for (const f of files) {
    $('busyT').textContent = `„${f.name}“ wird eingelegt`; const bar = el('#busy i'); bar.style.width = '4%'; $('busy').hidden = false
    try { const { readBook } = await import('./formats.js'); const b = await readBook(f, p => { bar.style.width = 4 + p * 92 + '%' }); last = await shelve(b); ok++ }
    catch (e) { $('busy').hidden = true; if (!e.message) console.error(e); toast(`${f.name}: ${e.message}`, 'Andere Datei', pick, 12000) }
  }
  $('busy').hidden = true; library()
  if (ok === 1 && files.length === 1) open(last)
}
async function sample() {
  try { const r = await (await fetch('sample.json')).json(); open(await shelve({ ...r, cover: null })) } catch (e) { console.error(e); toast('Das Beispiel ließ sich nicht laden. Prüfe die Verbindung.', 'Nochmal', sample) }
}
async function shelve(b) {
  const text = b.blocks.join('\n')
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.title + text))
  const id = [...new Uint8Array(h)].slice(0, 10).map(x => x.toString(16).padStart(2, '0')).join('')
  if (S.books.has(id)) { toast('Dieses Buch steht schon im Regal. Deine Lesestelle ist noch da.'); return id }
  await S.add({ id, title: b.title.slice(0, 300), author: b.author.slice(0, 200), lang: b.lang, words: tokens(text).W.length, cover: await thumb(b.cover), added: Date.now() }, { text, ch: b.chapters })
  return id
}
async function thumb(blob) {
  if (!blob) return null
  const url = URL.createObjectURL(blob)
  try {
    const im = new Image(); im.src = url; await im.decode()
    const s = Math.min(1, 280 / im.naturalWidth), c = document.createElement('canvas'); c.width = Math.max(1, im.naturalWidth * s); c.height = Math.min(560, Math.max(1, im.naturalHeight * s))
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, im.naturalHeight * s)
    return c.toDataURL('image/jpeg', .74)
  } catch { return null } finally { URL.revokeObjectURL(url) }
}
$('grid').onclick = e => {
  const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]')
  if (d) { const id = d.dataset.del, b = S.books.get(id); hidden.add(id); library(); toast(`„${b.title}“ gelöscht`, 'Rückgängig', () => { hidden.delete(id); library() }, 6000, () => { hidden.delete(id); S.remove(id).then(library) }) }
  else if (o && !editing) open(o.dataset.open)
}
$('edit').onclick = () => { editing = !editing; library() }
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop') })
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop') })
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); if (e.dataTransfer.files.length) { close(); take([...e.dataTransfer.files]) } })

// --- Text → Wörter ---------------------------------------------------------
// Achtung: Lesestellen sind Wortnummern. Wer diese Zerlegung ändert, verschiebt gespeicherte Stellen.
const cache = { t: null, r: null }
function tokens(text) {
  if (cache.t === text) return cache.r
  const W = [], G = [], bs = [], hd = []
  for (const raw of text.split('\n')) {
    const head = raw[0] === H, s = head ? raw.slice(1) : raw, from = W.length
    bs.push(from); hd.push(head)
    for (const m of s.matchAll(/([^\s—]+—*|—+)(\s*)/g)) {
      const w = m[1], prev = W.length - 1
      if (!/[\p{L}\p{N}]/u.test(w) && prev >= from) W[prev] += (gl ? '' : ' ') + w  // einzelne Satzzeichen hängen am Wort davor
      else if (prev >= from && !/[\p{L}\p{N}]/u.test(W[prev])) W[prev] += (gl ? '' : ' ') + w
      else { W.push(w); G.push(prev >= from && gl ? 1 : 0) }
      var gl = !m[2]
    }
    gl = false
  }
  bs.push(W.length)
  const starts = new Set(bs)
  cache.t = text
  return cache.r = { W, G, bs, hd, start: k => starts.has(k) }
}
const pivot = w => { const m = w.match(/^[^\p{L}\p{N}]*/u)[0].length, core = w.slice(m).replace(/[^\p{L}\p{N}]+$/u, '').length || 1; return Math.min(w.length - 1, m + (core < 2 ? 0 : core < 6 ? 1 : core < 10 ? 2 : core < 14 ? 3 : 4)) }
const ends = w => /[.!?…:]["»«”“‘’)\]]*(\s*[–—])?$/.test(w)

// --- Lesen -----------------------------------------------------------------
let B = null, i = 0, end = 1, playing = false, due = 0, ramp = 0, raf = 0, segEl = -1, spans = [], lit = [], page = 0, step = 1 , lock = null
const N = () => B.t.W.length
function blockOf(k) { let a = 0, z = B.t.bs.length - 2; while (a < z) { const m = a + z + 1 >> 1; B.t.bs[m] <= k ? a = m : z = m - 1 } return a }
function chapterOf(k) { let a = 0; const c = B.ch; let z = c.length - 1; while (a < z) { const m = a + z + 1 >> 1; c[m].w <= k ? a = m : z = m - 1 } return a }
function chunkEnd(k) { const { W } = B.t; let j = k + 1; while (j < N() && j < k + P.n && !B.t.start(j) && !ends(W[j - 1])) j++; return j }
function timing() {
  const { W } = B.t, T = B.T = new Float64Array(N() + 1), p = P.pause
  for (let k = 0; k < N(); k++) {
    const w = W[k]; let m = 1 + Math.min(.7, Math.max(0, w.length - 8) * .06); if (/\d/.test(w)) m += .3
    if (ends(w)) m += 1.1 * p; else if (/[,;–—)]["»«”“]*$/.test(w)) m += .5 * p
    if (B.t.start(k + 1)) m += .8 * p
    T[k + 1] = T[k] + m
  }
  B.k = N() / T[N()]   // so stimmt das eingestellte Tempo im Mittel, Pausen eingerechnet
}
const minutes = (a, z) => (B.T[z] - B.T[a]) * B.k / P.wpm

async function open(id) {
  const m = S.books.get(id); if (!m) return
  let body
  $('busyT').textContent = `„${m.title}“ wird aufgeschlagen`; el('#busy i').style.width = '60%'
  const wait = setTimeout(() => { $('busy').hidden = false }, 250)
  try { body = await S.text(id) } catch (e) { console.warn(e); toast('Der Text dieses Buchs ist gerade nicht erreichbar. Prüfe die Verbindung oder lade die Datei erneut hoch.', 'Nochmal', () => open(id), 9000); return } finally { clearTimeout(wait); $('busy').hidden = true }
  titelbild.stop()
  const t = tokens(body.text)
  B = { ...m, t, text: body.text, ch: body.ch.map(c => ({ ...c, w: t.bs[c.b] ?? 0 })), segs: [], openT: S.pos[id]?.t ?? 0 }
  let s = null; const heads = new Set(body.ch.map(c => c.b))
  for (let b = 0; b < t.bs.length - 1; b++) { if (!s || (heads.has(b) && t.bs[b] > s.w0 + 1 && !(t.hd[b - 1] && b - s.b0 < 3)) || t.bs[b + 1] - s.w0 > 2600) B.segs.push(s = { b0: b, w0: t.bs[b] }); s.b1 = b + 1; s.w1 = t.bs[b + 1] }
  timing()
  i = Math.min(S.pos[id]?.i ?? 0, N() - 1); if (i >= N() - 1) i = 0
  segEl = -1; anchor = i; next = null
  $('lib').hidden = true; $('reader').hidden = false; document.body.classList.add('read')
  $('stage').lang = m.lang; relayout()
  if (!P.echoSeen) { P.echoSeen = true; S.savePrefs(P); toast('Neu: Echo findet dein bestes Tempo.', 'Ansehen', openEcho, 9000) }
}
function close() {
  if (!B) return
  pause(); full(false); S.setPos(B.id, i, true); B = null
  $('reader').hidden = true; $('lib').hidden = false; document.body.classList.remove('read'); library(); scrollTo(0, 0)
}

const cx = document.createElement('canvas').getContext('2d')
let size = 48
function relayout() {
  if (!B) return
  const W = $('stage').clientWidth, isPage = P.mode === 'page'
  size = Math.round(Math.min(78, Math.max(38, W * .122)) * P.size / 100 * [0, 1, .78, .66, .58, .52][P.n])
  $('reader').style.setProperty('--fs', size + 'px')
  $('reader').style.setProperty('--ps', (W > 700 ? 20 : 18) * P.size / 100 + 'px')
  $('focus').hidden = isPage; $('page').hidden = !isPage
  if (isPage) {
    const pad = Math.max(20, W > 1100 ? (W - 1020) / 2 : W * .06), cols = W > 820 ? 2 : 1, gap = cols > 1 ? 64 : pad * 2, f = el('.flow'), w = W - pad * 2, cw = (w - (cols - 1) * gap) / cols
    $('reader').style.setProperty('--pad', pad + 'px'); f.style.columnWidth = Math.floor(cw * 100) / 100 + 'px'; f.style.columnGap = gap + 'px'; step = cols * (cw + gap); segEl = -1
  }
  draw()
}
new ResizeObserver(() => relayout()).observe($('stage'))
document.fonts?.ready.then(relayout); document.fonts?.addEventListener?.('loadingdone', () => { if (!playing) relayout() })

function draw() {
  if (!B) return
  end = chunkEnd(i)
  P.mode === 'page' ? drawPage() : drawFocus()
  if (!playing) status()
}
function chunkText() { let s = B.t.W[i]; for (let k = i + 1; k < end; k++) s += (B.t.G[k] ? '' : ' ') + B.t.W[k]; return s }
function drawFocus() {
  const s = chunkText(), many = end - i > 1, W = $('stage').clientWidth
  let k = 0
  if (many) { const m = s.length / 2; for (let j = 0, best = 1e9; j < s.length; j++) if (/[\p{L}\p{N}]/u.test(s[j]) && Math.abs(j - m) < best) { best = Math.abs(j - m); k = j } } else k = pivot(s)
  const [a, b, c] = $('w').children
  a.textContent = s.slice(0, k); b.textContent = s[k]; c.textContent = s.slice(k + 1); b.style.color = P.orp ? '' : 'inherit'
  cx.font = `500 ${size}px "${P.font}",Georgia,serif`; cx.fontKerning = 'none'
  const wa = cx.measureText(s.slice(0, k)).width, wb = cx.measureText(s[k]).width, all = cx.measureText(s).width
  const px = P.orp ? W * (P.n > 1 ? .5 : .4) : W / 2, l = P.orp ? wa + wb / 2 : all / 2, r = all - l
  const z = Math.min(1, (px - 16) / l, (W - px - 16) / Math.max(1, r))
  $('w').style.transform = `translateX(${px - l * z}px) scale(${z})`
  $('rail').style.setProperty('--px', px - 18 + 'px'); $('rail').classList.toggle('off', !P.orp)
  for (const t of $('rail').children) t.hidden = !P.orp
  if (!playing) { let q = i; while (q > 0 && i - q < 24 && !B.t.start(q)) q--; $('ctx').innerHTML = range(B.t, q, Math.min(N(), end + 90), i, end, true) }
}
function buildSeg(n) {
  segEl = n; const s = B.segs[n], { W, G, bs, hd } = B.t; let h = ''
  for (let b = s.b0; b < s.b1; b++) {
    let x = ''; for (let k = bs[b]; k < bs[b + 1]; k++) x += (k > bs[b] && !G[k] ? ' ' : '') + `<span>${esc(W[k])}</span>`
    h += hd[b] ? `<h3>${x}</h3>` : `<p${b === 0 || hd[b - 1] ? ' class="n"' : ''}>${x}</p>`
  }
  const f = el('.flow'); f.style.transition = 'none'; f.innerHTML = h; spans = els('span', f); lit = []
  page = -1
}
const pageAt = k => { const r = spans[k - B.segs[segEl].w0]?.getClientRects()[0]; return r ? Math.floor((r.left - el('.flow').getBoundingClientRect().left + 2) / step) : 0 }
function drawPage() {
  let n = B.segs.findIndex(s => i < s.w1); if (n < 0) n = B.segs.length - 1
  const fresh = n !== segEl; if (fresh) buildSeg(n)
  const s = B.segs[n]
  for (const x of lit) x.classList.remove('on'); lit = spans.slice(i - s.w0, end - s.w0); for (const x of lit) x.classList.add('on')
  const p = pageAt(i); if (p !== page) { page = p; const f = el('.flow'); f.style.transform = `translateX(${-p * step}px)`; if (fresh) { f.offsetWidth; } }
  if (fresh) requestAnimationFrame(() => { el('.flow').style.transition = '' })
}
function turn(d) { // blättern: die Lesestelle geht mit auf die neue Seite
  let n = segEl, p = page + d
  if (p < 0) { if (!n) return; buildSeg(--n); p = pageAt(B.segs[n].w1 - 1) } else if (p > pageAt(B.segs[n].w1 - 1)) { if (n + 1 >= B.segs.length) return; buildSeg(++n); p = 0 }
  const s = B.segs[n]; let a = s.w0, z = s.w1 - 1
  while (a < z) { const m = a + z >> 1; pageAt(m) < p ? a = m + 1 : z = m }
  i = a; draw(); keep()
}
function status() {
  const p = i / Math.max(1, N() - 1), c = chapterOf(i), cw = B.ch[c + 1]?.w ?? N(), W = innerWidth, k = Math.min(20, W * .035)
  $('reader').style.setProperty('--el', 3 + p * k + 'px'); $('reader').style.setProperty('--er', 3 + (1 - p) * k + 'px')
  $('rh').textContent = B.ch[c].t === 'Anfang' ? B.title : B.ch[c].t
  if (!scrubbing) { $('scrub').value = p * 1000; fill($('scrub')) }
  $('pc').textContent = `${Math.round(p * 100)} %, Kapitel noch ${dur(minutes(i, cw))}`; $('left').textContent = `Buch noch ${dur(minutes(i, N()))}`
  $('scrub').setAttribute('aria-valuetext', Math.round(p * 100) + ' Prozent')
}

function loop(now) {
  if (!playing) return
  if (now >= due) {
    if (end >= N()) { i = N() - 1; pause(); toast('Ende des Buchs', 'Von vorn', () => jump(0)); S.setPos(B.id, i, true); return }
    i = end; draw(); if (echoStep()) return
    due = Math.max(due, now - 60) + hold()
    if (now - saved > 4000) { saved = now; S.setPos(B.id, i, now - cloudAt > 20000 && !!(cloudAt = now)) }
  }
  raf = requestAnimationFrame(loop)
}
let saved = 0, cloudAt = 0
const hold = () => minutes(i, end) * 60000 * (ramp > 0 ? 1 + ramp-- * .12 : 1)
function start() {
  if (!B || playing) return
  if (i >= N() - 1) i = 0
  $('toast').hidden = true
  playing = true; ramp = P.ramp ? 8 : 0; $('reader').classList.add('play'); setPlayLabel(); draw()
  saved = cloudAt = performance.now(); due = performance.now() + hold() + 180; raf = requestAnimationFrame(loop)
  navigator.wakeLock?.request('screen').then(l => { playing ? lock = l : l.release() }).catch(() => {})
}
function pause() {
  if (!playing) return
  playing = false; cancelAnimationFrame(raf); $('reader').classList.remove('play'); setPlayLabel(); lock?.release().catch(() => {}); lock = null; draw(); keep()
}
const setPlayLabel = () => $('play').setAttribute('aria-label', playing ? 'Pause' : 'Start')
const toggle = () => playing ? pause() : start()
const keep = () => B && S.setPos(B.id, i, true)
const go = k => { if (Math.abs(k - i) > 200) { anchor = Math.max(0, k); next = null } i = Math.max(0, Math.min(N() - 1, k)); ramp = P.ramp ? 4 : 0; due = performance.now() + 400; draw(); if (playing) due = performance.now() + hold() + 250; else keep() }
function jump(k) { const from = i; go(k); if (Math.abs(from - k) > 200) toast('Gesprungen', 'Zurück zur alten Stelle', () => go(from)) }
function sentence(d) {
  const { W } = B.t, isS = k => k <= 0 || B.t.start(k) || ends(W[k - 1])
  let k = i
  if (d < 0) { while (!isS(k)) k--; if (i - k < 3 && k > 0) { k--; while (!isS(k)) k-- } } else { k++; while (k < N() - 1 && !isS(k)) k++ }
  go(k)
}

// --- Bedienung -------------------------------------------------------------
$('play').onclick = $('mplay').onclick = toggle; $('back').onclick = close; $('mback').onclick = () => sentence(-1)
const tempo = d => { pref('wpm', Math.max(60, Math.min(1000, P.wpm + d))) }
$('slow').onclick = () => tempo(-20); $('fast').onclick = () => tempo(20)
$('mode').onclick = e => { const b = e.target.closest('[data-v]'); if (b) pref('mode', b.dataset.v) }
let down = null, ft
const flash = () => { $('hint').textContent = P.wpm + ' W/Min'; $('hint').hidden = false; clearTimeout(ft); ft = setTimeout(() => { $('hint').hidden = true }, 700) }
$('reader').addEventListener('click', e => { if (playing && e.target === $('reader')) pause() })
const st = $('stage')
st.onpointerdown = e => { down = { x: e.clientX, y: e.clientY, t: e.timeStamp } }
st.onpointercancel = () => { down = null }
st.onpointerup = e => {
  if (!down || !B) return
  const dx = e.clientX - down.x, dy = e.clientY - down.y; down = null
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) { if (P.mode === 'page') { const was = playing; pause(); turn(dx < 0 ? 1 : -1); if (was) start() } else sentence(dx < 0 ? 1 : -1); return }
  if (Math.abs(dy) > 45) { tempo(dy < 0 ? 20 : -20); if (playing) flash(); return }
  if (Math.hypot(dx, dy) > 14) return
  if (!playing) { // ein Wort antippen setzt die Lesestelle dorthin
    const s = e.target.closest?.('#page span,#ctx span'); let k = -1
    if (s) k = s.dataset.i ? +s.dataset.i : B.segs[segEl].w0 + spans.indexOf(s)
    if (k >= 0 && (k < i || k >= end)) return go(k)
  }
  toggle()
}
let scrubbing = false, scrubFrom = 0
$('scrub').oninput = e => { if (!scrubbing) { scrubbing = true; scrubFrom = i; pause() } fill(e.target); let k = Math.round(e.target.value / 1000 * (N() - 1)); i = k; draw() }
$('scrub').onchange = () => { if (!scrubbing) return; while (i > 0 && !B.t.start(i) && !ends(B.t.W[i - 1])) i--; scrubbing = false; draw(); keep(); const f = scrubFrom; if (Math.abs(f - i) > 200) toast('Gesprungen', 'Zurück zur alten Stelle', () => go(f)) }

// --- Echo ------------------------------------------------------------------
let anchor = 0, next = null, ctl = null   // anchor: ab hier wurde zusammenhängend gelesen; next: vorab geladene Frage
const eb = $('eb'), need = () => P.wpm * P.echoMin
function echoStep() {
  if (!P.echo) return false
  const got = i - anchor
  if (!next && E.warm && P.echoAI && got > need() - P.wpm * .6 && got > 80) { const a = anchor, z = i; next = E.askClaude(B.t, a, z, (ctl = new AbortController()).signal).catch(() => null) }
  if (got < need() || !(B.t.start(i) || ends(B.t.W[i - 1]))) return false
  pause(); check(); return true
}
async function check() {
  const a = i - anchor >= 80 ? anchor : Math.max(0, i - 300), z = i, book = B, d = $('echo')
  if (!d.open) d.showModal()
  if (z - a < 60) { eb.innerHTML = '<p class="lead">Lies zuerst ein Stück, etwa eine halbe Minute. Dann gibt es genug Stoff für eine Frage.</p><button class="big" data-go>Weiterlesen</button>'; return }
  let q = null
  if (P.echoAI && await E.hasClaude()) {
    eb.innerHTML = '<div class="rings"><i></i><i></i><i></i></div><p class="lead" style="text-align:center">Claude liest den Abschnitt und stellt dir eine Frage.</p><button class="skip" data-gap>Lieber gleich eine Lückenfrage</button>'
    const gap = new Promise(r => { eb.querySelector('[data-gap]').onclick = () => r('gap') })
    const run = (async () => { const got = next && await next; next = null; if (got) return got; return E.askClaude(book.t, a, z, (ctl = new AbortController()).signal) })().catch(e => { console.warn(e); return null })
    q = await Promise.race([run, gap]); if (q === 'gap') { ctl?.abort(); q = null }
  }
  if (!d.open || B !== book) return
  q ??= E.askGap(book.t, a, z)
  next = null
  if (!q) { eb.innerHTML = '<p class="lead">Zu diesem Abschnitt gibt es keine brauchbare Frage. Lies einfach weiter, die nächste kommt später.</p><button class="big" data-go>Weiterlesen</button>'; anchor = i; return }
  eb.innerHTML = `<p class="lead">${q.kind === 'gap' ? 'Welches Wort fehlt?' : 'Was hast du gerade gelesen?'}</p><p class="ask" lang="${esc(book.lang)}">${esc(q.q)}</p>${q.options.map((o, n) => `<button class="opt" data-n="${n}">${esc(o)}</button>`).join('')}<button class="skip" data-n="-1">Weiß ich nicht</button>`
  d.scrollTop = 0
  for (const b of els('[data-n]', eb)) b.onclick = () => answer(q, +b.dataset.n)
}
function answer(q, n) {
  const ok = q.options[n] === q.right, from = P.wpm, to = E.nextTempo(from, ok, P.log.length)
  P.log = [...P.log, { t: Date.now(), w: from, ok }].slice(-60); anchor = i; pref('wpm', to)
  els('.opt', eb).forEach((b, k) => { b.disabled = true; if (q.options[k] === q.right) b.classList.add('ok'); else if (k === n) b.classList.add('no') })
  el('.skip', eb)?.remove(); for (const b of els('.opt', eb)) if (!b.classList.contains('ok') && !b.classList.contains('no')) b.remove()
  el('.lead', eb).textContent = ok ? 'Stimmt, du bist voll dabei.' : n < 0 ? 'Das wäre die Antwort gewesen:' : 'Nicht ganz. Richtig ist die dunkle Antwort.'
  eb.insertAdjacentHTML('beforeend', `<div class="new"><s>${from}</s><b>${to}</b><span>W/Min ab jetzt</span></div><p class="lead">${verdict()}</p>${chart()}<button class="big" data-go>Weiterlesen</button>${ok ? '' : `<button class="big alt" data-at="${q.at >= 0 ? q.at : q.a}">${q.at >= 0 ? 'Stelle nachlesen' : 'Abschnitt nochmal lesen'}</button>`}`)
}
function verdict() { const l = E.level(P.log), m = 4 - P.log.length; return l ? `Dein Tempo mit Verständnis liegt gerade bei etwa ${l} W/Min.` : `Noch ${m} ${m === 1 ? 'Frage' : 'Fragen'}, dann kennt Echo dein Tempo.` }
function chart() {
  const L = P.log.slice(-16); if (L.length < 2) return ''
  const W = Math.min(520, innerWidth - 40), lo = Math.min(...L.map(x => x.w)), hi = Math.max(...L.map(x => x.w)), y = v => 18 + (hi - v) / Math.max(1, hi - lo) * 100, x = k => 44 + k * (W - 56) / (L.length - 1)
  return `<svg class="ch" viewBox="0 0 ${W} 150" role="img" aria-label="Tempo bei den letzten ${L.length} Fragen, zuletzt ${L.at(-1).w} Wörter pro Minute"><text x="0" y="${y(hi) + 4}">${hi}</text>${hi > lo ? `<text x="0" y="${y(lo) + 4}">${lo}</text>` : ''}<polyline points="${L.map((p, k) => x(k) + ',' + y(p.w)).join(' ')}" fill="none" stroke="var(--line)" stroke-width="2"/>${L.map((p, k) => `<circle cx="${x(k)}" cy="${y(p.w)}" r="5.5" stroke="var(--rub)" stroke-width="2" fill="${p.ok ? 'var(--rub)' : 'var(--sheet)'}"/>`).join('')}<text x="44" y="146">Gefüllt: richtig, leer: falsch</text></svg>`
}
async function echoHome() {
  const has = await E.hasClaude()
  eb.innerHTML = `<p class="lead">Echo findet das Tempo, bei dem du noch verstehst, was du liest. Es stellt dir unterwegs kurze Fragen: Stimmt die Antwort, wird es schneller, sonst langsamer.</p>
  <label class="sw" for="eOn" style="margin-top:10px"><span>Beim Lesen nachfragen</span><input type="checkbox" id="eOn" ${P.echo ? 'checked' : ''}></label>
  <div class="row"><span>Eine Frage alle</span><div class="seg" id="eMin">${[2, 4, 8].map(m => `<button data-v="${m}" aria-pressed="${P.echoMin === m}">${m} Min.</button>`).join('')}</div></div>
  ${has ? `<label class="sw" for="eAI"><span>Fragen von Claude<small>Schickt den gelesenen Abschnitt an Claude und zählt zu deinem Nutzungslimit. Ohne Claude kommen Lückenfragen.</small></span><input type="checkbox" id="eAI" ${P.echoAI ? 'checked' : ''}></label>` : ''}
  ${P.log.length ? `<p class="lead" style="margin-top:10px">${verdict()}</p>${chart()}` : ''}<button class="big" data-check>Jetzt prüfen</button>`
  $('eOn').onchange = e => { anchor = Math.max(anchor, i - 300); pref('echo', e.target.checked) }
  $('eMin').onclick = e => { const b = e.target.closest('[data-v]'); if (b) { pref('echoMin', +b.dataset.v); for (const x of $('eMin').children) x.setAttribute('aria-pressed', x === b) } }
  if (has) $('eAI').onchange = e => { next = null; pref('echoAI', e.target.checked) }
}
const openEcho = async () => { pause(); await echoHome(); $('echo').showModal() }
$('echoB').onclick = openEcho
$('echo').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return
  if ('check' in b.dataset) check()
  else if ('go' in b.dataset) { $('echo').close(); start() }
  else if (b.dataset.at) { $('echo').close(); go(+b.dataset.at); anchor = i }
})
$('echo').addEventListener('close', () => { ctl?.abort(); next = null })

// Vollbild: blendet alles außer dem Text aus und nutzt echtes Vollbild, wo der Browser es erlaubt
let isFull = false
function full(v) {
  if (v === isFull) return
  isFull = v; document.body.classList.toggle('full', v)
  try {
    if (v) { const f = root.requestFullscreen ?? root.webkitRequestFullscreen; f?.call(root)?.catch?.(() => {}) }
    else if (document.fullscreenElement ?? document.webkitFullscreenElement) (document.exitFullscreen ?? document.webkitExitFullscreen).call(document)?.catch?.(() => {})
  } catch {}
}
for (const n of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(n, () => { if (!(document.fullscreenElement ?? document.webkitFullscreenElement)) full(false) })
$('fs').onclick = () => full(true); $('mexit').onclick = () => full(false)

const dlg = d => { pause(); d.showModal() }
for (const d of els('dialog')) { d.onclick = e => { if (e.target === d || e.target.closest('[data-close]')) d.close() } }
$('opt1').onclick = $('opt2').onclick = () => dlg($('set'))
$('sWpm').oninput = e => pref('wpm', +e.target.value); $('sSize').oninput = e => pref('size', +e.target.value)
$('sOrp').onchange = e => pref('orp', e.target.checked); $('sRamp').onchange = e => pref('ramp', e.target.checked)
for (const g of els('.seg[data-k]')) g.onclick = e => { const b = e.target.closest('[data-v]'); if (b) { const v = b.dataset.v; pref(g.dataset.k, /^\d$/.test(v) ? +v : v); if (g.dataset.k === 'n') relayout() } }

$('tocB').onclick = $('rh').onclick = () => { $('q').value = ''; list(); dlg($('toc')); el('#list .now')?.scrollIntoView({ block: 'center' }) }
let qt; $('q').oninput = () => { clearTimeout(qt); qt = setTimeout(list, 180) }
function list() {
  const q = $('q').value.trim().toLowerCase(), pc = w => Math.round(w / N() * 100) + ' %'
  if (q.length < 2) { const c = chapterOf(i); $('list').innerHTML = B.ch.map((x, n) => `<button data-w="${x.w}" class="${n === c ? 'now' : ''}" style="padding-inline-start:${Math.min(3, x.l) * 18}px"><span>${esc(x.t)}</span><small>${pc(x.w)}</small></button>`).join(''); return }
  const out = [], bl = B.text.split('\n')
  for (let b = 0; b < bl.length && out.length < 80; b++) { const s = bl[b].replace(H, ''), at = s.toLowerCase().indexOf(q); if (at < 0) continue
    const before = s.slice(0, at), w = Math.min(B.t.bs[b + 1] - 1, B.t.bs[b] + [...before.matchAll(/([^\s—]+—*|—+)(\s*)/g)].filter(m => /[\p{L}\p{N}]/u.test(m[1])).length - (/[\p{L}\p{N}]$/u.test(before) ? 1 : 0))
    const cut = at > 40 ? s.lastIndexOf(' ', at - 30) + 1 : 0
    out.push(`<button data-w="${Math.max(B.t.bs[b], w)}"><span>${cut ? '… ' : ''}${esc(s.slice(cut, at))}<b class="rub">${esc(s.slice(at, at + q.length))}</b>${esc(s.slice(at + q.length, at + q.length + 60))}</span><small>${pc(w)}</small></button>`) }
  $('list').innerHTML = out.join('') || '<p>Nichts gefunden. Versuch ein kürzeres Wort.</p>'
}
$('list').onclick = e => { const b = e.target.closest('[data-w]'); if (b) { $('toc').close(); jump(+b.dataset.w) } }

addEventListener('keydown', e => {
  if (!B || el('dialog[open]') || e.metaKey || e.ctrlKey) return
  if (e.key === ' ' && e.target.closest?.('button')) return
  const f = { ' ': toggle, ArrowLeft: () => P.mode === 'page' && !playing ? turn(-1) : sentence(-1), ArrowRight: () => P.mode === 'page' && !playing ? turn(1) : sentence(1), ArrowUp: () => { tempo(20); if (playing) flash() }, ArrowDown: () => { tempo(-20); if (playing) flash() }, f: () => full(!isFull), Escape: () => isFull ? full(false) : close() }[e.key]
  if (f && e.target.type !== 'range') { e.preventDefault(); f() }
})
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); keep() } })
addEventListener('pagehide', () => { pause(); keep() })

// --- Start -----------------------------------------------------------------
S.onChange((what, id) => {
  if (what === 'pos' && B?.id === id && S.pos[id].t > B.openT && Math.abs(S.pos[id].i - i) > 30) { const k = S.pos[id].i; toast('Auf einem anderen Gerät warst du an einer anderen Stelle.', 'Dorthin', () => go(k), 10000) }
  library()
})
gym = training({ P, ls: S.ls, tokens: t => { const keep = { ...cache }, r = tokens(t); Object.assign(cache, keep); return r }, pivot, home: () => library(),
  save: () => S.savePrefs(P), setTempo: w => pref('wpm', w),
  book: async () => { const b = sorted()[0], k = b && S.pos[b.id]?.i; return k > 600 ? { t: tokens((await S.text(b.id)).text), i: k } : null } })
$('trainB').onclick = () => $('training').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' })
applyPrefs(); gym.overview()
await S.load(); library()
S.connect((p, fresh) => {
  const log = [...new Map([...(p.log ?? []), ...P.log].map(x => [x.t, x])).values()].sort((a, b) => a.t - b.t).slice(-60)
  const gym = mergeGym(p.gym, P.gym)
  if (fresh) Object.assign(P, p); P.log = log; P.gym = gym; S.ls.set('prefs', P); applyPrefs(); relayout(); library()
})
