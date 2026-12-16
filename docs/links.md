# Links: `hyperscape://`

Anything one person hands to another, or one device to another, is a link. It can be shown as a QR code, passed
as a clickable link or pasted as text: the same payload. [engine/links.js](../engine/links.js) builds and parses
them (and draws the QR code, with `uqr`); nothing else in the code knows the format.

```
hyperscape://<kind>/<payload>[?exp=<unix seconds>]
```

The payload is percent-encoded. `exp` is optional: a link shown as a QR code carries it (2 minutes); an expired
one is refused (`LINK_EXPIRED`). A link says nothing about who made it until it is used: no names, no paths.

| Kind | Payload | Taken by |
|---|---|---|
| `device` | the device code (`devices.add`) | the Devices window's join form, `init { joinCode }`; typed in the address bar it opens that form |
| `invite` | an `hg:` invite to a space | `circles.join`, `instances.join`, `files.join`, `projects.join`; the address bar tries a circle |
| `contact` | an `hg:` contact link | `contacts.add` |
| `open` | a site key, `name@authority`, an `hg:` link, or a `swarmwire://` file link | the address bar (a swarmwire link says to add it in Files) |

Errors have a code and a plain message: `INVALID_LINK` (not a link, cut short, damaged), `UNKNOWN_KIND` (a newer
kind: "update Hyperscape"), `LINK_EXPIRED`, `WRONG_KIND` (a device link where an invite is wanted).
A feature that takes a link takes the plain text too (`unwrap(text, kinds)`), so nothing pasted before stops working.

## Engine calls

- `links.parse { text }` → `{ kind, payload, expires }`, or the error above.
- `links.make { kind, payload, qr? }` → `{ link }`; `qr` adds the 2-minute expiry.
- `links.qr { text }` → `{ svg }`: black on white with a quiet zone, whatever the theme.
- A page's `hyper.qr(kind, payload)` → `{ link, svg }` ([site-api.md](site-api.md)).
- Pairing: `devices.add`, `devices.answer` and the `devices.pair`, `devices.joining`, `devices.paired` events
  ([engine.md](engine.md#devices-one-identity-on-several-computers)).

## Pairing a device

One-time. The device that made the code is asked before anything is shared: it shows the other's name and a
six-digit code, the other shows the same six (derived from its device key and the code, by hypergraph). Allow,
Refuse or no answer in 60 s: refused and timed-out codes are spent. A QR lives 2 minutes, a typed code 10.

## On the phone

"Scan a QR code" (the menu, or the Devices window) reads a code with the camera; a `hyperscape://` link tapped in
another app, or read by the phone's own camera app, opens Hyperscape too. Both go through the same handling as a
pasted link, except that a device, contact or invite link is confirmed first: anyone can make one, and a web page
can launch it.

## Settings

Configuration → QR codes turns every QR display off (`settings.qr` in the shell's `shell.json`, on by default);
the shell then refuses `links.qr` and a page's `hyper.qr` (`QR_OFF`) and sites show the error.
