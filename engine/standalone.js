// The standalone helper's entry (bare-build, scripts/build-helper.js). A binary's arguments have no script name before
// them; it runs the helper when given no command, and its I2P router when it spawned itself as `router`.
import process from 'process'
import { fileURLToPath } from 'url'

const args = process.argv.slice(1)
if (args[0] === 'router') {
  // embedded in the binary and unpacked when asked for
  process.env.HB_ROUTER_ADDON = fileURLToPath(import.meta.asset('../router/prebuilds/linux-x64/i2pd.node'))
  await import('../router/process.js')
} else {
  process.argv.splice(1, process.argv.length - 1, 'cli', ...(args.length && !args[0].startsWith('-') ? args : ['helper', ...args]))
  await import('./cli.js')
}
