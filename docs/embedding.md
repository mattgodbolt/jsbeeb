# Embedding jsbeeb

There are three ways to put a BBC Micro in another page: a link to the full site, with the media and settings in the
URL; an iframe of `/player/`, which shows only the screen; or the `jsbeeb/web` library, which runs the machine on the
page's own canvas. Design is what we are building to; Steps is how we get there. Once the steps are done, this becomes
the guide.

## Who it is for

Each step below is there for one of these. Check this list before dropping one.

- A classroom web app (#1899), bundled with its own build and written in TypeScript: several machines on a page, each
  shut down completely; one set of options; errors and notices for the page to show; snapshots kept on its own server;
  live sessions shared through that server; ROMs that come before the model's own; types; built-in ROMs that its bundler
  picks up without copying; and, for phones, the on-screen keyboard.
- Pages with no build step (#353): a blog, 8bs.nerdoftheherd.com and bitshifters.github.io (#2088), which wants a script
  from a CDN, a canvas and a disc, started by a click. Two of its demos need a VideoNuLA.
- Owlet (#1958), a BASIC editor built round the machine, which reads and steers it closely. One of its tests also reads
  back the disc in a drive.
- jsbeeb-mcp (#2062), which drives machines in Node.
- Sites that link to or frame jsbeeb, such as bbcmicro.co.uk.

The full site's menus, dialogs and debugger are not planned for reuse. #1899 says they might be nice one day.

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
  `start`, `pause`, `focus`, `saveSnapshot`, `loadSnapshot`. Events: `ready`, `notice`, `error` (the machine threw
  while running), `mediaerror`, `audiostate`.
  `connectPlayer(iframe)` from `jsbeeb/player-client` wraps them.

### Library: `jsbeeb/web`

```js
import { Boot, createBeeb } from "jsbeeb/web";

const beeb = await createBeeb({ canvas, model: "Master", media: { disc1: url }, boot: Boot.disc });
await beeb.keyboard.type("RUN\n");
```

- `createBeeb(options)` builds the machine, loads its ROMs and the media named, boots it and starts it running, then
  resolves with the `Beeb`. Only `canvas` is needed:
  - `model` (`B-DFS1.2`): a name `findModel` knows, or one of the site's older names (`MasterTurbo`, `BMusic5000`,
    `BTeletext`), which bring their fittings with them unless `fittings` says otherwise;
  - `media`: `disc1`, `disc2` and `tape`, each a reference or `{ name, bytes }`; `basic`, `{ text }` or `{ ref }`
    with `run`; and on an Atom `mmc`, a reference;
  - `boot`, a `Boot` (`none`), with `text` for `Boot.type`; `start: false` leaves it built but not running;
  - `fittings`, `input`, `display`, `sound`, `drives` and `cmos` (`{ store, initial }`), grouped as now; among them
    `fittings.tube` (`true` for the co-processor sold for the model, or a `CoProcessor`), `input.keymap`,
    `input.gamepads` (a function giving the gamepads to read, `navigator.getGamepads()`'s by default) and
    `input.keepKeys` and `input.keepShortcuts` (selectors for focused elements that keep keys from the machine, and
    that stop the Alt shortcuts of `input.shortcuts` from running; the page's typing fields by default);
  - `audio`, a `BeebAudio` from `createAudio()`; `assets`, the base URL of the built-in ROMs, discs and sounds;
    `archives` (`true`), whether `sth:`, `hfe:` and `bitshifters:` load from the public archives;
  - `loadWhileHidden` (`true`), whether a machine runs on in a hidden page if a disc or tape motor was on when it was
    hidden. A disc motor stays on after a command that finds no disc, so a page without discs may want `false`.
  - `signal`, an `AbortSignal`: aborting it while `createBeeb` starts destroys what it built and rejects with the
    signal's reason, as `fetch` does; once it has resolved the page owns the `Beeb`, and the signal does nothing.
  - `display.crop`, `{ left, top, right, bottom }` in framebuffer pixels, leaves those off the picture and the canvas.
    `beeb.video.crop` changes it.
  - `display.replaceCanvas` lets a machine put a copy of the canvas in its place when WebGL fails having already
    claimed the element; without it `createBeeb` rejects. Find the canvas in the document again before building the
    next machine on it. The first canvas goes back once the last machine on the copy is destroyed.
  - It rejects, having destroyed what it built, when a ROM will not load. A disc or tape that fails does not stop it;
    that is a `mediaerror`.
  - With `start: false`, a machine already drawing on the same canvas in the same display mode carries on
    undisturbed until the new one starts, so a page can build, load and reset the next machine before destroying the
    last; one that rejects leaves the old one running.
- `beeb`:
  - `start()` runs it and resumes its sound, so call it from a click or key; `pause()`; `reset({ hard })`. A started
    machine waits while the page is hidden, unless `loadWhileHidden` lets it run on.
  - `saveSnapshot()` gives the versioned `jsbeeb-snapshot` object, the format `MachineSession` writes and reads under
    the same names; `loadSnapshot(snapshot)` rejects, changing nothing, for one that does not fit, which `fits()`
    says beforehand.
  - `screenshot({ displayed })` resolves with a PNG `Blob` of the last whole frame, 1024 by 625, or with `displayed`
    the part of the 6845's displayed area of it inside the frame (the whole frame where there is none, as on an Atom).
    It is the picture before the display mode's filter, opaque, with black where nothing was drawn.
  - `focus()` gives it the keys and resumes its sound; `destroy()` settles a load, `type`, `screenshot` or
    `loadSnapshot` in flight and falls silent. A second call does nothing.
  - `model`, `lights` (a Set of `Light`), and `processor`, an escape hatch with no promise.
  - `running`, whether it is started; `run(cycles)`, which runs a paused machine that far at once and silently, and
    resolves with `{ cyclesRun, completed }`, or rejects if the emulator throws; `cycles`, the emulated cycles since
    power-on; and `registers()` and `setRegisters(values)`, for `pc`, `a`, `x`, `y`, `s` and `p`.
- Facets:
  - `keyboard`: `type(text)` resolves when the last key is up, and rejects with an `AbortError` when cancelled,
    overtaken by another `type`, cut off by a reset or `loadSnapshot`, or by `destroy()`. `keyDown(key, shift)` and
    `keyUp(key)`, a key named by its `KeyboardEvent.code`, or in the natural layout by the character it types;
    `releaseAll()`, `typing`, `cancelTyping()`, and `layout`, a `KeyLayout`. `setBreak(down)` holds BREAK down or
    lets it go, as letting go of the keys does; it stays down through `reset()`. Keys pressed while it types are
    dropped, and held keys are let go as the page's are: on typing, a change of layout, focus leaving the key target
    or the window, and `destroy()`.
  - `media`: `loadDisc(source, { drive })` resolves `{ name, ref }`; `loadTape(source)`, `ejectDisc(drive)`,
    `ejectTape()`, and `loadBasic(source, { run })`, its source `{ text }`, `{ ref }` or a reference. A disc's or
    tape's source is any reference a link takes, or `{ name, bytes }` with the bytes an `ArrayBuffer` or
    `Uint8Array`. These loads reject when they fail, and fire no `mediaerror`. `saveDisc(drive)` gives the disc
    with what the machine has written to it, as `{ name, bytes }` for `loadDisc` to take back, or null for an empty
    drive. It is an SSD or DSD, which keeps only what the sectors hold, so copy protection can be lost. It throws if a
    sector will not fit one, as on an ADFS disc. Save once the drive's light (`Light.drive0` or `drive1`) is out: while
    the machine is still writing, it may throw, or give a disc with only part of a file on it.
  - `printer`, on a `Beeb` only: the printer on its parallel port, which takes whatever the machine prints. `text` is
    the most recent 64K characters of it, one for each byte sent; `clear()` empties that; and an `output` event
    (`PrinterOutputEvent`) has each `char` as it is printed. A reset or `loadSnapshot` leaves `text` as it was.
    An Atom waits for ever when it prints, as it does not see this printer.
  - `memory`, `debug`, `video` and `sound`, below.
- `MachineSession` takes the same facets, `session.keyboard` and `session.media`, beside the methods it has
  now, which stay. They take and do what a `Beeb`'s do, except:
  - `type()` runs the machine until the last key is up. A breakpoint that stops it leaves the rest to be typed, and
    typing that is cancelled resolves where a `Beeb`'s rejects;
  - `keyDown` and `keyUp` take only a `KeyboardEvent.code`, so the natural layout is refused, and throw for one they do
    not know or while text is being typed. `keyDownRaw`, `keyUpRaw` and `held` use matrix positions;
  - `loadDisc` and `loadTape` also give `ignored`, the other images a zip held, which a `Beeb` tells as a `notice`, and
    their `ref` is null for bytes, where a `Beeb` keeps the file for the page and gives a `session:` reference. A
    load overlapped by another load or an eject still lands when it finishes, where a `Beeb` rejects it;
  - on an Atom, `loadTape` also presses play, and a disc loads into a machine that has no disc drives, unseen, where a
    `Beeb` refuses it;
  - `loadBasic` writes the program into memory at once, so call it after `boot()`, where a `Beeb` waits for the OS to
    be idle. With `run` it also runs the machine until RUN has been typed;
  - its fittings leave out the Music 5000, the AMX mouse and MIDI.
- `MachineSession` also has `fittings` and `cmos: { initial }` options; `session.model`, `session.coProcessor`,
  `session.cyclesPerSecond` (the model's clock speed times `cpuMultiplier`) and `session.processor`, whose members may
  change in any release; `keepHistory()`, which by default keeps as much history as the page does; `saveSnapshot()`
  for the Atom too, with `saveSnapshotFile()` and `loadSnapshotFile()` for the file itself; and `restore()` and
  `loadSnapshot()`, which refuse a state saved with different fittings. `reset({ hard })` does what a `Beeb`'s does,
  but `reset()` is a hard reset, as it always was, and like `reset(true)` and `reset(false)` drops any typing only
  once the machine next runs. Its model is a name `findModel` knows, not one of the site's older ones.
- Events: `notice`, `error`, `mediaerror`, `audiostate`, `lights`, `reset` and `microphone`, each an exported class
  whose static type is its name. `reset` (`ResetEvent`) was `machine-reset` before tier 1. `error`
  (`MachineErrorEvent`) carries an exception the emulator threw while running the machine. The machine has stopped by
  the time it is dispatched. With no `error` listener, the exception is rethrown, so the browser reports it as an
  uncaught error. `mediaerror` (`LoadFailureEvent`) is for media `createBeeb` was given, which cannot reject without
  stopping the start. A `notice` (`NoticeEvent`) has a `message` and a `kind`, a `NoticeKind`, which a page can go by to
  use words of its own: `unsavedChanges` the first time the machine writes to a disc whose changes are not saved,
  `missingVideoNula`, `nulaOverComposite`, and `general` for the rest. What happens before `createBeeb` resolves is
  dispatched in a task after, so a listener added then hears it.
- Audio: `createAudio()` makes a `BeebAudio`, an EventTarget that owns the audio contexts and worklets, with
  `resume()`, `state`, `audiostate` and `close()`; `context`, the machines' `AudioContext`, or null without one that
  can play, which the page may suspend while its sound is off; and `reason`, why `state` is `failed`. Machines given
  the same one share its contexts, each with its own sound chip and nodes, so a page that swaps machines keeps its
  sound running and its permission to play. Its `state` is the contexts'. A machine whose sound chip's worklet will not
  load says `failed` in its own `audiostate`, and the next machine on the same `BeebAudio` asks for the worklet again;
  a Music 5000 whose worklet will not load sends a `notice`. The page closes it once the machines on it are destroyed;
  a machine built on a closed one is silent. Without one, a machine makes its own and closes it on `destroy()`. The
  microphone keeps a context of its own.
- Needs only the canvas: no stylesheet, markup or element ids. It sets the drawing size; the page may set the displayed
  size. The monitor picture, toasts and lights bar belong to the full site; the library reports through
  its events.
- Speech output, which reads the machine's serial output aloud, is the site's only.
- Touches no storage, URL, service worker or analytics. Listens only on the element it is given, and on the window
  and document for focus and visibility.
- Several machines per page; `destroy()` leaves nothing behind but an `audio` object the page passed in.
- The ROMs, sounds and audio worklets are each named by a `new URL("…", import.meta.url)` into the package's `public/`
  (`src/web/built-in-files.js`). A page's bundler that follows them copies them into its build; where no bundler
  rewrites them, they resolve to `public/` beside `src/` or `bundle/web/`. The teletext pages and the Econet file
  server's files, which are large, are not named so, and are found only in `public/` beside the code: a bundled page
  fitting either sets `assets`.
- `assets` overrides them all, once per page: a machine naming another base than the one in use throws, and one naming
  none uses it. A page's own copy of `public/` there needs `worklets/` as well, which only a packed package has, not a
  checkout. The package leaves out the site's `public/discs` and `public/tapes`, so a disc or tape given by its
  built-in name needs `assets` naming somewhere that has it.
- `buildMachine` is internal: the site and the tests use it, and it is not exported.
- Ships types and a prebuilt bundle (no bundler needed). The on-screen keyboard is a separate reusable part.

#### From a CDN

A page with no build step can import the bundle in the npm package, which has the exports of `jsbeeb/web`:

```html
<canvas></canvas>
<button>Start</button>
<script type="module">
  document.querySelector("button").addEventListener("click", async () => {
    const { Boot, createBeeb } = await import("https://cdn.jsdelivr.net/npm/jsbeeb@<version>/bundle/web/index.js");
    await createBeeb({
      canvas: document.querySelector("canvas"),
      media: { disc1: new URL("game.ssd", location.href).href },
      boot: Boot.disc,
    });
  });
</script>
```

- Replace `<version>` with an exact one; 3.3.0 and earlier have no bundle. The ROMs, sounds and audio worklets then come
  from that version too. `https://unpkg.com/jsbeeb@<version>/bundle/web/index.js` is the same file.
- To serve it from elsewhere, keep the package's `bundle/web/` and `public/` folders as they are beside each other. If
  that is another origin than the page's, send `Access-Control-Allow-Origin` with every file in them. If only the
  worklets in `public/worklets/` are refused, the machine runs silently and its `audiostate` says `failed`.
- A page with a Content Security Policy has to allow `'unsafe-eval'` as well as the CDN.
- Safari is untested: it may not start sound after a click that first has to download the bundle. Chrome and Firefox do.

#### With a bundler

`jsbeeb/web` is plain modules, which a page's own bundler builds with no configuration. `examples/embed-vite` is such a
page, built by Vite.

- Vite, in development as well as in a build, and webpack 5 find the ROMs, sounds and worklets, and copy them into a
  build under names of their own.
- esbuild finds none of them: copy the package's `public/` to where the page is served and name it in `assets`.
- `jsbeeb/bundle/web` is the prebuilt bundle, which finds its files in the same ways.

#### Reading and steering the machine

- Frame hook, on a `Beeb` and a `MachineSession`: `video.onFrame(callback)` returns `{ remove }`. The callback is
  given `pixels` (the 1024 by 625 picture as RGBA bytes, reused once the call returns, so copy it to keep it),
  `width`, `height`, the painted extent `minx`, `miny`, `maxx` and `maxy` (whatever the `crop`), `fieldCount`, and
  `displayed`, where the 6845's displayed area landed (`x`, `y`, `width`, `height` and `teletext`, or null). It is
  called once for each frame painted. An Atom paints one field in five. Rows the chip did not paint are left
  transparent. On a `Beeb` only: it is called whether or not the frame is presented; a skipped frame calls nothing,
  nor does the debugger's paint of part of a frame while single-stepping; and a repaint of the same frame (a change of
  display mode, say) calls it again. In a `MachineSession` it is also called for the frames a step back replays. A
  callback that throws stops a `MachineSession`'s run once the instruction under way has finished, and the run rejects
  with the error; a step back still lands, then throws it. On a `Beeb` the error is reported as the page's uncaught
  error, and the machine runs on. `display: null`, for a host that draws the picture itself, comes later.
- `video` also has `state()`: `crtc`, the 6845's registers; `palette`, the video ULA's colours; `wrap`, the bytes taken
  off a screen address that passes &8000; and `shadow`, whether a Master shows shadow RAM. It is null on an Atom. On a
  `Beeb`, `paintToBeam()` shows a paused machine's frame as far as it has been drawn, and `showWholeFrame()` puts the
  last whole one back. `crop`, also on a `Beeb`, can be set at any time, and from `onFrame` applies to the frame just
  told of, so a page can follow a picture that moves: MODE 7's is further right than the other modes'.
- `memory`, where `where` is `{ bank, shadow }`: `bank` a sideways bank, or `"andy"` on a Master, and `shadow` the
  Master's shadow RAM (true) or main RAM (false). Without it, memory is as it is paged.
  - `read(address, length, where)` and `write(address, bytes, where)` do what a program's would, so they can change a
    device.
  - `peek(address, where)` and `peekRange(address, length, where)` change nothing, and see what the running program
    sees. `peek` can be passed on by itself, as `jsbeeb/basic` takes it.
  - `banks()` gives each sideways bank as `{ bank, holds }`; `bankAt(address)` is the bank paged in there; and
    `bankPagedBy(number)` the bank that writing `number` to ROMSEL pages in. Both are null on an Atom.
  - `shadowAt(address)` is whether the running program sees a Master's shadow RAM there. `read` sees memory as the
    processor does at that instant, which in a Master's VDU driver can differ from what `peek` gives.
  - `loadBank(bank, bytes)` replaces all a sideways bank holds, ROM or RAM, with up to 16K of `bytes`, zeroing the
    rest. The MOS notices at the next reset. A `Beeb`'s snapshot keeps sideways RAM and not ROM, so does not keep what is loaded into a ROM socket.
- `debug`: `onInstruction(pc, opcode)`, `onWrite(address, value, pc)` and `onInterrupt(kind, returnsTo)` each take a
  listener for those, and return `{ remove }`. The machine runs more slowly while it has any. Moving `pc` from
  `onInstruction` does not stop the instruction it was told of. `listening` is whether any of those is still attached.
  `vsync()` pulses the system VIA's vertical sync, as each frame does, to interrupt a program at a chosen point (not on
  an Atom). `disassemble(address, { bytes })` gives `{ text, next }`.
- `sound`: on a `Beeb`, `muted`, which can be changed at any time, unless it was built with `sound.muted`, which makes
  no sound at all. While it is set the machine does not resume the audio contexts, and clearing it does; to keep them
  suspended from the first, build with `start: false` and set it before `start()`. On a
  `MachineSession`, `state()`, the chip's registers, and `capture()`, whose `stop()` gives the
  bytes written to the chip since.

`Beeb` and `MachineSession` build these from one module, `src/machine-facets.js`.

### Helpers: `jsbeeb/basic`, `jsbeeb/keymap` and `jsbeeb/sound`

Each runs in Node and the browser.

- `jsbeeb/basic`, where `peek` is a function giving the byte at an address as BASIC sees it:
  - `createTokeniser()` resolves with `{ tokenise }`, which turns a program's text into BASIC IV's tokenised form, as a
    string of bytes. It loads the Master's ROMs: in a page from the `assets` the page's machines use, or from beside the
    page if no `createBeeb` has been called yet, and in Node from jsbeeb's own package, unless the working
    directory has them too.
  - `installBasic(tokenised, { readByte, writeByte })` puts that in memory at PAGE, as if it had been typed.
  - `basicRom(rom)` takes a language ROM's bytes and gives the `keywords` that some of the others need, with
    `statementRead` and `statementStart`, the addresses where it reads and starts each statement. It is null for a ROM
    that is not a BASIC it knows. `romTitle(rom)` is the ROM's title.
  - `readPointers(peek)`, `readVariables(peek)` and `readResidentIntegers(peek)` read BASIC's workspace.
    `readVariables(peek).definitions` gives each function and procedure called so far, in order of name, as
    `{ name, address }`, the address being in the line that defines it.
    `readReportedError(peek, keywords)` is the error BASIC last reported, or null.
  - `findLine(peek, page, number)` and `lineHolding(peek, page, address)` find a program line by its number or by an
    address in it, or give null; `page` is `readPointers(peek).page`. `holds(line, address)` is whether the address is
    in that line, and `firstStatement(peek, line)` the address of its first statement, past any spaces.
  - `readWait(machine, line, keywords)` is what the program is waiting for, as `{ kind, keyword }`, or null. It takes
    the `Beeb` or `MachineSession` itself, and the line BASIC is in, from `lineHolding`.
  - `LanguageRomNumber` and `ErrorBlockPointer` are addresses in the OS's workspace, and `TextPointerBase` and
    `TextPointerOffset` in BASIC's.
- `jsbeeb/keymap`: `keyCodes`, the host's keys; `BBC` and `ATOM`, each machine's keys as `[column, row]`; and
  `KeyLayout`.
- `jsbeeb/sound`: standalone BBC Micro audio built on the same `SoundChip`, `Biquad`, `PolyphaseResampler` and
  `outputStages` (`AudioBoards`, `AudioOutputs`, `DefaultAudioBoard`, `DefaultAudioOutput`, `isAudioOutput`,
  `volumeTable`, `ToneCounterSteps`), plus:
  - `SoundEngine`: high-level Web Audio controller running in `public/worklets/bbc-sound.js` (taking an optional
    `BeebAudio`, `AudioContext` or `workletUrl`), or offline via `headless: true` and `renderSamples(count)`. Exposes
    raw register writes (`poke`, `pokeAt`, `playRegisterStream`, `setTonePeriod`, `setFrequency`, `setVolume`,
    `setNoise`), MOS `defineEnvelope`/`sound`/`flush`, ultrasonic-carrier speech (`playSpeech4Bit`, `playPcm`,
    `playExilePulseSample`, `stopSpeech`), and output controls (`setAudioOutput`, `setBoard`, `setSpeakerAmount`,
    `setMasterGain`, `setChannelMutes`, `setMuted`, `silence`, `reset`, `destroy`).
  - `SoundRenderer`: the synchronous sample-accurate 500 kHz renderer shared by the worklet and headless callers.
  - `BBCMosEngine`, `MosToSnChannel`, `mosPitchToSnPeriod`: pure-JS 100 Hz Acorn MOS `SOUND` and `ENVELOPE` scheduler.
  - `ChipClockHz`, `ToneClockHz`, `toneBytes`, `volumeByte`, `noiseByte`, `frequencyToPeriod`: SN76489 register helpers.
  - `linearToSnAttenuation`, `unpackSpeech4Bit`, `encodePcmToSnSpeech`, `encodeExilePulseSample`: speech DAC encoders.

`jsbeeb` itself also exports `CoProcessor`, `PageHistory` (how much history the page keeps), `TraceDepth` (the longest
instruction trace), and `DefaultStationId` and `FileServerStationId`, the Econet station numbers.

### Guarantees

- Kept, with tests: the stable parameters and media forms, the `bbc.godbolt.org` redirect, protocol version 1, every
  documented snapshot version, and the exports, with their types, of `jsbeeb`, `jsbeeb/web`, `jsbeeb/basic`,
  `jsbeeb/keymap`, `jsbeeb/sound`, `jsbeeb/player-client` and `jsbeeb/machine-session`, and the path
  `bundle/web/index.js`, whose
  exports are those of `jsbeeb/web`. The exceptions are `TestMachine`, `machineSpec`, `nullIo` and `MediaResolver`,
  which are parts of jsbeeb itself: use `MachineSession`.
- Kept of a model, wherever one is given (`beeb.model`, `session.model`, `findModel`, `allModels`): `name`, `isMaster`,
  `isAtom` and `cyclesPerSecond`, which leaves out any `cpuMultiplier`. Its other members may change in any release.
- Not kept: `jsbeeb/src/*`, `beeb.processor`, a notice's `quietKey` (the site's storage key), tuning and debug
  parameters, cycle-exact replay across versions, the full site's look.
- Kept in `jsbeeb/web` from tier 1 on: what this doc says of the `createBeeb` options built, `createAudio`, and the
  `Beeb`'s members, facets and events, `tuning` and `processor` aside. Each stable Link parameter maps to
  `createBeeb` options, which `LinkOptions` in src/web/create-beeb.js records and a test holds to the list above.
- One npm package. A break takes `!` and a major. Something deprecated warns and lasts until the next major. Changes
  are announced on a pinned issue.
- Bundling jsbeeb brings the GPL; framing it does not.

## Steps

- [x] This doc
- [x] Groundwork, each leaving the full site unchanged:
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
- [x] `createBeeb` tier 1: lifecycle, `keyboard`, `media`, events, `assets`, shared audio, one snapshot format,
      `MachineSession` on the same facets, the rest of #1956's list for tier 1 (including per-machine keymap and
      gamepads; archive sources by default; `screenshot`; a promise from `keyboard.type()`; which focused elements
      keep their keys from the machine; fittings chosen more finely than
      the model implies, such as which co-processor; and each machine's initial CMOS and EEPROM contents apart from
      the store that keeps them, the model's defaults today; a machine that throws while running says so as `error`),
      Owlet's frame hook, and the design of Owlet's facets and host clock (#1958)
  - [x] In the browser: `createBeeb` and the `Beeb` it gives, with all of the above that is not `MachineSession`'s
        (the stack from #2057)
  - [x] `MachineSession` on the same facets, with `fittings`, `cmos: { initial }`, `session.model` and the Atom's
        `saveSnapshot()` (the stack from #2066)
- [x] Public exports for the helpers Owlet and jsbeeb-mcp import from `jsbeeb/src` (BASIC, models, keymap;
      #1958 and #2062), added to the kept exports, with `MachineSession` in place of the test machine
- [x] Prebuilt `jsbeeb/web` bundle in the npm package, that a page can import from a CDN, finding its ROMs and sounds
      beside it (#2088)
- [x] For a page with a bundler of its own, the same files found without copying them by hand (#2138)
- [x] Consumer test: `npm pack`, then:
  - [x] From another origin than the page, the bundle boots a disc and runs the audio worklets
  - [x] A page built by Vite (`examples/embed-vite`) does the same
  - [x] Two machines boot, and one is destroyed, from each
- [ ] Safari known to start sound after a click that has first to download the bundle (#2088)
- [ ] Types, plus a test that snapshots the public API; with them, the list of `createBeeb` options that are kept
- [ ] Owlet and jsbeeb-mcp import nothing from `jsbeeb/src`, use no private member and do not use `processor`
      (#1958, #2062):
  - [x] The facets built, and both ported onto them on a branch
  - [x] Both ports released
  - [x] A drive's disc as an image, `media.saveDisc()`
  - [x] Owlet's disc export test on `media.saveDisc()` (mattgodbolt/owlet-editor#463)
  - [x] `video.onFrame` on a `MachineSession` (#2133)
  - [x] Owlet's overlay test on it (mattgodbolt/owlet-editor#477)
  - [x] `beeb.printer`, for Owlet's Printer tab (mattgodbolt/owlet-editor#465)
  - [x] Facets for what Owlet's tests still reach `processor` for: replacing a ROM bank, raising an interrupt, whether
        a debug listener is attached, the Master's shadow RAM and holding BREAK (#2135)
  - [ ] Owlet's tests on them (mattgodbolt/owlet-editor#474)
- [ ] `saveSnapshotFile()` and `loadSnapshotFile()` on a `Beeb`, so that a page can store a snapshot or send it to its
      server: the object `saveSnapshot()` gives does not survive `JSON.stringify`
- [ ] ROMs that come before the model's own, or replace them, in options and URL: today a ROM for a bank the model fills
      is refused
- [ ] `display: null`, for a page that draws the picture itself, if one turns out to want it
- [ ] Nothing logged to the console in ordinary running; what a page should know comes as an event
- [ ] Sharing a live session through the page's own server. The site's sessions are peer to peer, and their modules show
      its toasts and panels; to settle with #1899's author first
- [ ] Leak test: create and destroy many times, on canvases the page keeps as well as ones it drops, since a canvas
      keeps its WebGL context after `destroy()`
- [ ] `stable: true` in `Parameters`, checked against the list above with `hasVideoNula` added; deprecated parameters
      warn
- [ ] Contract test: real link shapes boot to a known screen, an HTTP check that `bbc.godbolt.org` still redirects,
      every documented snapshot version restores
- [ ] `/player/` and `examples/embed.html`
- [ ] Messages, `connectPlayer`, cross-origin test
- [ ] `?embed` redirects to `/player/`
- [ ] Reusable on-screen keyboard, apart from the site's navbar, toasts and storage
- [ ] Pinned "Embedding: changes" issue; tell bbcmicro.co.uk
- [ ] Remove this section; retitle "How to embed jsbeeb"
