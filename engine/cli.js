#!/usr/bin/env node
import process from 'process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { start, guard } from './index.js'
import { connect, pair } from './protocol.js'
import { publish } from './publish.js'
import { helper } from './helper.js'
import { configFile, parse, merge, template } from './helper-config.js'
import { plan, purge } from './purge.js'
// imported, not read by path: the standalone helper has no files beside it
import presets from '../shell/preset.json' with { type: 'json' }
import i2pNodes from '../shell/i2p-bootstrap.json' with { type: 'json' }
import pkg from '../package.json' with { type: 'json' }
import { UPDATED, confirm, onTrial } from './update.js'

const standalone = !import.meta.url.startsWith('file:') // bare-build's single binary
// the hosts the router addon is built for, and so the helper binaries (package.json "#router-addon")
const STANDALONE_ROUTER = process.arch === (process.platform === 'darwin' ? 'arm64' : 'x64')

const USAGE = `usage:
  publish <folder>   publish a site folder (made the first time; same key after), then stay online
  open <key>         open a site by its key (or an hg: link), then stay online
  helper             the always-on helper (docs/helper.md): its config file, circles, apps; until stopped
  purge              list Hyperscape's data on this computer (all of it: identities, sessions, caches), then
                     --yes deletes it; --helper: the helper's instead, but its I2P key and config (--all: those too)
options: --dir <engine folder> (default ~/.hyperscape)  --bootstrap host:port,...  --once
  --invite member|admin   (publish) then print a one-use invite link to the site (an invite-only site's way in)
  --instance <name>       (publish) an app's instance owned by this engine: made once, the same one after;
                          the app's \`official\` record names it if the app has that type; --invite is then to it
  --access private|apply|public   (publish, with --instance) open a still-private forum instance, for good:
                          apply = public to read, apply to write; public = anyone posts (private: leave it)
  --new                   (publish) a fresh site for this folder, with a new key; the folder's old site is left
  --config <file>         (helper, purge --helper) default ~/.config/hyperscape-helper.conf; --join hg:... (repeatable) a circle invite`

/**
 * @type {{ dir: string, dirGiven: boolean, bootstrap: Array<{ host: string, port: number }> | undefined, once: boolean,
 *   invite: string | null, instance: string | null, access: 'private' | 'apply' | 'public', fresh: boolean, config: string | null, join: string[],
 *   helper: boolean, all: boolean, yes: boolean }}
 */
const opts = { dir: path.join(os.homedir(), '.hyperscape'), dirGiven: false, bootstrap: undefined, once: false, invite: null, instance: null, access: 'private', fresh: false, config: null, join: [], helper: false, all: false, yes: false }
const args = []
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--dir') { opts.dir = argv[++i]; opts.dirGiven = true }
  else if (argv[i] === '--config') opts.config = argv[++i]
  else if (argv[i] === '--join') opts.join.push(argv[++i])
  else if (argv[i] === '--bootstrap') opts.bootstrap = argv[++i].split(',').map((hp) => ({ host: hp.split(':')[0], port: Number(hp.split(':')[1]) }))
  else if (argv[i] === '--once') opts.once = true
  else if (argv[i] === '--invite') opts.invite = argv[++i]
  else if (argv[i] === '--instance') opts.instance = argv[++i]
  else if (argv[i] === '--access') opts.access = /** @type {'private'} */ (argv[++i])
  else if (argv[i] === '--new') opts.fresh = true
  else if (argv[i] === '--helper') opts.helper = true
  else if (argv[i] === '--all') opts.all = true
  else if (argv[i] === '--yes') opts.yes = true
  else args.push(argv[i])
}
const [cmd, target] = args

if (cmd === 'purge' && !target) {
  try {
    const p = plan({ helper: opts.helper, all: opts.all, dir: opts.dirGiven ? opts.dir : undefined, config: opts.config || undefined })
    process.exit(purge(p, { yes: opts.yes }) ? 0 : 1)
  } catch (err) {
    const e = /** @type {NodeJS.ErrnoException} */ (err)
    console.error(`${e.code || 'ERROR'}: ${e.message}`)
    process.exit(1)
  }
} else if (cmd === 'helper' && !target) {
  runHelper().catch((err) => {
    console.error(`${err.code || 'ERROR'}: ${err.message}`)
    process.exit(1)
  })
} else if (!['publish', 'open'].includes(cmd) || !target || (opts.invite !== null && !['member', 'admin'].includes(opts.invite)) || !['private', 'apply', 'public'].includes(opts.access)) {
  console.error(USAGE)
  process.exit(1)
} else {
  const [a, b] = pair()
  const engine = start(a)
  const rpc = connect(b)
  /** @param {number} code */
  const stop = async (code) => {
    await rpc.request('close').catch(() => {})
    await engine.closed
    process.exit(code)
  }
  process.on('SIGINT', () => stop(0))
  run(rpc).then(
    () => (opts.once ? stop(0) : console.log('online; Ctrl+C to stop')),
    (err) => {
      console.error(`${err.code || 'ERROR'}: ${err.message}`)
      stop(1)
    }
  )
}

/** @param {import('./protocol.js').Rpc} rpc */
async function run (rpc) {
  await rpc.request('init', { dir: opts.dir, bootstrap: opts.bootstrap })
  if (cmd === 'publish') {
    const r = await publish(rpc, target, { fresh: opts.fresh, instance: opts.instance, invite: opts.invite, access: opts.access })
    console.log(`key: ${r.key}${r.created ? ' (created)' : ''}`)
    if (r.instance) console.log(`instance: ${r.instance}${r.instanceCreated ? ' (created)' : ''}`)
    if (r.invite) console.log(`invite (${opts.invite}, one use${r.instance ? ', to the instance' : ''}): ${r.invite}`)
    return
  }
  const { key, manifest, dynamic } = await rpc.request('site.open', { key: target })
  console.log(`key: ${key}\ntitle: ${manifest.title}\nentry: ${manifest.entry}\ndynamic: ${dynamic}`)
  const { bytes } = await rpc.request('site.read', { key, path: '' })
  console.log(`entry bytes: ${bytes.byteLength}`)
}

// Watch the folder, not the file: editors replace the file on save.
async function runHelper () {
  const file = opts.config || configFile()
  const read = () => {
    let text
    try { text = fs.readFileSync(file, 'utf-8') } catch {
      text = template()
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, text)
      console.log(`config: ${file} written with the defaults`)
    }
    const { values, errors } = parse(text)
    for (const e of errors) console.log(`config: ${e}`)
    return merge({ dir: opts.dirGiven ? opts.dir : undefined, join: opts.join.length ? opts.join : undefined }, values)
  }
  let config = read()
  const pid = path.join(config.dir, 'helper.pid') // purge refuses while it names a live process
  fs.mkdirSync(config.dir, { recursive: true, mode: 0o700 }) // hypergraph's mode, which only a new folder gets: the device key is inside
  fs.writeFileSync(pid, String(process.pid))
  const [a, b] = pair()
  const engine = start(a)
  guard(engine, process, { stack: false }) // one line in the journal; a restart would re-join everything
  const rpc = connect(b, {
    onEvent: (/** @type {string} */ event, /** @type {any} */ data) => {
      // its I2P address: a DHT node of I2P to list in shell/i2p-bootstrap.json (a new address after a router restart)
      if (event === 'transport') console.log(data.state === 'ready' ? `i2p: ready, ${data.address}:1` : `i2p: connecting${data.reason ? ' (' + data.reason + ')' : ''}`)
    }
  })
  const addon = new URL(`../router/prebuilds/${process.platform}-${process.arch}/i2pd.node`, import.meta.url) // not in git
  const hasAddon = standalone ? STANDALONE_ROUTER : fs.existsSync(addon)
  if (config.i2p === 'on' && !hasAddon) console.log(`i2p: off, no router addon${standalone ? ' in this build' : ' at ' + fileURLToPath(addon)} (docs/helper.md)`)
  const router = config.i2p === 'on' && hasAddon && !process.env.HYPERSCAPE_NO_I2P ? await startRouter(config.dir, config.port) : null // tests: no router
  const i2p = router ? { transport: 'dual', sam: { port: router.port, node: true, bootstrap: i2pNodes } } : {}
  await rpc.request('init', { dir: config.dir, bootstrap: opts.bootstrap, ...i2p })
  console.log(`helper ${(await rpc.request('contacts.me')).identity} in ${config.dir}`)
  const h = helper({ rpc, dir: config.dir, preset: presets })
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null
  const watcher = fs.watch(path.dirname(file), (event, name) => {
    if (name && name !== path.basename(file)) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      const next = read()
      if (next.dir !== config.dir) console.log(`config: dir is ${config.dir} until the next start`)
      config = { ...next, dir: config.dir }
      h.apply(config)
    }, 500)
  })
  let stopping = false
  /** @type {{ close: () => Promise<void> } | null} */
  let updates = null
  const stop = async (code = 0) => {
    if (stopping) return
    stopping = true
    watcher.close()
    clearTimeout(timer)
    await h.close()
    await rpc.request('close').catch(() => {})
    await engine.closed
    if (router) await router.stop().catch(() => {})
    if (updates) await updates.close()
    fs.rmSync(pid, { force: true })
    console.log('stopped')
    process.exit(code)
  }
  process.on('SIGINT', () => stop())
  process.on('SIGTERM', () => stop())
  if (standalone) updates = await selfUpdate(config, () => stopping, () => stop(UPDATED))
  await h.apply(config)
  await h.report()
  console.log('online; stop with Ctrl+C or systemctl stop')
}

/**
 * The standalone helper's update and its trial of a new version. Before the first sync, which can take long.
 * @param {import('./helper-config.js').HelperConfig} config @param {() => boolean} stopping @param {() => void} restart
 */
async function selfUpdate (config, stopping, restart) {
  const bin = process.execPath
  // a new version is kept once it has run this long, within the supervisor's 10 minutes. Not tied to being online:
  // the first sync takes as long as the network does
  if (onTrial(bin)) setTimeout(() => { if (!stopping()) confirm(bin) }, Number(process.env.HYPERSCAPE_CONFIRM_MS) || 5 * 60000)
  const channel = process.env.HYPERSCAPE_UPGRADE || pkg.upgrade // the variable: tests' own channel
  if (config.update === 'on' && channel) {
    const { follow } = await import('./updater.js')
    const following = await follow({
      dir: path.join(config.dir, 'update'),
      bin,
      version: pkg.version,
      dataFormat: pkg.dataFormat,
      upgrade: channel,
      bootstrap: opts.bootstrap,
      installed: (version) => { console.log(`update: version ${version} installed, restarting`); restart() }
    }).catch((err) => console.log(`update: ${err.message}`)) // the helper runs on without updates
    if (following) console.log(`version ${pkg.version}, updating itself from ${channel}`)
    return following || null
  }
  console.log(`version ${pkg.version}, updates off`)
  return null
}

/** @returns {Promise<import('../shell/router.js').Run>} the router as its own Bare process, from the source tree */
async function runSidecar () {
  const Sidecar = (await import('bare-sidecar')).default // left out of the standalone build (--defer): it carries a whole runtime
  return (entry, args) => /** @type {import('../shell/router.js').RouterChild} */ (/** @type {unknown} */ (new Sidecar(entry, args)))
}

/** @returns {Promise<import('../shell/router.js').Run>} the standalone helper has no files to run: itself, as `router` */
async function runSelf () {
  const { spawn } = await import('child_process')
  return (entry, args) => {
    const child = spawn(process.execPath, ['router', ...args], { stdio: ['pipe', 'pipe', 'ignore'] })
    child.stdout?.on('data', (d) => child.emit('data', d))
    return /** @type {import('../shell/router.js').RouterChild} */ (/** @type {unknown} */ (Object.assign(child, { write: (/** @type {string} */ d) => child.stdin?.write(d) })))
  }
}

// The helper's own I2P router (it runs no shell): in its engine folder, relaying with the app's cap.
/**
 * @param {string} dir
 * @param {number} [port]
 */
async function startRouter (dir, port) {
  const { Router } = await import('../shell/router.js')
  const run = standalone ? await runSelf() : await runSidecar()
  const router = new Router({ dataDir: path.join(dir, 'i2p-router'), run, options: { bandwidth: 'O', share: 50, ...(port ? { port } : {}) } })
  router.on('state', (state, reason) => console.log(`i2p router: ${state}${reason ? ' (' + reason + ')' : ''}`))
  await router.start()
  return router
}

