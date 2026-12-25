// Speichert Bücher, Lesestellen und Einstellungen: sofort im Browser, dazu privat im Konto.
const zip = () => import('./fflate.js')

const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem('vorsatz.' + k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem('vorsatz.' + k, JSON.stringify(v)) } catch {} } }
export { ls }

// --- IndexedDB mit Ausweichspeicher ---
const mem = { books: new Map(), texts: new Map() }
const idb = new Promise(res => {
  try { const r = indexedDB.open('vorsatz', 1); r.onupgradeneeded = () => { r.result.createObjectStore('books'); r.result.createObjectStore('texts') }; r.onsuccess = () => res(r.result); r.onerror = () => res(null); setTimeout(() => res(null), 4000) } catch { res(null) }
})
export const hasLocal = idb.then(Boolean)
const tx = async (s, mode, f) => { const d = await idb; if (!d) return; return new Promise((ok, no) => { const t = d.transaction(s, mode), r = f(t.objectStore(s)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error) }) }
const put = async (s, k, v) => { mem[s].set(k, v); try { await tx(s, 'readwrite', o => o.put(v, k)) } catch (e) { console.warn(e) } }
const get = async (s, k) => mem[s].get(k) ?? await tx(s, 'readonly', o => o.get(k)).catch(() => {})
const del = async (s, k) => { mem[s].delete(k); await tx(s, 'readwrite', o => o.delete(k)).catch(() => {}) }

export const books = new Map()   // id → {id,title,author,lang,words,cover,added,up}
export const pos = ls.get('pos', {})   // id → {i,t}
let on = () => {}
export const onChange = f => { on = f }

export async function load() {
  for (const b of await tx('books', 'readonly', o => o.getAll()).catch(() => []) ?? []) books.set(b.id, b)
  navigator.storage?.persist?.().catch(() => {})
}
export async function text(id) {
  const t = await get('texts', id); if (t) return t
  if (!c) throw new Error('Text fehlt')
  const n = books.get(id).parts
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => c.text.doc(id + '-' + i).get()))
  if (parts.some(p => !p.exists)) throw new Error('Text fehlt')
  const { gunzipSync, strFromU8 } = await zip()
  const raw = atob(parts.map(p => p.data().z).join(''))
  const v = JSON.parse(strFromU8(gunzipSync(Uint8Array.from(raw, x => x.charCodeAt(0)))))
  put('texts', id, v); return v
}
export async function add(meta, body) {
  gone.delete(meta.id); wiped.delete(meta.id); ls.set('gone', [...gone])
  books.set(meta.id, meta); await put('texts', meta.id, body); await put('books', meta.id, meta); upload(meta.id)
}
export async function remove(id) {
  gone.add(id); const b = books.get(id); books.delete(id); delete pos[id]; ls.set('pos', pos)
  await del('books', id); await del('texts', id)
  ls.set('gone', [...gone]); wipe(id, b?.parts)
}
const wiped = new Set()
async function wipe(id, parts = 0) { // löscht auch im Konto; ohne Verbindung wird es beim nächsten Start nachgeholt
  if (!c || wiped.has(id)) return
  wiped.add(id)
  try { await c.meta.doc(id).delete(); await c.pos.doc(id).delete(); for (let i = 0; i < parts; i++) await c.text.doc(id + '-' + i).delete() } catch (e) { console.warn(e); wiped.delete(id) }
}

// --- Konto ---
let c = null; const gone = new Set(ls.get('gone', [])), busy = new Set()
export const cloud = { state: 'wait' }   // wait | on | off | full
const setState = s => { cloud.state = s; on('cloud') }
async function upload(id) {
  const b = books.get(id)
  if (!c || !b || b.up || busy.has(id) || gone.has(id)) return
  busy.add(id)
  try {
    const { gzipSync, strToU8 } = await zip()
    const z = gzipSync(strToU8(JSON.stringify(await get('texts', id)))); let s = ''
    for (let i = 0; i < z.length; i += 8190) s += btoa(String.fromCharCode(...z.subarray(i, i + 8190)))
    const parts = Math.ceil(s.length / 180000)
    for (let i = 0; i < parts; i++) await c.text.doc(id + '-' + i).set({ z: s.slice(i * 180000, (i + 1) * 180000) })
    if (gone.has(id)) { for (let i = 0; i < parts; i++) await c.text.doc(id + '-' + i).delete(); return }
    b.parts = parts
    const { up, ...m } = b
    await c.meta.doc(id).set(m); b.up = true; await put('books', id, b)
    if (pos[id]) pushPos(id)
  } catch (e) { console.warn(e); if (e?.code === 'quota_exceeded') setState('full'); else if (/revoked|not_granted|invalid_argument/.test(e?.code)) setState('off') }
  finally { busy.delete(id) }
}
export function setPos(id, i, push) { if (gone.has(id) || (!pos[id] && !i)) return; if (pos[id]?.i !== i) { pos[id] = { i, t: Date.now() }; ls.set('pos', pos) } if (push) pushPos(id) }
const sent = {}, flying = new Set()
async function pushPos(id) { // immer nur ein Schreibvorgang je Buch
  if (!c || flying.has(id) || !books.get(id)?.up || !pos[id] || sent[id] === pos[id].t) return
  flying.add(id)
  const p = pos[id]
  try { await c.pos.doc(id).set({ ...p }); sent[id] = p.t } catch (e) { console.warn(e); flying.delete(id); return }
  flying.delete(id); if (pos[id] && pos[id].t !== p.t) setTimeout(pushPos, 1500, id)
}
let pt, prefsKnown = false; export function savePrefs(p) { ls.set('prefs', p); clearTimeout(pt); pt = setTimeout(() => { if (prefsKnown) c?.prefs.set({ ...p }).catch(() => {}) }, 1200) }

export async function connect(applyPrefs) {
  const use = window.claude?.use; if (!use) return setState('off')
  const slow = setTimeout(() => cloud.state === 'wait' && setState('off'), 10000)
  try {
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')])
    const uid = await user?.id(); if (!db || !uid) return setState('off')
    const base = 'data/users/' + uid
    c = { meta: db.collection(base), pos: db.collection(base + '/lists/pos'), text: db.collection(base + '/lists/text'), prefs: db.doc(base + '/lists/prefs/reader') }
    c.prefs.get().then(s => { prefsKnown = true; if (s.exists) applyPrefs(s.data(), !ls.get('prefs')) }).catch(() => {})
    c.pos.onSnapshot(s => {
      for (const d of s.docs) { const r = d.data(); if (r.t > (pos[d.id]?.t ?? 0)) { pos[d.id] = { i: r.i, t: r.t }; sent[d.id] = r.t; ls.set('pos', pos); on('pos', d.id) } else if (r.t === pos[d.id]?.t) sent[d.id] = r.t }
      on('list')
    }, () => {})
    c.meta.onSnapshot(s => {
      const there = new Set()
      for (const d of s.docs) { there.add(d.id); if (gone.has(d.id)) { if (!s.metadata.fromCache) wipe(d.id, d.data().parts); continue }
        const b = books.get(d.id); if (!b) { const n = { ...d.data(), up: true }; books.set(d.id, n); put('books', d.id, n) } else if (!b.up && !busy.has(d.id)) { b.up = true; b.parts = d.data().parts; put('books', d.id, b) } }
      if (!s.metadata.fromCache) {
        clearTimeout(slow)
        for (const [id, b] of books) if (!there.has(id)) { if (!b.up) upload(id); else if (!busy.has(id)) { books.delete(id); del('books', id); del('texts', id) } }
        for (const id of there) if (pos[id]) pushPos(id)
        if (cloud.state !== 'full') setState('on')
      }
      on('list')
    }, () => { c = null; setState('off') })
  } catch (e) { console.warn(e); c = null; setState('off') }
}
