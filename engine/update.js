// The standalone helper's self-update, without the download (engine/updater.js): replace the binary, keep the one
// before, go back to it when the new one fails. Only the runtime's own modules: the supervisor must not load what an
// update could have broken.
import fs from 'fs'
import process from 'process'
import { spawn } from 'child_process'

/** The child's exit code after it replaced the binary: start the new one. */
export const UPDATED = 75

/**
 * The files an update keeps beside the binary (`.exe` stays last: Windows runs the new one by its name).
 * @param {string} bin
 */
export function beside (bin) {
  /** @param {string} tag */
  const at = (tag) => bin.replace(/(\.exe)?$/i, (ext) => '.' + tag + ext)
  return { next: at('new'), previous: at('previous'), failed: at('failed'), trial: bin + '.trial', bad: bin + '.bad' }
}

/** @param {string} bin @returns {string[]} versions that failed here: not installed again */
export function badVersions (bin) {
  try { return fs.readFileSync(beside(bin).bad, 'utf-8').split('\n').filter(Boolean) } catch { return [] }
}

/** @param {string} bin @returns {string | null} the version installed and not yet confirmed */
export function onTrial (bin) {
  try { return fs.readFileSync(beside(bin).trial, 'utf-8') } catch { return null }
}

/** @param {string} bin */
export const confirm = (bin) => fs.rmSync(beside(bin).trial, { force: true })

// Windows deletes no running program, only renames it: the supervisor is still the version it was started as
/** @param {string} file */
function clear (file) {
  try { fs.rmSync(file, { force: true }) } catch { fs.renameSync(file, file + '.' + Date.now()) }
}

/**
 * @param {string} bin @param {number} timeout
 * @returns {Promise<string>} what `bin check` prints: its version and data format
 */
function check (bin, timeout) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['check'], { stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    child.stdout?.on('data', (d) => { out += d })
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
    child.on('error', (err) => { clearTimeout(timer); reject(err) })
    child.on('exit', (code) => {
      clearTimeout(timer)
      // the last of its output may still be on the way when it exits
      setTimeout(() => code === 0 ? resolve(out.trim()) : reject(new Error('it does not start (exit ' + code + ')')), 100)
    })
  })
}

/**
 * Replaces `bin` with `file`, once it runs here and says it is that version; the one before stays beside it.
 * A file that fails is marked bad. The new version is on trial until confirm().
 * @param {string} file the downloaded binary @param {{ bin: string, version: string, dataFormat: number, timeout?: number }} o
 */
export async function install (file, { bin, version, dataFormat, timeout = 120000 }) {
  const f = beside(bin)
  clear(f.next)
  fs.copyFileSync(file, f.next)
  fs.chmodSync(f.next, 0o755) // a release staged from Windows carries no executable bit
  try {
    const said = await check(f.next, timeout)
    // an older binary in a newer release would be downloaded and installed again for ever
    if (said !== version + ' ' + dataFormat) throw new Error('it says "' + said + '", not version ' + version)
  } catch (err) {
    fs.appendFileSync(f.bad, version + '\n')
    fs.rmSync(f.next, { force: true })
    throw err
  }
  // over a version still on trial, the one before it stays the one to go back to
  if (onTrial(bin)) { if (process.platform === 'win32') clear(bin) } else {
    clear(f.previous)
    if (process.platform === 'win32') fs.renameSync(bin, f.previous)
    else fs.copyFileSync(bin, f.previous) // bin is then replaced in one step: a power cut leaves one or the other
  }
  fs.writeFileSync(f.trial, version)
  fs.renameSync(f.next, bin)
}

/** @param {string} bin puts the previous binary back, and never installs the version on trial again */
export function rollback (bin) {
  const f = beside(bin)
  const version = onTrial(bin)
  if (!version || !fs.existsSync(f.previous)) return false
  fs.appendFileSync(f.bad, version + '\n')
  if (process.platform === 'win32') { clear(f.failed); fs.renameSync(bin, f.failed) }
  fs.renameSync(f.previous, bin)
  confirm(bin)
  return true
}

/**
 * Runs `bin <args>` until it ends, starting it again after an update, and going back to the previous binary when a
 * new one exits, or is not confirmed within `trial` ms. It is the version already in memory that does this, so
 * nothing an update brings can stop it.
 * @param {{ bin: string, args: string[], trial?: number, log?: (line: string) => void }} o
 * @returns {Promise<number>} the exit code to end with
 */
export async function supervise ({ bin, args, trial = 10 * 60000, log = console.log }) {
  let stopping = false
  /** @type {ReturnType<typeof spawn> | null} */
  let child = null
  /** @param {NodeJS.Signals} signal */
  const forward = (signal) => {
    stopping = true
    // Windows: Ctrl+C reaches both, and kill() would end the child before it closed its data
    if (process.platform !== 'win32') child?.kill(signal)
  }
  const onInt = () => forward('SIGINT')
  const onTerm = () => forward('SIGTERM')
  process.on('SIGINT', onInt)
  process.on('SIGTERM', onTerm)
  try {
    while (true) {
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timer = null
      const code = await new Promise((resolve) => {
        child = spawn(bin, args, { stdio: 'inherit' })
        if (onTrial(bin)) timer = setTimeout(() => { if (onTrial(bin)) child?.kill('SIGKILL') }, trial)
        child.on('error', (err) => { log('update: ' + err.message); resolve(1) })
        child.on('exit', (code) => resolve(code ?? 1))
      })
      if (timer) clearTimeout(timer)
      if (stopping) return code
      if (code === UPDATED) continue
      const version = onTrial(bin)
      if (!version || !rollback(bin)) return code
      log(`update: version ${version} failed, back to the previous one`)
    }
  } finally {
    process.removeListener('SIGINT', onInt)
    process.removeListener('SIGTERM', onTerm)
  }
}
