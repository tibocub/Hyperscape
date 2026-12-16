// The standalone helper's update: install, rollback and supervision, with shell scripts as the binaries; and the
// download, from a release channel on the test's own DHT.
import test from 'brittle'
import fs from 'fs'
import path from 'path'
import process from 'process'
import Corestore from 'corestore'
import Hyperdrive from 'hyperdrive'
import Hyperswarm from 'hyperswarm'
import z32 from 'z32'
import { badVersions, beside, confirm, install, onTrial, rollback, supervise, UPDATED } from '../engine/update.js'
import { follow, RELEASE_NAME } from '../engine/updater.js'
import { bootstrap, eventually, sleep, tmpDir } from './helpers.js'

const posix = process.platform !== 'win32' // the fake binaries are shell scripts
/** A "helper binary": answers `check` with `says`, else runs `body` */
const script = (says, body = 'exit 0') => `#!/bin/sh\n[ "$1" = check ] && { echo "${says}"; exit 0; }\n${body}\n`
const write = (file, text) => { fs.writeFileSync(file, text, { mode: 0o755 }); return file }

test('install: only a binary that runs and is that version replaces the one before, which is kept', { skip: !posix }, async (t) => {
  const dir = tmpDir(t, 'up')
  const bin = write(path.join(dir, 'helper'), script('1.0.0 1'))
  const next = path.join(dir, 'download')
  fs.writeFileSync(next, script('1.0.0 1'), { mode: 0o644 })
  await t.exception(install(next, { bin, version: '1.1.0', dataFormat: 1 }), /not version 1.1.0/)
  fs.writeFileSync(next, '#!/bin/sh\nexit 3\n')
  await t.exception(install(next, { bin, version: '1.2.0', dataFormat: 1 }), /does not start/)
  t.alike(badVersions(bin), ['1.1.0', '1.2.0'])
  t.is(onTrial(bin), null)
  fs.writeFileSync(next, script('1.3.0 1'))
  await install(next, { bin, version: '1.3.0', dataFormat: 1 })
  t.ok(fs.readFileSync(bin, 'utf-8').includes('1.3.0'))
  t.ok(fs.readFileSync(beside(bin).previous, 'utf-8').includes('1.0.0'))
  t.is(onTrial(bin), '1.3.0')
  fs.writeFileSync(next, script('1.4.0 1'))
  await install(next, { bin, version: '1.4.0', dataFormat: 1 })
  t.ok(fs.readFileSync(beside(bin).previous, 'utf-8').includes('1.0.0'), 'the unconfirmed 1.3.0 is not what to go back to')
  t.ok(rollback(bin))
  t.ok(fs.readFileSync(bin, 'utf-8').includes('1.0.0'))
  t.ok(badVersions(bin).includes('1.4.0'))
  t.absent(rollback(bin), 'nothing on trial, nothing to take back')
})

test('supervise: restarts after an update, and takes back a new version that exits or hangs', { skip: !posix }, async (t) => {
  const dir = tmpDir(t, 'sv')
  const bin = path.join(dir, 'helper')
  const log = path.join(dir, 'runs')
  const old = script('1.0.0 1', `echo old >> '${log}'; exit 0`)
  const runs = () => { const r = fs.readFileSync(log, 'utf-8').trim().split('\n'); fs.rmSync(log); return r }
  for (const [name, body] of [['exits', 'exit 1'], ['hangs', 'exec sleep 30'], ['ends well but unconfirmed', 'exit 0']]) {
    fs.rmSync(beside(bin).bad, { force: true })
    write(bin, old)
    const next = write(path.join(dir, 'download'), script('2.0.0 1', `echo new >> '${log}'; ${body}`))
    await install(next, { bin, version: '2.0.0', dataFormat: 1 })
    t.is(await supervise({ bin, args: ['serve'], trial: 1000, log: () => {} }), 0, name)
    t.alike(runs(), ['new', 'old'], name)
    t.alike(badVersions(bin), ['2.0.0'])
  }
  // exit UPDATED: the file is run again
  const second = write(path.join(dir, 'second'), old)
  write(bin, `#!/bin/sh\necho first >> '${log}'; cp '${second}' '${bin}.n'; mv '${bin}.n' '${bin}'; exit ${UPDATED}\n`)
  t.is(await supervise({ bin, args: [], log: () => {} }), 0)
  t.alike(runs(), ['first', 'old'])
  write(bin, '#!/bin/sh\nexit 4\n')
  t.is(await supervise({ bin, args: [], log: () => {} }), 4, 'with no update on trial, its exit code is passed on')
  confirm(bin)
})

test('follow: a newer release is installed from the channel; one changing the data format is not', { skip: !posix }, async (t) => {
  t.timeout(120000)
  const nodes = await bootstrap(t)
  const store = new Corestore(tmpDir(t, 'owner'))
  const swarm = new Hyperswarm({ bootstrap: nodes })
  const drive = new Hyperdrive(store)
  await drive.ready()
  swarm.on('connection', (c) => store.replicate(c))
  await swarm.join(drive.discoveryKey, { server: true, client: false }).flushed()
  t.teardown(async () => { await swarm.destroy(); await drive.close(); await store.close() })

  const file = `/by-arch/${process.platform}-${process.arch}/app/${RELEASE_NAME}`
  const release = async (version, dataFormat) => {
    await drive.put(file, Buffer.from(script(version + ' ' + dataFormat)))
    await drive.put('/package.json', Buffer.from(JSON.stringify({ version, dataFormat })))
  }
  await release('2.0.0', 2)

  const dir = tmpDir(t, 'helper')
  const bin = write(path.join(dir, 'helper'), script('1.0.0 1'))
  const lines = []
  const got = []
  const start = () => follow({ dir: path.join(dir, 'update'), bin, version: '1.0.0', dataFormat: 1, upgrade: 'pear://' + z32.encode(drive.key), bootstrap: nodes, log: (l) => lines.push(l), installed: (v) => got.push(v) })

  let updates = await start()
  t.teardown(() => updates.close())
  t.ok(await eventually(() => lines.some((l) => /changes the data format/.test(l)), 30000, 200), lines.join('|'))
  await sleep(500)
  t.alike(got, [])
  await updates.close()

  await release('2.1.0', 1)
  updates = await start()
  t.ok(await eventually(() => got.length, 30000, 200), lines.join('|'))
  t.alike(got, ['2.1.0'])
  t.ok(fs.readFileSync(bin, 'utf-8').includes('2.1.0 1'))
})
