# Hyperscape

> Status: early. Windows and Linux (macOS builds but is untested), Android is in progress (`android/`). iOS support planned but not
a priority (if you have an Apple developper account and want an iOS Hyperscape app, contribution would be greatly
appreciated)

A peer-to-peer browser. A site lives with its owner and its visitors, not on a server: you open it by its key
(or a name such as `blog@bobsDNS`), and every visitor helps serve it. Hyperscape comes with its own apps,
built as ordinary sites: a forum, Chat, Contacts, an app store and an IDE for making sites.

<!-- TODO: screenshot of the desktop and a site open in a tab (docs/screenshot.png) -->

-----------------------------------------------

## Notable features

- Create and host your sites and apps without spending a single dollar
- Browse free content, made by the users, for the users (escape the web's money-driven climate where everyone have something to sell you)
- Create as many identities as you want to compartimentalize your online exposition
- An identity can be created as "anonymous" and will obfuscate your IP address to all peers (force ALL the traffic through I2P) at the cost of making connections much slower.

-----------------------------------------------

### Hyperscape's official apps and sites

#### The Appstore
An easy way to install our official apps.

Apps and sites created by users won't end up here, but it's possible for anyone
to contribute to an existing app or propose an idea for a new official app in this github repo.

#### Hyperscape's own site
[A copy of this site is hosted on the regular web as a github page](https://tibocub.github.io/Hyperscape) so you
can check the site in your usual web browser.

It's the presentation and documentation of Hyperscape, with the intent of being as accessible as possible (made for users, not devs).

#### Contacts
Sites and apps can chose to leverage Hyperscape's ID system instead of implementing their own, which make it
possible to keep your ID and friends across

#### Chat
- Send private messages to your friends and contacts
- Create/join groups (with roles and moderation)

#### Files
A P2P file-sharing alternative to FTP and bittorrent, with an modern interface inspired by Google Drive and Nextcloud.
Made to easily share and edit files in groups and communities.

You can create and join "spaces". A space contains files and members (with roles and permissions).

Usage example:
- Create a private space "Familly album" and invite your family members as editors so they can both see other's pictures and add their own
- Join a space from a link (or invite if it's a private space), let's say you join the space "Free and Public Domain Media Archive" you can browse and contribute to
- Create a private space with co-workers or friends to work on a project together (share assets, live multi-user document editing)

#### Forums
A client to create and join forums, just like you can join and create discord servers.

Hyperscape's public forum is joined by default. That's where you can discuss about Hyperscape with other
people, report bug, ask for a feature... That's also where you can browse the users creations and share your
own in the "sites" and "apps" boards, until we create search engine for Hyperscape and a public index in which
people can publish their creations.

#### HyperDoom
Based on UZDoom, a modern and full-featured Doom engine, compatible with most mods and wads.

- Create and manage profiles (manage wads, mods, music files...)
- Plug-and-play P2P multiplayer
- Easliy replicate your profiles, wads, mods and saves across devices

#### HyperSM64
[Sm64coopdx](https://sm64coopdx.com/) with P2P multiplayer. Play Super Mario 64 with your friends.

- See all the live games you can join
- Host public, friends-only or invites-only games
- Play with [sm64coopdx's mods](https://mods.sm64coopdx.com/mods/)

-----------------------------------------------

## TODOs

- investigate long-run crash (maybe computer sleep and/or wifi changes)
- improve UX and interractibility of the shell both on desktop and mobile like mainstream browsers (make
sure any text can be selected and right-clicked, make the content zoomable...)
- make the appstore a real appstore (per-app page with more info such as images, a description, size, date
of last updated, required permissions...)
- stop forcing installed sites/apps to make a shortcut on the "desktop" and the right-click menu shouldreplace "remove"
- make folders for shortcuts/bookmarks on the desktop (and allow folders into folders)
- make cathegories for apps and sites in the start menu (so apps can be sorted in sub-menus instead of showing
everyting flat in the start menu)
- make a window prompt the user when bookmarking a site/app to chose the start-menu cathegory, to create a desktop
shortcut, its name, etc.
- extend the IDE with visual editing capabilities so it's possible to make a cool site without typing any
code, basically like a visual markdown editor + code-less configurable widgets such as navbars, comment section, etc.
- make the IDE accept and work properly with a project folder where 'site' is a subdirectory instead of only working on 'site' directly
- make an HyperDNS app for the hyperbrowser to manage instances and records in a visual interface

### Android

- embed a QR code scanner
- unify the look and feel with the desktop version
- touch controls: more layouts to start from, and sharing a layout with other players
- play Hyperdoom's and Hypersm64's games with a real gamepad plugged into the phone (the engines now read gamepads; untested)

-----------------------------------------------

## Quick start

Hyperscape depends on sibling checkouts (`file:` dependencies). Put them side by side in one folder:

```
P2P/
  swarmwire/   hypergraph/   SwarmFS/   hyperDNS/   HyperMD/   Hyperscape/
```

Run `npm install` in each, in that order (each one's `file:` dependencies first), then in `Hyperscape`:

```bash
npm start
```

To have a site to open, publish the demo site in another terminal. It prints a key and stays online; paste the
key into the address bar.

```bash
node engine/cli.js publish sites/demo
```

Tests:

```bash
npm test && npm run test:bare && npm run test:sandbox
```

More on the tests, and on temp folders: [CONTRIBUTING.md](CONTRIBUTING.md).

## Types

Hyperscape is plain JavaScript typed with JSDoc and checked by TypeScript in strict mode
(`npm run typecheck`), with nothing to compile; editors show the types as you write. The site API a page gets,
`window.hyper`, is typed in [sites/hyper.d.ts](sites/hyper.d.ts): a site's own editor reads it too
([docs/site-api.md](docs/site-api.md), "Types for your site").

-----------------------------------------------

## How it is built

```
 ┌──────────────── shell (Electron, shell/) ────────────────┐
 │  window, tabs, desktop, tray                             │
 │  ┌──────────┐ ┌──────────┐ ┌──────────┐                  │
 │  │ site view│ │ site view│ │ site view│  one sandboxed   │
 │  │ (Chat)   │ │ (Forum)  │ │ (a site) │  view per site   │
 │  └────┬─────┘ └────┬─────┘ └────┬─────┘                  │
 │       └── window.hyper (preload) ── checked by the shell │
 └───────────────────────────┬──────────────────────────────┘
                             │ framed messages over one stream
 ┌───────────────────────────┴──────────────────────────────┐
 │ engine (Bare worker, engine/)                            │
 │ identity, devices, sites, notifications, circles,        │
 │ projects, contacts, names                                │
 │      hypergraph (spaces, roles)   SwarmFS (files)        │
 │      HyperDNS (names)             Hyperswarm (network)   │
 └──────────────────────────────────────────────────────────┘
```

- **The shell** (`shell/`) is the Electron window. Each site runs in its own sandboxed view: it loads only
  `hyper://<its key>/`, with no Node, no file system and no web. Only the shell talks to the engine, and it
  names the site from the view, never from the page.
- **The engine** (`engine/`) holds the identity, the network and every site's data. It runs as a Bare worker in
  the app, or on Node or Bare from the command line (`engine/cli.js`), for example on a server
  ([the helper](docs/helper.md)).
- **Sites** (`sites/`) are folders with a `site.json`. A static site serves files; a dynamic site's pages get
  `window.hyper`, the hypergraph API for the site's own space. The official apps live here: `home`, `forum`,
  `chat`, `contacts`, `apps`, `ide`.
- **SwarmFS** stores and syncs a site's files; **hypergraph** gives spaces, identities, roles and records.

-----------------------------------------------

## Where next

- [docs/](docs/README.md): how each part works, for developers.
- [docs/site-api.md](docs/site-api.md): writing a site.
- [CONTRIBUTING.md](CONTRIBUTING.md): setting up, testing and sending a change.
- `specs/`: the design history of each feature.

-----------------------------------------------

## LICENSE

License: MIT.
