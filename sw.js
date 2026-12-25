// Offline-Speicher der App. Bücher liegen nicht hier, sondern in IndexedDB.
const V='sokudoku-64ded9bf', FILES=["./", "app.js", "echo.js", "fflate.js", "formats.js", "hero.js", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "manifest.webmanifest", "mobi.js", "pdf.js", "pdf.worker.js", "sample.json", "store.js", "texts.json", "train.js"]
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('sokudoku-')&&n!==V&&n!=='sokudoku-fonts').map(n=>caches.delete(n)))).then(()=>self.clients.claim())))
self.addEventListener('fetch',e=>{
  const r=e.request, u=new URL(r.url)
  if(r.method!=='GET') return
  if(/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return e.respondWith(caches.open('sokudoku-fonts').then(async c=>await c.match(r)||fetch(r).then(a=>{if(a.ok||a.type==='opaque')c.put(r,a.clone());return a})))
  if(u.origin===location.origin) e.respondWith(caches.open(V).then(async c=>await c.match(r,{ignoreSearch:true})||fetch(r)))
})
