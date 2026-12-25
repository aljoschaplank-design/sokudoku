// Titelbild. Läuft als einfaches Skript direkt nach dem Markup, damit es ohne Warten auf den Rest erscheint.
// Das Buch wird einmal gezeichnet und bleibt stehen; nur das Wort darüber wechselt.
{
  const $ = id => document.getElementById(id), cv = $('cv'), hw = $('hw'), g = cv.getContext('2d')
  const FOIL = ['#bff0ea', '#cdd3ff', '#ffcfe4', '#ffe6bd', '#c5f3e2']
  let p = 0, words = [], n = 0, timer = 0, size = ''
  const foil = (x0, y0, x1, y1) => { const f = g.createLinearGradient(x0, y0, x1, y1); FOIL.forEach((c, i) => f.addColorStop(i / 4, c)); return f }
  function paint() {
    const W = cv.clientWidth, H = cv.clientHeight; if (!W) return
    const key = [W, H, Math.round(p * 40)].join(); if (key === size) return; size = key
    const r = Math.min(3, devicePixelRatio || 1); cv.width = W * r; cv.height = H * r; g.setTransform(r, 0, 0, r, 0, 0)
    const cx = W / 2, by = H * .87, w = Math.min(W * .86, 470), fy = H * .3, d = w * .2, lift = w * .075
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `400 ${H * .5}px "Hiragino Mincho ProN","Zen Old Mincho","Yu Mincho",serif`
    g.strokeStyle = foil(0, 0, W, H); g.globalAlpha = .17; const off = W > 500 ? W / 2 - H * .26 : W * .34
    g.strokeText('速', cx - off, H * .34); g.strokeText('読', cx + off, H * .34); g.globalAlpha = 1
    const l = g.createLinearGradient(0, by, 0, fy); l.addColorStop(0, '#ffd9e666'); l.addColorStop(1, '#cdd3ff00'); g.fillStyle = l
    g.beginPath(); g.moveTo(cx - w * .3, by - w * .12); g.quadraticCurveTo(cx - w * .08, H * .5, cx - w * .32, fy); g.lineTo(cx + w * .32, fy); g.quadraticCurveTo(cx + w * .08, H * .5, cx + w * .3, by - w * .12); g.fill()
    for (const s of [-1, 1]) { // Buchblock: links Gelesenes, rechts was noch kommt
      const th = 3 + (s < 0 ? p : 1 - p) * w * .06
      g.beginPath(); g.moveTo(cx, by); g.bezierCurveTo(cx + s * w * .15, by - lift * 1.2, cx + s * w * .36, by - lift, cx + s * w * .5, by); g.lineTo(cx + s * w * .5, by + th); g.bezierCurveTo(cx + s * w * .36, by - lift + th, cx + s * w * .15, by - lift * 1.2 + th, cx, by + th); g.closePath()
      g.fillStyle = foil(cx, 0, cx + s * w * .5, 0); g.fill(); g.strokeStyle = '#3a071a66'; g.lineWidth = .7
      for (let o = 2; o < th; o += 2.4) { g.beginPath(); g.moveTo(cx, by + o); g.bezierCurveTo(cx + s * w * .15, by - lift * 1.2 + o, cx + s * w * .36, by - lift + o, cx + s * w * .5, by + o); g.stroke() }
      g.beginPath(); g.moveTo(cx, by - d); g.bezierCurveTo(cx + s * w * .12, by - d - lift, cx + s * w * .28, by - d - lift * .7, cx + s * w * .39, by - d); g.lineTo(cx + s * w * .5, by); g.bezierCurveTo(cx + s * w * .36, by - lift, cx + s * w * .15, by - lift * 1.2, cx, by); g.closePath()
      const f = g.createLinearGradient(cx, 0, cx + s * w * .5, 0); f.addColorStop(0, '#b9aeb8'); f.addColorStop(.22, '#f3f2f6'); f.addColorStop(1, '#dcd8e2'); g.fillStyle = f; g.fill()
      g.strokeStyle = '#1c111640'; g.lineWidth = 1
      for (let q = 1; q < 7; q++) { const k = q / 7, y = by - d * (1 - k), ww = w * (.39 + .11 * k); g.beginPath(); g.moveTo(cx + s * ww * .13, y - lift * .62); g.bezierCurveTo(cx + s * ww * .32, y - lift * 1.05, cx + s * ww * .66, y - lift * .95, cx + s * ww * (q % 3 ? .9 : .72), y - lift * .3); g.stroke() }
    }
  }
  function show() {
    const w = words[n++ % words.length]; if (!w) return
    const m = w.match(/^[^\p{L}\p{N}]*/u)[0].length, c = w.length - m, k = Math.min(w.length - 1, m + (c < 2 ? 0 : c < 6 ? 1 : c < 10 ? 2 : 3)), [a, b, z] = hw.children
    a.textContent = w.slice(0, k); b.textContent = w[k]; z.textContent = w.slice(k + 1)
    hw.style.fontSize = Math.min(1, 9 / Math.max(1, w.length - k - 1)) + 'em'
  }
  const calm = matchMedia('(prefers-reduced-motion:reduce)')
  window.titelbild = {
    set(w, frac) { p = frac; paint(); if (w.join() !== words.join()) { words = w; n = 0; show() } this.run() },
    run() { clearInterval(timer); if (!calm.matches && words.length > 1) timer = setInterval(show, 340) },
    stop() { clearInterval(timer) },
  }
  new ResizeObserver(paint).observe(cv)
  // letzter Stand vom vorigen Besuch, bis Regal und Konto geladen sind
  let h = null; try { h = JSON.parse(localStorage.getItem('vorsatz.hero')) } catch {}
  if (h?.words?.length) { titelbild.set(h.words, h.p); $('heroT').textContent = h.t; $('heroP').textContent = h.line; $('heroGo').textContent = h.go; $('heroGo').hidden = false }
  else titelbild.set('Als Gregor Samsa eines Morgens aus unruhigen Träumen erwachte, fand er sich in seinem Bett zu einem ungeheueren Ungeziefer verwandelt.'.split(' '), 0)
}
