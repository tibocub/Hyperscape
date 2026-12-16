import os from 'os'
import path from 'path'

const KEY = /^[ybndrfg8ejkmcpqxot1uwisza345h769]{52}$/
const LISTS = new Set(['join', 'seed', 'space'])
/**
 * @typedef {object} HelperConfig
 * @property {string} dir
 * @property {string} name
 * @property {number | null} share GB for its circles; null: half the free disk at first start, at most 100.
 * @property {number | null} upload MB per second it sends to everyone together; null: no limit
 * @property {'official' | 'none'} apps
 * @property {string[]} seed
 * @property {string[]} space `<key> full|rare|off [GB]`: how it holds one space (docs/helper.md); the GB cap is needed for rare
 * @property {string[]} join
 * @property {'on' | 'off'} i2p on: it also listens on I2P (its own router) and is a node of the DHT inside I2P, so
 *   anonymous identities find its spaces and others; off: the regular network only
 * @property {'on' | 'off'} update on: the standalone helper installs new versions by itself
 * @property {number} [port] the I2P router's port (TCP and UDP), to open in the firewall; unset: a new one at every start
 */

/** @param {string} n */
const validName = (n) => n.length > 0 && n.length <= 64 && !/[\x00-\x1f\x7f]/.test(n) // eslint-disable-line no-control-regex
/** @param {string} p */
const home = (p) => (p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p)

/** @type {Record<string, (v: string) => string | number | undefined>} */
const CHECK = {
  dir: (v) => (v ? home(v) : undefined),
  name: (v) => (validName(v) ? v : undefined),
  share: (v) => (/^\d+(\.\d+)?$/.test(v) && Number(v) >= 0.1 ? Number(v) : undefined), // GB
  upload: (v) => (/^\d+(\.\d+)?$/.test(v) && Number(v) >= 0.1 ? Number(v) : undefined), // MB/s
  apps: (v) => (v === 'official' || v === 'none' ? v : undefined),
  seed: (v) => (KEY.test(v) ? v : undefined),
  space: (v) => spaceLine(v),
  join: (v) => (/^hg:\S+$/.test(v) ? v : undefined),
  i2p: (v) => (v === 'on' || v === 'off' ? v : undefined),
  update: (v) => (v === 'on' || v === 'off' ? v : undefined),
  port: (v) => (/^\d+$/.test(v) && Number(v) >= 1024 && Number(v) <= 65535 ? Number(v) : undefined)
}

/**
 * `<key> full|rare|off [GB]`, as one normalized line (`<key> <mode> <GB or ->`), or undefined.
 * @param {string} v
 */
function spaceLine (v) {
  const [key, mode, cap, ...more] = v.split(/\s+/)
  if (more.length || !KEY.test(key) || !['full', 'rare', 'off'].includes(mode)) return undefined
  const gb = cap === undefined ? null : /^(\d+(\.\d+)?)(GB)?$/i.exec(cap)?.[1]
  if (cap !== undefined && !(gb && Number(gb) >= 0.1)) return undefined
  if (mode === 'rare' && !gb) return undefined // a rare space takes a cap, as SwarmFS asks
  return `${key} ${mode} ${gb ?? '-'}`
}

/** @param {string} line @returns {{ key: string, mode: string, cap: number | null }} */
export function spaceOf (line) {
  const [key, mode, cap] = line.split(' ')
  return { key, mode, cap: cap === '-' ? null : Math.round(Number(cap) * 1e9) }
}

export const configFile = () => path.join(os.homedir(), '.config', 'hyperscape-helper.conf')

/** @returns {HelperConfig} */
export function defaults (hostname = os.hostname()) {
  return { dir: path.join(os.homedir(), '.local', 'share', 'hyperscape-helper'), name: `Helper (${hostname})`, share: null, upload: null, apps: 'official', seed: [], space: [], join: [], i2p: 'on', update: 'on' }
}

/**
 * @param {string} text the config file
 * @returns {{ values: Partial<HelperConfig>, errors: string[] }}
 */
export function parse (text) {
  /** @type {Record<string, any>} */
  const values = {} // checked by CHECK, per key
  /** @type {string[]} */
  const errors = []
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line[0] === '#') return
    const at = line.indexOf('=')
    const key = (at < 0 ? line : line.slice(0, at)).trim()
    const value = at < 0 ? '' : line.slice(at + 1).trim()
    if (!Object.hasOwn(CHECK, key)) return errors.push(`line ${i + 1}: unknown setting "${key}" (ignored)`)
    const v = CHECK[key](value)
    if (v === undefined) return errors.push(`line ${i + 1}: bad value for ${key}: "${value}" (ignored)`)
    if (LISTS.has(key)) values[key] = [...(values[key] || []), v]
    else values[key] = v
  })
  return { values, errors }
}

/**
 * @param {Partial<Record<keyof HelperConfig, any>>} cli the command line's, undefined where not given
 * @param {Partial<HelperConfig>} file
 * @param {HelperConfig} [base]
 * @returns {HelperConfig}
 */
export function merge (cli, file, base = defaults()) {
  /** @type {Record<string, any>} */
  const out = { ...base, ...file }
  for (const [k, v] of Object.entries(cli)) {
    if (v === undefined) continue
    out[k] = LISTS.has(k) ? [...new Set([...(/** @type {Record<string, any>} */ (file)[k] || []), ...v])] : v
  }
  return /** @type {HelperConfig} */ (out)
}

export function template (base = defaults()) {
  return `# Hyperscape helper (docs/helper.md). Read again when it changes, except dir (restart).
# Uncomment a line to change a setting. join and seed may be repeated.

# Its engine folder: identity and data.
# dir = ${base.dir}

# Its name.
# name = ${base.name}

# GB for its circles. Default: half the free disk at first start, at most 100.
# share = 10

# The most it sends to everyone together, MB per second. Default: no limit.
# upload = 5

# official: keep every app in shell/preset.json online. none: none of them.
# apps = ${base.apps}

# Another site or space to keep online (its key).
# seed = <key>
# How it holds a space (its key): full keeps all of it, rare only what few others hold (a GB cap is needed), off
# only what it was asked for. May be repeated; the cap is a limit for that space.
# space = <key> rare 20GB
# on: also on I2P (its own router, which relays), for anonymous identities. off: the regular network only (restart).
# i2p = ${base.i2p}
# The I2P router's port, TCP and UDP: open it in the firewall so others reach it and it relays. Default: a new
# one at every start (restart).
# port = 10489

# on: the standalone helper installs new versions by itself, and goes back if one fails. off: it stays as it is
# (restart).
# update = ${base.update}

# An invite to a circle; used once.
# join = hg:...
`
}
