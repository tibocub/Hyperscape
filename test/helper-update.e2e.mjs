// node test/helper-update.e2e.mjs <helper binary> <a newer build of it> <its version>
// A real helper updates from a channel on a DHT of its own, then is made to fail while the new version is on trial and
// goes back. Run by the release workflow on each platform; not part of `npm test`, which builds no binary.
import assert from 'assert/strict'
import { spawn } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import process from 'process'
import createTestnet from 'hyperdht/testnet.js'
import Corestore from 'corestore'
import Hyperdrive from 'hyperdrive'
import Hyperswarm from 'hyperswarm'
import z32 from 'z32'
import { beside } from '../engine/update.js'

const [oldBin, newBin, version] = process.argv.slice(2)
const name = process.platform === 'win32' ? 'hyperscape-helper.exe' : 'hyperscape-helper'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-update-'))
const bin = path.join(tmp, name)
fs.copyFileSync(oldBin, bin)
fs.chmodSync(bin, 0o755)

const net = await createTestnet(3)
const store = new Corestore(path.join(tmp, 'channel'))
const swarm = new Hyperswarm({ bootstrap: net.bootstrap })
const drive = new Hyperdrive(store)
await drive.ready()
swarm.on('connection', (c) => store.replicate(c))
await swarm.join(drive.discoveryKey, { server: true, client: false }).flushed()
await drive.put(`/by-arch/${process.platform}-${process.arch}/app/${name}`, fs.readFileSync(newBin))
await drive.put('/package.json', Buffer.from(JSON.stringify({ version, dataFormat: 1 })))

const data = path.join(tmp, 'data')
let out = ''
const helper = spawn(bin, ['--dir', data, '--config', path.join(tmp, 'conf'), '--bootstrap', net.bootstrap.map((n) => n.host + ':' + n.port).join(',')],
  { env: { ...process.env, HYPERSCAPE_NO_I2P: '1', HYPERSCAPE_UPGRADE: 'pear://' + z32.encode(drive.key), HYPERSCAPE_CONFIRM_MS: '3600000' } })
for (const s of [helper.stdout, helper.stderr]) s.on('data', (d) => { out += d; process.stdout.write(d) })

/** @param {string} text */
async function said (text) {
  for (const end = Date.now() + 180000; !out.includes(text); await new Promise((resolve) => setTimeout(resolve, 250))) {
    assert(helper.exitCode === null && Date.now() < end, 'the helper never said: ' + text)
  }
}

try {
  await said(`version ${version}, updating itself`)
  assert(fs.existsSync(beside(bin).previous), 'the version before is kept')
  // the new version "fails": its process ends while it is on trial
  process.kill(Number(fs.readFileSync(path.join(data, 'helper.pid'), 'utf-8')), 'SIGKILL')
  await said(`version ${version} failed, back to the previous one`)
  await said(`version ${version} failed here before`)
  assert(fs.readFileSync(bin).equals(fs.readFileSync(oldBin)), 'the binary is the old one again')
  console.log('\nupdate and rollback: PASS')
} finally {
  if (helper.exitCode === null) {
    const pid = Number(fs.readFileSync(path.join(data, 'helper.pid'), 'utf-8'))
    helper.kill()
    try { process.kill(pid) } catch {} // Windows: killing the supervisor leaves its helper running
  }
  await swarm.destroy()
  await net.destroy()
}
process.exit(0)
