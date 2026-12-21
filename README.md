[![jsbeeb tests](https://github.com/mattgodbolt/jsbeeb/actions/workflows/test-and-deploy.yml/badge.svg)](https://github.com/mattgodbolt/jsbeeb/actions/workflows/test-and-deploy.yml)
[![coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fbbc.xania.org%2Fcoverage%2Fbadge.json)](https://bbc.xania.org/coverage/index.html)

# jsbeeb - JavaScript BBC Micro Emulator

[![jsbeeb](public/images/jsbeeb-example.png)](https://bbc.xania.org/)

A BBC Micro and other 8-bit Acorn emulator written in JavaScript and running in modern browsers. Emulates a 32K BBC B
(with sideways RAM, and with the US or German MOS or the early MOS 0.10), a 128K BBC Master, and an Acorn Atom (with
AtoMMC2 SD card interface), along with a number of different peripherals.

jsbeeb supports the browser versions listed under `browserslist` in [package.json](package.json).

## Table of Contents

- [Keyboard Mappings](#keyboard-mappings)
- [Remapping Keys](#remapping-keys)
- [Keyboard Layouts](#keyboard-layouts)
- [Discs and Tapes](#discs-and-tapes)
- [Emulator Shortcuts](#emulator-shortcuts)
- [Printer Output](#printer-output)
- [Save State and Rewind](#save-state-and-rewind)
- [Joystick Support](#joystick-support)
- [Touch Screen](#touch-screen)
- [MIDI Output](#midi-output)
- [Getting Set Up to Run Locally](#getting-set-up-to-run-locally)
- [Installing as an App and Working Offline](#installing-as-an-app-and-working-offline)
- [Running as a Desktop Application](#running-as-a-desktop-application)
- [URL Parameters](#url-parameters)
- [Patches](#patches)
- [Embedding jsbeeb in Another Page](#embedding-jsbeeb-in-another-page)
- [Loading BASIC Files from GitHub Gists](#loading-basic-files-from-github-gists)
- [Things Left to Do](#things-left-to-do)
- [Tests](#tests)
- [Thanks](#thanks)
- [More Information](#more-information)
- [License](#license)
- [Contact](#contact)

## Keyboard Mappings

The BBC had a somewhat different-looking keyboard to a modern PC, and so it's useful to know some of the mappings:

- BBC `F0` is `F10`
- BBC `Break` key is `F12`
- BBC `:` and `*` are on the key two to the right of `L` (in the default [Physical](#keyboard-layouts) layout)

To play right now, visit [https://bbc.xania.org/](https://bbc.xania.org/). To load the default disc image (Elite in this
case), press shift-F12 (which is shift-Break on the BBC).

### Remapping Keys

Plenty of games use keys that are awkward on a modern keyboard: `COPY` (which is `End`, or `fn`+`→` on a Mac), or
`CAPS LOCK` (which on a Mac toggles rather than acting as a key you hold down). Any host key can be made to press any
BBC key by adding a `KEY.` parameter to the URL:

```
KEY.<host key>=<BBC key>
```

Add one for each key you want to change. For example, Superior Software's Space Invaders fires with `COPY`; this makes
`Enter` fire instead:

[`https://bbc.xania.org/?disc1=sth:Superior/SpaceInvaders-Superior.zip&autoboot&KEY.ENTER=COPY`](https://bbc.xania.org/?disc1=sth:Superior/SpaceInvaders-Superior.zip&autoboot&KEY.ENTER=COPY)

Superior's Frogger uses `A`/`Z`/`DELETE`/`COPY` to move; this puts it on the arrow keys:

[`https://bbc.xania.org/?disc1=sth:Superior/Frogger-Superior.zip&autoboot&KEY.UP=A&KEY.DOWN=Z&KEY.LEFT=DELETE&KEY.RIGHT=COPY`](https://bbc.xania.org/?disc1=sth:Superior/Frogger-Superior.zip&autoboot&KEY.UP=A&KEY.DOWN=Z&KEY.LEFT=DELETE&KEY.RIGHT=COPY)

And Superior's Hunchback steers with `CAPS LOCK` and `CTRL`, which the arrow keys can stand in for:

[`https://bbc.xania.org/?disc1=sth:Superior/Hunchback-Superior.zip&autoboot&KEY.LEFT=CAPSLOCK&KEY.RIGHT=CTRL`](https://bbc.xania.org/?disc1=sth:Superior/Hunchback-Superior.zip&autoboot&KEY.LEFT=CAPSLOCK&KEY.RIGHT=CTRL)

The **host key** names are jsbeeb's names for the keys on your own keyboard. A host key is identified by where it
sits, not by what it types, so these work the same on a Dvorak, AZERTY or Hungarian layout as on a QWERTY one. Most
names are what you'd expect, but note:

- `ENTER` (the BBC's `RETURN` key is called `ENTER` on the host side)
- `K0` to `K9` for the number keys, `NUMPAD0` to `NUMPAD9` for the keypad
- with Num Lock off, a keypad key counts as the key it stands in for: keypad `1` is `END`, so `KEY.END` covers
  both. A `KEY.NUMPAD1` still wins for that key
- `SHIFT_LEFT` / `SHIFT_RIGHT`, `CTRL_LEFT` / `CTRL_RIGHT`, `ALT_LEFT` / `ALT_RIGHT` to distinguish the two of each.
  Plain `SHIFT`, `CTRL` and `ALT` map both sides at once
- `WINDOWS` and `WINDOWS_RIGHT` for the Windows or Command keys, and `CLEAR` for the key an Apple
  keyboard prints that on
- `BACK_QUOTE`, `APOSTROPHE`, `SEMICOLON`, `MINUS`, `EQUALS`, `BACKSLASH`, `LEFT_SQUARE_BRACKET`,
  `RIGHT_SQUARE_BRACKET` for punctuation
- `BACKSLASH` is the key left of `Enter` on a UK keyboard (printed `#~`) and the one above it on a US keyboard
  (printed `\|`); they are the same physical key. `HASH` is accepted as another name for it. `INTL_BACKSLASH` is the
  extra key between the left shift and the `Z` that only a 102-key keyboard has

The **BBC key** names are:

```
RETURN COPY DELETE ESCAPE TAB SPACE SHIFT SHIFTLOCK CAPSLOCK CTRL
LEFT RIGHT UP DOWN
A-Z, K0-K9 (the number keys), F0-F9 (the red function keys)
SEMICOLON_PLUS MINUS COMMA PERIOD SLASH AT COLON_STAR HAT_TILDE
UNDERSCORE_POUND PIPE_BACKSLASH LEFT_SQUARE_BRACKET RIGHT_SQUARE_BRACKET

(and, on the Master's numeric keypad only)
NUMPAD0-NUMPAD9 NUMPADPLUS NUMPADMINUS NUMPADSLASH NUMPADASTERISK NUMPADCOMMA
NUMPADHASH NUMPADENTER NUMPAD_DELETE NUMPAD_DECIMAL_POINT
```

Some things to know:

- Names are case-insensitive, and a remapped key ignores the `SHIFT` state, so `KEY.ENTER=COPY` presses `COPY` whether
  or not shift is held.
- Any host key can be named here, including ones no layout uses by default, such as `PRINTSCREEN`, `SCROLL_LOCK` and
  `WINDOWS_RIGHT`. Naming one is the only way to make it press anything.
- Remapping replaces what that host key normally does; in the Space Invaders example above, `Enter` no longer presses
  `RETURN`.
- The remapping is applied on top of whichever keyboard layout is selected, and survives changing layout or model.
- If a name isn't recognised the mapping is skipped, and the emulator says so on startup, naming the parameter that
  was at fault.
- On the Atom, use the Atom's own key names (`LOCK`, `UP_DOWN`, `LEFT_RIGHT` and so on) rather than the BBC's.

The definitive lists are `keyCodes` with `keyCodeAliases` (host) and `BBC` (BBC micro) in
[`src/keymap.js`](src/keymap.js), and `ATOM` in
[`src/keymap-atom.js`](src/keymap-atom.js).

### Keyboard Layouts

A BBC keyboard is not a PC keyboard, so **Keyboard layout** in the settings offers three ways to
bridge the two. Open the settings by clicking the gear and model name on the top bar, or from
**Machine > Settings...** in the desktop app. The choice is remembered, and `?keyLayout=physical`,
`?keyLayout=natural` or `?keyLayout=gaming` sets it from a link.

**Physical** is the default, and the one to use for games. Each key presses the BBC key in the same
place on the keyboard, so `Z` is `Z` and the key two to the right of the `L` is the BBC's `:` and `*`,
whatever your keyboard is printed with. A Dvorak or Hungarian keyboard works the same as a UK one,
because only position matters.

**Natural** is for typing. Each key presses whatever the BBC needs to print the character your
keyboard produces, so a `@` gives a `@` and a `*` gives a `*`, again whatever your layout. The BBC
holds shift for a different set of characters than a PC does, which this deals with: `^` is
unshifted on a BBC and `"` is shifted, and you do not have to know that.

Two keys are exceptions, because characters alone cannot settle them. The BBC has no backtick and
most keyboards cannot type a `£` at all, so the key that would print a backtick gives a `£`
instead. And the Master's numeric keypad is a separate set of keys from the digits above the
letters, which the characters cannot tell apart, so the keypad goes by position. With Num Lock
off it is the arrows, `End` and the rest instead, as in every layout.

The Atom's natural layout works the same way, except that the Atom has a backtick (shift and `@`),
so the backtick key gives one rather than a `£`. The Atom has no `£` at all, so typing one does
nothing, and caps lock is the Atom's `LOCK`.

The Master Compact prints `@` on shift and `0`, so a `@` presses those, in this layout and in a paste. Where the BBC
has `@` the Compact has a blank key, which types nothing: pressed with `SHIFT` and `CTRL` held, it sets the top bit of
the next key's character. The natural layout leaves it out; the physical and gaming layouts have it where they put the
BBC's `@`.

**Gaming** moves the BBC keys that a PC keyboard handles badly. Its main job is the BBC's `CAPS LOCK`
and `CTRL`, which sit side by side and which many games use for left and right: Zalaga and Hunchback
both do. On a PC those two are a row apart and diagonal, so this layout puts them on the left `Ctrl`
and left `Alt` instead, which are side by side under one hand. The cost is that jsbeeb's own `Alt`
shortcuts win over those keys, so while this layout is chosen you cannot hold the BBC's `CTRL` and
press a letter or digit that jsbeeb has claimed.

Whichever you choose, a `KEY.` parameter overrides individual keys on top of it, and survives
changing layout.

### Discs and Tapes

Click **Media** on the top bar to open the media window, with two disc drives and a cassette deck showing what is
loaded. Type part of a disc's name and press `Enter`: the top row goes into drive 0 and boots. Clicking a row does the
same for that row.

- **Without booting:** `Shift+Enter` or `Shift`+click loads without booting. Untick **Autoboot** (to swap data
  discs, say) and it is the other way round: the plain gestures only load and `Shift` boots. The tick starts ticked
  each time the page opens.
- **Only drive 0 boots.** Aim at drive 1 or the cassette deck with the **Into** control, by clicking a slot, or from
  its line in the LED panel under the screen; what goes there just goes in. The row and the hint under the list say what
  will happen.
- **The Atom has no disc boot.** On the Atom with DOS a disc only goes into the drive, with no **Autoboot** tick;
  `LINK #E000` at its prompt starts Atom DOS. A disc that needs a Master still switches to one and boots there.
- **What the list holds:** the built-in examples, the Stairway to Hell archive, the HFE archive of flux captures, the
  demos and games Bitshifters publish, games and demos from their authors' GitHub repos, your Google Drive once
  connected, discs kept in this browser, and files opened this session. With nothing typed, what you loaded most
  recently, on this visit or an earlier one, comes first. The arrow keys walk the rows. A Bitshifters or GitHub row
  links to its page or repo.
- **A disc that needs a Master 128** switches the emulator to one: without asking when it is to boot, after asking
  otherwise.
- **Files from this computer:** drop one on the page, or open one from the window's footer. A disc goes into the
  aimed drive and a tape into the deck. The footer also makes a blank disc in this browser or on Google Drive, and
  connects Google Drive. Save states load from the **State** menu; see [Save State and Rewind](#save-state-and-rewind).
- **Ordinary files dropped on the page or opened from the footer** (a BBC file, or a folder or zip of them; the
  footer opens files, not folders) go onto a DFS disc in the aimed drive: added to the disc already there, or onto a
  new disc in its place, as you choose; jsbeeb asks before replacing a file. Each file's name and load and execution
  addresses come from a `.inf` file given with it, or RPCEmu's `,llllllll-eeeeeeee` and `,ffb` name suffixes;
  failing those, a file shaped like tokenised BASIC gets BASIC's addresses, and anything else gets 0. Only side 0 of a
  double sided disc is added to. A disc or tape image, or a zip, given with other files is refused, since it could
  only be a mistake.
- **Each drive** has an eject latch, a 40/80 track switch (which pins the drive, so `drive0Tracks=` follows it in the
  URL), a **Save** menu to download the disc or copy it to Google Drive, **Surface** to open the disc visualiser, and
  **Report** to open it listing what is odd about the disc (bad CRCs, sectors claiming other tracks, unusual tracks),
  each finding a link to that place on the surface. Under the drive, a line says what loading the image found out:
  whether it reads as 40 or 80 track and why, and for an HFE its version and anything odd in it.
- **The URL** names what is loaded and says whether the last load into drive 0 booted, so a link copied afterwards
  does the same. A file from this computer is left out, so a link never boots one. See
  [URL Parameters](#url-parameters).

[docs/media-sources.md](docs/media-sources.md) says how the sources fit together and what adding one takes.

### Emulator Shortcuts

| Shortcut         | Action                                                                 |
| ---------------- | ---------------------------------------------------------------------- |
| `Alt-S`          | Enter the debugger, or leave it and resume                             |
| `Alt-D`          | Show or hide the debug panels, leaving the machine running or stopped  |
| `Alt-P`          | Pause or resume, without the debugger                                  |
| `Alt-T`          | Turbo (as fast as possible), or back to real speed                     |
| `Alt-B`          | Open the printer output                                                |
| `Alt-W`          | Rewind: pick an earlier moment to go back to, or close it and carry on |
| `Alt-M`          | Media window, aimed at drive 0                                         |
| `Alt-Shift-M`    | Media window, aimed at drive 1                                         |
| `Alt-C`          | Media window, aimed at the cassette                                    |
| `Alt-1 to Alt-8` | Hold accessibility switch 1 to 8 down (user port PB0 to PB7)           |

Every shortcut is on `Alt`, so that `Ctrl` belongs to the emulated machine: `Ctrl-B` is `VDU 2` on a BBC, `Ctrl-L`
clears the screen, and jsbeeb should not be taking any of them. The Master Compact has no user port, so `Alt-1` to
`Alt-8` do nothing on it.

### Printer Output

Anything the machine prints is captured whether or not the printer window is open, so programs that print (with `VDU 2`, `*FX5,1` and the like) run rather than waiting for a printer that is not there.

Press `Alt-B` to open a window showing what has been printed so far; it then keeps up with the output as it arrives. Only the most recent output is kept, roughly a dozen pages' worth, so a program printing forever cannot fill memory.

### Save State and Rewind

Save and load full emulator state snapshots from the **State** menu.
A save state dropped on the page is restored too.

The emulator continuously captures snapshots into a 30-slot rewind buffer (~1 per second). Open the rewind scrubber from **State > Rewind** or press **Alt-W** to browse recent states as a visual filmstrip:

- **Left/Right arrows**, or a **click** on a thumbnail: choose a moment, which the main screen previews; the machine
  stays where it is until you go back
- **Enter** or **Go back here**: go back to the chosen moment and close the panel; the seconds after it are forgotten
- **Alt-S**: go back to the chosen moment and stop in the debugger there
- **Escape** or **Alt-W**: close the panel without going back, leaving the machine where it is

While it is open, `Alt-T` and `Alt-B` also still work; the other shortcuts, and every key for the emulated machine,
are ignored.

Rewind and the debugger's step back share one history, so opening rewind and cancelling leaves step back able to go
as far back as before, and a preview replays the keys that were held at the time. Loading a saved state starts the
history afresh.

### Joystick Support

jsbeeb supports both USB/Bluetooth gamepads and, on the BBC models with an analogue port (all but the Master
Compact), mouse-based analogue joystick emulation. Note that BBC Micro joysticks use inverted axes:

- X-axis: Left = 65535, Right = 0
- Y-axis: Up = 65535, Down = 0

An AMX mouse on the user port is fitted with `hasAmxMouse=true`, or from the Settings dialog, in place of the switch
interface (`Alt-1` to `Alt-8`). On the Master Compact the same setting fits the Compact's own mouse to its joystick
port, in place of the joystick: the same kind of mouse, wired to other lines. A left click on the screen locks the
pointer to it (the browser lets it go on `Esc`), as the mouse moves by how far the host's pointer moves rather than
where it is; the left, middle and right buttons are the mouse's. The AMX's own ROM is not included; [J.G. Harston's
mouse driver](https://mdfs.net/Info/Comp/BBC/Mouse) works with it, and with the Compact's if turned on with `*MOUSE D`
(its `*MOUSE ON` takes the Compact for a BBC).

A gamepad presses the emulated machine's keys, and which key each control presses can be changed from the URL in the
same way as [remapping the keyboard](#remapping-keys):

```
GP.<gamepad control>=<key>
```

By default the D-pad presses the "Snapper" keys (`Z`, `X`, `:`, `/`), the `A` button presses `RETURN` and `Start`
presses `SPACE`. On the Atom the D-pad presses `Q`, `=`, `3` and `G` (up, down, left, right), `A` presses the
`LEFT_RIGHT` cursor key (right, as it moves without shift) and `Start` presses `SPACE`; the D-pad and `A` also work
the AtoMMC's joystick port, whichever of the two a game reads. On the Master Compact, whose joystick port is digital,
the left stick works that port as it works the analogue port on the other BBC models: pushed past halfway for a
direction, and clicked for FIRE. A mouse fitted takes the Compact's port in its place. To play Superior's Space
Invaders on a pad, where `COPY` fires:

[`https://bbc.xania.org/?disc1=sth:Superior/SpaceInvaders-Superior.zip&autoboot&GP.FIRE=COPY`](https://bbc.xania.org/?disc1=sth:Superior/SpaceInvaders-Superior.zip&autoboot&GP.FIRE=COPY)

The gamepad control names are:

- `FIRE`: every button except the D-pad and `START`, which is usually what you want for a one-button game
- `UP` `DOWN` `LEFT` `RIGHT`: the D-pad and both analogue sticks at once
- `UP1` `DOWN1` `LEFT1` `RIGHT1`: the left stick only; `UP2` `DOWN2` and so on: the right stick only; `UP3` `DOWN3`
  and so on: one face button each (`UP3` is `A`, `DOWN3` is `X`, `LEFT3` is `Y`, `RIGHT3` is `B`)
- `A` `B` `X` `Y` `START` `BACK` `LB` `RB` `LT` `RT`: individual buttons, by their Xbox 360 names
- `FIRE1` `FIRE2`: clicking the left and right sticks

The key names are the same as for the keyboard, the Atom's own on the Atom. As with `KEY.`, the whole parameter is
case-insensitive, so `gp.fire=copy` works too. Digits may be written either way round: `GP.A=1` and `GP.A=K1` both
press `1`. The on-screen game pad's classic layout follows `LEFT`, `RIGHT`, `UP`, `DOWN`, `FIRE` and `START`, so
`?GP.LEFT=CAPSLOCK&GP.RIGHT=CTRL` steers both.

The older `LEFT=`, `RIGHT=`, `UP=`, `DOWN=` and `FIRE=` parameters (no `GP.` prefix, and in capitals) still work and
mean the same thing.

### Touch Screen

jsbeeb emulates the Microvitec Touchtech 501, the infrared touch screen that fitted over a monitor and talked to the
BBC Micro over RS-423. There is nothing to switch on: once a program asks it for positions, holding the mouse button
down over the emulated screen touches the screen there. Point and multiple modes (1, 3, 129 and 131) are emulated,
which covers Hybrid's Soundspace; size mode (2 and 130) reports the point without a size, and the data dump mode (0
and 128) sends nothing.

## Getting Set Up to Run Locally

### Prerequisites

- Node.js (https://nodejs.org/)
- npm (comes with Node.js)

### Installation

1. Clone the repository:
   ```sh
   git clone https://github.com/mattgodbolt/jsbeeb.git
   cd jsbeeb
   ```
2. Install dependencies:
   ```sh
   npm install
   ```
3. Start the local webserver:
   ```sh
   npm start
   ```
4. Visit `http://localhost:5173/` in your browser.

jsbeeb uses Node.js and vite to afford simple and standard web development tooling and third-party library access
without lots of painful copy/paste or wheel-reinventing, as well as the ability to better run tests, and "pack" up the
site to make it smaller and faster to load when it's deployed to [https://bbc.xania.org](https://bbc.xania.org).

Google Analytics is only on the deployed site: the deploy job builds with `GA_MEASUREMENT_ID` set from the repository
variable of that name, and every other build (`npm start`, a clone's own build, the tests and the desktop app) has no
analytics on the page and sends nothing. `npm run test:e2e` builds with a dummy id and answers Google's requests
itself, so it can check what the page would send; it answers every other outside request from the stand-ins in
`tests/playwright/offline`, and blocks anything else and reports it as one of the page's problems.

The owl is drawn once, as `public/jsbeeb-icon.svg`. After changing it, `npm run icons` renders every icon from it:
`jsbeeb-icon.png` (the page's navbar, the desktop app's window and its packages), `favicon.ico`, and the installable
app's icons in `public/icons`. A unit test fails if a checked-in icon no longer matches the SVG.

## Installing as an App and Working Offline

The deployed site is an installable web app: Chrome offers "Install app" (the address bar on the desktop, the menu on
Android), and the installed window has no browser chrome. A service worker, `src/service-worker.js`, built by
`vite-plugin-pwa` in `vite.config.js` (which also holds the manifest), is what lets it start with no network. The
desktop application above loads from `file://`, where service workers do not exist, and `src/web/install.js` does
not register one there, on the dev server, in a browser without service workers, or for a `?benchmark` page.

What the worker keeps, and when it changes:

- The page itself is fetched from the network first, so a deploy is live on the next load; the copy kept at install
  time is only used when the network does not answer within four seconds.
- The built scripts and styles, every ROM, the images, fonts and sounds are kept when a version installs. The
  Teletext data, the Econet data and the benchmarks are not.
- A disc or tape served from this site is kept the first time it is used, so a game played once can be played
  offline. These are never evicted, and a changed one is served from the old copy once before the new one takes
  over. Discs from any other site (Bitshifters, GitHub, archive.org, Google Drive) always come from the network.
- A new version installs in the background and then waits. If the waiting worker is a different build from the page
  (each reports the commit it was built from), it shows an "A new version of jsbeeb is ready" notice, and only its
  Reload button switches to the new version, because switching reloads the page and would lose a running machine. A
  page loaded after a deploy is already the new build, so it shows nothing, and the waiting worker takes over once
  every jsbeeb tab and window has closed. A tab that stays open is checked for a new version whenever it comes back
  into view.
- `npm run test:e2e` removes `navigator.serviceWorker` from its pages, so a worker never answers a request the tests
  route themselves; only `tests/playwright/pwa.spec.js` keeps it, in a fresh browser context of its own.

The manifest names the app's icons in `PwaIcons` in `vite.config.js`, and `index.html` names the Apple one; they are
rendered from the owl's SVG as described above.

If a release has to be withdrawn from everyone who has installed it, ship a worker that removes itself and its
caches, by replacing the contents of `src/service-worker.js` with the following and deploying as usual. Each browser
replaces the old worker on its next visit, and the page it was serving is then loaded from the network. The
`self.__WB_MANIFEST` line is there only because the build insists on finding it.

```js
self.__WB_MANIFEST;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
      await self.registration.unregister();
      for (const client of await self.clients.matchAll({ type: "window" })) client.navigate(client.url);
    })(),
  ),
);
```

The deploy serves `service-worker.js` with `Cache-Control: max-age=30`, as it does every file outside `assets/`, so a
browser asks for a new worker within half a minute of a deploy.

## MIDI Output

jsbeeb can send MIDI to a host output in browsers that support Web MIDI and in the Electron app. In **Settings**, enable
**6850 MIDI interface** under Additional peripherals, choose the address of the interface your software expects
(`&FC08` for port 1 of Hybrid's Music 2000, `&FC80` or `&FC00` for the UMI 4M, `&FCF0` for the EMR, ETI and
J.G. Harston interfaces; the default is `&FC00`) and which line its interrupt drives (**None**, the default, **IRQ** or
**NMI**), then restart the emulator. In Settings, focus the **Host MIDI output**
dropdown below the peripheral options to connect to MIDI devices and choose an output. The browser may ask for MIDI
access when you focus the dropdown.

The interface transmits standard MIDI at 31.25 kbit/s, including system-exclusive messages. MIDI input is not
implemented. MIDI output selection is unavailable unless the interface is fitted, and Web MIDI must be available in
the browser runtime.

## Running as a Desktop Application

jsbeeb can also run as a standalone desktop application using Electron. Prebuilt packages (Debian/Ubuntu `.deb`,
Fedora/RHEL `.rpm` and a Windows installer) are attached to each
[GitHub release](https://github.com/mattgodbolt/jsbeeb/releases), or you can build your own:

### Running in Development

```sh
npm run electron
```

This automatically builds the latest code before launching Electron.

### Building Distributable Packages

To build packages for Linux distribution:

```sh
npm run build
npm run electron:build
```

This creates two package formats in `out/dist/`:

- **Debian/Ubuntu**: `.deb` package
- **Fedora/RHEL**: `.rpm` package

**Why no Snap packages?** electron-builder's snap support uses the outdated `gnome-3-28-1804` platform (Ubuntu 18.04), which causes GPU driver incompatibilities on modern systems, resulting in MESA loader failures and segfaults. While we were able to work around the initial Wayland issues (electron-builder sets `DISABLE_WAYLAND=1` by default, fixed with `allowNativeWayland: true`), the GPU problems proved insurmountable. The snap builder hasn't been updated to support modern bases like `core22` or `core24`. The `.deb` package works perfectly on all Debian-based systems.

**Note for Ubuntu/Debian users:** If you encounter RPM build errors, you may need to use the system FPM package manager instead of electron-builder's bundled version. First, install the required dependencies:

```sh
sudo apt-get install ruby rubygems build-essential
sudo gem install fpm
```

Then build with:

```sh
USE_SYSTEM_FPM=true npm run electron:build
```

### Installing the Packaged Application

**Debian/Ubuntu:**

```sh
sudo apt install ./out/dist/jsbeeb_<version>_amd64.deb
```

**Fedora/RHEL/CentOS:**

```sh
sudo rpm -i out/dist/jsbeeb-<version>.x86_64.rpm
```

## URL Parameters

- `autoboot` - fakes a shift break
- `disc1=XXX` - loads disc XXX (from the `discs/` directory) into drive 0
- `disc2=XXX` - as above, into drive 1
- `disc1=local:YYY` - creates a local disk YYY which will be kept in browser local storage
- `disc1=sth:ZZZ` - loads disc ZZZ from the Stairway to Hell archive
- `disc1=hfe:ZZZ` - loads disc ZZZ from the HFE archive of flux captures
- `disc1=bitshifters:ZZZ` - loads disc ZZZ from [Bitshifters](https://bitshifters.github.io/), e.g.
  `bitshifters:bs-paradroid.ssd`
- `disc1=github:OWNER/REPO/PATH` - loads the disc at PATH in a public GitHub repo's default branch, e.g.
  `github:mattgodbolt/frogman/frogman_rebuilt.ssd`. `github:OWNER/REPO@REF/PATH` loads it from a branch, tag or
  commit instead, and `@~latest` from the tag of the repo's latest release. The disc has to be committed to the
  repo; a release asset will not load. See [docs/media-sources.md](docs/media-sources.md#github)
- `drive0Tracks=40` / `drive0Tracks=80` - fixes drive 0's 40/80 track switch, as the switch on the back of a real
  drive did. `drive1Tracks` does the same for drive 1. Left alone, each drive follows whatever disc is loaded into it:
  a 40 track image is laid out the way a 40 track drive wrote it, on every other track of the surface, and the drive
  double steps to read it. `40` reads an 80 track disc through a double stepping head, which is as much of a mess as it
  was in 1985. `80` turns all of this off for that drive, loading every image the way jsbeeb did before it could tell
  them apart. [docs/disc-track-layouts.md](docs/disc-track-layouts.md) explains how an image's layout is worked out.
- `tape=XXX` - loads tape XXX (from the `tapes/` directory)
- `tape=sth:ZZZ` - loads tape ZZZ from the Stairway to Hell archive
- `tape=github:OWNER/REPO/PATH` - loads a tape from a public GitHub repo, as `disc1=github:` does a disc
- `KEY.X=Y` - makes host key `X` press BBC key `Y`, e.g. `KEY.ENTER=COPY`. See
  [Remapping Keys](#remapping-keys).
- `GP.X=Y` - makes gamepad control `X` press key `Y`, e.g. `GP.FIRE=COPY`. See
  [Joystick Support](#joystick-support).
- `patch=P` - applies a memory patch `P`. See below.
- `loadBasic=X` - loads 'X' (a resource on the webserver) as text, tokenises it and puts it in `PAGE` as if you'd typed
  it in to the emulator
- `embedBasic=X` - loads 'X' (a URI-encoded string) as text, tokenises it and puts it in `PAGE` as if you'd typed it in
  to the emulator
- `autorun` - types `*TAPE` then `*/` to run from tape. In conjunction with `loadBasic` it types `RUN`.
- `autochain` - types `*TAPE` then `CH.""` to run from tape.
- `autotype` - types whatever you put after. e.g. `&autotype=PRINT"Matt is cool"%0a` (return is URI escaped to `%0a`)
- `embed` - Remove the margins around the screen, hide most navigation entries and make the page background
  transparent (intended for use when running within an iframe in a third-party site).
- `touchkeys` - offers the on-screen BBC keyboard, which otherwise appears only on a touch screen or in a window up to
  700px wide (and never embedded or on the Atom; a landscape phone gets its game pad instead). Where the touch screen
  sits beside a trackpad or mouse, as on some laptops, it starts closed behind its ⌨ button.
- `cpuMultiplier=X` speeds up the CPU by a factor of `X` relative to the peripherals: video, sound and the VIAs keep
  running at their real-world rates. May be fractional or below one to slow the CPU down. NB disc loads become
  unreliable with a too-slow CPU, and running too fast might cause the browser to hang.
- `tubeCpuMultiplier=X` overclocks the second processor by a factor of `X`, which may be fractional. `1`, the default,
  runs it at the real part's own clock: 3MHz for the 6502 second processor a BBC B takes, 4MHz for the 65C102 Turbo
  board a Master takes. Below about 2.2MHz the MOS's unhandshaken tube transfers lose data.
- `sbLeft` / `sbRight` / `sbBottom` - a URL to place left of, right of, or below the cub monitor. The left and right
  should be around 648 high and the bottom image should be around 896 wide. Left and right wider than 300 will run into
  problems on smaller screens; bottom taller than 100 or so similarly.
- `videoCyclesBatch` - the number of video cycles to batch up before running the video emulation. Defaults to zero:
  anything higher leads to emulation inaccuracies. Useful for showing why accuracy is important, even if less efficient.
- `rom` - load the given URL or path as an extra ROM, in the highest sideways ROM bank the machine leaves free. A URL
  must allow cross-site requests, and `github:OWNER/REPO/PATH` loads a ROM from a public GitHub repo as
  `disc1=github:` does a disc. Doesn't support the sth: pseudo URL unlike `disc` and `tape`, but if given a ZIP file
  will attempt to use the `.rom` file assumed to be within. May be given more than once. A ROM, such as your own build,
  with the file name of one a fitted peripheral brings (`anfs-4.25.rom`, `ample.rom` or `ats-3.0.rom`) replaces it, in
  the bank it would have taken.
- `rom.N=X` - loads ROM `X`, named as for `rom`, into sideways bank `N`, 0 to 15 (10 to 15 may also be written A to
  F), e.g. `model=Master&rom.7=github:mattgodbolt/xmos/original.rom`. If the model has sideways RAM in that bank, the
  ROM goes into the RAM and can still be written. A bank that holds one of the model's own ROMs (BASIC, a filing
  system) cannot be named; the boot stops with an error saying what is there. The ROMs fitted peripherals need
  (Music 5000, teletext, Econet), and VDFS's, go in the highest banks left after the named ones, and a ROM named with
  the file name of a peripheral's replaces it. The ROMs `rom` loads go in the banks left over. The stock BBC B
  (`model=B-stock`) has only four ROM sockets, banks 12 to 15, so it takes only those, and of them only the two AUX
  sockets, 14 and 15, that BASIC and the DFS leave empty.
- `labels=X` - loads the label file at URL or path `X` (which must allow cross-site requests) so the debugger shows
  its names for addresses, ahead of the built-in symbol sets: BeebAsm's `-d` or `-dd` output (with `-labels`), VICE's
  (`al C:1900 .start`, as VICE's `save_labels` and cc65's `-Ln` write them) or b-em's `name=$1900`. May be given
  more than once. `labels.N=X` ties the file's names for &8000 to &BFFF to sideways bank `N`, named as for `rom.N`,
  so they show only while that bank is paged in. A label file dropped on any debug panel (the debugger's own, the decoded peripheral panels or the watch panel) loads the same way, for
  that page only; the line under the disassembly lists the files loaded, with the bank each is for and a button to
  forget it.
- `benchmark=X` - measures the emulator's speed on the benchmark workload `X`, one of those in
  `public/benchmarks/workloads.json`, on the model it names there (e.g. `benchmark=elite`, or
  `benchmark=master-shadow&model=Master`) instead of starting as usual. It runs the workload unthrottled from its
  snapshot, warms up, then times ten emulated seconds three ways: a normal run with the copy and present, the video
  chip with nothing painted, and the CPU with fake video. A dialog shows one line with every figure to paste;
  `window.jsbeebBenchmark` holds the same for scripts, and its `done` resolves when the run ends. Nothing is sent to
  Google Analytics. After a successful run the machine carries on with the workload once the dialog is closed; after a
  failure it stays stopped. `fakeVideo`, `frameSkip`, `cpuMultiplier`, `videoCyclesBatch` and `lowLatency` are
  refused alongside it, as they change what is measured, and so is a machine fitted otherwise than the workload's
  `fittings` there say (a co-processor, Music 5000, teletext adaptor, Econet or VideoNuLA).
- `vdfs` - set by the desktop app's File, Serve VDFS Folder, or by More, Serve a folder as VDFS in a Chromium browser: it serves the folder that was chosen as the VDFS filing system (`*VDFS` selects it). It needs the folder, so it is no use in a link, and a browser without the File System Access API (Firefox, Safari) ignores it. See [docs/vdfs.md](docs/vdfs.md).
- `mute` - no sound at all, so the banner asking for a click to start the sound never shows: for an `embed` page nobody clicks before it is seen, such as on a slide. The machine is unchanged, so its saved state loads on a page with sound.
- `noseek` - no disc drive noise: the motor, the head's clicks and runs all silent, and nothing scheduled for them.
- `audioDebug` - show the audio lead chart, and log one console line per second in which the emulator tick ran late or the sound stalled or skipped.
- `audioLatencyMs` - how far the sound runs behind the emulator, in milliseconds (default 20). Raising it lets the sound ride out longer stalls of the emulator, at the cost of lagging the picture by that much.
- `audioOutput` - what the sound chip is heard through: `speaker` (the default: the board's output stage and the
  internal speaker and case, fitted to recordings of a Master 128), `board` (the board's output stage alone, as at
  its line-level socket) or `off` (the chip resampled and nothing else). The top bar and the settings dialog
  have the same choice, and remember it. See [docs/audio-path.md](docs/audio-path.md) for the path, the Master's circuit and what a real
  machine measures.
- `speakerAmount` - how much of the speaker's character to apply, from 0 (the same as `board`) to 1 (as measured,
  the default). The slider next to the sound output, on the top bar and in the settings dialog, sets it live
  and remembers it.
- `audiofilterfreq` / `audiofilterq` - the corner frequency in Hz and the Q of the lowpass modelling the board's output
  filter, applied to the sound chip before it is resampled. The defaults, 7234 and 0.696, are the Beeb's own; the
  Master Compact's are 8286 and 0.491. `audiofilterfreq=0` turns the whole output path off.
- `palPersistenceMs` / `rgbPersistenceMs` - the phosphor afterglow of the PAL TV and RGB monitor displays, the time
  in milliseconds the last picture takes to fade under the next, from 0 (none) to 500; the slider in the settings
  dialog sets the showing display's amount live and remembers it.
- `displayMode=X` - picks the display: `rgb` (the default, a plain monitor), `pal` (a television fed by the Beeb's UHF modulator)
  or `xbr` (an upscaler, see [docs/xbr-display-mode.md](docs/xbr-display-mode.md)). The top bar has the same choice, and remembers it.

### Atom-specific parameters

- `model=Atom` - select the Acorn Atom (MMC) model. Other Atom variants: `Atom-Tape`, `Atom-Tape-FP`, `Atom-DOS`.
- `mmc=XXX` - load an MMC/SD card image (ZIP) for the Atom.

Atom models can also be selected automatically by hostname: any hostname starting with `atom` (e.g. `atom.xania.org`)
defaults to the Atom model.

## Patches

Patches can be applied by making a `patch=P` URL parameter. `P` is a sequence of semicolon-separated patches of the form
`@XXXX,YYYY:ZZZZZ,...` where the `@XXXX` specifies a PC address to breakpoint, the `YYYY` is the address to patch and
the `ZZZZ` is the data to write at address `YYYY`. The `@` part is optional, but is handy to ensure the code you want to
patch has actually loaded. For example: `patch=@31a6,0769:6e4c4d48465a` which is a patch for the default Elite image.
Once the PC has reached `$31a6`, the bytes at `0769` are replaced with `6e4c4d48465a`.

## Embedding jsbeeb in Another Page

The `jsbeeb` npm package can run a BBC Micro on a canvas in your own page:

```js
import { Boot, createBeeb } from "jsbeeb/web";

const beeb = await createBeeb({ canvas, media: { disc1: "https://example.org/game.ssd" }, boot: Boot.disc });
```

A bundler that follows `new URL("…", import.meta.url)`, as Vite and webpack do, builds it with no configuration and
copies the ROMs, sounds and audio worklets it needs; [examples/embed-vite](examples/embed-vite) is such a page. With
esbuild, or to fit teletext or Econet, serve the package's `public/` folder and name it in the `assets` option. A page
with no build step can [import it from a CDN](docs/embedding.md#from-a-cdn) instead. To run one in Node, use `MachineSession` from `jsbeeb`.
[docs/embedding.md](docs/embedding.md) has the options of the first, how the last differs, and what is planned.

With no script at all, put `https://bbc.xania.org/?embed&autoboot&disc=` and the disc's URL, URI-encoded, in an iframe
with `allow="autoplay; fullscreen; gamepad"`.

Either way the browser fetches the disc, so a site other than the page running jsbeeb has to allow that by sending an
`Access-Control-Allow-Origin` header (CORS). Without it the machine starts with no disc.

## Loading BASIC Files from GitHub Gists

1. Create a gist with your code. https://gist.github.com/ - here's
   an [example](https://gist.github.com/mattgodbolt/fc8d6f3d6e5e015dce399013719c8341)
2. Get the "Raw" link by clicking "raw" and copying the URL. In the case above
   that's: https://gist.githubusercontent.com/mattgodbolt/fc8d6f3d6e5e015dce399013719c8341/raw/bd5cb4314bfc3ee4330783ecf82cb329a36b915c/foo.bas
3. Add that after "https://bbc.xania.org/?autorun&loadBasic=" or similar, for
   example, [this link](https://bbc.xania.org/?loadBasic=https://gist.githubusercontent.com/mattgodbolt/fc8d6f3d6e5e015dce399013719c8341/raw/bd5cb4314bfc3ee4330783ecf82cb329a36b915c/foo.bas&autorun)

Note that every update you make means you need to make a new raw link.

## Things Left to Do

If you're looking to help:

- Play lots of games and report anything that doesn't behave like the real machine, either on
  [GitHub](https://github.com/mattgodbolt/jsbeeb/issues) or by email (matt@godbolt.org).
- Pick something from the [issue tracker](https://github.com/mattgodbolt/jsbeeb/issues): there's a mix of emulation
  accuracy work, missing hardware and peripherals, user interface improvements and performance ideas in there, at all
  levels of difficulty.

## Tests

For general correctness, there are several tests in the `tests` directory, including:

- Klaus Dormann's exhaustive [test of all documented opcodes](https://github.com/Klaus2m5/6502_65C02_functional_tests)
  for 6502 and 65C12. This is brought in as a git submodule from a forked version of Klaus's original as it needed a few
  tweaks to get 65C12 working.
- hoglet's Binary Coded Decimal tests.
- @dp111's [timing tests](https://github.com/dp111/6502Timing). Also brought in as a git submodule.
- A public domain Commodore 64 6502 test suite which tests every 6502 opcode (documented or otherwise) for every
  possible input and flags condition.
- Some tests by @scarybeasts testing VIA and 65C12 functionality.

For timing correctness, we have:

- A timing test program written by Rich. It has been run on a real live BBC B and the results are in the directory. An
  SSD of the same tests is in the `discs/` directory.
- Some of Kevin Edwards' protection systems (stripped of the games themselves). These are extremely timing- and
  correctness-sensitive when it comes to the timers and interrupts of the BBC.
- Some 65C12-specific read-modify-write tests written by Ed Spittles.
- Kieran Connell's (Bitshifters) WD1770 READ ADDRESS race test, which chains commands from the INTRQ interrupt the way
  phX's disc driver once did, and hangs on a real Master.

Tests are run via npm scripts: `npm test` runs the whole suite. The vitest suites are `npm run test:unit`,
`npm run test:integration` and `npm run test:shader`; CPU tests are `npm run test:cpu`, and the browser tests are
`npm run test:e2e` (the shader and browser tests need Chrome installed). `E2E_PROJECT=chromium npm test` runs the
browser tests in the Chromium that `npx playwright install chromium` fetches instead, which is what a Mac reached
over SSH by an account with no desktop session needs: Chrome there crashes as each test closes. Please note it can
take a while to run the whole test suite.

The pre-commit hook runs the unit tests related to the staged files, with the suite's usual one worker per two hardware
threads. vitest's own `VITEST_MAX_WORKERS`, a positive whole number, replaces that count in every vitest run it is set
for: `VITEST_MAX_WORKERS=1` runs the hook's files one at a time on a machine the full count would swamp. Any value
above 1 also makes `npm run benchmark`, which otherwise times one file at a time, run several at once.

## Thanks

jsbeeb was heavily based on Sarah Walker's C [B-Em emulator](https://github.com/stardot/b-em); thanks to her for her
hard work and for open sourcing her code. B-em is now being maintained by a group of enthusiasts - thanks to them too!

Huge thanks to Richard Talbot-Watkins for his advice and help along the way in fathoming out the instruction timings,
interrupt fun, video code rewrite and for being such a good pal all these many years!

Thanks to [Michael Borcherds](https://twitter.com/mike_geogebra) for his help; improving the keyboard layouts and
handling in JavaScript, reporting issues, chasing down game bugs and much more.

Thanks to [David Banks](https://github.com/hoglet67) (hoglet) for his help in testing the gnarly BCD flag behaviour on
real live BBCs.

Cheers to [Ed Spittles](https://github.com/BigEd) for testing various interrupt timing code on a real BBC.

Thanks to Chris Jordan for his thorough testing, bug reports, ideas and help.

Huge thanks to [Andrew Hague](https://github.com/CommanderCoder) (CommanderCoder) for the Acorn Atom emulation
support. Andrew developed the original Atom implementation including the MC6847 video chip, 8255 PPIA, AtoMMC2 SD card
interface, Atom keyboard mapping, tape support, and speaker output. His work in [PR #505](https://github.com/mattgodbolt/jsbeeb/pull/505)
was incrementally merged and refined into the codebase.

The on-screen keyboard's legends are in Dakota Felder's [Open Gorton](https://github.com/dakotafelder/open-gorton)
font, used under the MIT licence; see [public/fonts/open-gorton](public/fonts/open-gorton).

A lot of the early development used the amazing [Visual 6502](http://visual6502.org/) as reference for intra-instruction
timings. Amazing stuff.

Special shout out to the users of the [6502 Forums](http://forum.6502.org/)

## More Information

I've written a lot about how the innards work on [my blog](http://xania.org) in
the [emulation](http://xania.org/Emulation-archive) section. I gave a presentation on how it all fits together at work,
and posted the [video up on YouTube](https://www.youtube.com/watch?v=37jyHQT7fXQ). I have another presentation at
[ABug](https://www.youtube.com/watch?v=ABmwJXMLzYM).

## License

This project is licensed under the GNU General Public License v3.0 (or later); see the [LICENSE](LICENSE) file for
details. The exception is the source of the VDFS ROM in [roms-src/vdfs](roms-src/vdfs), which is dedicated to the public
domain under CC0 1.0; see its [LICENSE](roms-src/vdfs/LICENSE).

## Contact

For support or questions, please contact Matt Godbolt at matt@godbolt.org.
