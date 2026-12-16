#!/usr/bin/env node
// npm run release -- <build> [<build> ...] [--out <dir>] [--mac-arch arm64|x64]
// A build is a Windows folder, Hyperscape.AppImage, a macOS .zip, Hyperscape.apk (the signed Android release), or
// a standalone helper (Hyperscape-Helper-Linux, -Windows.exe, -macOS: the release workflow's), which updates from here.
// by-arch/<platform>-<arch>/app is the layout pear-runtime's updater looks for (`pear build` makes it; done here because Windows ships a folder).

import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
// the helper binaries as the release workflow names them; in the release folder, the name engine/updater.js asks for
const HELPERS = /** @type {Record<string, [string, string]>} */ ({
  'Hyperscape-Helper-Linux': ['linux-x64', 'hyperscape-helper'],
  'Hyperscape-Helper-Windows.exe': ['win32-x64', 'hyperscape-helper.exe'],
  'Hyperscape-Helper-macOS': ['darwin-arm64', 'hyperscape-helper']
})

/**
 * The folder `pear stage` takes: each build under by-arch/<platform>-<arch>/app.
 * @param {string[]} builds
 * @param {{ out?: string, pkg?: { name: string, productName: string, version: string, upgrade?: string, dataFormat?: number }, macArch?: string }} [opts]
 */
export function releaseFolder (builds, { out = path.join(ROOT, 'out', 'release'), pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8')), macArch = 'arm64' } = {}) {
  if (!pkg.upgrade) throw new Error('package.json has no "upgrade" link: run `pear touch` first (docs/packaging.md)')
  const dir = path.join(out, pkg.name + '-' + pkg.version)
  fs.rmSync(dir, { recursive: true, force: true })
  for (const build of builds) {
    const helper = HELPERS[path.basename(build)]
    if (helper) {
      const app = path.join(dir, 'by-arch', helper[0], 'app')
      fs.mkdirSync(app, { recursive: true })
      fs.copyFileSync(build, path.join(app, helper[1]))
      continue
    }
    const folder = fs.statSync(build).isDirectory()
    const host = folder ? 'win32-x64' : build.endsWith('.AppImage') ? 'linux-x64' : build.endsWith('.zip') ? 'darwin-' + macArch : build.endsWith('.apk') ? 'android-arm64' : null
    if (!host) throw new Error('not a Hyperscape build: ' + build)
    if (folder && !fs.existsSync(path.join(build, pkg.productName + '.exe'))) throw new Error('no ' + pkg.productName + '.exe in ' + build)
    const app = path.join(dir, 'by-arch', host, 'app')
    fs.mkdirSync(app, { recursive: true })
    if (folder) fs.cpSync(build, path.join(app, pkg.productName), { recursive: true })
    else if (host === 'linux-x64') fs.copyFileSync(build, path.join(app, pkg.productName + '.AppImage'))
    else if (host === 'android-arm64') fs.copyFileSync(build, path.join(app, pkg.productName + '.apk')) // android/js/updater.js looks for this name
    else execFileSync('unzip', ['-q', build, '-d', app]) // the .app, kept a folder
  }
  const { name, productName, version, upgrade, dataFormat } = pkg // dataFormat: what is stored changed, for whoever updates unattended
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, productName, version, upgrade, dataFormat }, null, 2) + '\n')
  return dir
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const argv = process.argv.slice(2)
  /** @param {string} name */
  const opt = (name) => { const i = argv.indexOf(name); return i === -1 ? undefined : argv.splice(i, 2)[1] }
  const out = opt('--out')
  const macArch = opt('--mac-arch')
  if (!argv.length) { console.error('usage: npm run release -- <out/dist/win-unpacked | Hyperscape.AppImage | Hyperscape-mac.zip | Hyperscape.apk> ... [--out dir]'); process.exit(1) }
  const dir = releaseFolder(argv, { out: out && path.resolve(out), macArch })
  const { upgrade } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8'))
  console.log('release folder: ' + dir + '\nnext: pear stage ' + upgrade + ' "' + dir + '"')
}
