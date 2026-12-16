#!/usr/bin/env node
// Writes siblings.json: the commit of each sibling repo that a release is built from (release.yml checks those out).
// Run by `npm version` (package.json), so the release commit and its tag carry it.
import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SIBLINGS = ['hypergraph', 'swarmwire', 'hyperDNS', 'SwarmFS', 'HyperMD']

/**
 * Each sibling's HEAD; throws for one CI could not build what is here from: changed files, or a commit not pushed.
 * @param {string} [parent] the folder holding the sibling checkouts @param {string[]} [names]
 * @returns {Record<string, string>}
 */
export function pins (parent = path.join(ROOT, '..'), names = SIBLINGS) {
  return Object.fromEntries(names.map((name) => {
    // fileMode: `npm install` makes a sibling's bin script executable, which is no change to release
    /** @param {string[]} args */
    const git = (...args) => execFileSync('git', ['-C', path.join(parent, name), '-c', 'core.fileMode=false', ...args], { encoding: 'utf-8' }).trim()
    if (git('status', '--porcelain', '--untracked-files=no')) throw new Error(name + ' has uncommitted changes: commit and push them first')
    if (!git('branch', '--remotes', '--contains', 'HEAD')) throw new Error(name + ' has commits that are not pushed: CI could not check them out')
    return [name, git('rev-parse', 'HEAD')]
  }))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  fs.writeFileSync(path.join(ROOT, 'siblings.json'), JSON.stringify(pins(), null, 2) + '\n')
}
