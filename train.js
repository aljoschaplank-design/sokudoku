// Training: Grenztest (bis zu welchem Tempo verstehst du?), Wortblitz (Wörter auf einen Blick) und Tempo-Leiter (derselbe Text, dreimal schneller).
import * as E from './echo.js'
const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const wait = ms => new Promise(r => setTimeout(r, ms)), pick = a => a[Math.floor(Math.random() * a.length)]
const shuffle = a => a.map(x => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map(x => x[1])
const r10 = v => Math.round(v / 10) * 10, clamp = (v, a, z) => Math.max(a, Math.min(z, v))
const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const emptyGym = () => ({ tests: [], blitz: [], ladder: [], days: [], seen: [], base: 0 })
export function mergeGym(a, b) {
  const byT = k => [...new Map([...(a?.[k] ?? []), ...(b?.[k] ?? [])].map(x => [x.t, x])).values()].sort((x, y) => x.t - y.t).slice(-40), set = k => [...new Set([...(a?.[k] ?? []), ...(b?.[k] ?? [])])]
  return { tests: byT('tests'), blitz: byT('blitz'), ladder: byT('ladder'), days: set('days').sort().slice(-60), seen: set('seen').slice(-120), base: (byT('ladder').at(-1)?.next) ?? b?.base ?? a?.base ?? 0 }
}

export function training({ P, save, setTempo, ls, tokens, pivot, book, home }) {
  const G = () => (P.gym ??= emptyGym()), box = $('gym'), body = $('gymB')
  let run = 0, stopFlash = null, ctl = null
  class Quit extends Error {}
  const alive = id => { if (id !== run) throw new Quit() }

  // --- Bausteine ---
  const view = (html, cls = '') => { body.className = cls; body.innerHTML = html; body.scrollTop = 0 }
  const press = id => new Promise((ok, no) => { body.onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; body.onclick = null; id === run ? ok(b.dataset.k) : no(new Quit()) } })
  const bar = f => { $('gymP').style.width = f * 100 + '%' }
  const cx = document.createElement('canvas').getContext('2d')
  function stage() {
    view('<div class="ws"><i class="tk"></i><div class="ww"><span></span><b></b><span></span></div><i class="tk lo"></i></div>', 'bare')
    const el = body.querySelector('.ww'), W = body.clientWidth, size = Math.round(clamp(W * .122, 38, 72) * (P.size ?? 100) / 100)
    el.parentNode.style.setProperty('--fs', size + 'px')
    return (s, mid) => {
      const k = mid ? 0 : pivot(s), [a, b, c] = el.children
      a.textContent = mid ? s : s.slice(0, k); b.textContent = mid ? '' : s[k]; c.textContent = mid ? '' : s.slice(k + 1); b.style.color = P.orp ? '' : 'inherit'
      cx.font = `500 ${size}px "${P.font}",Georgia,serif`; cx.fontKerning = 'none'
      const all = cx.measureText(s).width, l = mid || !P.orp ? all / 2 : cx.measureText(s.slice(0, k)).width + cx.measureText(s[k]).width / 2, px = mid || !P.orp ? W / 2 : W * .4
      const z = Math.min(1, (px - 16) / l, (W - px - 16) / Math.max(1, all - l))
      el.style.transform = `translateX(${px - l * z}px) scale(${z})`
      for (const t of body.querySelectorAll('.tk')) { t.style.left = px + 'px'; t.hidden = !P.orp && !mid }
    }
  }
  // Zeigt einen Text Wort für Wort; false, wenn er unterbrochen wurde
  function flash(text, wpm) {
    const t = tokens(text), W = t.W, m = W.map((w, k) => 1 + Math.min(.7, Math.max(0, w.length - 8) * .06) + (/[.!?:]["»«”“]*$/.test(w) ? 1.1 : /[,;]$/.test(w) ? .5 : 0)), f = W.length / m.reduce((a, b) => a + b) * 60000 / wpm
    const show = stage()
    return new Promise(done => {
      let k = -1, due = performance.now() + 1100, raf, over = false
      const end = ok => { if (over) return; over = true; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', hid); stopFlash = null; done(ok) }
      const hid = () => document.hidden && end(false)
      stopFlash = () => end(false); document.addEventListener('visibilitychange', hid)
      const loop = now => { if (now >= due) { if (++k >= W.length) return end(true); show(W[k]); due = Math.max(due, now - 60) + m[k] * f } raf = requestAnimationFrame(loop) }
      raf = requestAnimationFrame(loop)
    })
  }
  async function read(id, text, wpm, head, sub) { // Ankündigung, dann Text; nach einer Unterbrechung von vorn
    for (let again = false; ; again = true) {
      view(`<p class="lead">${again ? 'Unterbrochen. Der Text beginnt von vorn.' : esc(sub)}</p><h2>${esc(head)}</h2><p class="num">${wpm}<small>W/Min</small></p><button class="big" data-k="go">Los</button>`, 'mid')
      await press(id); const ok = await flash(text, wpm); alive(id); if (ok) return
    }
  }
  async function ask(id, qs) { // [[Frage, richtig, [falsch, falsch]]] → Zahl der richtigen Antworten
    let right = 0
    for (let n = 0; n < qs.length; n++) {
      const [q, r, w] = qs[n], opts = shuffle([r, ...w])
      view(`<p class="lead">Frage ${n + 1} von ${qs.length}</p><p class="ask">${esc(q)}</p>${opts.map((o, k) => `<button class="opt" data-k="${k}">${esc(o)}</button>`).join('')}<button class="skip" data-k="-1">Weiß ich nicht</button>`)
      const k = +await press(id), ok = opts[k] === r; right += ok
      body.querySelectorAll('.opt').forEach((b, j) => { if (opts[j] === r) b.classList.add('ok'); else if (j === k) b.classList.add('no') })
      await wait(ok ? 650 : 1500); alive(id)
    }
    return right
  }

  // --- Texte: zuerst eigene, danach schreibt Claude neue; sonst der am längsten nicht gelesene ---
  let own
  async function getTexts(id, need) {
    own ??= await (await fetch('texts.json')).json()
    const all = () => [...own, ...ls.get('texts', [])], fresh = () => shuffle(all().filter(x => !G().seen.includes(x.id)))
    let list = fresh()
    if (list.length < need && P.echoAI && await E.hasClaude()) {
      alive(id)
      view('<div class="rings"><i></i><i></i><i></i></div><p class="lead" style="text-align:center">Du kennst schon alle Texte. Claude schreibt dir neue, das dauert einen Moment.</p><button class="skip" data-k="old">Lieber bekannte Texte nehmen</button>')
      ctl = new AbortController(); const old = press(id).then(() => null, () => null)
      const got = await Promise.race([old, E.newTexts(need, ctl.signal).catch(e => { console.warn(e); return null })])
      if (!got) ctl.abort(); alive(id); body.onclick = null
      if (got) { ls.set('texts', [...ls.get('texts', []), ...got].slice(-60)); list = fresh() }
    }
    const seen = G().seen, old = all().filter(x => seen.includes(x.id)).sort((a, b) => seen.indexOf(a.id) - seen.indexOf(b.id))
    return [...list, ...old].slice(0, need)
  }
  const used = x => { const g = G(); g.seen = [...g.seen.filter(y => y !== x.id), x.id].slice(-120) }
  const done = () => { const g = G(), d = today(); if (!g.days.includes(d)) g.days = [...g.days, d].slice(-60); save() }
  const comfort = () => { const g = G(); return g.base || (g.tests.length ? r10(g.tests.at(-1).limit * .8) : 0) || E.level(P.log) || P.wpm }

  // --- Grenztest: halbiert den Abstand zwischen „verstanden“ und „nicht verstanden“ ---
  const ROUNDS = 6
  async function limit(id) {
    view(`<h2>Wo liegt deine Grenze?</h2><p class="lead">Du liest sechs kurze Texte und beantwortest nach jedem zwei Fragen. Verstehst du alles, wird der nächste schneller, sonst langsamer. Das dauert etwa vier Minuten.</p><p class="lead" style="margin-top:12px">Lies so, dass du den Inhalt behältst. Raten verfälscht das Ergebnis, dafür gibt es „Weiß ich nicht“.</p><button class="big" data-k="go">Test starten</button>`, 'mid')
    await press(id)
    const T = await getTexts(id, ROUNDS), log = []; alive(id)
    let lo = 0, hi = 0, w = r10(clamp(comfort(), 160, 450))
    for (let n = 0; n < ROUNDS; n++) {
      bar(n / ROUNDS); const x = T[n % T.length]
      await read(id, x.text, w, `Text ${n + 1} von ${ROUNDS}`, n ? (log.at(-1).ok === 2 ? 'Alles verstanden, jetzt schneller.' : 'Jetzt etwas langsamer.') : 'Zum Start in vertrautem Tempo.'); used(x)
      const ok = await ask(id, x.q); log.push({ w, ok })
      if (ok === 2) lo = Math.max(lo, w); else hi = hi ? Math.min(hi, w) : w
      if (hi && lo >= hi) lo = Math.max(0, ...log.filter(l => l.ok === 2 && l.w < hi).map(l => l.w))
      if (lo >= 1000 || (hi && lo && hi / lo < 1.09)) break
      w = r10(clamp(!hi ? w * 1.35 : !lo ? w * .72 : Math.sqrt(lo * hi), 80, 1000))
      if (log.some(l => l.w === w) && lo && hi) break
    }
    bar(1)
    const top = lo >= 1000, est = top ? 1000 : r10(!hi ? lo : !lo ? hi * .85 : Math.sqrt(lo * hi)), easy = r10(est * .8), g = G(), prev = g.tests.at(-1)
    g.tests = [...g.tests, { t: Date.now(), limit: est }].slice(-40); g.base = easy; done()
    const more = top || !hi, max = Math.max(...log.map(l => l.w))
    view(`<p class="lead">${more ? 'Deine Grenze liegt mindestens bei' : 'Deine Grenze liegt ungefähr bei'}</p><p class="num xl">${est}<small>W/Min</small></p>
      <p class="lead">${prev ? (est === prev.limit ? 'Genau wie beim letzten Test.' : `Beim letzten Test waren es ${prev.limit}.`) + ' ' : ''}Bis hierhin hast du beide Fragen meist richtig. Entspannt liest du bei etwa ${easy} W/Min. Ein einzelner Test schwankt mit der Tagesform.</p>
      <div class="bars">${log.map(l => `<div><span>${l.w}</span><i style="width:${l.w / max * 100}%" class="${l.ok === 2 ? 'y' : ''}"></i><em>${l.ok} von 2</em></div>`).join('')}</div>
      <button class="big" data-k="use">Mit ${easy} W/Min weiterlesen</button><button class="big alt" data-k="end">Tempo so lassen</button>`)
    if (await press(id) === 'use') setTempo(easy)
  }

  // --- Wortblitz: immer kürzer, dann mehr Wörter ---
  async function blitz(id, part = [0, 1]) {
    const g = G(), src = await phrases(); alive(id)
    let { n = 2, ms = 320 } = g.blitz.at(-1) ?? {}; ms = Math.min(600, ms * 1.25)
    view(`<h2>Wortblitz</h2><p class="lead">Ein paar Wörter blitzen kurz auf. Danach tippst du an, was dort stand. Triffst du, wird es kürzer, später kommen mehr Wörter dazu. Schau dafür ruhig auf die Mitte.</p><button class="big" data-k="go">Los</button>`, 'mid')
    await press(id); let hit = 0; const N = 12
    for (let r = 0; r < N; r++) {
      bar(part[0] + r / N * (part[1] - part[0]))
      const [right, ...wrong] = src(n), show = stage(); show('', true); await wait(650); alive(id)
      show(right, true); await frames(ms); alive(id)
      show(right.replace(/[^\s]/g, 'x'), true); await wait(110); alive(id)
      const o = shuffle([right, ...wrong])
      view(`<p class="lead">Was stand da?</p>${o.map((x, k) => `<button class="opt" data-k="${k}">${esc(x)}</button>`).join('')}`, 'mid')
      const k = +await press(id), ok = o[k] === right
      body.querySelectorAll('.opt').forEach((b, j) => { if (o[j] === right) b.classList.add('ok'); else if (j === k) b.classList.add('no') })
      await wait(ok ? 350 : 1100); alive(id)
      if (ok) { hit++; ms *= .84; if (ms < 110) { if (n < 5) { n++; ms = 300 } else ms = 110 } } else { ms *= 1.3; if (ms > 600) { if (n > 2) { n--; ms = 260 } else ms = 600 } }
    }
    g.blitz = [...g.blitz, { t: Date.now(), n, ms: Math.round(ms), hit }].slice(-40); done()
    return { n, ms: Math.round(ms), hit, N }
  }
  const frames = ms => new Promise(r => { const t = performance.now(), f = now => now - t >= ms - 8 ? r() : requestAnimationFrame(f); requestAnimationFrame(f) })
  async function phrases() { // aus dem schon gelesenen Teil deines Buchs, sonst aus den Übungstexten
    own ??= await (await fetch('texts.json')).json()
    const b = await book().catch(() => null), t = b && b.i > 600 ? b.t : tokens(own.map(x => x.text).join('\n')), top = b && b.i > 600 ? b.i : t.W.length
    const core = w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    return n => {
      let ws = [], tries = 0
      while (tries++ < 400) { const k = Math.floor(Math.random() * (top - n)); ws = t.W.slice(k, k + n).map(core); if (ws.every(Boolean) && ws.join(' ').length <= 9 * n + 4 && !t.W.slice(k, k + n - 1).some(w => /[.!?:;,«»]/.test(w))) break }
      const out = [ws.join(' ')]
      for (let z = 0; out.length < 3 && z < 3000; z++) { const j = Math.floor(Math.random() * n), c = core(t.W[Math.floor(Math.random() * top)]), v = [...ws]; if (!c || c === ws[j] || Math.abs(c.length - ws[j].length) > (z < 1500 ? 1 : 3) || (c[0] === c[0].toUpperCase()) !== (ws[j][0] === ws[j][0].toUpperCase())) continue; v[j] = c; const s = v.join(' '); if (!out.includes(s)) out.push(s) }
      return out
    }
  }

  // --- Tempo-Leiter ---
  async function ladder(id, part = [0, 1]) {
    view(`<h2>Tempo-Leiter</h2><p class="lead">Du liest denselben Text dreimal, jedes Mal schneller. Weil du ihn schon kennst, gewöhnt sich dein Blick an das Tempo. Danach kommt ein neuer Text mit zwei Fragen.</p><button class="big" data-k="go">Los</button>`, 'mid')
    await press(id); const [a, b] = await getTexts(id, 2); alive(id); const base = r10(clamp(comfort(), 100, 800)), at = f => bar(part[0] + f * (part[1] - part[0]))
    for (const [k, f] of [1, 1.25, 1.5].entries()) { at(k / 4); await read(id, a.text, r10(Math.min(1000, base * f)), `Durchgang ${k + 1} von 3`, ['Erst einmal in Ruhe.', 'Derselbe Text, schneller.', 'Noch einmal, so schnell es geht.'][k]) }
    used(a); at(.75); const w = r10(Math.min(1000, base * 1.1)); await read(id, b.text, w, 'Neuer Text', 'Jetzt zählt das Verstehen.'); used(b)
    const ok = await ask(id, b.q), next = clamp(base + [-20, 0, 10][ok], 80, 900), g = G()
    g.base = next; g.ladder = [...g.ladder, { t: Date.now(), w, ok, next }].slice(-40); done(); return { w, ok, next, base }
  }
  const step = r => r.next > r.base ? `Beim nächsten Mal beginnst du mit ${r.next} statt ${r.base} W/Min.` : r.next < r.base ? `Beim nächsten Mal beginnst du etwas ruhiger, mit ${r.next} W/Min.` : `Beim nächsten Mal bleibt es bei ${r.base} W/Min.`
  const flashLine = r => `${r.n} Wörter in ${(r.ms / 1000).toFixed(2).replace('.', ',')} Sekunden, ${r.hit} von ${r.N} erkannt.`
  const finish = async (id, html) => { bar(1); view(`<h2>Geschafft</h2>${html}${week()}<button class="big" data-k="end">Fertig</button>`, 'mid'); await press(id) }
  const jobs = {
    limit, blitz: async id => { const r = await blitz(id); await finish(id, `<p class="lead">${flashLine(r)}</p>`) },
    ladder: async id => { const r = await ladder(id); await finish(id, `<p class="lead">${r.ok} von 2 Fragen richtig bei ${r.w} W/Min. ${step(r)}</p>`) },
    daily: async id => { const a = await blitz(id, [0, .45]), b = await ladder(id, [.45, 1]); await finish(id, `<p class="lead">Wortblitz: ${flashLine(a)}</p><p class="lead">Tempo-Leiter: ${b.ok} von 2 Fragen richtig bei ${b.w} W/Min. ${step(b)}</p>`) },
  }
  async function start(job) {
    const id = ++run; box.hidden = false; document.body.classList.add('ingym'); bar(0); titelbild.stop(); $('gymX').focus({ preventScroll: true })
    try { await jobs[job](id) } catch (e) { if (!(e instanceof Quit)) { console.error(e); if (id === run) { view('<h2>Das hat nicht geklappt</h2><p class="lead">Die Übungstexte ließen sich nicht laden. Prüfe die Verbindung und versuch es noch einmal.</p><button class="big" data-k="x">Schließen</button>', 'mid'); await press(id).catch(() => {}) } } }
    if (id === run) close()
  }
  function close() { run++; stopFlash?.(); ctl?.abort(); body.onclick = null; body.innerHTML = ''; box.hidden = true; document.body.classList.remove('ingym'); titelbild.run(); home() }
  $('gymX').onclick = close
  addEventListener('keydown', e => { if (!box.hidden && e.key === 'Escape') { e.preventDefault(); close() } })

  // --- Übersicht auf der Startseite ---
  function week() {
    const d = new Date(), g = G(); d.setDate(d.getDate() - 6); let s = ''
    for (let k = 0; k < 7; k++) { s += `<span class="${g.days.includes(today(d)) ? 'y' : ''}"><i></i>${d.toLocaleDateString('de', { weekday: 'short' }).slice(0, 2)}</span>`; d.setDate(d.getDate() + 1) }
    return `<div class="week" role="img" aria-label="An ${g.days.filter(x => x >= today(new Date(Date.now() - 6 * 864e5))).length} der letzten 7 Tage geübt">${s}</div>`
  }
  function overview() {
    const g = G(), T = g.tests, last = T.at(-1), b = g.blitz.at(-1), l = g.ladder.at(-1), since = last ? g.ladder.filter(x => x.t > last.t).length : 0
    const max = Math.max(1, ...T.slice(-8).map(x => x.limit))
    $('gymHome').innerHTML = `<div class="gl"><h2>Training</h2>${last ? `<p>Deine Grenze</p><p class="num">${last.limit}<small>W/Min</small></p>${T.length > 1 ? `<div class="hist" role="img" aria-label="Ergebnisse der letzten Tests: ${T.slice(-8).map(x => x.limit).join(', ')}">${T.slice(-8).map(x => `<i style="height:${x.limit / max * 100}%"></i>`).join('')}</div>` : ''}<p>${since >= 5 ? 'Zeit für einen neuen Test: Du hast seit dem letzten fünfmal geübt.' : 'Übe fünfmal und teste dann noch einmal.'}</p>` : '<p>Finde zuerst heraus, bis zu welchem Tempo du noch alles verstehst. Danach passt sich das Üben daran an.</p>'}${week()}
      <button class="btn pri" data-job="${last && since < 5 ? 'daily' : 'limit'}">${last && since < 5 ? 'Heute üben, 5 Minuten' : 'Grenztest starten'}</button></div>
      <div class="gr">${[['limit', 'Grenztest', last ? 'Zuletzt ' + new Date(last.t).toLocaleDateString('de', { day: 'numeric', month: 'long' }) : 'Sechs Texte, etwa 4 Minuten'], ['blitz', 'Wortblitz', b ? `Zuletzt ${b.n} Wörter in ${(b.ms / 1000).toFixed(2).replace('.', ',')} s` : 'Mehrere Wörter auf einen Blick'], ['ladder', 'Tempo-Leiter', l ? `Zuletzt ${l.ok} von 2 bei ${l.w} W/Min` : 'Derselbe Text, dreimal schneller']].map(([k, t, s]) => `<button data-job="${k}"><span><b>${t}</b><small>${s}</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg></button>`).join('')}</div>`
  }
  $('gymHome').onclick = e => { const b = e.target.closest('[data-job]'); if (b) start(b.dataset.job) }
  return { overview, start, close, open: () => !box.hidden }
}
