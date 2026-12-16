#!/usr/bin/env node
// npm run build:helper: the helper as one file, out/helper/<platform>-<arch>/hyperscape-helper, from this checkout's
// engine (the same one the app is built from). Needs router/prebuilds/<platform>-<arch>/i2pd.node (docs/router.md).
import path from 'path'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const bin = path.join(ROOT, 'node_modules', 'bare-build', 'bin.js')
const host = process.platform + '-' + process.arch
execFileSync(process.execPath, [bin, '--host', host, '--format', 'executable', '--name', 'hyperscape-helper', '--defer', 'bare-sidecar', '--out', path.join(ROOT, 'out', 'helper'), 'engine/standalone.js'], { cwd: ROOT, stdio: 'inherit' })
