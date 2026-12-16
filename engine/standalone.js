// The standalone helper's entry (bare-build, scripts/build-helper.js). A binary's arguments have no script name before
// them; with no command it runs the helper. Its own commands:
//   router  its I2P router, a process of its own
//   check   loads everything and says its version and data format: asked before an update replaces the one running
//   serve   the helper itself; `helper` only supervises it, so that a bad update can be taken back (engine/update.js)
import process from 'process'
import { fileURLToPath } from 'url'
import pkg from '../package.json' with { type: 'json' }
import { supervise } from './update.js'

const bin = process.execPath // read now: after an update the file of this process has another name
const [first, ...rest] = process.argv.slice(1)
const command = !first || first.startsWith('-') ? 'helper' : first
const args = !first || first.startsWith('-') ? process.argv.slice(1) : rest

if (command === 'helper') {
  process.exit(await supervise({ bin, args: ['serve', ...args] }))
} else if (command === 'router' || command === 'check') {
  // embedded in the binary and unpacked when asked for
  const addon = fileURLToPath(import.meta.asset('#router-addon'))
  if (command === 'router') {
    process.env.HB_ROUTER_ADDON = addon
    await import('../router/process.js')
  } else {
    await import('./index.js')
    await import('./updater.js')
    await import(import.meta.asset('#router-addon'))
    console.log(pkg.version + ' ' + pkg.dataFormat)
    process.exit(0)
  }
} else {
  process.argv.splice(1, process.argv.length - 1, 'cli', command === 'serve' ? 'helper' : command, ...args)
  await import('./cli.js')
}
