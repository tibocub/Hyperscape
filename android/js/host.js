// The phone's shell, in the same Bare worklet as the engine: what shell/main.js and shell/frame.js do on desktop.
// Kotlin only shows views and dialogs; it speaks JSON lines over Bare.IPC.
/* global Bare */
import fs from 'fs'
import path from 'path'
import { start } from '../../engine/index.js'
import { connect, pair, toWire, fromWire } from '../../engine/protocol.js'
import { parseAddress, upsert, shortKey, nameError } from '../../shell/model.js'
import { createBridge } from '../../shell/bridge.js'
import { createOps } from '../../shell/ops.js'
import { createDesktop } from '../../shell/desktop.js'
import { createGrants, VIEW, parseRange } from '../../shell/grants.js'
import { folders } from '../../shell/folders.js'
import { createDirs } from '../../shell/dirs.js'
import crypto from 'hypercore-crypto'
import b4a from 'b4a'

const [filesDir, cacheDir, version, deviceName, bootstrap] = Bare.argv
const preset = JSON.parse(Bare.argv[5])
const mediaPort = Bare.argv[6] // Kotlin's media server: what the viewer shows is read from it
const KEY = /^[ybndrfg8ejkmcpqxot1uwisza345h769]{52}$/
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', wasm: 'application/wasm', woff: 'font/woff', woff2: 'font/woff2', mp3: 'audio/mpeg', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', txt: 'text/plain', md: 'text/plain', pdf: 'application/pdf' }
const typeOf = (p) => TYPES[p.split('.').pop().toLowerCase()] || 'application/octet-stream'
const LATER = (what) => Object.assign(new Error((what || 'This') + ' is not on Android yet.'), { code: 'NOT_SUPPORTED' })

const out = (m) => Bare.IPC.write(JSON.stringify(m) + '\n')
const log = (line) => out({ t: 'log', line })

const serveDir = path.join(cacheDir, 'serve')
fs.rmSync(serveDir, { recursive: true, force: true })
fs.mkdirSync(serveDir, { recursive: true })

// ---- engine
const engineDir = path.join(filesDir, 'engine')
// Names the folder moved aside while a join runs. Still there at start: the app was killed mid-join, so it goes back.
const joinMarker = path.join(filesDir, 'joining')
if (fs.existsSync(joinMarker)) {
  const aside = fs.readFileSync(joinMarker, 'utf-8')
  if (aside && fs.existsSync(aside)) {
    fs.rmSync(engineDir, { recursive: true, force: true })
    fs.renameSync(aside, engineDir)
  }
  fs.rmSync(joinMarker)
}
let rpc, ready
function startEngine (more = {}) {
  const [near, far] = pair()
  start(far)
  const conn = rpc = connect(near, { onEvent })
  ready = conn.request('init', {
    dir: engineDir,
    projects: path.join(filesDir, 'projects'),
    deviceName,
    waitOnline: false, // ready now: what is held here opens at once, the swarm is joined meanwhile
    bootstrap: bootstrap ? bootstrap.split(',').map((b) => { const [host, port] = b.split(':'); return { host, port: Number(port) } }) : undefined,
    ...more
  }).then(async (up) => {
    // friends' conversations are Chat's, as on desktop
    const chat = preset.find((p) => p.id === 'preset:chat')?.key
    if (chat) await conn.request('apps.set', { chat })
    log('engine ready')
    return up
  })
  ready.catch((err) => log('engine init failed: ' + err.stack))
  return ready
}
startEngine()

// ---- desktop and tabs (saved like shell.json)
const file = path.join(filesDir, 'shell.json')
let saved = null
try { saved = JSON.parse(fs.readFileSync(file, 'utf-8')) } catch {}
// v2: before it, the notice about keeping copies for circles was marked seen without being shown
if (saved?.settings && saved.v !== 2) delete saved.settings.circleNoticed
const data = {
  v: 2,
  desktop: { icons: saved?.desktop?.icons || preset.reduce((all, p) => upsert(all, { ...p, id: p.key || p.id }), []) },
  settings: { theme: 'system', accent: '#1f4fd1', tray: false, qr: true, trayNoticed: true, circleNoticed: false, split: 0.55, ...saved?.settings }
}
function save () {
  fs.writeFileSync(file + '.tmp', JSON.stringify(data))
  fs.renameSync(file + '.tmp', file)
}

const tabs = [{ id: 0, key: null, title: 'Desktop', status: 'ready' }]
let current = 0
let nextId = 1
let bars = 0
let cover = false
let update = null
let identity = null
let joined = null
let joining = false
let notes = { items: [], unread: { total: 0, byApp: {}, byPlace: {} }, apps: [] }
ready.then((up) => { identity = up?.identity || null; push(); refresh() }).catch(() => {})

const tabOf = (id) => tabs.find((t) => t.id === id)
const iconOf = (key) => data.desktop.icons.find((i) => i.key === key)

function snapshot () {
  return {
    current,
    tabs: tabs.map((t) => ({ id: t.id, key: t.key, name: t.name || null, short: t.key ? shortKey(t.key) : '', title: t.title, icon: t.icon || null, status: t.status, error: t.error || null, canBack: !!t.canBack, canForward: !!t.canForward, loading: !!t.loading, state: t.state || null, held: null, kind: t.key ? iconOf(t.key)?.kind || null : null })),
    desktop: data.desktop,
    settings: data.settings,
    notes,
    identity,
    identities: [{ id: 'main', name: 'Main', current: true, anonymous: false }],
    i2p: null,
    note: null,
    joined,
    version,
    update: update?.version || null,
    open: tabs.length - 1,
    ready: !!tabOf(current)?.view,
    maximized: false
  }
}
// what the current tab's page says it shows is read (the engine checks the app owns the place)
async function looked () {
  const t = tabOf(current)
  if (t?.key && await core.readViewed(t, t.key)) return refresh()
}

async function refresh () {
  const s = await rpc.request('notify.state').catch(() => null)
  if (s) { notes = s; push() }
}
const push = () => out({ t: 'state', state: snapshot() })
// Installed apps and bookmarks: shell/desktop.js, shared with desktop
const desktop = createDesktop({
  rpc: () => rpc,
  icons: () => data.desktop.icons,
  change: (icons) => { data.desktop.icons = icons; save(); push() },
  log
})
ready.then(() => {
  for (const i of data.desktop.icons) if (i.key && !!i.kept !== (i.kind === 'installed')) desktop.keepSite(i.key, i.kind === 'installed')
  desktop.follow()
}).catch(() => {})
setInterval(desktop.follow, 60 * 60 * 1000)
const layout = () => out({ t: 'layout', current, bars, cover })

function select (id) {
  if (!tabOf(id)) return
  current = id
  layout()
  push()
  looked()
}

function closeTab (id) {
  const i = tabs.findIndex((t) => t.id === id)
  if (i < 1) return
  const [t] = tabs.splice(i, 1)
  if (t.view) out({ t: 'view', cmd: 'close', tab: t.id })
  core.stopAll(t)
  if (t.key && !tabs.some((x) => x.key === t.key)) {
    rpc.request('site.close', { key: t.key }).catch(() => {})
    sites.delete(t.key)
  }
  if (current === id) current = tabs[i - 1].id
  layout()
  push()
}

/** @type {Map<string, { manifest: any, dynamic: boolean }>} */
const sites = new Map()

async function openKey (key, query = '', name = null) {
  const known = tabs.find((t) => t.key === key)
  if (known) {
    if (known.status === 'error') closeTab(known.id)
    else return select(known.id)
  }
  const tab = { id: nextId++, key, name, title: name || shortKey(key), status: 'opening' }
  tabs.push(tab)
  select(tab.id)
  try {
    await ready
    const site = await rpc.request('site.open', { key })
    if (!tabOf(tab.id)) return rpc.request('site.close', { key: site.key }).catch(() => {})
    Object.assign(tab, { key: site.key, title: site.manifest.title, status: 'ready', view: true })
    sites.set(site.key, site)
    if (site.notify === 'ask') core.askNotify(site.key)
    if (site.manifest.icon) {
      rpc.request('site.read', { key: site.key, path: site.manifest.icon }).then((r) => {
        tab.icon = 'data:' + typeOf(r.path) + ';base64,' + r.bytes.toString('base64')
        const icon = iconOf(site.key)
        if (icon) { data.desktop.icons = upsert(data.desktop.icons, { id: icon.id, icon: tab.icon }); save() }
        push()
      }, () => {})
    }
    if (site.instance) query = '?instance=' + site.instance + (query.startsWith('#') ? query : '') // a conversation, not the app's list
    out({ t: 'view', cmd: 'create', tab: tab.id, key: site.key, dynamic: site.dynamic, query, controls: site.manifest.controls || null })
    layout()
  } catch (err) {
    Object.assign(tab, { status: 'error', error: (err.code === 'NOT_AVAILABLE' ? 'Nobody serving this site is online.'
      // known to this identity, its content not here yet: right after joining, until a device holding it is online
      : err.code === 'NOT_FOUND' && /not a site|never arrived/.test(err.message) ? 'Not on this phone yet: leave Hyperscape open on a device that has it, then try again.'
      : err.message) + ' (' + (err.code || 'ERROR') + ')' })
    log('open ' + key.slice(0, 8) + ': ' + err.code + ' ' + err.message)
  }
  push()
}

// Another device's identity in place of this one's, as desktop's join (shell/main.js): the old folder is kept aside.
async function join (code) {
  joining = true
  const aside = engineDir + '-before-join-' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
  for (const t of tabs.slice(1)) closeTab(t.id)
  await rpc.request('close').catch(() => {})
  fs.writeFileSync(joinMarker, aside)
  fs.renameSync(engineDir, aside)
  let said = 'joined'
  let up
  try {
    up = await startEngine({ joinCode: code, joinTimeout: 60000 })
    log("joined another device's identity; the one before is in " + aside)
  } catch (e) {
    said = e.message + ' (' + (e.code || 'ERROR') + ')'
    log('could not join: ' + said)
    await rpc.request('close').catch(() => {})
    fs.rmSync(engineDir, { recursive: true, force: true })
    fs.renameSync(aside, engineDir)
    up = await startEngine()
  }
  fs.rmSync(joinMarker)
  sites.clear()
  grants.clear()
  identity = up.identity
  joined = { said, n: (joined?.n || 0) + 1 }
  joining = false
  data.desktop.icons = data.desktop.icons.map((i) => ({ ...i, kept: false }))
  for (const i of data.desktop.icons) if (i.key && i.kind === 'installed') desktop.keepSite(i.key, true)
  desktop.follow()
  push()
  refresh()
}

// A link scanned or tapped in another app: anyone can make one, so what acts for the person is asked first.
const ASKS = {
  device: ['Join another identity?', 'This phone would become a device of the identity that made this link. Continue only if you made it yourself.'],
  contact: ['Add this contact?', 'They will see your identity and your request.'],
  invite: ['Accept this invite?', 'Its members will see your identity.']
}
async function external (text) {
  try {
    await ready
    const kind = (await rpc.request('links.parse', { text }).catch(() => null))?.kind
    if (ASKS[kind] && !(await dialog(...ASKS[kind], 'Continue', 'Cancel'))) return
    await openAddress(text)
  } catch (e) {
    out({ t: 'say', title: 'Hyperscape', detail: e.message })
  }
}

// Any kind of link, from the address bar: an address opens, a device pairs, the others do what they are for.
async function openLink (text) {
  await ready
  const r = await ops.link(text)
  if ('open' in r) return openAddress(r.open)
  if ('pair' in r) out({ t: 'pair', d: { event: 'join', code: r.pair } })
  else out({ t: 'say', title: r.warn ? 'Hyperscape' : 'Done', detail: r.say })
  return true
}

async function openAddress (input) {
  if (String(input).trim().toLowerCase().startsWith('hyperscape://')) return openLink(String(input))
  const a = parseAddress(input)
  if (a.error) throw new Error(a.error)
  if (a.key) openKey(a.key)
  else {
    await ready
    const found = await rpc.request('names.resolve', { name: a.name }).catch((err) => { throw new Error(nameError(err)) })
    openKey(found.key, '', a.name)
  }
  return true
}

async function ui (op, a) {
  const tab = tabOf(current)
  switch (op) {
    case 'hello':
      // a link that started the app: the page is up to show what it does
      if (pendingLink) external(pendingLink)
      greeted = true
      pendingLink = null
      return snapshot()
    case 'scan': {
      const text = await native('scan').catch((err) => { if (err.message !== 'cancelled') throw err })
      if (text) external(text)
      return true
    }
    case 'bars': bars = a.height; return layout()
    case 'cover': cover = !!a.full; layout(); return push() // the bell's list is drawn from a state, only while open
    case 'open': return openAddress(a.input)
    case 'select': return select(a.id)
    case 'close': return closeTab(a.id)
    case 'back': case 'forward': case 'reload': return out({ t: 'view', cmd: op, tab: current })
    case 'bookmark': return tab?.key && tab.status === 'ready' ? desktop.bookmark({ key: tab.key, title: tab.title, icon: tab.icon }) : false
    case 'icon.open': {
      const icon = data.desktop.icons.find((i) => i.id === a.id)
      if (!icon?.key) throw new Error('Not published yet.')
      openKey(icon.key)
      return true
    }
    case 'settings':
      if (['system', 'light', 'dark'].includes(a.theme)) data.settings.theme = a.theme
      if (['#1f4fd1', '#c2410c', '#0b7a52'].includes(a.accent)) data.settings.accent = a.accent
      if (typeof a.qr === 'boolean') data.settings.qr = a.qr
      save()
      return push()
    case 'restart': if (update) out({ t: 'install', file: update.file }); return true
    case 'notify.open': {
      const x = notes.items.find((i) => i.id === a.id)
      if (!x) throw new Error('no such notification')
      const contacts = preset.find((p) => p.id === 'preset:contacts')?.key
      if (x.app === 'contacts') { if (contacts) openKey(contacts, '?person=' + x.author) } else {
        openKey(x.place, x.open || '')
        rpc.request('notify.read', { place: x.place }).then(refresh, () => {})
      }
      return true
    }
    case 'notify.set':
      await rpc.request('notify.set', { app: a.app, allow: a.allow, hide: a.hide, place: a.place, mute: a.mute })
      await refresh()
      return true
    case 'folders.list': return folderGrants.list()
    case 'folders.forget': folderGrants.forget(a.key, a.dir); return folderGrants.list()
    case 'i2p.settings': return null
    case 'devices.join':
      if (typeof a.code !== 'string' || !a.code.trim()) throw new Error('Paste the code first.')
      if (joining) throw new Error('Already joining.')
      join(a.code.trim()).catch((err) => log('join: ' + err.stack))
      return true
  }
  if (desktop.has(op)) return desktop.run(op, a)
  if (ops.has(op)) return ops.run(op, a)
  throw LATER()
}

// ---- site calls: shell/bridge.js, shared with desktop
const questions = new Map()
let nextQuestion = 1

function dialog (title, detail, yes = 'Allow', no = 'Refuse') {
  const id = nextQuestion++
  out({ t: 'ask', id, title, detail, yes, no })
  return new Promise((resolve) => questions.set(id, resolve))
}

const ops = createOps({ rpc: () => rpc, settings: () => data.settings, save, confirm: (message, detail, yes, no) => dialog(message, detail, yes, no) })

const core = createBridge({
  rpc: () => rpc,
  manifestOf: (key) => sites.get(key).manifest,
  confirm: (message, detail) => dialog(message, detail),
  deliver: (tab, id, data) => out({ t: 'event', tab: tab.id, id, data: toWire(data) }),
  gone: (tab) => !tabs.includes(tab),
  onViewing: () => looked()
})

function onEvent (event, d) {
  if (event === 'notify') return looked().then(refresh) // what is on screen is read before it is counted
  if (event === 'engine.error') return log('engine error ' + d.code + ' ' + d.method + ': ' + d.message)
  if (event === 'devices') return out({ t: 'devices' })
  if (event === 'devices.pair' || event === 'devices.joining' || event === 'devices.paired') return out({ t: 'pair', d: { event: event.slice('devices.'.length), ...d } })
  if (event === 'circles') return out({ t: 'circles', d: {} })
  core.route(event, d)
}

// ---- the phone's own pickers and apps (Kotlin): paths are real ones, which all-files access lets the engine use
const natives = new Map()
let nextNative = 1
function native (op, args = {}) {
  const id = nextNative++
  out({ t: 'native', id, op, ...args })
  return new Promise((resolve, reject) => natives.set(id, { resolve, reject }))
}
const cancelled = () => Object.assign(new Error('nothing picked'), { code: 'CANCELLED' })
const picked = (kind) => native('pick', { kind }).catch((err) => { throw err.message === 'cancelled' ? cancelled() : err })

// the folders sites may use (a page's showDirectoryPicker, shell/dirs-page.cjs): remembered, as on desktop
const folderGrants = folders(path.join(filesDir, 'folders.json'), [filesDir, cacheDir])
// the whole shared storage is not a folder to hand a site, as the home folder is not on desktop
const WHOLE = /^(\/sdcard|\/storage\/emulated\/\d+|\/storage\/[\w-]+)\/?$/
const dirCall = createDirs(folderGrants, {
  pick: async () => { const [dir] = await picked('folder'); if (WHOLE.test(dir)) throw new Error('too wide'); return dir },
  ask: (title, detail) => dialog(title, detail),
  share: (key, file, name) => { const g = grantsOf(key).grant(file, name, true); return g && 'http://127.0.0.1:' + mediaPort + '/' + key + '/' + g.token }
})

// what a page may show: an address in its own site (served below), never a path
const grants = new Map()
const grantsOf = (key) => grants.get(key) ?? grants.set(key, createGrants(() => b4a.toString(crypto.randomBytes(16), 'hex'))).get(key)

const hooksFor = (tab) => ({
  before: async (m, params) => {
    const name = String(m.method || '')
    if (name === 'projects.openFolder') params.args = [(await picked('folder'))[0]] // never a page's path
    if (name === 'files.drop') throw LATER('Dropping files')
    if (name === 'projects.closePreview') return { value: false }
  },
  files: {
    pickFiles: () => picked('files'),
    pickFolder: async () => (await picked('folder'))[0],
    openPath: (file) => native('open', { path: file }).then(() => '', (err) => err.message),
    showItemInFolder: (file) => { native('show', { path: file }).catch(() => {}) },
    grantStream: (token, name, size) => {
      const g = grantsOf(tab.key).grantSource({ size, read: (offset, length) => rpc.request('site.call', { key: tab.key, sub: null, instance: null, method: 'files.readStream', args: [token, offset, length] }) }, name)
      return g && { url: 'http://127.0.0.1:' + mediaPort + '/' + tab.key + '/' + g.token, type: g.type }
    },
    grant: (file, name) => {
      const g = grantsOf(tab.key).grant(file, name)
      return g && { url: 'http://127.0.0.1:' + mediaPort + '/' + tab.key + '/' + g.token, type: g.type }
    }
  }
})

async function siteCall (tabId, channel, msg) {
  const tab = tabOf(tabId)
  if (!tab?.view) throw Object.assign(new Error('not a site'), { code: 'NOT_ALLOWED' })
  if (channel === 'site') return core.call(tab, { key: tab.key, sub: msg.sub ?? null, instance: msg.instance ?? null }, msg, hooksFor(tab))
  if (channel === 'dir') return dirCall(tab.key, sites.get(tab.key)?.manifest.title || tab.title, msg)
  if (channel === 'apps' && msg.op === 'installed') return desktop.installed(msg.key)
  if (channel === 'apps' && msg.op === 'install') {
    if (!msg.activated || !KEY.test(msg.key)) return false
    if (desktop.installed(msg.key)) return true
    const { manifest, key: real } = await rpc.request('site.open', { key: msg.key }) // its own title, not the page's words
    rpc.request('site.close', { key: real }).catch(() => {})
    const from = tab.key && sites.get(tab.key)?.manifest.title
    if (!(await dialog(`Install "${manifest.title}"?`, `Key ${msg.key.slice(0, 8)}…, from "${from}". Installed, it stays on your desktop, works offline, and your phone serves it to others.`, 'Install', 'Cancel'))) throw Object.assign(new Error('the person said no'), { code: 'NOT_ALLOWED' })
    desktop.install(msg.key, manifest.title)
    return true
  }
  if (channel === 'apps' && msg.op === 'open') {
    if (!msg.activated || !KEY.test(msg.key)) return false
    openKey(msg.key)
    return true
  }
  throw LATER()
}

// A site's file, handed to the WebView as a file in the cache: no bytes through the pipe.
async function serve (id, key, p, range) {
  if (p.startsWith(VIEW)) return serveView(id, key, p.slice(VIEW.length), range)
  try {
    const r = await rpc.request('site.read', { key, path: p })
    const name = path.join(serveDir, String(id))
    fs.writeFileSync(name, r.bytes)
    out({ t: 'served', id, status: 200, type: typeOf(r.path), file: name })
  } catch (err) {
    out({ t: 'served', id, status: err.code === 'NOT_FOUND' || err.code === 'INVALID_KEY' ? 404 : err.code === 'NOT_AVAILABLE' ? 503 : 500 })
  }
}

// What the viewer shows (a picture, a sound, a video, a PDF): a file or a transfer still going, by the token the page was
// given. Players ask by byte range: each answer is at most CHUNK long (a partial answer is allowed), so a seek costs one.
const CHUNK = 4 * 1024 * 1024
async function serveView (id, key, token, range) {
  try {
    const grant = grantsOf(key).get(token)
    if (!grant) return out({ t: 'served', id, status: 404 })
    const size = grant.source ? grant.source.size : fs.statSync(grant.file).size
    const r = parseRange(range, size)
    const headers = { 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff' }
    if (grant.type === 'image/svg+xml') headers['content-security-policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'"
    if (r === 'unsatisfiable') return out({ t: 'served', id, status: 416, type: grant.type, headers: { ...headers, 'content-range': `bytes */${size}` } })
    const start = r === 'whole' ? 0 : r.start
    const end = r === 'whole' ? size - 1 : Math.min(r.end, start + CHUNK - 1)
    const name = path.join(serveDir, String(id))
    const bytes = size === 0 ? b4a.alloc(0) : await slice(grant, start, end)
    fs.writeFileSync(name, bytes)
    const partial = r !== 'whole'
    out({ t: 'served', id, status: partial ? 206 : 200, type: grant.type, file: name, headers: partial ? { ...headers, 'content-range': `bytes ${start}-${end}/${size}` } : headers })
  } catch (err) {
    out({ t: 'served', id, status: err.code === 'NOT_AVAILABLE' ? 503 : 500 })
  }
}

async function slice (grant, start, end) {
  if (grant.source) {
    const parts = []
    for (let at = start; at <= end;) {
      const bytes = await grant.source.read(at, Math.min(256 * 1024, end - at + 1))
      if (!bytes.length) throw new Error('the source ended early')
      parts.push(bytes)
      at += bytes.length
    }
    return b4a.concat(parts)
  }
  const fd = fs.openSync(grant.file, 'r')
  try {
    const buf = b4a.alloc(end - start + 1)
    const n = fs.readSync(fd, buf, 0, buf.length, start)
    return buf.subarray(0, n)
  } finally { fs.closeSync(fd) }
}

// ---- Kotlin's messages
const reply = (id, promise) => promise.then(
  (result) => out({ t: 'reply', id, result: toWire(result ?? null) }),
  (err) => out({ t: 'reply', id, error: { code: err.code || 'ERROR', message: err.message, folder: err.folder } }))

let greeted = false
let pendingLink = null
function heard (m) {
  // a new activity on this same engine: it has a new page and no site views
  if (m.t === 'reopened') {
    greeted = false
    for (const t of tabs.slice(1)) closeTab(t.id)
    return
  }
  if (m.t === 'link') return greeted ? external(m.text) : (pendingLink = m.text)
  if (m.t === 'ui') return reply(m.id, ui(m.op, m.args || {}))
  if (m.t === 'site') return reply(m.id, siteCall(m.tab, m.channel, fromWire(m.msg)))
  if (m.t === 'serve') return serve(m.id, m.key, m.path, m.range)
  if (m.t === 'nativeReply') { const n = natives.get(m.id); natives.delete(m.id); return m.error === undefined ? n?.resolve(m.result) : n?.reject(new Error(m.error)) }
  if (m.t === 'answer') { questions.get(m.id)?.(m.yes === true); return questions.delete(m.id) }
  if (m.t === 'nav') { const t = tabOf(m.tab); if (t) { Object.assign(t, { canBack: m.canBack, canForward: m.canForward, loading: m.loading }); push() } return }
  if (m.t === 'update') { update = { version: m.version, file: m.file }; return push() }
  if (m.t === 'desktop') return select(0)
}

let rest = ''
Bare.IPC.setEncoding('utf-8')
Bare.IPC.on('data', (d) => {
  const lines = (rest + d).split('\n')
  rest = lines.pop()
  for (const line of lines) heard(JSON.parse(line))
})
