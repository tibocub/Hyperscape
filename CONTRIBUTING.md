# Contributing

## Set up

You need Node 22 or newer and git. Hyperscape uses sibling checkouts as `file:` dependencies, so clone them
side by side in one folder:

```
P2P/
  swarmwire/   hypergraph/   SwarmFS/   hyperDNS/   HyperMD/   Hyperscape/
```

Run `npm install` in each, in that order, then `npm start` in `Hyperscape`. The [README](README.md) has the
big picture; [docs/](docs/README.md) explains each part.

The Android app (`android/`) also needs a JDK 17+ and the Android SDK with an NDK: see [docs/android.md](docs/android.md).

`npm run typecheck` reads the siblings' own types: run `npm run types` in each of them too (they build
`dist/types/`, which a `file:` link doesn't make).

## Test

```bash
npm run typecheck      # TypeScript, strict, over the JSDoc: no error
npm test               # every test/*.test.js on Node, in parallel
npm run test:bare      # the same files on Bare
npm run test:sandbox   # Electron: the sandbox self-test, its control run, the frame check, the tray
npm run selftest       # the sandbox self-test alone, in a window: its last line is SELFTEST PASS
```

`npm run test:all` runs the first three. One file: `node scripts/test-runner.js test/forum.test.js`.

Three levels, from fast to thorough:

| Level | Command | Runs | When |
|-------|---------|------|------|
| quick | `npm run test:quick` | the tests your change affects, on Node | while working |
| merge | `npm run test:merge` | the affected tests on Node and Bare, plus a few whole flows | before a branch is merged |
| full | `npm run test:all` | everything | before pushing, after heavy or risky changes, in CI |

"Affected" comes from `.test-map.json` (not committed): every full Node run (`npm test`) records
which functions of which files each test ran. Your change is what differs from `main`, committed or
not. A test runs if it ran a changed function, loaded a file changed outside any function, or is
itself changed; the typecheck test runs on any source change; a change to a site's files (not JS)
runs everything. A change in `../hypergraph`, `../hyperDNS`, `../SwarmFS` or `../HyperMD` (their
checkout moved since the map, or has changes of its own) runs every test that ran any of their files.
The runner prints what it picked and why, and runs everything instead (saying why) when the map is
missing or older than the last change to a test helper, when a helper, `package.json`, the lockfile
or the runner changed, or when a source file is new.

A file that fails runs once more, alone, after the others. Passing then, it shows as
`FLAKY (passed alone)` and the summary counts it: a flaky test is a bug to fix, not a pass. Failing
twice is a real failure.

Tests use the system temp folder; `HG_TEST_TMP` overrides it. When it has under 3 GB free, the
runner uses `HG_TEST_TMP_FALLBACK` if set and prints a line. Each test file gets a folder of its own
there, removed once it is done. The suites mostly wait on that disk (every account open and close
waits for its writes to be synced), so a fast disk matters more than more jobs. `HB_TEST_JOBS=2` runs two files at a time instead of one
per core.

Some changes have a cost check under `perf/` (`npm run perf`, `perf:circles`, `perf:helper`, `perf:names`,
`perf:projects`, `perf:ide`). Run the one for the part you touched.

On Linux, if Electron stops with "The SUID sandbox helper binary was found, but is not configured correctly",
fix the helper's permissions; never use `--no-sandbox`, which turns off the OS sandbox the site views rely on:

```bash
sudo chown root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

## Versions

Hyperscape has one version (`package.json`) for desktop, Android and the helper, built from the same tag. The
libraries beside it each version themselves by the same rule.

While it is `0.x`:

| Bump | When |
|---|---|
| patch (`0.0.4` → `0.0.5`) | anything compatible: fixes and features |
| minor (`0.0.5` → `0.1.0`) | something breaks: what is stored, what peers say to each other, or `window.hyper` |

From `1.0.0` it is [semantic versioning](https://semver.org): major breaks, minor adds, patch fixes.

`"dataFormat"` in `package.json` goes up whenever a new version can't use what the one before stored (and is a
minor bump). A release publishes it, so that something updating unattended can refuse such a release.

## Release

With `main` committed and pushed, and each sibling too:

```bash
npm version patch && git push --follow-tags   # or minor
```

`npm version` writes the siblings' commits to `siblings.json` (it refuses uncommitted or unpushed ones), commits
and tags; the tag starts the release workflow, which builds with exactly those commits and leaves a draft GitHub
release. Then the Pear release, by hand: [docs/packaging.md](docs/packaging.md).

## Send a change

1. Branch from `main`.
2. Keep the change to one thing. A new feature usually starts as a spec in `specs/` (see the existing ones).
3. Add or update a test next to the ones for that part (`test/`, or the self-test in `shell/main.js` for
   anything only a real window shows).
4. Update the doc in `docs/` that describes the part, and `sites/home` if people using Hyperscape see it.
5. Run the test commands above; all must pass, `npm run typecheck` included.
6. Open a pull request saying what changed and why.

## Style

- [standard](https://standardjs.com/) JavaScript style: no semicolons, two spaces.
- Types in JSDoc, checked by `npm run typecheck` ([CLAUDE.md](CLAUDE.md), "Types", says how).
- A comment says why the code is the way it is, when the code can't. Don't restate the code, and don't refer
  to spec numbers, dates or people: that history lives in `specs/` and git.
- Docs describe how things work now, not how they got there.
- No new dependency for a few lines of code.
