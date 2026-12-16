// node android/test/pair.mjs [package]
// The other device of a join: an engine on this computer, on the real network. It makes a device link, opens it on
// the phone over adb (as a tapped link), allows the phone when it asks, and says what both sides end with. On the
// phone: confirm "Join another identity?", then Join.
import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { start } from '../../engine/index.js'
import { connect, pair } from '../../engine/protocol.js'

const app = process.argv[2] || 'org.hyperscape.app.test'
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-pair-'))
const [a, b] = pair()
start(a)
let done = false
const rpc = connect(b, {
  onEvent: (event, d) => {
    if (!event.startsWith('devices.')) return
    console.log(event, JSON.stringify(d))
    if (event === 'devices.pair') rpc.request('devices.answer', { id: d.id, allow: true })
    if (event === 'devices.paired') done = d.result
  }
})
const { identity } = await rpc.request('init', { dir, projects: path.join(dir, 'projects'), deviceName: 'pc-pair-test' })
const { link } = await rpc.request('devices.add', { qr: true })
console.log('IDENTITY ' + identity)
execFileSync('adb', ['shell', `am start -a android.intent.action.VIEW -d '${link}' ${app}`], { stdio: 'inherit' })
for (const end = Date.now() + 150000; !done && Date.now() < end;) await new Promise((resolve) => setTimeout(resolve, 1000))
await new Promise((resolve) => setTimeout(resolve, 15000)) // the phone's side of the join finishes
const { devices } = await rpc.request('devices.list')
console.log('RESULT ' + (done || 'no answer') + ', devices: ' + devices.map((d) => d.name).join(', '))
await rpc.request('close').catch(() => {})
fs.rmSync(dir, { recursive: true, force: true })
process.exit(done === 'added' ? 0 : 1)
