// shell/desktop.js: installed apps and bookmarks on the desktop, against a fake engine (the desktop frame and the
// phone's shell both run this one module).
import test from 'brittle'
import { createDesktop } from '../shell/desktop.js'

/** @param {Array<any>} icons @param {Record<string, (p: any) => any>} handlers */
function setup (icons = [], handlers = {}) {
  const state = { icons, kept: 0, logs: [] }
  const calls = []
  const rpc = { request: async (method, params) => { calls.push([method, params]); if (!handlers[method]) throw new Error('no ' + method); return handlers[method](params) } }
  const d = createDesktop({ rpc: () => rpc, icons: () => state.icons, change: (i) => { state.icons = i }, log: (l) => state.logs.push(l), kept: () => state.kept++ })
  return { d, state, calls, named: (m) => calls.filter(([n]) => n === m) }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

test('installing makes an installed icon, keeps a copy here and says it is kept once the engine did', async (t) => {
  const s = setup([], { 'site.open': (p) => ({ key: 'real-' + p.key }), 'site.keep': () => ({}), 'site.close': () => ({}) })
  t.is(s.d.installed('k1'), false)
  await s.d.install('k1', 'Doom')
  t.alike(s.state.icons.map((i) => [i.id, i.title, i.kind, i.kept, i.site]), [['k1', 'Doom', 'installed', true, 'real-k1']])
  t.alike(s.named('site.keep')[0][1], { key: 'real-k1', keep: true, timeout: 30000 })
  t.is(s.named('site.close').length, 1, 'the open made for it is closed')
  t.is(s.state.kept, 1)
  t.is(s.d.installed('k1'), true)
  t.is(s.d.installed('real-k1'), true, 'by the key it was opened under too')
})

test('a copy that could not be made is not marked kept, and is said', async (t) => {
  const s = setup([], { 'site.open': (p) => ({ key: p.key }), 'site.keep': () => { throw new Error('nobody has it') }, 'site.close': () => ({}) })
  await s.d.install('k1', 'Doom')
  t.is(s.state.icons[0].kind, 'installed')
  t.is(s.state.icons[0].kept, undefined)
  t.ok(s.state.logs[0].includes('could not install k1: nobody has it'))
})

test('the icon follow() added for a site already on the desktop goes once that icon knows its key', async (t) => {
  const forum = { id: 'app', key: 'app', title: 'Forum', kind: 'installed', col: 0, row: 0 }
  const s = setup([forum], { 'site.installed': () => ({ sites: [{ key: 'inst', title: 'Forum' }], uninstalled: [] }), 'site.open': (p) => ({ key: p.key === 'app' ? 'inst' : p.key }), 'site.keep': () => ({}), 'site.close': () => ({}) })
  await s.d.follow()
  await s.d.keepSite('app', true)
  await settle()
  t.alike(s.state.icons.map((i) => i.id), ['app'])
  await s.d.follow()
  t.alike(s.state.icons.map((i) => i.id), ['app'], 'not added again')
})

test('the star makes a bookmark and takes it away, but never takes an installed app away', (t) => {
  const s = setup([{ id: 'a', key: 'a', title: 'A', kind: 'installed' }])
  t.is(s.d.bookmark({ key: 'a', title: 'A' }), false)
  t.is(s.state.icons.length, 1)
  t.is(s.d.bookmark({ key: 'b', title: 'B', icon: 'data:x' }), true)
  t.alike(s.state.icons[1].kind + ' ' + s.state.icons[1].title + ' ' + s.state.icons[1].icon, 'bookmark B data:x')
  t.is(s.d.bookmark({ key: 'b', title: 'B' }), false)
  t.is(s.state.icons.length, 1)
})

test('icon operations: kind needs a known kind of an icon, and moves the copy with it', async (t) => {
  const s = setup([{ id: 'a', key: 'a', title: 'A', kind: 'bookmark' }, { id: 'b', key: 'b', title: 'B', kind: 'installed', kept: true, site: 'b' }], { 'site.open': (p) => ({ key: p.key }), 'site.keep': () => ({}), 'site.close': () => ({}) })
  t.ok(s.d.has('icon.kind') && s.d.has('icon.reorder') && !s.d.has('bookmark') && !s.d.has('constructor'))
  t.exception(() => s.d.run('icon.kind', { id: 'a', kind: 'wat' }), /installed or bookmark/)
  t.exception(() => s.d.run('icon.kind', { id: 'nope', kind: 'installed' }), /installed or bookmark/)
  t.is(s.d.run('icon.kind', { id: 'a', kind: 'installed' }), true)
  await settle()
  t.is(s.named('site.keep')[0][1].keep, true)
  s.d.run('icon.remove', { id: 'b' })
  await settle()
  t.alike(s.named('site.keep')[1][1], { key: 'b', keep: false, timeout: 30000 }, 'a removed installed app lets its copy go')
  t.alike(s.state.icons.map((i) => i.id), ['a'])
  s.d.run('icon.reorder', { id: 'a', before: null })
  t.is(s.state.icons.length, 1)
})

test("follow: what the engine says is installed shows on the desktop, and what it dropped goes back to a bookmark", async (t) => {
  const s = setup([{ id: 'old', key: 'old', title: 'Old', kind: 'installed', kept: true, site: 'old' }], {
    'site.installed': () => ({ sites: [{ key: 'new', title: 'New' }], uninstalled: ['old'] }),
    'site.open': (p) => ({ key: p.key }), 'site.keep': () => ({}), 'site.close': () => ({})
  })
  await s.d.follow()
  await settle()
  const by = Object.fromEntries(s.state.icons.map((i) => [i.id, i]))
  t.is(by.new.kind, 'installed')
  t.is(by.old.kind, 'bookmark')
  t.alike(s.named('site.keep').map(([, p]) => [p.key, p.keep]).sort(), [['new', true], ['old', false]])
  const offline = setup([], {})
  await offline.d.follow()
  t.is(offline.state.icons.length, 0, 'an engine that does not answer changes nothing')
})
