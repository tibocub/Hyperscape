// The desktop's icons as an installed app or a bookmark, the same on every platform: installing keeps a copy of the app
// on this device (the engine's `site.keep`), the list of installed apps follows the engine's, and the icon operations of
// the window's page. What shows the desktop (the window, the phone's page) is passed in as `change`.
import { upsert, move, reorder, remove, shortKey } from './model.js'

/** @typedef {import('./model.js').Icon} Icon */
/** @typedef {import('../engine/protocol.js').Rpc} Rpc */

const KINDS = new Set(['installed', 'bookmark'])

/** @param {string} message @param {string} code */
const fail = (message, code) => Object.assign(new Error(message), { code })

/**
 * @param {object} o
 * @param {() => Pick<Rpc, 'request'>} o.rpc
 * @param {() => Icon[]} o.icons
 * @param {(icons: Icon[]) => void} o.change sets the icons, saves them and shows them
 * @param {(line: string) => void} [o.log]
 * @param {() => void} [o.kept] a copy was made or dropped: what shows how much is held may look again
 */
export function createDesktop ({ rpc, icons, change, log = () => {}, kept = () => {} }) {
  /** @param {string} key */
  const iconOf = (key) => icons().find((i) => i.key === key)

  // The engine lists an installed site by the key it opens as (a forum app's instance). Added by follow() before the
  // icon that opens it knew that key, it is a second icon of the same site: dropped.
  function dedupe () {
    const twins = icons().filter((i) => i.kind === 'installed' && icons().some((o) => o.id !== i.id && o.site === i.key && o.key !== i.key))
    for (const i of twins) change(remove(icons(), i.id))
  }

  /** @param {string} key a site's @param {boolean} on keep a copy here, or let it go */
  function keepSite (key, on) {
    const engine = rpc()
    return engine.request('site.open', { key })
      .then((/** @type {{ key: string }} */ { key: site }) => engine.request('site.keep', { key: site, keep: on, timeout: 30000 }).then(() => site).finally(() => engine.request('site.close', { key: site }).catch(() => {})))
      .then((site) => {
        const icon = iconOf(key)
        if (icon && (icon.kind === 'installed') === on) change(upsert(icons(), { id: icon.id, kept: on, site }))
        dedupe()
        kept()
      }, (/** @type {Error} */ err) => log('could not ' + (on ? 'install ' : 'uninstall ') + key + ': ' + err.message))
  }

  /** @param {string} key */
  const installed = (key) => icons().some((i) => (i.key === key || i.site === key) && i.kind === 'installed')

  /** @param {string} key @param {string} title */
  function install (key, title) {
    const icon = iconOf(key)
    change(upsert(icons(), { id: icon?.id || key, key, title: icon?.title || title, kind: 'installed' }))
    return keepSite(key, true)
  }

  // What the engine says is installed here (another window, another device of this identity) is on the desktop too.
  async function follow () {
    const r = await rpc().request('site.installed').catch(() => null)
    if (!r) return
    dedupe()
    for (const s of /** @type {Array<{ key: string, title: string }>} */ (r.sites)) {
      const icon = icons().find((i) => i.key === s.key || i.site === s.key)
      if (icon?.kind === 'installed') continue
      change(upsert(icons(), { id: icon?.id || s.key, key: s.key, title: icon?.title || s.title || shortKey(s.key), kind: 'installed' }))
      keepSite(icon?.key || s.key, true)
    }
    for (const i of icons()) {
      if (i.kind !== 'installed' || !i.kept || !r.uninstalled.includes(i.site || i.key)) continue
      change(upsert(icons(), { id: i.id, kind: 'bookmark' }))
      keepSite(/** @type {string} */ (i.key), false) // kept: it has a key
    }
  }

  // ☆ on the page: a bookmark made or taken away; an installed site is never taken away by it. True when made.
  /** @param {{ key: string, title: string, icon?: string | null }} tab */
  function bookmark ({ key, title, icon }) {
    const was = iconOf(key)
    if (was?.kind === 'installed') return false
    change(was ? remove(icons(), was.id) : upsert(icons(), { id: key, key, title, icon: icon || null, kind: 'bookmark' }))
    return !was
  }

  /** @type {Record<string, (a: any) => unknown>} */
  const ops = {
    'icon.move': (a) => change(move(icons(), a.id, a.col, a.row)),
    'icon.reorder': (a) => change(reorder(icons(), a.id, typeof a.before === 'string' ? a.before : null)),
    'icon.kind': (a) => {
      const icon = icons().find((i) => i.id === a.id)
      if (!KINDS.has(a.kind) || !icon) throw fail('installed or bookmark', 'INVALID_PARAMS')
      change(upsert(icons(), { id: a.id, kind: a.kind }))
      if (icon.key && icon.kind !== a.kind) keepSite(icon.key, a.kind === 'installed')
    },
    'icon.remove': (a) => {
      const icon = icons().find((i) => i.id === a.id)
      change(remove(icons(), a.id))
      if (icon?.key && icon.kept) keepSite(icon.key, false)
    }
  }

  return {
    keepSite,
    installed,
    install,
    follow,
    bookmark,
    iconOf,
    has: (/** @type {string} */ op) => Object.hasOwn(ops, op),
    run: (/** @type {string} */ op, /** @type {any} */ a) => { ops[op](a || {}); return true }
  }
}
