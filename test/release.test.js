// The release folder `pear stage` takes: each build under by-arch/<platform>-<arch>/app, where each updater looks.
// Node only: scripts/release.js is a Node script.
import test from 'brittle'

if (typeof Bare !== 'undefined') {
  test('release folder: skipped on Bare (a Node script)', (t) => { t.pass('skipped on Bare') })
} else {
  const fs = (await import('fs')).default
  const os = (await import('os')).default
  const path = (await import('path')).default
  const { releaseFolder } = await import('../scripts/release.js')

  test('an APK is staged for the Android updater, next to the desktop builds', (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-release-'))
    t.teardown(() => fs.rmSync(tmp, { recursive: true, force: true }))
    const apk = path.join(tmp, 'Hyperscape-Android.apk')
    const appImage = path.join(tmp, 'Hyperscape-Linux.AppImage')
    fs.writeFileSync(apk, 'apk')
    fs.writeFileSync(appImage, 'appimage')
    const pkg = { name: 'hyperscape', productName: 'Hyperscape', version: '1.2.3', upgrade: 'pear://x', dataFormat: 2 }
    const dir = releaseFolder([appImage, apk], { out: path.join(tmp, 'out'), pkg })
    t.is(fs.readFileSync(path.join(dir, 'by-arch', 'android-arm64', 'app', 'Hyperscape.apk'), 'utf-8'), 'apk')
    t.is(fs.readFileSync(path.join(dir, 'by-arch', 'linux-x64', 'app', 'Hyperscape.AppImage'), 'utf-8'), 'appimage')
    t.is(JSON.parse(fs.readFileSync(path.join(dir, 'by-arch', '..', 'package.json'), 'utf-8')).version, '1.2.3')
    t.is(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')).dataFormat, 2)
  })

  test('the helper binaries are staged under the name each updater asks for', (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-release-'))
    t.teardown(() => fs.rmSync(tmp, { recursive: true, force: true }))
    const builds = ['Hyperscape-Helper-Linux', 'Hyperscape-Helper-Windows.exe', 'Hyperscape-Helper-macOS'].map((n) => path.join(tmp, n))
    for (const b of builds) fs.writeFileSync(b, path.basename(b))
    const dir = releaseFolder(builds, { out: path.join(tmp, 'out'), pkg: { name: 'hyperscape', productName: 'Hyperscape', version: '1.2.3', upgrade: 'pear://x' } })
    const read = (...p) => fs.readFileSync(path.join(dir, 'by-arch', ...p), 'utf-8')
    t.is(read('linux-x64', 'app', 'hyperscape-helper'), 'Hyperscape-Helper-Linux')
    t.is(read('win32-x64', 'app', 'hyperscape-helper.exe'), 'Hyperscape-Helper-Windows.exe')
    t.is(read('darwin-arm64', 'app', 'hyperscape-helper'), 'Hyperscape-Helper-macOS')
  })

  test('a sibling is pinned at its commit, only once that commit is pushed and nothing is changed', async (t) => {
    const { execFileSync } = await import('child_process')
    const { pins } = await import('../scripts/pin.js')
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-pin-'))
    t.teardown(() => fs.rmSync(tmp, { recursive: true, force: true }))
    const lib = path.join(tmp, 'lib')
    const git = (...args) => execFileSync('git', ['-C', lib, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf-8' }).trim()
    execFileSync('git', ['init', '-q', '--bare', path.join(tmp, 'remote.git')])
    execFileSync('git', ['clone', '-q', path.join(tmp, 'remote.git'), lib], { stdio: 'ignore' })
    fs.writeFileSync(path.join(lib, 'a'), '1')
    git('add', 'a')
    git('commit', '-qm', 'one')
    t.exception(() => pins(tmp, ['lib']), /not pushed/)
    git('push', '-q', 'origin', 'HEAD')
    t.alike(pins(tmp, ['lib']), { lib: git('rev-parse', 'HEAD') })
    fs.chmodSync(path.join(lib, 'a'), 0o755)
    t.alike(Object.keys(pins(tmp, ['lib'])), ['lib'], 'a mode change is none')
    fs.writeFileSync(path.join(lib, 'a'), '2')
    t.exception(() => pins(tmp, ['lib']), /uncommitted/)
  })
}
