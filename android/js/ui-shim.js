// window.frame for shell/ui, in place of shell/frame-preload.cjs. Injected at document start.
(() => {
  const waiting = new Map()
  let next = 1
  let onState = () => {}
  const listen = { devices () {}, pair () {}, circles () {} }
  __hs.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.t === 'state') return onState(m.state)
    if (m.t === 'devices' || m.t === 'pair' || m.t === 'circles') return listen[m.t](m.d)
    waiting.get(m.n)?.(m)
    waiting.delete(m.n)
  }
  // The window's icons (shell/icons), as desktop's readGlyphs makes them: here from a canvas.
  const glyph = (name) => new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      const { width, height } = img
      Object.assign(c, { width, height })
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const px = g.getImageData(0, 0, width, height).data
      let d = ''
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          if (px[i + 3] >= 128 && px[i] + px[i + 1] + px[i + 2] < 384) d += `M${x} ${y}h1v1h-1z`
        }
      }
      resolve([name, { width, height, d }])
    }
    img.onerror = () => resolve([name, { width: 8, height: 8, d: '' }])
    img.src = 'icons/' + name + '.png'
  })
  window.frame = {
    send (op, args) {
      if (op === 'glyphs') return Promise.all(ICONS.map(glyph)).then((all) => ({ result: Object.fromEntries(all) }))
      const n = next++
      __hs.postMessage(JSON.stringify({ n, op, args }))
      return new Promise((resolve) => waiting.set(n, resolve)).then((m) => m.error ? { error: m.error } : { result: m.result })
    },
    onState: (fn) => { onState = fn },
    onFocusAddress () {},
    onDevices: (fn) => { listen.devices = fn },
    onPair: (fn) => { listen.pair = fn },
    onCircles: (fn) => { listen.circles = fn }
  }
  // A phone has no window to close and no tray to stay in
  addEventListener('DOMContentLoaded', () => {
    for (const el of document.querySelectorAll('[data-phone]')) el.hidden = false
    const group = document.querySelector('[data-tray]')?.parentElement
    if (group) group.style.display = 'none'
    if (group?.previousElementSibling) group.previousElementSibling.style.display = 'none'
  })
})()
