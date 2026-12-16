// The standalone helper following the release channel (package.json "upgrade"): the newer helper binary of its
// platform is downloaded over Pear and installed (engine/update.js).
import path from 'path'
import process from 'process'
import b4a from 'b4a'
import Updater from 'pear-runtime-updater'
import Corestore from 'corestore'
import Hyperswarm from 'hyperswarm'
import { badVersions, install } from './update.js'

/** The helper's file in a release: by-arch/<platform>-<arch>/app/<this> (scripts/release.js). */
export const RELEASE_NAME = process.platform === 'win32' ? 'hyperscape-helper.exe' : 'hyperscape-helper'

/**
 * @typedef {{ version: string, dataFormat?: number }} Manifest the release folder's package.json
 */

/**
 * @param {{ dir: string, bin: string, version: string, dataFormat: number, upgrade: string,
 *   bootstrap?: Array<{ host: string, port: number }>, log?: (line: string) => void, installed: (version: string) => void }} o
 *   dir: where downloads are kept; installed: called once `bin` is the new version, to restart
 */
export async function follow ({ dir, bin, version, dataFormat, upgrade, bootstrap, log = console.log, installed }) {
  // shortcut: each release's blocks stay in this store (a binary each); clear the old ones if that fills a disk
  const store = new Corestore(path.join(dir, 'corestore'))
  const swarm = new Hyperswarm({ bootstrap })
  const said = new Set()
  /** @param {string} line */
  const once = (line) => { if (!said.has(line)) { said.add(line); log(line) } }

  /** @param {Manifest} m @returns {boolean} whether this release is one not to install */
  const refused = (m) => {
    if (badVersions(bin).includes(m.version)) { once(`update: version ${m.version} failed here before, waiting for a newer one`); return true }
    // what is stored changed: the helper stays as it is rather than lose it (docs/helper.md, Updates)
    if ((m.dataFormat ?? 1) !== dataFormat) { once(`update: version ${m.version} changes the data format, so it is not installed by itself (docs/helper.md)`); return true }
    return false
  }
  /** @param {object} drive a Hyperdrive or a checkout of it @returns {Promise<Manifest | null>} */
  const manifest = async (drive) => {
    const b = await /** @type {{ get: (path: string) => Promise<Uint8Array | null> }} */ (drive).get('/package.json')
    return b ? JSON.parse(b4a.toString(b)) : null
  }

  const updater = new Updater({
    dir,
    version,
    upgrade,
    name: RELEASE_NAME,
    store,
    bundled: true,
    skipUpdate: async () => {
      await updater.drive.update()
      const m = await manifest(updater.drive)
      return !!m && m.version !== version && refused(m)
    }
  })
  updater.on('error', (/** @type {Error} */ err) => once('update: ' + err.message))
  updater.on('updating', () => log('update: downloading'))
  updater.on('updated', async () => {
    try {
      // the manifest of exactly what was downloaded: the channel may have moved on
      const checkout = updater.drive.checkout(updater.length)
      const m = await manifest(checkout)
      await checkout.close()
      if (!m || refused(m)) return
      await install(path.join(updater.next, 'by-arch', process.platform + '-' + process.arch, 'app', RELEASE_NAME), { bin, version: m.version, dataFormat })
      installed(m.version)
    } catch (err) {
      log('update: not installed: ' + /** @type {Error} */ (err).message)
    }
  })

  const close = async () => {
    await swarm.destroy().catch(() => {})
    await updater.close().catch(() => {})
    await store.close().catch(() => {})
  }
  swarm.on('connection', (c) => store.replicate(c))
  await updater.ready()
  swarm.join(updater.drive.core.discoveryKey, { client: true, server: false })
  return { close }
}
