# Embedding jsbeeb

There are three ways to put a BBC Micro in another page: a link to the full site, with the media and settings in the
URL; an iframe of `/player/`, which shows only the screen; or the `jsbeeb/web` library, which runs the machine on the
page's own canvas. Design is what we are building to; Steps is how we get there. Once the steps are done, this becomes
the guide.

## Design

### Link

Parameters go in the query or the fragment of a `bbc.xania.org` URL. A flag may be bare, `=true` or `=false`.

- Stable parameters: `disc`/`disc1` (drive 0), `disc2` (drive 1), `tape`, `model`, `autoboot`, `autochain`, `autorun`,
  `loadBasic`, `embedBasic`, `autotype`, `coProcessor`, `rom`, `rom.N`, `KEY.x`, `GP.x`, `noseek`, `displayMode`,
  `keyLayout`, `embed`, `mmc`, `mute`, and for the player `start` and `attribution`. Each is marked `stable: true` in
  `Parameters`, which this list is checked against.
- Media: a built-in name, `https:`/`http:`, `github:`, `sth:` (or `|`), `bitshifters:`, `hfe:`, `data:`, `b64data:`.
- `rom.N` may replace a model's own ROMs.

### Frame: `/player/`

```html
<iframe
  src="https://bbc.xania.org/player/?disc=https://example.org/game.ssd&autoboot"
  allow="autoplay; fullscreen; gamepad"
></iframe>
```

- The screen only. One click starts sound and takes the keys; `start=auto` skips it, leaving sound and keys to
  `audiostate` and `focus`.
- Never opens a dialog or reloads. No storage, no service worker. Analytics: a count of starts per embedding site.
- Reports unknown or refused parameters, on screen and as a `notice`.
- A corner link back to the full site; `attribution=off` hides it.
- `?embed` on the full site redirects here client-side, keeping the query and fragment.
- `postMessage`, protocol version 1. Methods: `loadDisc`, `ejectDisc`, `loadTape`, `loadBasic`, `type`, `reset`,
  `start`, `pause`, `focus`, `snapshot`, `restore`. Events: `ready`, `notice`, `mediaerror`, `audiostate`.
  `connectPlayer(iframe)` from `jsbeeb/player-client` wraps them.

### Library: `jsbeeb/web`

```js
const beeb = await createBeeb({ canvas, model: "Master", media: { disc1: url }, boot: "disc" });
await beeb.keyboard.type("RUN\r");
```

- `beeb`: `start`, `pause`, `reset`, `snapshot`, `restore`, `screenshot`, `focus`, `destroy`. Events: `notice`,
  `mediaerror` (media that could not be loaded), `audiostate`, `lights`.
- Facets: `keyboard`, `media`. Owlet has asked (#1958) for `registers`, `memory`, `cycles`, `debug`, video state, a
  frame hook and a host-driven clock (`run(cycles)` in place of real time); they are designed with tier 1 and built as
  Owlet needs them. `MachineSession` drives the same facets, and snapshots are one format in Node and the browser.
- Audio: an `audio` option takes an object the page owns, which several machines may share; without one the machine
  makes its own.
- Needs only the canvas: no stylesheet, markup or element ids. It sets the drawing size; the page may set the displayed
  size. The monitor picture, toasts and lights bar belong to the full site; the library reports through
  its events.
- Touches no storage, URL, service worker or analytics. Listens only on the element it is given, and on the window
  and document for focus and visibility.
- Several machines per page; `destroy()` leaves nothing behind but an `audio` object the page passed in.
- Assets resolve via `import.meta.url`; `assets` overrides.
- Ships types and a prebuilt bundle (no bundler needed). The on-screen keyboard is a separate reusable part.
- `beeb.processor` is an escape hatch with no promise; Owlet stops needing it once the facets cover what it reads.

### Guarantees

- Kept, with tests: the stable parameters and media forms, the `bbc.godbolt.org` redirect, the exports of `jsbeeb`,
  `jsbeeb/web`, `jsbeeb/player-client` and `jsbeeb/machine-session` with their types, protocol version 1, and every
  documented snapshot version.
- Not kept: `jsbeeb/src/*`, `beeb.processor`, a notice's `quietKey` (the site's storage key), tuning and debug
  parameters, cycle-exact replay across versions, the full site's look.
- `jsbeeb/web` is experimental until `createBeeb` tier 1: what it exports may change in a minor version.
- One npm package. A break takes `!` and a major. Something deprecated warns and lasts until the next major. Changes
  are announced on a pinned issue.
- Bundling jsbeeb brings the GPL; framing it does not.

## Steps

- [x] This doc
- [ ] `stable: true` in `Parameters`, checked against the list above; deprecated parameters warn
- [ ] Contract test: real link shapes boot to a known screen, an HTTP check that `bbc.godbolt.org` still redirects,
      every documented snapshot version restores
- [ ] Groundwork, each leaving the full site unchanged:
  - [x] Web modules reach no page element but the canvas (#1944)
  - [x] Built-in assets from one settable base (#1945)
  - [x] Keyboard listens on a given element (#1946)
  - [x] Analytics, URL and storage left to the site (#1947)
  - [x] Our own events are exported classes (#1953)
  - [x] One function builds the running machine, with `dispose()` (#1948)
- [x] Audit of the API boundary between the machine's web layer, the site and embedders (#1956, findings in its
      comments)
- [x] Fittings bring their ROMs in core, so a fitting brings the same ROM in Node and the browser (#1978)
- [x] Machine operations move from site modules into the web layer: snapshot and restore, reset, the boot sequence,
      lights, and the focus wiring the audio latency depends on (the stack from #1979)
- [x] `buildMachine` pared down to what an embedder must decide (`canvas`, `model`), with grouped options and defaults
      for the rest; site-only options move to the site, and callbacks become events (the stack from #1999)
- [x] A `jsbeeb/web` entry with no Node imports (the stack from #2022); until the prebuilt bundle it needs Vite, with
      `jsbeeb` in `optimizeDeps.exclude`, and until `assets` the page serves the package's `public/` folders beside it
- [ ] `createBeeb` tier 1: lifecycle, `keyboard`, `media`, events, `assets`, shared audio, one snapshot format,
      `MachineSession` on the same facets, the rest of #1956's list for tier 1 (including per-machine keymap and
      gamepads; archive sources by default; `screenshot`; a promise from `keyboard.type()`; which focused elements
      keep their keys from the machine, now the site's selectors in `KeyboardSetup`; fittings chosen more finely than
      the model implies, such as which co-processor; and each machine's initial CMOS and EEPROM contents apart from
      the store that keeps them, the model's defaults today; whether a machine that throws while running says so as
      `error`), and the design of Owlet's facets, frame hook and host clock (#1958)
- [ ] Owlet's facets, frame hook and host clock built, on a `MachineSession` split into a shared part and a Node shell
- [ ] Public exports for the helpers Owlet imports from `jsbeeb/src` (BASIC, disc, models, keymap, test machine;
      #1958), added to the kept exports
- [ ] Types, plus a test that snapshots the public API
- [ ] Consumer test: `npm pack` into `examples/embed-vite`, build, boot two machines, destroy one
- [ ] Leak test: create and destroy many times
- [ ] Replacing a model's own ROMs, in config and URL
- [ ] Prebuilt bundle in the npm package
- [ ] Owlet imports nothing from `jsbeeb/src`
- [ ] `/player/` and `examples/embed.html`
- [ ] Messages, `connectPlayer`, cross-origin test
- [ ] `?embed` redirects to `/player/`
- [ ] Reusable on-screen keyboard
- [ ] Pinned "Embedding: changes" issue; tell bbcmicro.co.uk
- [ ] Remove this section; retitle "How to embed jsbeeb"
