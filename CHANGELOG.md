# Changelog

## [3.6.1](https://github.com/mattgodbolt/jsbeeb/compare/v3.6.0...v3.6.1) (2026-12-29)


### Bug Fixes

* list BASIC's functions and procedures in order of name, functions first ([#2154](https://github.com/mattgodbolt/jsbeeb/issues/2154)) ([118b014](https://github.com/mattgodbolt/jsbeeb/commit/118b014fde6a25639de5825fae14189708c4efc0))

## [3.6.0](https://github.com/mattgodbolt/jsbeeb/compare/v3.5.0...v3.6.0) (2026-12-24)


### Features

* let an embedding page read and clear what the machine prints, through beeb.printer ([#2146](https://github.com/mattgodbolt/jsbeeb/issues/2146)) ([101a83f](https://github.com/mattgodbolt/jsbeeb/commit/101a83f615c1627f52bd8b353803f6b6c4adad02))
* report where each PROC and FN is defined, and don't blame INKEY for waits in machine code ([#2145](https://github.com/mattgodbolt/jsbeeb/issues/2145)) ([1351969](https://github.com/mattgodbolt/jsbeeb/commit/13519690350ad1307156bad9cc2e18654e7a9d33))
* the facets replace a sideways bank, give a vsync, hold BREAK and say what shadow RAM and debug listeners there are ([#2148](https://github.com/mattgodbolt/jsbeeb/issues/2148)) ([8dec7c2](https://github.com/mattgodbolt/jsbeeb/commit/8dec7c2a731c4b3b0d22b723006638feea2f1fcf))

## [3.5.0](https://github.com/mattgodbolt/jsbeeb/compare/v3.4.0...v3.5.0) (2026-12-23)


### Features

* a MachineSession has the frame hook, video.onFrame, as a Beeb does ([#2141](https://github.com/mattgodbolt/jsbeeb/issues/2141)) ([202eead](https://github.com/mattgodbolt/jsbeeb/commit/202eeadf93899f73bacbdc417c04c5a01fb4f679))
* a page's own bundler builds jsbeeb/web and finds its ROMs, sounds and worklets without copying by hand ([#2142](https://github.com/mattgodbolt/jsbeeb/issues/2142)) ([49ee3e8](https://github.com/mattgodbolt/jsbeeb/commit/49ee3e8d18d8a2dd5b15dd2cb8dec7926d7ff842))


### Bug Fixes

* a short ADFS S disc saved as HFE loads back with its tracks where they were ([#2131](https://github.com/mattgodbolt/jsbeeb/issues/2131)) ([f068ba8](https://github.com/mattgodbolt/jsbeeb/commit/f068ba888e6e6d904e2ffa8fa451bf8df0ba6a5c))
* keep the sound chip's tone carriers in step with the CPU's cycles after a stall or a skip, without a click ([#2129](https://github.com/mattgodbolt/jsbeeb/issues/2129)) ([bb9ee95](https://github.com/mattgodbolt/jsbeeb/commit/bb9ee953a21deac72397be86f486b112a5eb999e))
* preserve video fieldCount in snapshots ([#2143](https://github.com/mattgodbolt/jsbeeb/issues/2143)) ([b3eee08](https://github.com/mattgodbolt/jsbeeb/commit/b3eee085fc163d5e50c8faf116e2640fed95977c))

## [3.4.0](https://github.com/mattgodbolt/jsbeeb/compare/v3.3.0...v3.4.0) (2026-12-14)


### Features

* a prebuilt jsbeeb/web bundle in the npm package, for pages that import it from a CDN ([#2120](https://github.com/mattgodbolt/jsbeeb/issues/2120)) ([8bc663d](https://github.com/mattgodbolt/jsbeeb/commit/8bc663ddf0a96e29c9fc2ee758b32c590fcfff40))
* media.saveDisc() gives back the disc in a drive ([#2119](https://github.com/mattgodbolt/jsbeeb/issues/2119)) ([0f3fb5f](https://github.com/mattgodbolt/jsbeeb/commit/0f3fb5f7c2b236c972f855c0630f6f382ac6b288))
* NoticeKind.unsavedChanges, and notices that leave out the site's buttons ([#2125](https://github.com/mattgodbolt/jsbeeb/issues/2125)) ([53b642a](https://github.com/mattgodbolt/jsbeeb/commit/53b642a6cb5425dd05f726be2d8c057e69360c85))


### Bug Fixes

* a browser or Google Drive reference with no source to serve it says so ([#2113](https://github.com/mattgodbolt/jsbeeb/issues/2113)) ([5155410](https://github.com/mattgodbolt/jsbeeb/commit/515541029eeb51d7b8c28dcbf1391fa6f062fb59))
* createBeeb refuses a station, sound output or drive tracks it cannot have ([#2124](https://github.com/mattgodbolt/jsbeeb/issues/2124)) ([82c4639](https://github.com/mattgodbolt/jsbeeb/commit/82c4639203c71dd404003cdc2dcfe37edf160084))
* setting video.crop on a destroyed machine leaves the canvas alone ([#2123](https://github.com/mattgodbolt/jsbeeb/issues/2123)) ([24b89d5](https://github.com/mattgodbolt/jsbeeb/commit/24b89d5f0ab212cb582fe6a26cf47b011a68c2a1))

## [3.3.0](https://github.com/mattgodbolt/jsbeeb/compare/v3.2.0...v3.3.0) (2026-12-13)


### Features

* loadWhileHidden, for a page whose machine should always wait while hidden ([#2112](https://github.com/mattgodbolt/jsbeeb/issues/2112)) ([861d68e](https://github.com/mattgodbolt/jsbeeb/commit/861d68ec82b440cfe958bd5bad13a4d833ef50e9))


### Bug Fixes

* the VIA panels show T2's counter as two bytes while T2 clocks the shift register ([#2110](https://github.com/mattgodbolt/jsbeeb/issues/2110)) ([73abee5](https://github.com/mattgodbolt/jsbeeb/commit/73abee5c10e010ed53f79eeb30b93788d7727013))

## [3.2.0](https://github.com/mattgodbolt/jsbeeb/compare/v3.1.0...v3.2.0) (2026-12-12)


### Features

* export firstStatement from jsbeeb/basic ([#2105](https://github.com/mattgodbolt/jsbeeb/issues/2105)) ([5f83fc9](https://github.com/mattgodbolt/jsbeeb/commit/5f83fc9a61311cc2a0cab8b0ba7b07cf1533c99d))


### Bug Fixes

* wait in a tab that opens hidden, leave muted sound suspended, and keep the next machine's canvas ([#2108](https://github.com/mattgodbolt/jsbeeb/issues/2108)) ([d7a126d](https://github.com/mattgodbolt/jsbeeb/commit/d7a126d911885cb51f80bd0e4a4d3444bcb07ed6))

## [3.1.0](https://github.com/mattgodbolt/jsbeeb/compare/v3.0.0...v3.1.0) (2026-12-12)


### Features

* jsbeeb/basic and jsbeeb/keymap, and more from jsbeeb ([e12e545](https://github.com/mattgodbolt/jsbeeb/commit/e12e545d20d8bd1c010e2b761fcde47b39fdc7f4))
* list Rich Talbot-Watkins's Inertia among the GitHub discs ([#2100](https://github.com/mattgodbolt/jsbeeb/issues/2100)) ([f31130c](https://github.com/mattgodbolt/jsbeeb/commit/f31130cee1648f90edcf35f229e6885a780f3263))
* memory, debug, video and sound on Beeb and MachineSession ([#2102](https://github.com/mattgodbolt/jsbeeb/issues/2102)) ([348c2f5](https://github.com/mattgodbolt/jsbeeb/commit/348c2f5835a180e806953cdaeebb43b96f4e48b4))


### Bug Fixes

* a slow machine's emulation leaves the page time to respond ([#2103](https://github.com/mattgodbolt/jsbeeb/issues/2103)) ([e55e020](https://github.com/mattgodbolt/jsbeeb/commit/e55e020398b5feda539de9dc5bdde229fb096820))
* MachineSession's keyboard and media do what the docs say, and reset takes { hard } ([#2097](https://github.com/mattgodbolt/jsbeeb/issues/2097)) ([c7c703d](https://github.com/mattgodbolt/jsbeeb/commit/c7c703d4004224c90e5dd1f541ca9e5e43a29630))

## [3.0.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.31.0...v3.0.0) (2026-12-12)


### ⚠ BREAKING CHANGES

* `MachineSession` throws on an option it does not know, where it used to ignore it. A caller passing a misspelt or unforwarded name (`hasMusic5000`, say) must drop it.

### Features

* a Beeb dispatches an error event when the emulator throws, and destroy() shuts the machine down completely ([#2061](https://github.com/mattgodbolt/jsbeeb/issues/2061)) ([2c59f1b](https://github.com/mattgodbolt/jsbeeb/commit/2c59f1bdeed8ae628889752c2fe74290fc29b254))
* a Beeb takes a screenshot of its last whole frame, and tells a frame hook of each frame it paints ([#2075](https://github.com/mattgodbolt/jsbeeb/issues/2075)) ([5dabd0b](https://github.com/mattgodbolt/jsbeeb/commit/5dabd0b18624d2a5e4d4217da740cba5f1e0d4eb))
* a Beeb's keyboard facet and focus(), with keepKeys, keepShortcuts and gamepads options ([#2064](https://github.com/mattgodbolt/jsbeeb/issues/2064)) ([f5dc0d0](https://github.com/mattgodbolt/jsbeeb/commit/f5dc0d0a5478fa3cbef8ae72539db14eb17ece18))
* a Beeb's media facet loads and ejects discs, tapes and BASIC, rejecting where a load fails ([#2071](https://github.com/mattgodbolt/jsbeeb/issues/2071)) ([5340fe8](https://github.com/mattgodbolt/jsbeeb/commit/5340fe828d13786a54eeba724dfeb3b311f319f1))
* createBeeb builds, loads, boots and starts a BBC Micro on a canvas, and jsbeeb/web is kept ([#2078](https://github.com/mattgodbolt/jsbeeb/issues/2078)) ([174d8d8](https://github.com/mattgodbolt/jsbeeb/commit/174d8d8d1f5b660d7fbd0b3a3593f415d72edc58))
* machines can share a BeebAudio from createAudio(), and one that is their own closes with them ([#2074](https://github.com/mattgodbolt/jsbeeb/issues/2074)) ([133716c](https://github.com/mattgodbolt/jsbeeb/commit/133716ce79dcbe00eae1390d88f569a7ace4ad50))
* MachineSession exposes its model, co-processor and clock speed, accepts a fittings group, and rejects unknown options ([#2068](https://github.com/mattgodbolt/jsbeeb/issues/2068)) ([c23ebad](https://github.com/mattgodbolt/jsbeeb/commit/c23ebadfda3929f4a7fcc4b5c2fad962b25214e4))
* MachineSession gets keyboard and media facets, like the web Beeb's ([#2066](https://github.com/mattgodbolt/jsbeeb/issues/2066)) ([b67b101](https://github.com/mattgodbolt/jsbeeb/commit/b67b101fe9daf3cef9f20ffdf1a295cabeb7e554))
* MachineSession refuses to restore a state saved with different fittings ([#2069](https://github.com/mattgodbolt/jsbeeb/issues/2069)) ([c25f419](https://github.com/mattgodbolt/jsbeeb/commit/c25f4192a5f73cbfd568d5c50fa74fc93dc9ce22))
* MachineSession saves the Atom too, and reads and writes the page's save files ([#2067](https://github.com/mattgodbolt/jsbeeb/issues/2067)) ([c004966](https://github.com/mattgodbolt/jsbeeb/commit/c0049667563ae8e1c7cc29b6314fc042c3fdf118))


### Bug Fixes

* a Master's sideways ROM of zeros no longer reads as an empty socket ([#2091](https://github.com/mattgodbolt/jsbeeb/issues/2091)) ([e24cbb4](https://github.com/mattgodbolt/jsbeeb/commit/e24cbb44293bb6710996849c3b8629ec73d64676))
* a sideways ROM over 16K is refused, and a 4K or 8K one repeats through its bank ([#2086](https://github.com/mattgodbolt/jsbeeb/issues/2086)) ([2d419d3](https://github.com/mattgodbolt/jsbeeb/commit/2d419d32076864540a12f577a062e9a504b2bd54))
* MachineSession can load back a save file of a disc loaded from a ../ path ([#2092](https://github.com/mattgodbolt/jsbeeb/issues/2092)) ([7a932f9](https://github.com/mattgodbolt/jsbeeb/commit/7a932f9125077173a236a671ef4dae4236e18d10))

## [2.31.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.30.0...v2.31.0) (2026-12-08)


### Features

* buildMachine returns a Beeb, whose start, snapshot and restore are now initialise, saveSnapshot and loadSnapshot ([#2058](https://github.com/mattgodbolt/jsbeeb/issues/2058)) ([9389a9a](https://github.com/mattgodbolt/jsbeeb/commit/9389a9a4f7fd86f82e0ce3cb564fc17579e4e47a))
* MachineSession boots an OS image of the caller's, waiting at its idle address ([#2084](https://github.com/mattgodbolt/jsbeeb/issues/2084)) ([a47a8b1](https://github.com/mattgodbolt/jsbeeb/commit/a47a8b18d9aa35f13257c1bf7acabe9cd37cad31))


### Bug Fixes

* a ROM named for a bank goes in before the fittings' ROMs, which fit around it ([#2085](https://github.com/mattgodbolt/jsbeeb/issues/2085)) ([025d23a](https://github.com/mattgodbolt/jsbeeb/commit/025d23aee67c9781935e92146604eb9001e758ec))
* a save from a page with no sound chip restores where there is one ([#2073](https://github.com/mattgodbolt/jsbeeb/issues/2073)) ([b294d7d](https://github.com/mattgodbolt/jsbeeb/commit/b294d7d28d524bb72587e7c32661534f6be6164a))

## [2.30.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.29.0...v2.30.0) (2026-12-07)


### Features

* a machine that takes a co-processor can be fitted with either one ([#2050](https://github.com/mattgodbolt/jsbeeb/issues/2050)) ([5faca6d](https://github.com/mattgodbolt/jsbeeb/commit/5faca6db10f66a5e678cc0e8238f1529a8576e5a))
* a Master's CMOS and a Compact's EEPROM can start with chosen bytes ([#2049](https://github.com/mattgodbolt/jsbeeb/issues/2049)) ([73d0a98](https://github.com/mattgodbolt/jsbeeb/commit/73d0a9868113b4af872fba20017e1ddeafcf639b))
* displayedArea() says whether the area is teletext, and when it is null ([#2040](https://github.com/mattgodbolt/jsbeeb/issues/2040)) ([1fb34b9](https://github.com/mattgodbolt/jsbeeb/commit/1fb34b99bf73a4a4ead1e3ebcd4513ddf81a94c4))
* each machine has its own keymap ([#2052](https://github.com/mattgodbolt/jsbeeb/issues/2052)) ([2bd9dc0](https://github.com/mattgodbolt/jsbeeb/commit/2bd9dc0e74605e5d64b8630610aea8ea36948a77))
* Typist.type() returns a promise of the typing's end ([#2048](https://github.com/mattgodbolt/jsbeeb/issues/2048)) ([5c58b3b](https://github.com/mattgodbolt/jsbeeb/commit/5c58b3b65003b3e7ab1f28ebfbd76c6cd32158e1))


### Bug Fixes

* a broken ROM file's error names the ROM and where it came from ([#2039](https://github.com/mattgodbolt/jsbeeb/issues/2039)) ([33c525f](https://github.com/mattgodbolt/jsbeeb/commit/33c525f4ed7eace4b2f41ed5f8a05c3a1af2d667))
* a GP. parameter naming an inherited property is not a machine key ([#2055](https://github.com/mattgodbolt/jsbeeb/issues/2055)) ([87113ed](https://github.com/mattgodbolt/jsbeeb/commit/87113ed59de24f4eeb6e03ff85ec2be13bf48f3e))
* a sideways ROM that is an HTML page is rejected, not fitted ([#2045](https://github.com/mattgodbolt/jsbeeb/issues/2045)) ([ef9b033](https://github.com/mattgodbolt/jsbeeb/commit/ef9b033ac872e617d44bde89a1ffcead99a70daf))
* AudioHandler's onAudioState and onNotice default to doing nothing ([#2038](https://github.com/mattgodbolt/jsbeeb/issues/2038)) ([b219820](https://github.com/mattgodbolt/jsbeeb/commit/b21982040c9a334b8e9016005404587bd536ed35))
* b-em import skips the keyboard DIP byte before the co-processor's name ([#2056](https://github.com/mattgodbolt/jsbeeb/issues/2056)) ([5aee006](https://github.com/mattgodbolt/jsbeeb/commit/5aee00689dfdeef825b43cb3e0f7222eb6030edb))
* building a canvas no longer logs to the console ([#2041](https://github.com/mattgodbolt/jsbeeb/issues/2041)) ([f13fcac](https://github.com/mattgodbolt/jsbeeb/commit/f13fcac3f2a8995cd0b0b8fae080ad945d071d40))
* LoadFailureEvent's type is mediaerror, apart from the DOM's error ([#2044](https://github.com/mattgodbolt/jsbeeb/issues/2044)) ([81820d1](https://github.com/mattgodbolt/jsbeeb/commit/81820d1b32664f9b06200478cf913b2ef70cf22d))
* moving the pointer over the screen no longer takes an embedded machine's keys away ([#2047](https://github.com/mattgodbolt/jsbeeb/issues/2047)) ([4bb342a](https://github.com/mattgodbolt/jsbeeb/commit/4bb342af81bb2875d8a0e0230381a4566c2955b6))

## [2.29.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.28.3...v2.29.0) (2026-12-07)


### Features

* a jsbeeb/web entry, experimental until createBeeb ([#2031](https://github.com/mattgodbolt/jsbeeb/issues/2031)) ([d6e6b15](https://github.com/mattgodbolt/jsbeeb/commit/d6e6b15ce2b8bea9633db820131e1e5e002af236))
* a Master Compact model, with its EEPROM, joystick, mouse, keyboard ([e569092](https://github.com/mattgodbolt/jsbeeb/commit/e5690925484c2ac14ea4e082de41ecabcd226b56))
* a Master Compact model, with its EEPROM, joystick, mouse, keyboard and sound board ([#2015](https://github.com/mattgodbolt/jsbeeb/issues/2015)) ([e569092](https://github.com/mattgodbolt/jsbeeb/commit/e5690925484c2ac14ea4e082de41ecabcd226b56))
* drop ordinary files onto a drive to put them on a DFS disc ([#1992](https://github.com/mattgodbolt/jsbeeb/issues/1992)) ([d485fb4](https://github.com/mattgodbolt/jsbeeb/commit/d485fb4d3931c6acbcd5e3f2e4472f0edaf08ddb))
* list Eben Upton's Kestrelkeep among the GitHub discs ([#1998](https://github.com/mattgodbolt/jsbeeb/issues/1998)) ([320a60b](https://github.com/mattgodbolt/jsbeeb/commit/320a60b43a9fcc733a0a24ad537f53fc2119547b))
* MachineSession saves and loads the page's snapshot files ([#1986](https://github.com/mattgodbolt/jsbeeb/issues/1986)) ([4aeb872](https://github.com/mattgodbolt/jsbeeb/commit/4aeb872e0b32b589946aefc369f42b19a5df119f))
* open ordinary files from the media window's footer as a drop does ([#1997](https://github.com/mattgodbolt/jsbeeb/issues/1997)) ([1301969](https://github.com/mattgodbolt/jsbeeb/commit/13019692d4b1dc84eecdec15e764bbe61948906a))
* Video says where the 6845's displayed area lands in the framebuffer ([#2032](https://github.com/mattgodbolt/jsbeeb/issues/2032)) ([8fb2005](https://github.com/mattgodbolt/jsbeeb/commit/8fb200598861cc85462e5164ef21769f56beb382))


### Bug Fixes

* a shared-session guest's media slots follow the blank discs its restore puts in ([#1982](https://github.com/mattgodbolt/jsbeeb/issues/1982)) ([36d850e](https://github.com/mattgodbolt/jsbeeb/commit/36d850e24931a4f58dfd320e14a2c8cff2b30d13))
* check the PAL composite shader's FIR coefficients in ([#2021](https://github.com/mattgodbolt/jsbeeb/issues/2021)) ([1cf9ff3](https://github.com/mattgodbolt/jsbeeb/commit/1cf9ff3371ca366306e04ba599969e71c2c5dc60))
* fit the fittings' ROMs in core, for Node sessions and the Atom, and let a rom= copy replace one ([#1978](https://github.com/mattgodbolt/jsbeeb/issues/1978)) ([58ae2d2](https://github.com/mattgodbolt/jsbeeb/commit/58ae2d2cd0c4d2f154b30b14d851548e262e6431))
* forget the displayed area before the paint that would report it ([#2033](https://github.com/mattgodbolt/jsbeeb/issues/2033)) ([c006f34](https://github.com/mattgodbolt/jsbeeb/commit/c006f342c80ae23a05f7cdba42b2b0b89a30c3fb))
* leave the key matrix out of Atom snapshots ([#2010](https://github.com/mattgodbolt/jsbeeb/issues/2010)) ([5e74d9e](https://github.com/mattgodbolt/jsbeeb/commit/5e74d9ef81d7437bd7a13d8447b1e8acd6110aa6))
* load .ads images as the ADFS S discs they are ([#2012](https://github.com/mattgodbolt/jsbeeb/issues/2012)) ([ff350c4](https://github.com/mattgodbolt/jsbeeb/commit/ff350c4e4c50ab7daed7a7348c5dab31c21aba71))
* the on-screen keyboard cancels a touchstart only when it can be cancelled ([#1972](https://github.com/mattgodbolt/jsbeeb/issues/1972)) ([e3af921](https://github.com/mattgodbolt/jsbeeb/commit/e3af9215acb2d9d5cf7402b5fad127682a12fe21))

## [2.28.3](https://github.com/mattgodbolt/jsbeeb/compare/v2.28.2...v2.28.3) (2026-12-04)


### Bug Fixes

* bestCanvas keeps the caller's canvas unless it opts in to a replacement ([#1959](https://github.com/mattgodbolt/jsbeeb/issues/1959)) ([80ddaf4](https://github.com/mattgodbolt/jsbeeb/commit/80ddaf45df538e61df350bca5923f92d9977e559))
* MachineSession.registers() reports the status register as a byte ([#1970](https://github.com/mattgodbolt/jsbeeb/issues/1970)) ([f66d8ea](https://github.com/mattgodbolt/jsbeeb/commit/f66d8eaad42901fcd2023c15af31fd8f583e3099))

## [2.28.2](https://github.com/mattgodbolt/jsbeeb/compare/v2.28.1...v2.28.2) (2026-11-29)


### Bug Fixes

* apply a setting in full when browser storage is full ([#1942](https://github.com/mattgodbolt/jsbeeb/issues/1942)) ([f95db48](https://github.com/mattgodbolt/jsbeeb/commit/f95db4815d73497466426b8a4762e52ebb86be82))

## [2.28.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.28.0...v2.28.1) (2026-11-27)


### Bug Fixes

* stop the microphone stream granted after the channel was turned off ([#1937](https://github.com/mattgodbolt/jsbeeb/issues/1937)) ([76796e6](https://github.com/mattgodbolt/jsbeeb/commit/76796e64079e64d9bc2fff4eb156b16997d74993))

## [2.28.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.27.0...v2.28.0) (2026-11-26)


### Features

* add a mute parameter for pages that show jsbeeb without sound ([#1934](https://github.com/mattgodbolt/jsbeeb/issues/1934)) ([9b71a42](https://github.com/mattgodbolt/jsbeeb/commit/9b71a42720d43c4bb08dd4b2b7b6a4cf89af4ab2))

## [2.27.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.26.1...v2.27.0) (2026-11-26)


### Features

* decay DRAM rows that neither the video nor the CPU refreshes ([#1882](https://github.com/mattgodbolt/jsbeeb/issues/1882)) ([949c2b5](https://github.com/mattgodbolt/jsbeeb/commit/949c2b50732326f52affc9bace6c35e1371f66a9))


### Bug Fixes

* make VideoNuLA colours' PAL chroma from each channel on or off ([#1881](https://github.com/mattgodbolt/jsbeeb/issues/1881)) ([26c561c](https://github.com/mattgodbolt/jsbeeb/commit/26c561cd28da174d0e3a82643e50a230821c3c41))

## [2.26.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.26.0...v2.26.1) (2026-11-26)


### Bug Fixes

* a drive or relay sound that fails to load leaves that sound silent instead of stopping jsbeeb starting ([#1921](https://github.com/mattgodbolt/jsbeeb/issues/1921)) ([23fc715](https://github.com/mattgodbolt/jsbeeb/commit/23fc7154aa4ce391c9e8ff875212fee2247154cf))
* count jsbeeb framed by another site, with a cookie partitioned by that site ([#1907](https://github.com/mattgodbolt/jsbeeb/issues/1907)) ([fbaedf4](https://github.com/mattgodbolt/jsbeeb/commit/fbaedf4f554ca66b47505f4361c04409f8b3a345))
* fall back to a 2D canvas on a fresh element when WebGL fails to set up ([#1920](https://github.com/mattgodbolt/jsbeeb/issues/1920)) ([ffccee6](https://github.com/mattgodbolt/jsbeeb/commit/ffccee6fbef03c73d3662fa77662cb60984e0396))
* give a framed jsbeeb the keyboard when its screen is clicked ([#1905](https://github.com/mattgodbolt/jsbeeb/issues/1905)) ([b5bf70d](https://github.com/mattgodbolt/jsbeeb/commit/b5bf70d6814affce35b1f543719793d539cea8fc))
* handle case-insensitive URL schemes ([#1929](https://github.com/mattgodbolt/jsbeeb/issues/1929)) ([df2b0c8](https://github.com/mattgodbolt/jsbeeb/commit/df2b0c8b5d2eae84932de0a828ed42af197e9e3d))
* keep a microphone channel from stopping the machine before access is granted ([#1919](https://github.com/mattgodbolt/jsbeeb/issues/1919)) ([23cf535](https://github.com/mattgodbolt/jsbeeb/commit/23cf53548d57ed92171c73c6a8223ed3f73ec7e3))
* prevent duplicate microphone permission requests ([#1931](https://github.com/mattgodbolt/jsbeeb/issues/1931)) ([74eaad6](https://github.com/mattgodbolt/jsbeeb/commit/74eaad690aad7b5ea4a40636b4c5479662236cf3)), closes [#1926](https://github.com/mattgodbolt/jsbeeb/issues/1926)
* remove obsolete keyboard layout storage lookup ([#1930](https://github.com/mattgodbolt/jsbeeb/issues/1930)) ([a1e4a1e](https://github.com/mattgodbolt/jsbeeb/commit/a1e4a1e84d197e368750f333bae6ba43993a82dc)), closes [#1925](https://github.com/mattgodbolt/jsbeeb/issues/1925)
* send media_load's source as media_source, not GA's reserved source ([#1903](https://github.com/mattgodbolt/jsbeeb/issues/1903)) ([689fcd8](https://github.com/mattgodbolt/jsbeeb/commit/689fcd8b605d7e6ab93127f47cc2de9e187df028))
* start when the browser refuses the page its storage ([#1922](https://github.com/mattgodbolt/jsbeeb/issues/1922)) ([0fc23ea](https://github.com/mattgodbolt/jsbeeb/commit/0fc23ea8f6d2a5496c02b72c809fa3c49b198eef))

## [2.26.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.25.0...v2.26.0) (2026-11-19)


### Features

* serve a folder as VDFS in Chromium browsers ([#1875](https://github.com/mattgodbolt/jsbeeb/issues/1875)) ([bec529e](https://github.com/mattgodbolt/jsbeeb/commit/bec529e0d6638040e106f1a3b7beacae79c180b1))
* serve a folder as VDFS in the desktop app ([#1874](https://github.com/mattgodbolt/jsbeeb/issues/1874)) ([534b1e0](https://github.com/mattgodbolt/jsbeeb/commit/534b1e0b913b790fcee1a4cbffb74591e931a5aa))
* VDFS, a filing system whose files are a host folder's, for Node ([#1873](https://github.com/mattgodbolt/jsbeeb/issues/1873)) ([b59866b](https://github.com/mattgodbolt/jsbeeb/commit/b59866b1d6e43959131b2819c16075beed268751))


### Bug Fixes

* raise a held IRQ while the Master's ACCCON IRR bit is set ([#1889](https://github.com/mattgodbolt/jsbeeb/issues/1889)) ([20101a0](https://github.com/mattgodbolt/jsbeeb/commit/20101a02fe635fc09e35127d34f334df4e9cfbd0))
* read the video's byte from an empty sideways socket on the Master ([#1894](https://github.com/mattgodbolt/jsbeeb/issues/1894)) ([1f7b9e5](https://github.com/mattgodbolt/jsbeeb/commit/1f7b9e58c1e1f2f155c849677a7fb043565ae8eb))
* stretch the Master's 1 MHz accesses by its own address map ([#1891](https://github.com/mattgodbolt/jsbeeb/issues/1891)) ([2e94ce5](https://github.com/mattgodbolt/jsbeeb/commit/2e94ce5d3a9d38c3246c88605bcfcded5c6d4bd3))

## [2.25.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.24.0...v2.25.0) (2026-11-18)


### Features

* read every emulated device's state without side effects ([#1893](https://github.com/mattgodbolt/jsbeeb/issues/1893)) ([a540506](https://github.com/mattgodbolt/jsbeeb/commit/a540506020bd88a364990bbd4b974488014ce213))

## [2.24.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.23.0...v2.24.0) (2026-11-18)


### Features

* read where a BASIC program can be waiting, in basic-state ([#1884](https://github.com/mattgodbolt/jsbeeb/issues/1884)) ([d3740c2](https://github.com/mattgodbolt/jsbeeb/commit/d3740c2256a4466cc613e38ca1294583d431977c))


### Bug Fixes

* offer an update only when the waiting worker is a different build from the page ([#1879](https://github.com/mattgodbolt/jsbeeb/issues/1879)) ([7644663](https://github.com/mattgodbolt/jsbeeb/commit/7644663f52e470a3a0719d6717ff43230075be88))

## [2.23.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.22.1...v2.23.0) (2026-11-17)


### Features

* read the error BASIC reported, its expression pointer and statement read from basic-state ([#1876](https://github.com/mattgodbolt/jsbeeb/issues/1876)) ([578d878](https://github.com/mattgodbolt/jsbeeb/commit/578d878fa2d02d7e610c366ff867716177c3a099))

## [2.22.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.22.0...v2.22.1) (2026-11-16)


### Bug Fixes

* count the TV's fields, not R6 hits, for the phosphor decay, frame skip and rewind preview ([#1854](https://github.com/mattgodbolt/jsbeeb/issues/1854)) ([caf6b63](https://github.com/mattgodbolt/jsbeeb/commit/caf6b635a56c069c98a92e4bdf92701105abbc75))
* end the 1770's READ ADDRESS 32 µs after its last ID byte ([#1853](https://github.com/mattgodbolt/jsbeeb/issues/1853)) ([94d724e](https://github.com/mattgodbolt/jsbeeb/commit/94d724ed0cd88371b5ae846bb986755e2373a795))
* end the 1770's READ ADDRESS, READ SECTOR and WRITE SECTOR the measured byte-times after their last DRQ ([#1860](https://github.com/mattgodbolt/jsbeeb/issues/1860)) ([dc30786](https://github.com/mattgodbolt/jsbeeb/commit/dc307869effc85b5956bb8a679a80cbaf4f47ac7))
* flip MA6, and MA7 on a Master's odd RA, for MA13 fetches with a 2 MHz bitmap ULA ([#1859](https://github.com/mattgodbolt/jsbeeb/issues/1859)) ([3296d3a](https://github.com/mattgodbolt/jsbeeb/commit/3296d3a32e289c2e674109fdd310996b6ea3d0d0))
* show ULA and R8 writes where a Master does, gate the SAA5050 on MA13, and count the clock-switch tick ([#1868](https://github.com/mattgodbolt/jsbeeb/issues/1868)) ([1440563](https://github.com/mattgodbolt/jsbeeb/commit/144056320e74c6638c63d82e07e9a6c5bfcedd06))
* show ULA palette and mode writes half a 2MHz cycle before the character written, in the 2MHz modes ([#1855](https://github.com/mattgodbolt/jsbeeb/issues/1855)) ([e2b5166](https://github.com/mattgodbolt/jsbeeb/commit/e2b5166b6517e9e9631eaa59ed706579743120a8))

## [2.22.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.21.1...v2.22.0) (2026-11-15)


### Features

* a Call stack panel in the debugger, found by replaying the history ([#1822](https://github.com/mattgodbolt/jsbeeb/issues/1822)) ([7840da9](https://github.com/mattgodbolt/jsbeeb/commit/7840da9d2125b5017d855f7193a756f2ad8b0fe9))
* a Trace panel of the instructions run before a stop, from a forward replay of the history ([#1818](https://github.com/mattgodbolt/jsbeeb/issues/1818)) ([e7ba986](https://github.com/mattgodbolt/jsbeeb/commit/e7ba98613977b87d1601edd0793e947cb2fc2322))
* emulate the AMX mouse on the user port ([#1844](https://github.com/mattgodbolt/jsbeeb/issues/1844)) ([0506adb](https://github.com/mattgodbolt/jsbeeb/commit/0506adbe2824917d0971805b9dbde005215abb9e))
* list games and works in progress by Matt, Rich, Kieran, Eben and the Bitshifters among the GitHub discs ([#1830](https://github.com/mattgodbolt/jsbeeb/issues/1830)) ([6491bb4](https://github.com/mattgodbolt/jsbeeb/commit/6491bb46a467706ef526a96bf87fa307a0f00f48))
* offer the on-screen keyboard, closed, where a touch screen sits beside a trackpad ([#1834](https://github.com/mattgodbolt/jsbeeb/issues/1834)) ([7bc75a1](https://github.com/mattgodbolt/jsbeeb/commit/7bc75a1bd4225de948b9eb9ecc3462a50c9346fe))
* rewind is a floating window, raised over the others, with its keys in Help ([#1820](https://github.com/mattgodbolt/jsbeeb/issues/1820)) ([7f19df6](https://github.com/mattgodbolt/jsbeeb/commit/7f19df6393a62fd39fa0c800dfbc5c9bf768de67))
* right-click the stopped screen to find who wrote the byte drawn there ([#1817](https://github.com/mattgodbolt/jsbeeb/issues/1817)) ([0540da6](https://github.com/mattgodbolt/jsbeeb/commit/0540da66060fe8beb74ea728bf90900b0a49b131))


### Bug Fixes

* a "Go back here" button commits rewind, so it works without a keyboard ([#1815](https://github.com/mattgodbolt/jsbeeb/issues/1815)) ([836f36f](https://github.com/mattgodbolt/jsbeeb/commit/836f36fc4355d244843fc310cd22d604f3d04e17))
* emulate the 6522 VIA shift register ([#1841](https://github.com/mattgodbolt/jsbeeb/issues/1841)) ([1b5cb8e](https://github.com/mattgodbolt/jsbeeb/commit/1b5cb8e6ae8e02184c19f94e30b6694ba2cbd69a))
* map the serial ULA's rate fields to the baud rates the OS sets ([#1851](https://github.com/mattgodbolt/jsbeeb/issues/1851)) ([a7c536c](https://github.com/mattgodbolt/jsbeeb/commit/a7c536c42243bdce11bfaf7ad9fc435419a58a0f))
* replays send the host none of the sound they re-run ([#1814](https://github.com/mattgodbolt/jsbeeb/issues/1814)) ([3046bf1](https://github.com/mattgodbolt/jsbeeb/commit/3046bf1d90398990ada2f33db0058970a0227021))
* rewind keeps step back's history, and going back forgets the seconds after it ([#1819](https://github.com/mattgodbolt/jsbeeb/issues/1819)) ([1435057](https://github.com/mattgodbolt/jsbeeb/commit/14350571695e2f7f33a642bf1537ad1aa2934552))
* Soundspace's touchscreen, with the Touchtech 501's multiple mode ([#1843](https://github.com/mattgodbolt/jsbeeb/issues/1843)) ([4098a08](https://github.com/mattgodbolt/jsbeeb/commit/4098a0804a5c56b81275fe41a6b764fffb156a44))
* the Music 5000's registers read as the empty bus, as the real card's do ([#1842](https://github.com/mattgodbolt/jsbeeb/issues/1842)) ([9a7b4a9](https://github.com/mattgodbolt/jsbeeb/commit/9a7b4a9f4ab89a9b380a005ec90b9e1fa50fc880))
* who wrote searches the byte the memory or disassembly panel's view shows ([#1826](https://github.com/mattgodbolt/jsbeeb/issues/1826)) ([b7b09c0](https://github.com/mattgodbolt/jsbeeb/commit/b7b09c06e0a33914ed6edfd99947b0ecc31d1863))

## [2.21.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.21.0...v2.21.1) (2026-11-10)


### Bug Fixes

* AudioHandler keeps no chip events once its audio could not be set up ([#1827](https://github.com/mattgodbolt/jsbeeb/issues/1827)) ([84b601a](https://github.com/mattgodbolt/jsbeeb/commit/84b601a9f298ede6b4a95e62df5ff8f0f4cea3f2))

## [2.21.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.20.0...v2.21.0) (2026-11-10)


### Features

* AudioHandler needs no warning node, and queues no events for a suspended worklet ([#1824](https://github.com/mattgodbolt/jsbeeb/issues/1824)) ([2d6b3dd](https://github.com/mattgodbolt/jsbeeb/commit/2d6b3ddb459dabe487a18a066553295a2ab9218b))


### Bug Fixes

* Alt-W now closes rewind as well as opening it, and the harmless shortcuts work while it is open ([#1816](https://github.com/mattgodbolt/jsbeeb/issues/1816)) ([5e541c3](https://github.com/mattgodbolt/jsbeeb/commit/5e541c3de04b7ea00bcfbae0be6a1bf2b2446649))

## [2.20.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.19.1...v2.20.0) (2026-11-08)


### Features

* installable app and offline shell via a web manifest and service worker, with display-mode analytics ([#1812](https://github.com/mattgodbolt/jsbeeb/issues/1812)) ([ba79c8f](https://github.com/mattgodbolt/jsbeeb/commit/ba79c8fd0322432efb6da4056a4bdcda78b63463))
* redraw the owl as a vector and render every icon from it ([#1808](https://github.com/mattgodbolt/jsbeeb/issues/1808)) ([a24fa97](https://github.com/mattgodbolt/jsbeeb/commit/a24fa978ebb35047f3e27776087bdaedfffdba65))

## [2.19.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.19.0...v2.19.1) (2026-11-08)


### Bug Fixes

* the Atom's snapshot no longer carries whether a paste holds the keyboard ([#1805](https://github.com/mattgodbolt/jsbeeb/issues/1805)) ([f759a1d](https://github.com/mattgodbolt/jsbeeb/commit/f759a1d5fcd9d2d59e5e2fd38366f108f5a6770f))
* typed keys go in between instructions, so step back replays across a paste ([#1799](https://github.com/mattgodbolt/jsbeeb/issues/1799)) ([ca08d28](https://github.com/mattgodbolt/jsbeeb/commit/ca08d283e361cd3de825b373c8377b014503f550))

## [2.19.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.18.0...v2.19.0) (2026-11-02)


### Features

* MachineSession keeps a replay history, for step back, back out, reverse continue and who wrote ([#1801](https://github.com/mattgodbolt/jsbeeb/issues/1801)) ([c6ac720](https://github.com/mattgodbolt/jsbeeb/commit/c6ac7200d284376768458a993285192aa4d477f2))


### Bug Fixes

* step back out says at once that an empty stack has no call to go back to ([#1797](https://github.com/mattgodbolt/jsbeeb/issues/1797)) ([eba9894](https://github.com/mattgodbolt/jsbeeb/commit/eba98949fa9be70fd54198933ba7abe230ba4827))

## [2.18.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.17.1...v2.18.0) (2026-11-01)


### Features

* a game pad for the phone keyboard, beside the picture in landscape and a layer upright ([#1790](https://github.com/mattgodbolt/jsbeeb/issues/1790)) ([06a8cad](https://github.com/mattgodbolt/jsbeeb/commit/06a8cad29ba1540e57594b656f7b4f8ffc9b2b1e))
* find who last wrote a byte, from the debugger's memory menu ([#1787](https://github.com/mattgodbolt/jsbeeb/issues/1787)) ([3469a87](https://github.com/mattgodbolt/jsbeeb/commit/3469a87e9b0623d07a724269e32d541b2ce2db54))
* reverse continue to the previous breakpoint or watch hit ([#1788](https://github.com/mattgodbolt/jsbeeb/issues/1788)) ([a7c6f24](https://github.com/mattgodbolt/jsbeeb/commit/a7c6f2471787e438cf6d803a5ef350cdf5d69474))
* step back out, to the call or interrupt that entered the current routine ([#1786](https://github.com/mattgodbolt/jsbeeb/issues/1786)) ([db85858](https://github.com/mattgodbolt/jsbeeb/commit/db85858fc29beaf9e4972cfcbb7a24e2d6661226))


### Bug Fixes

* an Atom paste keeps its first key when it follows another, and the step-back test waits for its key ([#1785](https://github.com/mattgodbolt/jsbeeb/issues/1785)) ([73e3e39](https://github.com/mattgodbolt/jsbeeb/commit/73e3e39449d05e139185c9a1f9822c2da3bbf829))
* Atom snapshots hold the MMC card's files, so a rewind or restore undoes the Atom's writes ([#1781](https://github.com/mattgodbolt/jsbeeb/issues/1781)) ([df4457e](https://github.com/mattgodbolt/jsbeeb/commit/df4457e65c233aef94515ec80c134a07db0c1c60))
* GP. directions remap the gamepad's D-pad, and GP.FIRE leaves it and Start alone ([#1792](https://github.com/mattgodbolt/jsbeeb/issues/1792)) ([178031e](https://github.com/mattgodbolt/jsbeeb/commit/178031ec9e7420a0965981f7f7877df35886fe0c))

## [2.17.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.17.0...v2.17.1) (2026-10-31)


### Bug Fixes

* Master snapshots hold the CMOS settings and clock, so a replay cannot change them ([#1777](https://github.com/mattgodbolt/jsbeeb/issues/1777)) ([84efe9f](https://github.com/mattgodbolt/jsbeeb/commit/84efe9f06d6a0345b6a66803922c7b66037dd7de))
* the Master's CMOS store holds the chip's full 64 bytes ([#1776](https://github.com/mattgodbolt/jsbeeb/issues/1776)) ([be0d65c](https://github.com/mattgodbolt/jsbeeb/commit/be0d65c91c321151d105bc2bc1c97d902b3d9226))

## [2.17.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.16.1...v2.17.0) (2026-10-31)


### Features

* step back one instruction, or back over a call, in the debugger ([#1762](https://github.com/mattgodbolt/jsbeeb/issues/1762)) ([f4dc1f4](https://github.com/mattgodbolt/jsbeeb/commit/f4dc1f4aa83f5073ebc40bec2fc131579cfa05e5))


### Bug Fixes

* an Atom or Master restored from its own snapshot runs on as it did ([#1758](https://github.com/mattgodbolt/jsbeeb/issues/1758)) ([ad6ff12](https://github.com/mattgodbolt/jsbeeb/commit/ad6ff12730f74301920dccef19974faa37cbf188))
* hold the WD1770's mark detector in a BitWindow64, not a BigInt ([#1754](https://github.com/mattgodbolt/jsbeeb/issues/1754)) ([aa790a2](https://github.com/mattgodbolt/jsbeeb/commit/aa790a2a975926bf782a6bc816eec4930147f595))
* imported B-em and UEF snapshots keep the hardware screen wrap ([#1775](https://github.com/mattgodbolt/jsbeeb/issues/1775)) ([5a025ba](https://github.com/mattgodbolt/jsbeeb/commit/5a025ba0369ffd21ada65989c35ca68abb96c6e0))
* replays send the host nothing the printer or speech already had ([#1767](https://github.com/mattgodbolt/jsbeeb/issues/1767)) ([0dc15ec](https://github.com/mattgodbolt/jsbeeb/commit/0dc15ec6181307e68ed1ad5346aeaf3babb8f85c))
* save the Atom's MMC interface in snapshots ([#1760](https://github.com/mattgodbolt/jsbeeb/issues/1760)) ([d3c3ac7](https://github.com/mattgodbolt/jsbeeb/commit/d3c3ac7185f781be8ce13da80d78dfbb76b35906))
* save the Master's CMOS bus in snapshots, and make no write as one restores ([#1770](https://github.com/mattgodbolt/jsbeeb/issues/1770)) ([d33cc24](https://github.com/mattgodbolt/jsbeeb/commit/d33cc245d05ba66a124001ef0ac3c1ab14ff39fe))
* stop iOS selecting the page when an on-screen key is held ([#1751](https://github.com/mattgodbolt/jsbeeb/issues/1751)) ([32f6235](https://github.com/mattgodbolt/jsbeeb/commit/32f623567b89790886d8692e837bb9f8d7dfcd5d))

## [2.16.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.16.0...v2.16.1) (2026-10-31)


### Bug Fixes

* latch the joystick fire buttons once a frame, and hold them released in a shared session ([#1746](https://github.com/mattgodbolt/jsbeeb/issues/1746)) ([681c404](https://github.com/mattgodbolt/jsbeeb/commit/681c404b3fc7a561710ed2189ef718470a344228))

## [2.16.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.15.0...v2.16.0) (2026-10-31)


### Features

* a disc report in the surface panel, load notes in the drive bay, and disc chatter cut to failures ([#1694](https://github.com/mattgodbolt/jsbeeb/issues/1694)) ([6bf25e7](https://github.com/mattgodbolt/jsbeeb/commit/6bf25e79cd0328917c5b28b02e23c23592fdc493))


### Bug Fixes

* derive the caps and shift lock lights from IC32 ([#1742](https://github.com/mattgodbolt/jsbeeb/issues/1742)) ([e2e30ad](https://github.com/mattgodbolt/jsbeeb/commit/e2e30ad96c32e3c99c2ce81275c4014c9a0e5344))
* draw the on-screen keyboard's slashed zero at the size of Gorton's other digits ([#1693](https://github.com/mattgodbolt/jsbeeb/issues/1693)) ([67ef9d2](https://github.com/mattgodbolt/jsbeeb/commit/67ef9d207737ebd2077a80af356e998419070072))
* give the Atom's gaming layout a DELETE key and bind Backspace and Delete once per layout ([#1740](https://github.com/mattgodbolt/jsbeeb/issues/1740)) ([2f1fa80](https://github.com/mattgodbolt/jsbeeb/commit/2f1fa80e00b93a2b7b31ce47dfcdd295747df0ec))
* move the disassembly cursor to the new PC when a reset or a state change moves the stopped machine ([#1701](https://github.com/mattgodbolt/jsbeeb/issues/1701)) ([f96e600](https://github.com/mattgodbolt/jsbeeb/commit/f96e6000a8b3e6430115a5956c070a111c93d9ea))
* offer discs, drive bays and drive lights only on machines with disc drives ([#1719](https://github.com/mattgodbolt/jsbeeb/issues/1719)) ([2c8f76a](https://github.com/mattgodbolt/jsbeeb/commit/2c8f76a7c91f6a8adffc06f912f30963dfb39d3f))
* print JMP (abs,X) with an uppercase X on the 65C02 and 65C12 ([#1710](https://github.com/mattgodbolt/jsbeeb/issues/1710)) ([d0d6620](https://github.com/mattgodbolt/jsbeeb/commit/d0d6620a9abb15d858d26611fe2859e15dc2b39c))
* read console memory dumps and the processor's string readers without side effects ([#1700](https://github.com/mattgodbolt/jsbeeb/issues/1700)) ([921b93c](https://github.com/mattgodbolt/jsbeeb/commit/921b93c820bb3d3886a9daf3aa7313af826fd143))
* redraw the panels that follow the machine after a soft reset while it is stopped ([#1702](https://github.com/mattgodbolt/jsbeeb/issues/1702)) ([2a65aac](https://github.com/mattgodbolt/jsbeeb/commit/2a65aacd65c08d80284da9ffc3cee660b0a2768e))
* redraw the System VIA panel when a key is released while the machine is stopped ([#1705](https://github.com/mattgodbolt/jsbeeb/issues/1705)) ([6a942ce](https://github.com/mattgodbolt/jsbeeb/commit/6a942ce5a365d038f6882839a4efca31fd39a0e3))
* say on an Atom that Enter loads a disc, and do not reset it ([#1743](https://github.com/mattgodbolt/jsbeeb/issues/1743)) ([bcd763b](https://github.com/mattgodbolt/jsbeeb/commit/bcd763b8bf0b39ec8c347dc3135a9994c6d09210))
* start an Atom with no default disc in drive 0 ([#1739](https://github.com/mattgodbolt/jsbeeb/issues/1739)) ([7362305](https://github.com/mattgodbolt/jsbeeb/commit/7362305b7934276ea7567df691b4d153574a5ba3))

## [2.15.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.14.0...v2.15.0) (2026-10-30)


### Features

* group the Debug menu's panels under CPU, Hardware and Software, each sorted by title ([#1685](https://github.com/mattgodbolt/jsbeeb/issues/1685)) ([47180d0](https://github.com/mattgodbolt/jsbeeb/commit/47180d0084290f2c862ca7d0818c042b66ac0836))
* special stops: BRK, undocumented opcodes, IRQ and NMI entry, vsync and raster lines ([#1690](https://github.com/mattgodbolt/jsbeeb/issues/1690)) ([7d4c384](https://github.com/mattgodbolt/jsbeeb/commit/7d4c38477af8ff47c9472822e6d8f4f9a888045e))
* the disc controller panel's log spells out commands and results, logs the drives, and replaces the URL flags ([#1688](https://github.com/mattgodbolt/jsbeeb/issues/1688)) ([0fc95f0](https://github.com/mattgodbolt/jsbeeb/commit/0fc95f0c0a54b71315a7066e9090a6be8c1b7a6e))


### Bug Fixes

* close the on-screen keyboard's gap between f and the number on Android ([#1691](https://github.com/mattgodbolt/jsbeeb/issues/1691)) ([2f12f86](https://github.com/mattgodbolt/jsbeeb/commit/2f12f86768e5ed68876b224c2cdd0d0d7a9c69e0))

## [2.14.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.13.0...v2.14.0) (2026-10-30)


### Features

* a BASIC panel showing BASIC's memory, the line running and its variables, with run to a line and step a statement ([#1670](https://github.com/mattgodbolt/jsbeeb/issues/1670)) ([d2c9645](https://github.com/mattgodbolt/jsbeeb/commit/d2c96458601efeb2aa4ea91c88d8279bf14b960c))
* a Breakpoints panel listing every breakpoint, remembered between visits ([#1674](https://github.com/mattgodbolt/jsbeeb/issues/1674)) ([8f02ff3](https://github.com/mattgodbolt/jsbeeb/commit/8f02ff373fc9ea6daef7f5d73c5e3b2d35c1e3fa))
* a paging and ROM panel, and a bank override on the memory and disassembly panels ([#1669](https://github.com/mattgodbolt/jsbeeb/issues/1669)) ([1353d2d](https://github.com/mattgodbolt/jsbeeb/commit/1353d2d2fb5dceac37d96ae6e0bbad33e2aac9c0))
* one breakpoint model for the debugger, the console and MachineSession ([#1668](https://github.com/mattgodbolt/jsbeeb/issues/1668)) ([ba512b7](https://github.com/mattgodbolt/jsbeeb/commit/ba512b735ea2d4dc02cfbf7b624c3a164bc4aabe))
* the debugger says when the machine is stopped in a tight loop, and what it polls ([#1653](https://github.com/mattgodbolt/jsbeeb/issues/1653)) ([61eea49](https://github.com/mattgodbolt/jsbeeb/commit/61eea49ee8ef701eea2b943319bb14a18e930044))


### Bug Fixes

* a screen click shows the RAM the video is drawing from ([#1682](https://github.com/mattgodbolt/jsbeeb/issues/1682)) ([c85ae94](https://github.com/mattgodbolt/jsbeeb/commit/c85ae948e1ba49d91fb5307bd64a4175a420f127))
* rewind previews and thumbnails run past breakpoints and watches ([#1672](https://github.com/mattgodbolt/jsbeeb/issues/1672)) ([bed8e82](https://github.com/mattgodbolt/jsbeeb/commit/bed8e82ca915b3543ad04e76c853657b26cab07a))
* the label-file line names sideways banks in hex, as the paging panel does ([#1681](https://github.com/mattgodbolt/jsbeeb/issues/1681)) ([06a105a](https://github.com/mattgodbolt/jsbeeb/commit/06a105abbcd817ff6235186b108b1f6142d76fce))

## [2.13.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.12.1...v2.13.0) (2026-10-29)


### Features

* a click on the stopped screen opens the memory panel at the byte drawn there ([#1656](https://github.com/mattgodbolt/jsbeeb/issues/1656)) ([05e1724](https://github.com/mattgodbolt/jsbeeb/commit/05e17240ced7198ee231d2ff38fb96e47ebabfec))
* a decoded 6845 CRTC panel, replacing the debugger's raw Peripherals panel ([#1651](https://github.com/mattgodbolt/jsbeeb/issues/1651)) ([1d3ac50](https://github.com/mattgodbolt/jsbeeb/commit/1d3ac505a276626757a7a5cf858dac2e9c28242e))
* a decoded system VIA panel with the keyboard matrix ([#1594](https://github.com/mattgodbolt/jsbeeb/issues/1594)) ([c06dfef](https://github.com/mattgodbolt/jsbeeb/commit/c06dfef9807454d06e22492652f61e25dcb00bdb))
* a decoded user VIA panel, with debug panels that register themselves, share one refresh and one shell ([#1616](https://github.com/mattgodbolt/jsbeeb/issues/1616)) ([b6c4f0f](https://github.com/mattgodbolt/jsbeeb/commit/b6c4f0f7170e23e108198981767f1d560569af7c))
* a disc controller panel in the debugger, with the controller's log ([#1667](https://github.com/mattgodbolt/jsbeeb/issues/1667)) ([60eb284](https://github.com/mattgodbolt/jsbeeb/commit/60eb284c61e2fa59277d4f6093d9ab90c9949c36))
* a sound chip panel showing the SN76489 decoded, with channel mutes ([#1655](https://github.com/mattgodbolt/jsbeeb/issues/1655)) ([aa0a7d7](https://github.com/mattgodbolt/jsbeeb/commit/aa0a7d7b4f873aeec494b6be87a2cec7996a9aa8))
* a video ULA panel, with NuLA's palette when one is fitted ([#1650](https://github.com/mattgodbolt/jsbeeb/issues/1650)) ([b5eef26](https://github.com/mattgodbolt/jsbeeb/commit/b5eef26eaa8d8fa34da640184f6c44d34db054db))
* a watch can stop the machine when a write changes it, or makes it match a condition ([#1663](https://github.com/mattgodbolt/jsbeeb/issues/1663)) ([4885c84](https://github.com/mattgodbolt/jsbeeb/commit/4885c8483d213f4179ee1eb58cb891d3092d20d1))
* a wider disassembly panel gives its label column half the extra width ([#1634](https://github.com/mattgodbolt/jsbeeb/issues/1634)) ([01e86fe](https://github.com/mattgodbolt/jsbeeb/commit/01e86fe50890552b0fd198e9088dde0eb5e01d35))
* an on-screen BBC keyboard for phones ([#1602](https://github.com/mattgodbolt/jsbeeb/issues/1602)) ([2dbfacd](https://github.com/mattgodbolt/jsbeeb/commit/2dbfacd9043db2a2b5df0f76cfa82dd3f71449af))
* debugger run to cursor and step over a loop, with step over and out running the machine ([#1596](https://github.com/mattgodbolt/jsbeeb/issues/1596)) ([455f34a](https://github.com/mattgodbolt/jsbeeb/commit/455f34a6040be00acc1a1c35b563ffe3879e22dc))
* Help splits into tabs, its key tables made from the keys themselves ([#1654](https://github.com/mattgodbolt/jsbeeb/issues/1654)) ([aaf48f0](https://github.com/mattgodbolt/jsbeeb/commit/aaf48f0dad6a67f9b73a3a40270a720b84592500))
* let the no-audio-worklet warning be closed ([#1608](https://github.com/mattgodbolt/jsbeeb/issues/1608)) ([19d6cdd](https://github.com/mattgodbolt/jsbeeb/commit/19d6cdd0a9dfa8deb182e3683e589707ecf80080))
* load BeebAsm, VICE and b-em label files into the debugger ([#1657](https://github.com/mattgodbolt/jsbeeb/issues/1657)) ([17df455](https://github.com/mattgodbolt/jsbeeb/commit/17df455c14f5148b3d76f1f7330138bf598ad012))
* make the on-screen keyboard look like a real Model B's: Gorton legends, drawn f keys and arrows, and the real key colours ([#1615](https://github.com/mattgodbolt/jsbeeb/issues/1615)) ([83b92ac](https://github.com/mattgodbolt/jsbeeb/commit/83b92ac2e974a661ab22cf730d1c8b3511a099ef))
* note the SHEILA register an operand addresses in the disassembly ([#1593](https://github.com/mattgodbolt/jsbeeb/issues/1593)) ([c6df61c](https://github.com/mattgodbolt/jsbeeb/commit/c6df61cc085235f1e1b82c94feaea01341c2576f))
* remember where floating panels are put, and let them be resized ([#1599](https://github.com/mattgodbolt/jsbeeb/issues/1599)) ([2159ad9](https://github.com/mattgodbolt/jsbeeb/commit/2159ad90a93e1d03988d9e9d0a1ee177ca993983))
* save a range of memory to a file and edit bytes in place from the memory panel ([#1665](https://github.com/mattgodbolt/jsbeeb/issues/1665)) ([c8c3b9c](https://github.com/mattgodbolt/jsbeeb/commit/c8c3b9c37981e63e9fe98a77373e14ec9b261571))
* split the debugger into floating panels, with a toolbar, a Debug menu and keys owned by panels ([#1603](https://github.com/mattgodbolt/jsbeeb/issues/1603)) ([64806fc](https://github.com/mattgodbolt/jsbeeb/commit/64806fc819eb34dadd10ae4f9af1b3207664a8bd))
* the disassembly and memory panels show as many rows as fit their height ([#1618](https://github.com/mattgodbolt/jsbeeb/issues/1618)) ([9abe182](https://github.com/mattgodbolt/jsbeeb/commit/9abe182a07de06558ad97e37bf5c08d3e36592f8))
* the memory view shows 8, 16, 32 or more bytes a row as its panel widens ([#1639](https://github.com/mattgodbolt/jsbeeb/issues/1639)) ([b02658a](https://github.com/mattgodbolt/jsbeeb/commit/b02658ad9637f87a05abf8cfbc8e98c7e8314234))
* the registers panel shows a stopwatch and where the beam is, and the debugger runs to a line or the next vsync ([#1659](https://github.com/mattgodbolt/jsbeeb/issues/1659)) ([bc6e6bb](https://github.com/mattgodbolt/jsbeeb/commit/bc6e6bb2dc0ef07e286cd1d2b4b700bb2d35d688))


### Bug Fixes

* a debugger redraw while stopped no longer undoes a panel drag in progress ([#1621](https://github.com/mattgodbolt/jsbeeb/issues/1621)) ([b938dc4](https://github.com/mattgodbolt/jsbeeb/commit/b938dc440bb10fcb05d5f0d50661e5f2aa96781e))
* a gamepad on the Atom presses the Atom's keys, the Atom joystick keys by default ([#1642](https://github.com/mattgodbolt/jsbeeb/issues/1642)) ([3ef9727](https://github.com/mattgodbolt/jsbeeb/commit/3ef97271482c107d9e6df887a1b6a1fbb54fe6a5))
* a modal's late hidden event acts only on its own opening, not on a dialog shown during its backdrop's fade ([#1677](https://github.com/mattgodbolt/jsbeeb/issues/1677)) ([a7ad225](https://github.com/mattgodbolt/jsbeeb/commit/a7ad2251e3a9072057e9aeeb67651751693079d6))
* centre the disassembly's highlight in a resized panel, running or stepping ([#1638](https://github.com/mattgodbolt/jsbeeb/issues/1638)) ([7500a2d](https://github.com/mattgodbolt/jsbeeb/commit/7500a2dec2db09f4cad327227a50561e8a1c8311))
* decode the Model B's SHEILA mirrors for ROMSEL, INTOFF, INTON and the ADLC ([#1598](https://github.com/mattgodbolt/jsbeeb/issues/1598)) ([0dea4be](https://github.com/mattgodbolt/jsbeeb/commit/0dea4be9a2ef35c14c6b53afa1d6a769f07ac0d5))
* noise following tone 2 treats period 0 as 1024, as the tone does ([#1664](https://github.com/mattgodbolt/jsbeeb/issues/1664)) ([a773a5b](https://github.com/mattgodbolt/jsbeeb/commit/a773a5b435202d92dcec5b25f6868925c2a91f4a))
* on the Atom the gamepad also works the AtoMMC's joystick port ([#1649](https://github.com/mattgodbolt/jsbeeb/issues/1649)) ([4f2c7e2](https://github.com/mattgodbolt/jsbeeb/commit/4f2c7e28d793e64892c0016534cf00c3be7c9bd8))
* wrap the disassembly past $ffff to $0000 ([#1619](https://github.com/mattgodbolt/jsbeeb/issues/1619)) ([c0ad567](https://github.com/mattgodbolt/jsbeeb/commit/c0ad5672d94d19e1acd7e3c0d0e02eda25b23540))

## [2.12.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.12.0...v2.12.1) (2026-10-28)


### Bug Fixes

* start the desktop app's emulator without the More menu's shared session item ([#1564](https://github.com/mattgodbolt/jsbeeb/issues/1564)) ([6555a71](https://github.com/mattgodbolt/jsbeeb/commit/6555a71be81ecb7ca57e08a20ce624e9ec8364af))

## [2.12.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.11.1...v2.12.0) (2026-10-28)


### Features

* a Model B with MOS 0.10 ([#1543](https://github.com/mattgodbolt/jsbeeb/issues/1543)) ([25a674c](https://github.com/mattgodbolt/jsbeeb/commit/25a674c4b577385196d04ba498b0fcef988b30f1))
* create blank HFE discs on Google Drive ([#1531](https://github.com/mattgodbolt/jsbeeb/issues/1531)) ([f0bf8d5](https://github.com/mattgodbolt/jsbeeb/commit/f0bf8d5177899b52069ba2823a4d42e420167c5e))
* fit sideways ROMs to a MachineSession with extraRoms and bankRoms ([#1557](https://github.com/mattgodbolt/jsbeeb/issues/1557)) ([42f39bc](https://github.com/mattgodbolt/jsbeeb/commit/42f39bc7a681fe5f23b0cbf46e88067f5753bca8))
* load a ROM into a chosen bank with rom.N, and take github: references in rom= ([#1542](https://github.com/mattgodbolt/jsbeeb/issues/1542)) ([ca3a273](https://github.com/mattgodbolt/jsbeeb/commit/ca3a273927939c07ad00d751160a437f81f04d59))
* mark symbol sets' regions in the memory view, and watch addresses from a panel or a right-click ([#1541](https://github.com/mattgodbolt/jsbeeb/issues/1541)) ([5fb140e](https://github.com/mattgodbolt/jsbeeb/commit/5fb140ee7d96651241bd9d89c86dde6c9fa75cdc))


### Bug Fixes

* clear the Master's ACCCON on a hard reset ([#1548](https://github.com/mattgodbolt/jsbeeb/issues/1548)) ([d5833b9](https://github.com/mattgodbolt/jsbeeb/commit/d5833b9400c40f02058b59cfabab6bd45d276dca))
* hold a seconds, minutes or hours byte that is not a time as written ([#1530](https://github.com/mattgodbolt/jsbeeb/issues/1530)) ([1c8bc0a](https://github.com/mattgodbolt/jsbeeb/commit/1c8bc0a9f279f42d382d337eea4dfc25b30bb35c))
* keep glEnabled=false and lowLatency=false in the URLs the page writes ([#1532](https://github.com/mattgodbolt/jsbeeb/issues/1532)) ([df935b5](https://github.com/mattgodbolt/jsbeeb/commit/df935b59fba5f4f5199d1534809913bc210aa5c5))
* mirror the stock BBC B's four ROM sockets and fit BASIC in IC52 ([#1535](https://github.com/mattgodbolt/jsbeeb/issues/1535)) ([ef87f85](https://github.com/mattgodbolt/jsbeeb/commit/ef87f8575b2155198ff57e7c5e96097db3e27347))
* play drive seeks from recordings made at each step rate ([#1520](https://github.com/mattgodbolt/jsbeeb/issues/1520)) ([81ee6ab](https://github.com/mattgodbolt/jsbeeb/commit/81ee6ab2f9087bdd168b00ddd9c60a6a05a226be))
* score only real common mnemonics in the debugger's previous-instruction guess ([#1533](https://github.com/mattgodbolt/jsbeeb/issues/1533)) ([c878d22](https://github.com/mattgodbolt/jsbeeb/commit/c878d22ece5dcd5fb2adeed8b1fa536abf52057a))
* send a paste on a shared session through the session as keys ([#1536](https://github.com/mattgodbolt/jsbeeb/issues/1536)) ([a4b90e3](https://github.com/mattgodbolt/jsbeeb/commit/a4b90e3936d9ba877f0046724ad9c944285381d5))
* set the keyboard's CA2 flag from the autoscan, and bring it back at the scan's next edge after a clear ([#1547](https://github.com/mattgodbolt/jsbeeb/issues/1547)) ([c749e8d](https://github.com/mattgodbolt/jsbeeb/commit/c749e8d5d9f090bb28569f2d6e7b7e9151e3ed75))
* show the debugger's VIA timers as a program would read them ([#1555](https://github.com/mattgodbolt/jsbeeb/issues/1555)) ([4cee286](https://github.com/mattgodbolt/jsbeeb/commit/4cee286e0411e728bbf6d28807585aad5e8764d1))
* skip an empty ROM name in MachineSession's extraRoms and bankRoms, as the page does ([#1561](https://github.com/mattgodbolt/jsbeeb/issues/1561)) ([1ece536](https://github.com/mattgodbolt/jsbeeb/commit/1ece536b8c2add537d47ce971dc09dd21e484110))
* use the bank a stock BBC B's ROMSEL aliases to for paging state, breakpoints and power-on ([#1544](https://github.com/mattgodbolt/jsbeeb/issues/1544)) ([8ff233d](https://github.com/mattgodbolt/jsbeeb/commit/8ff233d50b6aa3ec340585013ef6225f91f954d9))


### Performance Improvements

* page memory through read and write offset tables that debug hooks fault through ([#1513](https://github.com/mattgodbolt/jsbeeb/issues/1513)) ([360a3f1](https://github.com/mattgodbolt/jsbeeb/commit/360a3f1793e7e837375124bcfce9dc52728fe195))

## [2.11.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.11.0...v2.11.1) (2026-10-26)


### Bug Fixes

* latch the 8271's drive status on every index pulse ([#1524](https://github.com/mattgodbolt/jsbeeb/issues/1524)) ([76d5c3c](https://github.com/mattgodbolt/jsbeeb/commit/76d5c3c949493f08bc6cff0b1979c15a8ea26cb3))


### Performance Improvements

* clear only the box each field drew in ([#1521](https://github.com/mattgodbolt/jsbeeb/issues/1521)) ([55d9aca](https://github.com/mattgodbolt/jsbeeb/commit/55d9acab625227dd9fc260e6cc31d0c7c13c4d31))
* expand the SAA5050's glyph rows with Wasm SIMD ([#1506](https://github.com/mattgodbolt/jsbeeb/issues/1506)) ([801dc90](https://github.com/mattgodbolt/jsbeeb/commit/801dc90317514cb6a35500abda5abaf2f9fbc8aa))
* paint MODE 7 from the SAA5050's log, outside the render loop ([#1504](https://github.com/mattgodbolt/jsbeeb/issues/1504)) ([d64497f](https://github.com/mattgodbolt/jsbeeb/commit/d64497fdb2541349f06b99260f575c644473066d))
* run the SAA5050 only when something reads it ([#1501](https://github.com/mattgodbolt/jsbeeb/issues/1501)) ([25e98f9](https://github.com/mattgodbolt/jsbeeb/commit/25e98f9f6a97644bd7bd4f60c5329456dbab4b55))

## [2.11.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.10.2...v2.11.0) (2026-10-24)


### Features

* list Eben Upton's Solid Elite, 2048, Lander and DOOM in the GitHub discs ([#1482](https://github.com/mattgodbolt/jsbeeb/issues/1482)) ([4be96b6](https://github.com/mattgodbolt/jsbeeb/commit/4be96b6cd0b2aab530cf2ae60e5bc525df7a9982))


### Bug Fixes

* clip teletext cells above an odd field to their spill onto row 0 ([#1508](https://github.com/mattgodbolt/jsbeeb/issues/1508)) ([6a9c696](https://github.com/mattgodbolt/jsbeeb/commit/6a9c6968516cb7c6fcd4707b1e14cc7489ae806a))
* double the cursor with its cell in a stuck interlaced field ([#1496](https://github.com/mattgodbolt/jsbeeb/issues/1496)) ([470a378](https://github.com/mattgodbolt/jsbeeb/commit/470a378a3b5adb95ec3b2506c2140cd6985e652a))
* save sideways RAM in save states and rewind snapshots ([#1511](https://github.com/mattgodbolt/jsbeeb/issues/1511)) ([0f23ece](https://github.com/mattgodbolt/jsbeeb/commit/0f23ece941aa0403f44324ee022ad0dd79253889))


### Performance Improvements

* draw pending bitmap cells with a generated Wasm SIMD drain ([#1497](https://github.com/mattgodbolt/jsbeeb/issues/1497)) ([ba0605d](https://github.com/mattgodbolt/jsbeeb/commit/ba0605d759fae129b517f8a0e34102d79ffce9dc))

## [2.10.2](https://github.com/mattgodbolt/jsbeeb/compare/v2.10.1...v2.10.2) (2026-10-21)


### Bug Fixes

* a host welcomes a guest once it has said hello, as Chrome can drop what is sent the moment a guest's channel opens ([#1447](https://github.com/mattgodbolt/jsbeeb/issues/1447)) ([968da1d](https://github.com/mattgodbolt/jsbeeb/commit/968da1d6916f70c03aebc371aeab4788d5a0750d))
* a power-on reset re-enables a VideoNuLA that software disabled ([#1444](https://github.com/mattgodbolt/jsbeeb/issues/1444)) ([3d89cd1](https://github.com/mattgodbolt/jsbeeb/commit/3d89cd177fe107aa92adc4d92fbff1dd07f07f5f))
* an Atom hard reset takes the speaker's last level from the cleared port C latch ([#1461](https://github.com/mattgodbolt/jsbeeb/issues/1461)) ([096a982](https://github.com/mattgodbolt/jsbeeb/commit/096a982ab8d93154f71a1d0f8a11b9fe370f6aa9))
* an error in the loop stops the machine like any other stop ([#1437](https://github.com/mattgodbolt/jsbeeb/issues/1437)) ([5a0143d](https://github.com/mattgodbolt/jsbeeb/commit/5a0143d6420e0fcc9e0ead201fc4f7f49d54207b))
* call the settings dialog settings everywhere, and place the : * key by position in help ([#1438](https://github.com/mattgodbolt/jsbeeb/issues/1438)) ([8eaf2ec](https://github.com/mattgodbolt/jsbeeb/commit/8eaf2ecd93210a6ebe0e533dd54d0a0747667bfa)), closes [#1404](https://github.com/mattgodbolt/jsbeeb/issues/1404)
* hold the machine when a shared session ends in a hidden tab ([#1451](https://github.com/mattgodbolt/jsbeeb/issues/1451)) ([43df695](https://github.com/mattgodbolt/jsbeeb/commit/43df695bf47a2d2fc5e5f62bc9396fe5010f1cf5))
* keep the Master RTC working after writing October, and read the year as two digits ([#1452](https://github.com/mattgodbolt/jsbeeb/issues/1452)) ([1e26700](https://github.com/mattgodbolt/jsbeeb/commit/1e26700bbdc65fd1c916f8d4468c724c08193e5c))
* restoring an Atom state restores the speaker's level ([#1442](https://github.com/mattgodbolt/jsbeeb/issues/1442)) ([2a76b51](https://github.com/mattgodbolt/jsbeeb/commit/2a76b51d07147995032413d4ba102539b5a81f21))
* score the debugger's previous-instruction guess in one pass ([#1470](https://github.com/mattgodbolt/jsbeeb/issues/1470)) ([a12b8ed](https://github.com/mattgodbolt/jsbeeb/commit/a12b8edee75b4434a866cc7dac3e35aa528f2bc0))
* the ADC status register reports the result's top bits in bits 5 and 4, not over the channel ([#1422](https://github.com/mattgodbolt/jsbeeb/issues/1422)) ([d88bc37](https://github.com/mattgodbolt/jsbeeb/commit/d88bc373ce95edace3e020f3dae1b754debbb1eb))
* the ADC's low byte reads bits 3-0 as zero ([#1440](https://github.com/mattgodbolt/jsbeeb/issues/1440)) ([18caa5b](https://github.com/mattgodbolt/jsbeeb/commit/18caa5b2527918b16bbe3bad48309c65be827c06))
* the Master clock keeps a 31st set while it reads a shorter month ([#1466](https://github.com/mattgodbolt/jsbeeb/issues/1466)) ([36a20a1](https://github.com/mattgodbolt/jsbeeb/commit/36a20a1dc2b7811cd2362b33042afea3eda459a9))
* typing g or n into any text field leaves a paused machine paused ([#1441](https://github.com/mattgodbolt/jsbeeb/issues/1441)) ([69a945b](https://github.com/mattgodbolt/jsbeeb/commit/69a945b50542f3da9ef3784d47360804ccd58d2d))

## [2.10.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.10.0...v2.10.1) (2026-10-20)


### Bug Fixes

* a Return pressed after a dead key reaches the machine, held as long as it is held ([#1412](https://github.com/mattgodbolt/jsbeeb/issues/1412)) ([babfb56](https://github.com/mattgodbolt/jsbeeb/commit/babfb56f9af5731dd86cab5fcf72026aee3dee31))
* a shared session's offer and answer wait for a first ICE candidate, however long it takes ([#1411](https://github.com/mattgodbolt/jsbeeb/issues/1411)) ([a390603](https://github.com/mattgodbolt/jsbeeb/commit/a39060395281f58a8e866b3a5208c164b4db175c))
* a wider help dialog that fits a desktop screen and scrolls under its header on smaller screens, and ⌥ for Alt on a Mac ([#1378](https://github.com/mattgodbolt/jsbeeb/issues/1378)) ([ff1c3ec](https://github.com/mattgodbolt/jsbeeb/commit/ff1c3ec1d0fd061b6a4402463feeba6605d37f62))
* an 8271 seek with the head unloaded reaches no drive, and a seek to track 0 then gives up with &14 ([#1403](https://github.com/mattgodbolt/jsbeeb/issues/1403)) ([2eb4d1b](https://github.com/mattgodbolt/jsbeeb/commit/2eb4d1bff03ccc8713761ef3c2fa7dd4657b2405))
* benchmark workloads state the fittings they run on, the page refuses a machine fitted otherwise, and CI checks they are current ([#1398](https://github.com/mattgodbolt/jsbeeb/issues/1398)) ([3cbbae6](https://github.com/mattgodbolt/jsbeeb/commit/3cbbae63e3186ab96a84ff0e4a729db7cf167828))
* both disc drives turn while the motor line is on, not only the selected one ([#1390](https://github.com/mattgodbolt/jsbeeb/issues/1390)) ([627586e](https://github.com/mattgodbolt/jsbeeb/commit/627586ed68f766f1827fea22d7dda046a4097805))
* debug read hooks see the value of zero page and stack reads ([#1408](https://github.com/mattgodbolt/jsbeeb/issues/1408)) ([d39676e](https://github.com/mattgodbolt/jsbeeb/commit/d39676e549a910b5067730094bd6405b93982a92)), closes [#1399](https://github.com/mattgodbolt/jsbeeb/issues/1399)
* the drive noise follows a snapshot restore and stops when the motor does ([#1397](https://github.com/mattgodbolt/jsbeeb/issues/1397)) ([8e4b9b1](https://github.com/mattgodbolt/jsbeeb/commit/8e4b9b19e82dceca05915bf99b587b32e4977fdf))
* the emulation loop owns why the machine is stopped ([#1386](https://github.com/mattgodbolt/jsbeeb/issues/1386)) ([47290de](https://github.com/mattgodbolt/jsbeeb/commit/47290de8e93be25e1cdaa8b383939112ead006be))
* the WD1770's status shows a write-protected disc after a restore, seek or step ([#1382](https://github.com/mattgodbolt/jsbeeb/issues/1382)) ([d7ada41](https://github.com/mattgodbolt/jsbeeb/commit/d7ada41a7868309cf6f40bf0a78f3fa7a68b1b17))
* writing the WD1770's drive control register mid-command no longer stops the emulator ([#1384](https://github.com/mattgodbolt/jsbeeb/issues/1384)) ([9598cb7](https://github.com/mattgodbolt/jsbeeb/commit/9598cb7047d2f792580b8cbe15b8fffb7bb8528b))

## [2.10.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.9.0...v2.10.0) (2026-10-19)


### Features

* a ?benchmark=&lt;workload&gt; page mode that measures the emulator's speed ([#1356](https://github.com/mattgodbolt/jsbeeb/issues/1356)) ([61a4a90](https://github.com/mattgodbolt/jsbeeb/commit/61a4a909706e9680031ec7ec66ed1fb159b1ef2a))
* fit a VideoNuLA only when asked, offer one when a program or disc needs it, and have a session guest take the host's machine ([#1359](https://github.com/mattgodbolt/jsbeeb/issues/1359)) ([99c1f45](https://github.com/mattgodbolt/jsbeeb/commit/99c1f45cc6650490b0f0482b79963f766bff9587))


### Bug Fixes

* log each analytics event as one line of key=value text instead of an object ([#1366](https://github.com/mattgodbolt/jsbeeb/issues/1366)) ([3341fb4](https://github.com/mattgodbolt/jsbeeb/commit/3341fb45b3e73b15d66d6a6822031323e4c14ee1))
* play a restored state at once after a rewind, not after the rewound time ([#1367](https://github.com/mattgodbolt/jsbeeb/issues/1367)) ([d72aca3](https://github.com/mattgodbolt/jsbeeb/commit/d72aca3ad05f228e5bcfeb3643fbe7caaa88edb5))
* the 8271 no longer unloads the head in the middle of a seek, and the disc coasts through a brief motor stop ([#1373](https://github.com/mattgodbolt/jsbeeb/issues/1373)) ([5be54b6](https://github.com/mattgodbolt/jsbeeb/commit/5be54b6e9df116d00204de78c97ae7482754f97a))

## [2.9.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.8.0...v2.9.0) (2026-10-18)


### Features

* send the first batch of analytics events and list them in the Privacy Policy ([#1330](https://github.com/mattgodbolt/jsbeeb/issues/1330)) ([947dd08](https://github.com/mattgodbolt/jsbeeb/commit/947dd089477fc19c9800d846e64e4b9a31367789))
* tell a browser below the supported floor what jsbeeb needs ([#1333](https://github.com/mattgodbolt/jsbeeb/issues/1333)) ([05d6f98](https://github.com/mattgodbolt/jsbeeb/commit/05d6f986bf29177bb95b2d5dc92f547049753064))
* the media window boots by default, with Shift to load without booting ([#1332](https://github.com/mattgodbolt/jsbeeb/issues/1332)) ([67306be](https://github.com/mattgodbolt/jsbeeb/commit/67306be359adcd40d61a43dad0b182613bbc9d86))


### Bug Fixes

* declare the URL parameter families in the Parameters table, so gp. mappings work in any case ([#1348](https://github.com/mattgodbolt/jsbeeb/issues/1348)) ([2443ade](https://github.com/mattgodbolt/jsbeeb/commit/2443ade6f0fda28a74919b1ace59352c11168305))
* line up every label and lamp in the lights bar ([#1349](https://github.com/mattgodbolt/jsbeeb/issues/1349)) ([e5ce232](https://github.com/mattgodbolt/jsbeeb/commit/e5ce232e6c3ac6b32577acd556efb887f25a947b))


### Performance Improvements

* name the generated opcode functions so profiles can read them ([#1351](https://github.com/mattgodbolt/jsbeeb/issues/1351)) ([653e0a4](https://github.com/mattgodbolt/jsbeeb/commit/653e0a42ab1306259cb717fb9454373bee3cddd9))

## [2.8.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.7.0...v2.8.0) (2026-10-18)


### Features

* a state saved at a breakpoint loads paused there, and a restored machine no longer skips a breakpoint at its pc ([#1318](https://github.com/mattgodbolt/jsbeeb/issues/1318)) ([d87c418](https://github.com/mattgodbolt/jsbeeb/commit/d87c4182bc51fce86b9a1a79a1449ee2cd771d88))
* group the More menu and drop the Owlet promo from the bar ([#1319](https://github.com/mattgodbolt/jsbeeb/issues/1319)) ([8713440](https://github.com/mattgodbolt/jsbeeb/commit/87134408abcdc4de08b9d38f46c6d5d90b388ae1))
* host and join a shared session from the More menu ([#1316](https://github.com/mattgodbolt/jsbeeb/issues/1316)) ([1a8969b](https://github.com/mattgodbolt/jsbeeb/commit/1a8969b8d514c913d2bb9063703f2163b37838c8))
* MachineSession.onExecute watches execution, and debug hooks see the instruction a stop resumes at ([#1315](https://github.com/mattgodbolt/jsbeeb/issues/1315)) ([1d718e7](https://github.com/mattgodbolt/jsbeeb/commit/1d718e7b9d34d3747d458d58b78cbfef29242091))
* the debugger shows device registers without disturbing them ([#1309](https://github.com/mattgodbolt/jsbeeb/issues/1309)) ([2967de3](https://github.com/mattgodbolt/jsbeeb/commit/2967de3d9d0cc255d26e46c1bda63231b04eab55))


### Bug Fixes

* a guest that joins from the dialog keeps its page's own settings ([#1317](https://github.com/mattgodbolt/jsbeeb/issues/1317)) ([4598fe0](https://github.com/mattgodbolt/jsbeeb/commit/4598fe048720fcb7c87a1706776d082fee04b370))
* a second vsync and odd-field fetches in the 6845's interlace modes ([#1312](https://github.com/mattgodbolt/jsbeeb/issues/1312)) ([723b4ad](https://github.com/mattgodbolt/jsbeeb/commit/723b4adb1a7ae690675981ec6b02b561bc67071f))
* keep the user's own disc names and session details out of analytics ([#1323](https://github.com/mattgodbolt/jsbeeb/issues/1323)) ([7a638a9](https://github.com/mattgodbolt/jsbeeb/commit/7a638a9c8f0589d44f696565399146a437f499ff))
* only the deployed site loads Google Analytics ([#1328](https://github.com/mattgodbolt/jsbeeb/issues/1328)) ([f5e1362](https://github.com/mattgodbolt/jsbeeb/commit/f5e1362bd76195f0c28b226e392b19187298b68e))

## [2.7.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.6.1...v2.7.0) (2026-10-17)


### Features

* MachineSession can autoboot a disc, and says when it didn't ([#1295](https://github.com/mattgodbolt/jsbeeb/issues/1295)) ([928ce8e](https://github.com/mattgodbolt/jsbeeb/commit/928ce8ecaa03a4d7056236d143f0b5716d522edf))
* the media window lists recently loaded discs and tapes first ([#1299](https://github.com/mattgodbolt/jsbeeb/issues/1299)) ([cc7f918](https://github.com/mattgodbolt/jsbeeb/commit/cc7f91868401f42581dfaa0b626c9dde54903c7d))
* US and German Model Bs, for the MOS ROMs that shipped unused ([#1288](https://github.com/mattgodbolt/jsbeeb/issues/1288)) ([fb84003](https://github.com/mattgodbolt/jsbeeb/commit/fb840033cbb3d76bff648163394d53c8cb674821))


### Bug Fixes

* a sideways bank's breakpoint no longer stops in a Master's ANDY RAM ([#1283](https://github.com/mattgodbolt/jsbeeb/issues/1283)) ([40e5579](https://github.com/mattgodbolt/jsbeeb/commit/40e55796780f1d454fb6ee71a3060740f2e7a264))
* a WD1770 type I verify waits for the head to settle ([#1287](https://github.com/mattgodbolt/jsbeeb/issues/1287)) ([7148a51](https://github.com/mattgodbolt/jsbeeb/commit/7148a51803b2ecca65863e3dce8a4905f4542ec2))
* AtoMMC keeps a file position per handle, and frees a handle on close ([#1290](https://github.com/mattgodbolt/jsbeeb/issues/1290)) ([08ce02d](https://github.com/mattgodbolt/jsbeeb/commit/08ce02df6891464c659c8ed4dfb2684dc8780a1c))
* dead keys and keypad navigation keys after the keyboard rework ([#1303](https://github.com/mattgodbolt/jsbeeb/issues/1303)) ([af631cb](https://github.com/mattgodbolt/jsbeeb/commit/af631cb4ca6126287bf4294e7ef6f1870251afd8))
* disc timing follows the machine's clock, so the Atom's disc turns at full speed ([#1298](https://github.com/mattgodbolt/jsbeeb/issues/1298)) ([ba2082f](https://github.com/mattgodbolt/jsbeeb/commit/ba2082feadc4dd3cbafd3d0d9c004ea8c70e5352))
* freeze and restart VIA T2 a tick late when toggling pulse counting ([#1291](https://github.com/mattgodbolt/jsbeeb/issues/1291)) ([5d1f647](https://github.com/mattgodbolt/jsbeeb/commit/5d1f647821054093b32d5ea783c81576607be188))
* let MachineSession resolve sth: tapes ([#1280](https://github.com/mattgodbolt/jsbeeb/issues/1280)) ([20c2d6c](https://github.com/mattgodbolt/jsbeeb/commit/20c2d6cc6861a2137419ec605b74f9195982ec41)), closes [#1272](https://github.com/mattgodbolt/jsbeeb/issues/1272)
* load the Econet file server's files once, when the machine initialises ([#1281](https://github.com/mattgodbolt/jsbeeb/issues/1281)) ([327a32b](https://github.com/mattgodbolt/jsbeeb/commit/327a32b3a55c1628ef995274145d33479d66b9a8))
* TestMachine's fake video raises vsync, so code that waits for it returns ([#1294](https://github.com/mattgodbolt/jsbeeb/issues/1294)) ([5cb8880](https://github.com/mattgodbolt/jsbeeb/commit/5cb888014cb5fdcea3534c50f866111eebcd54b9))
* the Atom's keys work again in the natural layout, keyed by character ([#1293](https://github.com/mattgodbolt/jsbeeb/issues/1293)) ([65eff91](https://github.com/mattgodbolt/jsbeeb/commit/65eff9100dd260c4dad310690628b182483b942c))
* the debugger credits only the symbol sets naming what it shows ([#1289](https://github.com/mattgodbolt/jsbeeb/issues/1289)) ([bdae6b1](https://github.com/mattgodbolt/jsbeeb/commit/bdae6b138cd7e872ddc51036e2b4495e82d06312))
* the Music 5000 keeps to the main sound's latency target, and goes quiet instead of replaying stale audio ([#1286](https://github.com/mattgodbolt/jsbeeb/issues/1286)) ([fbf5003](https://github.com/mattgodbolt/jsbeeb/commit/fbf50039784ae692e5c919945554dab0dfe8a9f7))
* two files opened with one name stay two entries in the media window ([#1285](https://github.com/mattgodbolt/jsbeeb/issues/1285)) ([3fd1c19](https://github.com/mattgodbolt/jsbeeb/commit/3fd1c1931f88c60d9aa7e95eacea9cb839564135))

## [2.6.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.6.0...v2.6.1) (2026-10-16)


### Bug Fixes

* ship the Econet file server's data and the teletext pages in the npm package ([#1278](https://github.com/mattgodbolt/jsbeeb/issues/1278)) ([2a8f993](https://github.com/mattgodbolt/jsbeeb/commit/2a8f9937cfb6dbcfa6a719e3f4b2aaf49e2e2dcb))

## [2.6.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.5.0...v2.6.0) (2026-10-16)


### Features

* a system set's workspace names name only its own code ([#1271](https://github.com/mattgodbolt/jsbeeb/issues/1271)) ([caf50cd](https://github.com/mattgodbolt/jsbeeb/commit/caf50cd0fb18f5aeb7a30ffe317ecaaef2a4b86c))

## [2.5.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.4.0...v2.5.0) (2026-10-14)


### Features

* a symbol set's region can name zero page differently in each of its routines ([#1260](https://github.com/mattgodbolt/jsbeeb/issues/1260)) ([9aa8be2](https://github.com/mattgodbolt/jsbeeb/commit/9aa8be27ad37c213d92bc42a914fac418f728cda))
* add a stock BBC B model with no sideways RAM ([#1263](https://github.com/mattgodbolt/jsbeeb/issues/1263)) ([ee6c25c](https://github.com/mattgodbolt/jsbeeb/commit/ee6c25c26f2e6450ac833789d63bbe6affe9113e))
* fetch symbol sets from beeb-meta-data's published copy at bbc.xania.org/meta/symbols/ ([#1246](https://github.com/mattgodbolt/jsbeeb/issues/1246)) ([341f39b](https://github.com/mattgodbolt/jsbeeb/commit/341f39bf1d7867e448f945ad5ed12507e2ba87ee))
* github: references take @~latest for the tag of the repo's latest release ([#1264](https://github.com/mattgodbolt/jsbeeb/issues/1264)) ([5528eae](https://github.com/mattgodbolt/jsbeeb/commit/5528eaea3edd4c771f5a0b04df34bfb2a0764e8c))
* link each symbol name in the debugger to where its author defines it ([#1239](https://github.com/mattgodbolt/jsbeeb/issues/1239)) ([3ce6788](https://github.com/mattgodbolt/jsbeeb/commit/3ce6788f79aa3bf4f3dbf5152a30ba68d805216b))
* link Repton 2's, Nevryon's, Daredevil Demis's and BBC BASIC II's names to where their authors define them ([#1245](https://github.com/mattgodbolt/jsbeeb/issues/1245)) ([1807a63](https://github.com/mattgodbolt/jsbeeb/commit/1807a630c72edfc032c90984f2e0e1c5a713d8e4))
* MachineSession can put a tape in, and flush the keyboard buffer ([#1261](https://github.com/mattgodbolt/jsbeeb/issues/1261)) ([819b5c0](https://github.com/mattgodbolt/jsbeeb/commit/819b5c0f87e94bcf00288a4a3340bb98c655a1df))
* MachineSession fits Econet, breaks in a named sideways bank, and presses RETURN once ([#1266](https://github.com/mattgodbolt/jsbeeb/issues/1266)) ([99fbcc7](https://github.com/mattgodbolt/jsbeeb/commit/99fbcc72253e65d55bebed53e38538337fef4614))
* name an address shown on its own after the program the CPU is running, when two sets name it differently ([#1244](https://github.com/mattgodbolt/jsbeeb/issues/1244)) ([f176c32](https://github.com/mattgodbolt/jsbeeb/commit/f176c329e203c5661b493d9bb2043e06acbe4370))
* name BBC BASIC II's routines and workspace in the debugger, from acornaeology's disassembly ([#1238](https://github.com/mattgodbolt/jsbeeb/issues/1238)) ([e73baf9](https://github.com/mattgodbolt/jsbeeb/commit/e73baf95fa36714eb36d5eb06ee3f53c6220db03))
* name Nevryon's and Daredevil Demis's routines in the debugger, from a beebasm importer for symbol sets ([#1242](https://github.com/mattgodbolt/jsbeeb/issues/1242)) ([a9711cc](https://github.com/mattgodbolt/jsbeeb/commit/a9711ccfb771a8738cf2c61f348cccf8c84ad3a4))
* name Repton 2's addresses in the debugger, from George Foot's py8dis disassembly ([#1241](https://github.com/mattgodbolt/jsbeeb/issues/1241)) ([4a41c9d](https://github.com/mattgodbolt/jsbeeb/commit/4a41c9d24ef1bdeaa4c51f91448d4972b40f4bb1))
* name Scorched Earth's code, tables and workspace in the debugger, from its baron source ([#1240](https://github.com/mattgodbolt/jsbeeb/issues/1240)) ([eab2ea7](https://github.com/mattgodbolt/jsbeeb/commit/eab2ea75f906e39139d3c0244df137a1abd97c52))


### Bug Fixes

* a headless machine applies its model's CMOS override ([#1269](https://github.com/mattgodbolt/jsbeeb/issues/1269)) ([6bd8670](https://github.com/mattgodbolt/jsbeeb/commit/6bd86707d255a871011655f3c1fd3ede32dc3260))
* go to a symbol's name typed in the debugger's Addr or Mem addr box, and stay put on anything else ([#1265](https://github.com/mattgodbolt/jsbeeb/issues/1265)) ([19524f6](https://github.com/mattgodbolt/jsbeeb/commit/19524f618852138fef91898700ee2a4e1e5792cc))
* save and restore the Atom's MC6847 video state in snapshots ([#1268](https://github.com/mattgodbolt/jsbeeb/issues/1268)) ([ba016b8](https://github.com/mattgodbolt/jsbeeb/commit/ba016b8a8437566904471cceda0e47e14f568bda))

## [2.4.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.3.2...v2.4.0) (2026-10-11)


### Features

* a guest stamps its keys with the cycle they go in at, a round trip ahead, so the network cannot bunch them ([#1208](https://github.com/mattgodbolt/jsbeeb/issues/1208)) ([af30ae8](https://github.com/mattgodbolt/jsbeeb/commit/af30ae8c0cc501399ab9f37d42b4507be8266071))
* a session pane with the link to join, who you are and each peer's numbers live ([#1204](https://github.com/mattgodbolt/jsbeeb/issues/1204)) ([1f1a4c2](https://github.com/mattgodbolt/jsbeeb/commit/1f1a4c22d3a436cf48d36e90a9d4966623afe3b0))
* deflate a snapshot's large arrays, so a session's join encodes in a fraction of the time ([#1212](https://github.com/mattgodbolt/jsbeeb/issues/1212)) ([faf968d](https://github.com/mattgodbolt/jsbeeb/commit/faf968d3e81ef36eeb2924f5f8810bd4d16fdbb7))
* host or join a shared session with ?server=&lt;room&gt; and ?client=&lt;room&gt; ([#1190](https://github.com/mattgodbolt/jsbeeb/issues/1190)) ([0660562](https://github.com/mattgodbolt/jsbeeb/commit/0660562f4e0390b195e045a14d076b64643388f5))
* list Eben Upton's Cleo port among the GitHub games in the media window ([#1224](https://github.com/mattgodbolt/jsbeeb/issues/1224)) ([464a296](https://github.com/mattgodbolt/jsbeeb/commit/464a296aa13e837508375663a3f7764de13a1c08))
* load github: disc references, and list games and demos from their authors' GitHub repos in the media window ([#1217](https://github.com/mattgodbolt/jsbeeb/issues/1217)) ([9ebaeff](https://github.com/mattgodbolt/jsbeeb/commit/9ebaeffbcfeb0bf67af1a43a443a42e986bfd25a))
* log whether a session's page is visible and focused, its long tasks, and what a snapshot costs the host ([#1206](https://github.com/mattgodbolt/jsbeeb/issues/1206)) ([506c697](https://github.com/mattgodbolt/jsbeeb/commit/506c6970c6dc33802b1488dd6ef7282608991dee))
* name PIPELINE's addresses in the debugger, from sets imported from its baron source ([#1222](https://github.com/mattgodbolt/jsbeeb/issues/1222)) ([136756c](https://github.com/mattgodbolt/jsbeeb/commit/136756cce40aa09cb1b3038114ebbce85488a58e))
* name PIPELINE's workspace from baron's virtual sections, and carry the disassembly's MIT licence ([#1234](https://github.com/mattgodbolt/jsbeeb/issues/1234)) ([faaa7c8](https://github.com/mattgodbolt/jsbeeb/commit/faaa7c8ce82664318bd4e88813721a979a951cce))
* name the B's MOS 1.20 addresses in the debugger, from a symbol set found by its anchors ([#1220](https://github.com/mattgodbolt/jsbeeb/issues/1220)) ([5601be7](https://github.com/mattgodbolt/jsbeeb/commit/5601be7461852dfec96e7a09f0459520eef9d762))
* open the session pane for guests too, just above the lights ([#1207](https://github.com/mattgodbolt/jsbeeb/issues/1207)) ([48302b7](https://github.com/mattgodbolt/jsbeeb/commit/48302b7eb56553f697df42a17d369c55ebaf786a))
* say when a shared session desyncs, count it, and call a repeat a bug ([#1213](https://github.com/mattgodbolt/jsbeeb/issues/1213)) ([6ca09be](https://github.com/mattgodbolt/jsbeeb/commit/6ca09be2ea3628a386173cf9a5d679d4ecff4cd6))
* show turbo as an icon in the virtual MHz readout, and say when Alt-T turns it on or off ([#1214](https://github.com/mattgodbolt/jsbeeb/issues/1214)) ([594cd86](https://github.com/mattgodbolt/jsbeeb/commit/594cd861ca1f1a37a8d64184c27ede0f90d0acf0))
* show who is in a shared session and how well each keeps up, and save a report of it ([#1194](https://github.com/mattgodbolt/jsbeeb/issues/1194)) ([63a67ef](https://github.com/mattgodbolt/jsbeeb/commit/63a67ef63667dd6d1183ac5518c57f400f6970c4))
* take control of a shared session from the pane, handing the ordering of inputs to a guest and back ([#1209](https://github.com/mattgodbolt/jsbeeb/issues/1209)) ([4464898](https://github.com/mattgodbolt/jsbeeb/commit/446489852e06681c990589148a7e568ff4ee0c44))


### Bug Fixes

* cut each seek grain before its click's attack, not part way through it ([#1211](https://github.com/mattgodbolt/jsbeeb/issues/1211)) ([ce66a42](https://github.com/mattgodbolt/jsbeeb/commit/ce66a421563b4b8c59182527b969eb5109902331))
* keep a guest within 40 ms of the host rather than wherever it joined ([#1199](https://github.com/mattgodbolt/jsbeeb/issues/1199)) ([1a92bb0](https://github.com/mattgodbolt/jsbeeb/commit/1a92bb0586a98befef124724774b3d71522c4150))
* lay SSD and DSD tracks out with a skew of 3, as Acorn's *FORM does, so a multi-track load no longer waits an extra revolution per track ([#1233](https://github.com/mattgodbolt/jsbeeb/issues/1233)) ([36dcbcd](https://github.com/mattgodbolt/jsbeeb/commit/36dcbcdb29dcc5d5382a8ef559e281bb7d8a5c5f))
* skip sound that stays far ahead of the playback, as after a stall ([#1193](https://github.com/mattgodbolt/jsbeeb/issues/1193)) ([967c5b5](https://github.com/mattgodbolt/jsbeeb/commit/967c5b50e46b5618c242c0e5d795a80de9ae8144))
* space a guest's keys that arrive in a bunch, so the keyboard scan sees each one ([#1195](https://github.com/mattgodbolt/jsbeeb/issues/1195)) ([d221e0b](https://github.com/mattgodbolt/jsbeeb/commit/d221e0b2cf5540b9d9e90755a5455c0a2a9ef3d0))
* the WD1770 settles the head for 30 ms whenever a command's E flag asks, motor running or not ([#1226](https://github.com/mattgodbolt/jsbeeb/issues/1226)) ([3639717](https://github.com/mattgodbolt/jsbeeb/commit/36397175f02a3298c5e0ccd2c1119e200027a604))
* tidy the PAL TV's Ferguson cut-out, so its edges are clean and no light seam rings the screen ([#1221](https://github.com/mattgodbolt/jsbeeb/issues/1221)) ([317a5f5](https://github.com/mattgodbolt/jsbeeb/commit/317a5f555e9756530fef4c5e2690ebdad265732b))

## [2.3.2](https://github.com/mattgodbolt/jsbeeb/compare/v2.3.1...v2.3.2) (2026-10-02)


### Bug Fixes

* count T2 in 8 bits with relatching while it clocks the shift register ([#1181](https://github.com/mattgodbolt/jsbeeb/issues/1181)) ([5855295](https://github.com/mattgodbolt/jsbeeb/commit/585529582ad64e2c284362c00f41e657a9d024ef))
* start the even field's half-line vsync at (R0+1)/2, not R0/2 ([#1177](https://github.com/mattgodbolt/jsbeeb/issues/1177)) ([8d7d4e1](https://github.com/mattgodbolt/jsbeeb/commit/8d7d4e1badc85a17664f84ec1876dfab03fd7f4a))

## [2.3.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.3.0...v2.3.1) (2026-09-23)


### Bug Fixes

* every CRTC frame ending on the even interlace field gets the dummy raster ([#1174](https://github.com/mattgodbolt/jsbeeb/issues/1174)) ([178854d](https://github.com/mattgodbolt/jsbeeb/commit/178854d40a43afe7ac1440f3051537d8d201a385))
* keyDown and keyUp throw on a key they do not know ([#1175](https://github.com/mattgodbolt/jsbeeb/issues/1175)) ([0f4538d](https://github.com/mattgodbolt/jsbeeb/commit/0f4538dda1e8cb563a58a1738614a5abad73f66c))

## [2.3.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.2.0...v2.3.0) (2026-09-22)


### Features

* a disc that names the machine it needs switches the emulator to that machine ([#1168](https://github.com/mattgodbolt/jsbeeb/issues/1168)) ([7b91801](https://github.com/mattgodbolt/jsbeeb/commit/7b91801e19f4e90a2cd5e9cd6ba06a24a8c5acde))
* Bitshifters discs in the media window ([#1161](https://github.com/mattgodbolt/jsbeeb/issues/1161)) ([3c9b678](https://github.com/mattgodbolt/jsbeeb/commit/3c9b6780d85308624baf22985da131b67f3e1c06))
* the disc drive spins up, and the Model B's ready comes from its index pulses ([#1162](https://github.com/mattgodbolt/jsbeeb/issues/1162)) ([aeee3ba](https://github.com/mattgodbolt/jsbeeb/commit/aeee3ba309195264970d920dbc9a5deb534ed22f))
* the drive noise follows the controller's seek timing ([#1166](https://github.com/mattgodbolt/jsbeeb/issues/1166)) ([7ee3866](https://github.com/mattgodbolt/jsbeeb/commit/7ee3866d6e95538e470e179492ff8f4b84118942))


### Bug Fixes

* a head movement takes over the drive noise from the last, so steps after a long seek are heard ([#1158](https://github.com/mattgodbolt/jsbeeb/issues/1158)) ([dd2a8af](https://github.com/mattgodbolt/jsbeeb/commit/dd2a8af376d8e281ca756534f1621f2d8a2751dd))
* a save state for another machine reloads without the page's own boot, the way a disc switch does ([#1169](https://github.com/mattgodbolt/jsbeeb/issues/1169)) ([f3f267e](https://github.com/mattgodbolt/jsbeeb/commit/f3f267e4c58ebfa3dc6495785f88df4be722ee3f))
* phosphor persistence decays and blends off screen, so the screen never shows the dimmed picture ([#1157](https://github.com/mattgodbolt/jsbeeb/issues/1157)) ([0c45496](https://github.com/mattgodbolt/jsbeeb/commit/0c45496ead48b81e28f1bab82810a73186de1288))

## [2.2.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.1.0...v2.2.0) (2026-09-16)


### Features

* the PAL television's picture bows with the tube, as the bezel does ([#1154](https://github.com/mattgodbolt/jsbeeb/issues/1154)) ([9587f31](https://github.com/mattgodbolt/jsbeeb/commit/9587f31eb4bf1b5829a24a2ac70c134725b9a97b))


### Bug Fixes

* single-stepping in the debugger no longer leaves a trail of beam dots ([#1151](https://github.com/mattgodbolt/jsbeeb/issues/1151)) ([94705d5](https://github.com/mattgodbolt/jsbeeb/commit/94705d53ad897eb2b3ec83d28f431779c840d06c))

## [2.1.0](https://github.com/mattgodbolt/jsbeeb/compare/v2.0.2...v2.1.0) (2026-09-16)


### Features

* phosphor persistence on the PAL television, with a slider in the settings ([#1146](https://github.com/mattgodbolt/jsbeeb/issues/1146)) ([876e58d](https://github.com/mattgodbolt/jsbeeb/commit/876e58df579f14b0bcfb3031f37a2a743ce2adb8))


### Bug Fixes

* the debugger shows the previous frame below the beam instead of black ([#1144](https://github.com/mattgodbolt/jsbeeb/issues/1144)) ([e2f0076](https://github.com/mattgodbolt/jsbeeb/commit/e2f0076e8733b9649640b44435aad279133b964d))
* the PAL subcarrier runs 239 Hz off nominal and its phase is accumulated, not derived from a line count ([#1145](https://github.com/mattgodbolt/jsbeeb/issues/1145)) ([ce4b629](https://github.com/mattgodbolt/jsbeeb/commit/ce4b629b76c233eb47dc7c5220d9467214a22f76))

## [2.0.2](https://github.com/mattgodbolt/jsbeeb/compare/v2.0.1...v2.0.2) (2026-09-14)


### Bug Fixes

* decide what a key does once, on the press ([#1143](https://github.com/mattgodbolt/jsbeeb/issues/1143)) ([76661fa](https://github.com/mattgodbolt/jsbeeb/commit/76661fa982ae1de60108c7caf434266a53179cb4))
* let the shortcuts answer while a text field has focus ([#1141](https://github.com/mattgodbolt/jsbeeb/issues/1141)) ([b41379d](https://github.com/mattgodbolt/jsbeeb/commit/b41379d6be2d444f89c22db57ed383a4bf00c7c3))

## [2.0.1](https://github.com/mattgodbolt/jsbeeb/compare/v2.0.0...v2.0.1) (2026-09-13)


### Bug Fixes

* book each emulation tick from the previous due time rather than from now ([#1136](https://github.com/mattgodbolt/jsbeeb/issues/1136)) ([1476715](https://github.com/mattgodbolt/jsbeeb/commit/1476715fc7a7fe2172aafbc5bb7f717d8cd13e5e))
* run the machine up to each vsync and present in the same callback ([#1137](https://github.com/mattgodbolt/jsbeeb/issues/1137)) ([d74d904](https://github.com/mattgodbolt/jsbeeb/commit/d74d9043e83b981a4a3fe1d621f309e8bf083a9c))

## [2.0.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.27.1...v2.0.0) (2026-09-13)


### ⚠ BREAKING CHANGES

* `MachineSession.keyDown` and `keyUp` take a `KeyboardEvent.code` name such as "ShiftLeft" rather than a numeric key code. Anything driving jsbeeb headlessly by key code, jsbeeb-mcp included, needs its key table changed to match.

### Features

* identify host keys by physical position, not by key code ([#1129](https://github.com/mattgodbolt/jsbeeb/issues/1129)) ([0bc934d](https://github.com/mattgodbolt/jsbeeb/commit/0bc934d2abb79f8c4842fad8d858c4b1f8ddf64e))
* key the natural layout by what you type, not by where the key is ([#1132](https://github.com/mattgodbolt/jsbeeb/issues/1132)) ([bd4e8fb](https://github.com/mattgodbolt/jsbeeb/commit/bd4e8fb7e08839f673ac4bf5471ec8363694ee53))
* put every jsbeeb shortcut on Alt, and give shift lock a home ([#1130](https://github.com/mattgodbolt/jsbeeb/issues/1130)) ([a887390](https://github.com/mattgodbolt/jsbeeb/commit/a88739046276f8b3b7767cdf2de97681cd049879))

## [1.27.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.27.0...v1.27.1) (2026-09-10)


### Bug Fixes

* restore paging when a session read validates a bank and shadow together ([#1127](https://github.com/mattgodbolt/jsbeeb/issues/1127)) ([ff59a2e](https://github.com/mattgodbolt/jsbeeb/commit/ff59a2ef973cb02e4bd601c7bac234729fc5abd0)), closes [#1105](https://github.com/mattgodbolt/jsbeeb/issues/1105)

## [1.27.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.26.0...v1.27.0) (2026-09-09)


### Features

* the 1770 accepts the address marks the WD1772 specification lists, syncs to C2 in read track, and can be a 1772 or Opus-wired ([#1120](https://github.com/mattgodbolt/jsbeeb/issues/1120)) ([5939318](https://github.com/mattgodbolt/jsbeeb/commit/593931874f65ac15162be650db1725f95e178e20))


### Bug Fixes

* a phone lays the page out at its own width, the monitor takes all of it, and the LED bar reads down ([#1109](https://github.com/mattgodbolt/jsbeeb/issues/1109)) ([4718c99](https://github.com/mattgodbolt/jsbeeb/commit/4718c99a123e21d30b2680200eb15851e6072fe2))
* each device drives its own NMI line and the CPU takes the OR of them ([#1119](https://github.com/mattgodbolt/jsbeeb/issues/1119)) ([05f0444](https://github.com/mattgodbolt/jsbeeb/commit/05f0444686ebf3de4503b3355b14109f80acc2c6))
* each LED slot's header is one line, and the bar is the same on a phone as on a desktop ([#1111](https://github.com/mattgodbolt/jsbeeb/issues/1111)) ([f4648fb](https://github.com/mattgodbolt/jsbeeb/commit/f4648fb7a03d0b57844c8c80e77b31da9f437042))
* FM pulses are written in the phase the decoder samples, so fuzzy bits read as fuzzy ([#1115](https://github.com/mattgodbolt/jsbeeb/issues/1115)) ([23d3224](https://github.com/mattgodbolt/jsbeeb/commit/23d3224c633c7a3388685123ee34567db17e7195))
* read track on the 1770 streams the track instead of failing as a sector read ([#1114](https://github.com/mattgodbolt/jsbeeb/issues/1114)) ([9743a1a](https://github.com/mattgodbolt/jsbeeb/commit/9743a1a5d8bfa1a48255ffa6679ca56e5dfa8ffb))

## [1.26.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.25.0...v1.26.0) (2026-09-09)


### Features

* the media window ([#1091](https://github.com/mattgodbolt/jsbeeb/issues/1091)) ([3b0824b](https://github.com/mattgodbolt/jsbeeb/commit/3b0824bec6d8069fa81ea1c0aa554f5bd2b6920f))
* the whole page takes a dropped disc, tape or save state ([#1106](https://github.com/mattgodbolt/jsbeeb/issues/1106)) ([4e7397c](https://github.com/mattgodbolt/jsbeeb/commit/4e7397c06badfef49d60fd14b18afeb1d4753028))


### Bug Fixes

* a save state restores over a disc kept in the browser or on Drive, and other restore and Drive fixes ([#1099](https://github.com/mattgodbolt/jsbeeb/issues/1099)) ([b04fb46](https://github.com/mattgodbolt/jsbeeb/commit/b04fb4672b61bf4e4b75ab544ea470c6d6336f83))
* a tape at its end no longer freezes the machine, and other tape, key and Drive fixes ([#1095](https://github.com/mattgodbolt/jsbeeb/issues/1095)) ([a21b1ac](https://github.com/mattgodbolt/jsbeeb/commit/a21b1acc6b8badf109b8efab48ddf4b452ad22a7))
* the media window's phone layout applies, the LED panel fits a phone, and an open menu does not shrink the screen ([#1104](https://github.com/mattgodbolt/jsbeeb/issues/1104)) ([19ad103](https://github.com/mattgodbolt/jsbeeb/commit/19ad1038969f67718968071faef66a78e60351ea))

## [1.25.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.24.1...v1.25.0) (2026-09-07)


### Features

* MachineSession presses keys by matrix position, reports what is held, and refuses to drop a key while interrupted typing owns the keyboard ([#1093](https://github.com/mattgodbolt/jsbeeb/issues/1093)) ([4ffd7fc](https://github.com/mattgodbolt/jsbeeb/commit/4ffd7fc56673fe8c655d0c2bec2ac252435891d3))
* MachineSession reads and writes a chosen sideways bank or shadow RAM, and reports what is paged in ([#1094](https://github.com/mattgodbolt/jsbeeb/issues/1094)) ([94700ac](https://github.com/mattgodbolt/jsbeeb/commit/94700aca6492ff25b32127bc2a0b285a29fc41d4))


### Bug Fixes

* a run stopped short by a breakpoint no longer lengthens the next one ([#1092](https://github.com/mattgodbolt/jsbeeb/issues/1092)) ([bd49db0](https://github.com/mattgodbolt/jsbeeb/commit/bd49db072c24cd7b21b9f073fcb935fa06b0d2a2))
* media loads go through the drive funnels, and the URL names only what is in the drive ([#1089](https://github.com/mattgodbolt/jsbeeb/issues/1089)) ([dfcd314](https://github.com/mattgodbolt/jsbeeb/commit/dfcd314eb529fee5ada39da2bc90376253343bbd))

## [1.24.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.24.0...v1.24.1) (2026-09-06)


### Bug Fixes

* the Atom's idle address is its keyboard scan, so waiting for the prompt works after boot ([#1087](https://github.com/mattgodbolt/jsbeeb/issues/1087)) ([f47c19b](https://github.com/mattgodbolt/jsbeeb/commit/f47c19b81734b1217a9339ba3d398d4af020bde6))
* the headless Atom gets its field sync from its stand-in video, not from TestMachine ([#1086](https://github.com/mattgodbolt/jsbeeb/issues/1086)) ([9c5cd7e](https://github.com/mattgodbolt/jsbeeb/commit/9c5cd7e45ecd8b38320239b31d431a875f792d18))

## [1.24.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.23.0...v1.24.0) (2026-09-06)


### Features

* the package draws its lines: a headless root export, sharp optional, the browser kept in src/web ([#1080](https://github.com/mattgodbolt/jsbeeb/issues/1080)) ([51165a2](https://github.com/mattgodbolt/jsbeeb/commit/51165a26d6fa7008fa01fb3eb484acec73ff46f0))
* the session loads discs by any reference the page's URL accepts, through one headless resolver ([#1078](https://github.com/mattgodbolt/jsbeeb/issues/1078)) ([aedb27d](https://github.com/mattgodbolt/jsbeeb/commit/aedb27d8b6bec20eba29c0fcb2306505e1cfa508))


### Bug Fixes

* fast tape and the hidden-tab hold see the Atom's cassette motor ([#1081](https://github.com/mattgodbolt/jsbeeb/issues/1081)) ([003d77b](https://github.com/mattgodbolt/jsbeeb/commit/003d77bb07f9d7c02e8a5de1cff84270769bb030))
* one typing routine for the page and the headless machine, and the Atom stops dropping pasted keys ([#1082](https://github.com/mattgodbolt/jsbeeb/issues/1082)) ([aa14762](https://github.com/mattgodbolt/jsbeeb/commit/aa1476254b8770d08e486c1090a4f55387e23725))
* ship the Econet filestore's code and disc with the build ([#1055](https://github.com/mattgodbolt/jsbeeb/issues/1055)) ([1885230](https://github.com/mattgodbolt/jsbeeb/commit/188523088212d907f9367599bd414f61cb97a27b))
* stop the fast-forward and frameSkip frame skips multiplying ([#1038](https://github.com/mattgodbolt/jsbeeb/issues/1038)) ([499731e](https://github.com/mattgodbolt/jsbeeb/commit/499731e676800a69263796c97b858817d9e845c4))


### Performance Improvements

* build the BASIC tokeniser's Master CPU once and share it ([#1040](https://github.com/mattgodbolt/jsbeeb/issues/1040)) ([946a6cf](https://github.com/mattgodbolt/jsbeeb/commit/946a6cf39307e05d26505d3a8873004b4b602a16))

## [1.23.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.22.4...v1.23.0) (2026-09-01)


### Features

* draw the top bar's icons from Bootstrap Icons ([#1020](https://github.com/mattgodbolt/jsbeeb/issues/1020)) ([b48bff6](https://github.com/mattgodbolt/jsbeeb/commit/b48bff6b4246a33caa60eb96810e78e53658eade))
* give the top bar's menus an icon tier below xl ([#1019](https://github.com/mattgodbolt/jsbeeb/issues/1019)) ([e3a3ee5](https://github.com/mattgodbolt/jsbeeb/commit/e3a3ee5bda7cac77bc133aeb297e1833aed0948d))
* trim the top bar so it fits one row on laptop screens ([#1018](https://github.com/mattgodbolt/jsbeeb/issues/1018)) ([17f4438](https://github.com/mattgodbolt/jsbeeb/commit/17f443841122eb7cddebd7972966ceff2dcac1c9))


### Bug Fixes

* count ORA in the back-disassembly heuristic, and move it onto the disassembler ([#1013](https://github.com/mattgodbolt/jsbeeb/issues/1013)) ([2fd3e8c](https://github.com/mattgodbolt/jsbeeb/commit/2fd3e8cfff6db98de2aba57db6f38f603ec6c72f))
* let the back-disassembly heuristic accept a run scoring nothing ([#1017](https://github.com/mattgodbolt/jsbeeb/issues/1017)) ([4592277](https://github.com/mattgodbolt/jsbeeb/commit/4592277eb0bc7e4257c84c393610e9742668096e))

## [1.22.4](https://github.com/mattgodbolt/jsbeeb/compare/v1.22.3...v1.22.4) (2026-09-01)


### Bug Fixes

* guard filestore access when Econet is not fitted ([#1009](https://github.com/mattgodbolt/jsbeeb/issues/1009)) ([37528e9](https://github.com/mattgodbolt/jsbeeb/commit/37528e9018497b25104044d5f72fc3c5aa759966))
* keep the emulator paused behind a save or load state error dialog ([#1006](https://github.com/mattgodbolt/jsbeeb/issues/1006)) ([d43437c](https://github.com/mattgodbolt/jsbeeb/commit/d43437c793989e35ed59668eb93def04b1ca35a2))
* load http and zipped ROMs on the Atom ([#1011](https://github.com/mattgodbolt/jsbeeb/issues/1011)) ([1752202](https://github.com/mattgodbolt/jsbeeb/commit/1752202bb2c92efed40acdc2b2eb0af420f0dad1))
* record the default boot disc in save states and verify discs on restore ([#1008](https://github.com/mattgodbolt/jsbeeb/issues/1008)) ([033dc8d](https://github.com/mattgodbolt/jsbeeb/commit/033dc8d50c81675d7ebd8d11d6ecfd898fbfd49a))
* score the debugger's back-disassembly boost on the address, not the text ([#1005](https://github.com/mattgodbolt/jsbeeb/issues/1005)) ([fe1d685](https://github.com/mattgodbolt/jsbeeb/commit/fe1d685c97b2fb8f4c385cd9a9fc97a4fa853284))
* stop a failed Google Drive load reaching the drive as undefined ([#1007](https://github.com/mattgodbolt/jsbeeb/issues/1007)) ([5a5c8eb](https://github.com/mattgodbolt/jsbeeb/commit/5a5c8eb9edb4fb82dee6b02431ebf56595c051d6))
* stop machine construction mutating the shared CMOS defaults ([#1004](https://github.com/mattgodbolt/jsbeeb/issues/1004)) ([66ab645](https://github.com/mattgodbolt/jsbeeb/commit/66ab64544a5250d394783d06dfe869efbacc8ea0))
* throw when extra ROMs exceed the free sideways banks ([#1010](https://github.com/mattgodbolt/jsbeeb/issues/1010)) ([02720c4](https://github.com/mattgodbolt/jsbeeb/commit/02720c446fe5a4df708426e2a7c47e352b8749a6))

## [1.22.3](https://github.com/mattgodbolt/jsbeeb/compare/v1.22.2...v1.22.3) (2026-08-31)


### Bug Fixes

* persist the picker autoboot tick into the URL ([#993](https://github.com/mattgodbolt/jsbeeb/issues/993)) ([1b165f8](https://github.com/mattgodbolt/jsbeeb/commit/1b165f854aa1d76cc04248e8ae8eaa2544b0c124))
* shift-N in the debugger stepped the CPU then threw ([#999](https://github.com/mattgodbolt/jsbeeb/issues/999)) ([aa6ba3f](https://github.com/mattgodbolt/jsbeeb/commit/aa6ba3f420ac374ba4e8f04afedbb2b3a3bb1e00))

## [1.22.2](https://github.com/mattgodbolt/jsbeeb/compare/v1.22.1...v1.22.2) (2026-08-31)


### Bug Fixes

* five smallnesses from the fresh-eyes sweep ([#982](https://github.com/mattgodbolt/jsbeeb/issues/982)) ([9b34ca5](https://github.com/mattgodbolt/jsbeeb/commit/9b34ca5d430f0fe05586b235aca027e2497094e6))
* guard loadTapeImage against an empty reference and quieten the tape menu ([#974](https://github.com/mattgodbolt/jsbeeb/issues/974)) ([5660c33](https://github.com/mattgodbolt/jsbeeb/commit/5660c330b7c4d677b762e9f176c0a4b90147ce7c))
* report Google Drive picker errors instead of failing silently ([#975](https://github.com/mattgodbolt/jsbeeb/issues/975)) ([b58f1df](https://github.com/mattgodbolt/jsbeeb/commit/b58f1dfebdf06ee800b950c93cfd16b24ee227b8))
* route the ADC when the microphone is disabled and reject invalid channels ([#976](https://github.com/mattgodbolt/jsbeeb/issues/976)) ([1224d8b](https://github.com/mattgodbolt/jsbeeb/commit/1224d8b49e0ad463b421363e808e581a6255f08b))
* stop STH catalogue renders interleaving disc and tape lists ([#973](https://github.com/mattgodbolt/jsbeeb/issues/973)) ([6b5dc0e](https://github.com/mattgodbolt/jsbeeb/commit/6b5dc0e0e30e5641e1621b1d869544cdc9eff92b))

## [1.22.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.22.0...v1.22.1) (2026-08-30)


### Bug Fixes

* let glEnabled=true mean what it says ([#969](https://github.com/mattgodbolt/jsbeeb/issues/969)) ([629f5c3](https://github.com/mattgodbolt/jsbeeb/commit/629f5c34b240535398ba7dfddf9539ddfab633e5))
* restore two details the main.js split dropped ([#970](https://github.com/mattgodbolt/jsbeeb/issues/970)) ([32dffd8](https://github.com/mattgodbolt/jsbeeb/commit/32dffd852609228a7c77b84524738804967451d6))
* say there is nothing to download instead of throwing when drive 0 is empty ([#948](https://github.com/mattgodbolt/jsbeeb/issues/948)) ([8555fa4](https://github.com/mattgodbolt/jsbeeb/commit/8555fa4596baa03e0bde29340846e7629b931cc3))
* write the sound output, speaker amount and display mode into the URL wherever they are picked ([#943](https://github.com/mattgodbolt/jsbeeb/issues/943)) ([1d8505a](https://github.com/mattgodbolt/jsbeeb/commit/1d8505aa87e8712e772d8664493ae980ed2c1b56)), closes [#942](https://github.com/mattgodbolt/jsbeeb/issues/942)

## [1.22.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.21.0...v1.22.0) (2026-08-30)


### Features

* let a MachineSession snapshot and restore itself ([#940](https://github.com/mattgodbolt/jsbeeb/issues/940)) ([8a3c6d6](https://github.com/mattgodbolt/jsbeeb/commit/8a3c6d65a93182ea6c7597b663b0d29acbfa6fbf))

## [1.21.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.20.2...v1.21.0) (2026-08-29)


### Features

* model the speaker and the board's coupling capacitors, with a selectable sound output ([#927](https://github.com/mattgodbolt/jsbeeb/issues/927)) ([b2fc888](https://github.com/mattgodbolt/jsbeeb/commit/b2fc8883bfdb879731d253626b4b2bbdec7c024e))
* put the sound output, speaker amount and display mode on the top bar ([#928](https://github.com/mattgodbolt/jsbeeb/issues/928)) ([5ed9b0b](https://github.com/mattgodbolt/jsbeeb/commit/5ed9b0b954f41a8e46090fe540153b7934fb92e1))


### Bug Fixes

* mute the sound when the debugger is entered while the audio is stalled ([#932](https://github.com/mattgodbolt/jsbeeb/issues/932)) ([9752089](https://github.com/mattgodbolt/jsbeeb/commit/9752089c24ce1e7d1c7c8eb358289aa4c96a67e7))

## [1.20.2](https://github.com/mattgodbolt/jsbeeb/compare/v1.20.1...v1.20.2) (2026-08-28)


### Bug Fixes

* add pause and resume to the desktop menu and a debugger key legend ([#918](https://github.com/mattgodbolt/jsbeeb/issues/918)) ([7f26212](https://github.com/mattgodbolt/jsbeeb/commit/7f262128cc19dbf1c57feca9603fa27bcb620ac2))
* resample the sound chip through a windowed sinc so nothing above the output rate folds into hearing ([#919](https://github.com/mattgodbolt/jsbeeb/issues/919)) ([5c3c2c4](https://github.com/mattgodbolt/jsbeeb/commit/5c3c2c4c776d9c09f16118c0e1653a90222010a1)), closes [#862](https://github.com/mattgodbolt/jsbeeb/issues/862)

## [1.20.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.20.0...v1.20.1) (2026-08-28)


### Bug Fixes

* apply the board's output filter at the chip rate, before decimation ([#915](https://github.com/mattgodbolt/jsbeeb/issues/915)) ([f62802b](https://github.com/mattgodbolt/jsbeeb/commit/f62802b3d373579b63e9af8dcdc53304885113dd))
* drive the PAL subcarrier phase from real scanlines, not texture rows ([#908](https://github.com/mattgodbolt/jsbeeb/issues/908)) ([33f74c1](https://github.com/mattgodbolt/jsbeeb/commit/33f74c152ccd58a8edae1636c73269860b9169f9)), closes [#899](https://github.com/mattgodbolt/jsbeeb/issues/899) [#901](https://github.com/mattgodbolt/jsbeeb/issues/901) [#903](https://github.com/mattgodbolt/jsbeeb/issues/903) [#905](https://github.com/mattgodbolt/jsbeeb/issues/905)
* give the PAL display's luma the RF path's low-pass and subcarrier trap ([#909](https://github.com/mattgodbolt/jsbeeb/issues/909)) ([2a1c284](https://github.com/mattgodbolt/jsbeeb/commit/2a1c284a8fa6501230b3a0bae9b77ec7dfa77e64))
* hide the Fullscreen menu item where the API is missing and report refusals ([#912](https://github.com/mattgodbolt/jsbeeb/issues/912)) ([8c003c1](https://github.com/mattgodbolt/jsbeeb/commit/8c003c16f1cf89135374a4bea13b746a04ac5b19))
* say what was only logged: overruns, bad tapes, drops, read-only Drive discs, no speech, no gamepads ([#914](https://github.com/mattgodbolt/jsbeeb/issues/914)) ([df62a7e](https://github.com/mattgodbolt/jsbeeb/commit/df62a7e5e50986b87036efe62783d95df5bc2288))

## [1.20.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.19.3...v1.20.0) (2026-08-27)


### Features

* deepen the audio buffer while the window is unfocused ([#889](https://github.com/mattgodbolt/jsbeeb/issues/889)) ([17d7399](https://github.com/mattgodbolt/jsbeeb/commit/17d73990f29f721730006dd9c0aa3fe12f127aba))
* synthesise the sound chip in the audio worklet from timestamped register writes ([#897](https://github.com/mattgodbolt/jsbeeb/issues/897)) ([bac0fbe](https://github.com/mattgodbolt/jsbeeb/commit/bac0fbe7df6abcfe19f9d107de3b8e0abf7ae800))


### Bug Fixes

* advance the emulator on a timer instead of requestAnimationFrame ([#891](https://github.com/mattgodbolt/jsbeeb/issues/891)) ([8daf02e](https://github.com/mattgodbolt/jsbeeb/commit/8daf02ee2d5eb8b793496a1e237230e51b0ed633))
* initialise Google Drive on the first click that needs it, not at boot ([#896](https://github.com/mattgodbolt/jsbeeb/issues/896)) ([4a4eb01](https://github.com/mattgodbolt/jsbeeb/commit/4a4eb01f3dad2e96940b60c33a8d62d5b205c4f4))
* only create the Music 5000 audio context when one is fitted ([#895](https://github.com/mattgodbolt/jsbeeb/issues/895)) ([4bcc1ac](https://github.com/mattgodbolt/jsbeeb/commit/4bcc1ac1a1ce7ec30cc98ad583eda92cd50348bb))
* stop the audio queue chopping buffers during normal running, and instrument the clicks ([#886](https://github.com/mattgodbolt/jsbeeb/issues/886)) ([5d64c46](https://github.com/mattgodbolt/jsbeeb/commit/5d64c46097f13fefa77174fafd3139f7eb61bf5a))

## [1.19.3](https://github.com/mattgodbolt/jsbeeb/compare/v1.19.2...v1.19.3) (2026-08-25)


### Bug Fixes

* cancel the sound chip's DC pedestal as the hardware does ([#879](https://github.com/mattgodbolt/jsbeeb/issues/879)) ([4e1ab49](https://github.com/mattgodbolt/jsbeeb/commit/4e1ab4976cdf9551a003637587e33dc11a0d62e6))
* replace the resonant output filter with the board's actual response ([#880](https://github.com/mattgodbolt/jsbeeb/issues/880)) ([43c750f](https://github.com/mattgodbolt/jsbeeb/commit/43c750fa32b0005b89919bf1c3d8fa7f907338bd))
* stop the audio rate control warbling at the display frame rate ([#881](https://github.com/mattgodbolt/jsbeeb/issues/881)) ([d6bfd8c](https://github.com/mattgodbolt/jsbeeb/commit/d6bfd8cb3447850b750de40fe70330e89b726710))

## [1.19.2](https://github.com/mattgodbolt/jsbeeb/compare/v1.19.1...v1.19.2) (2026-08-22)


### Bug Fixes

* apply teletext control codes seen while a bitmap mode is displayed ([#873](https://github.com/mattgodbolt/jsbeeb/issues/873)) ([90449f0](https://github.com/mattgodbolt/jsbeeb/commit/90449f0f4ae8b91582986d03705cbf5ef1420c9e))
* let the Video ULA switch its output at 2MHz in 1MHz modes ([#877](https://github.com/mattgodbolt/jsbeeb/issues/877)) ([670923c](https://github.com/mattgodbolt/jsbeeb/commit/670923c2e9083bb6ff8ce508125c17f9d1d4534f))

## [1.19.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.19.0...v1.19.1) (2026-08-15)


### Bug Fixes

* keep URLs readable by only escaping what delimits ([#866](https://github.com/mattgodbolt/jsbeeb/issues/866)) ([5588f95](https://github.com/mattgodbolt/jsbeeb/commit/5588f953e721bf0a197ee0e138a0634bf8e64146))

## [1.19.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.18.0...v1.19.0) (2026-08-15)


### Features

* ask for a low latency canvas ([#856](https://github.com/mattgodbolt/jsbeeb/issues/856)) ([4fa235a](https://github.com/mattgodbolt/jsbeeb/commit/4fa235a7c600c175d43c5f4c1bef8708d31fb7a7))


### Bug Fixes

* size the audio start threshold from the latency target ([#859](https://github.com/mattgodbolt/jsbeeb/issues/859)) ([dbf7e52](https://github.com/mattgodbolt/jsbeeb/commit/dbf7e52f08ac0ca0d304da7f8d214cb6818bf320))

## [1.18.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.17.1...v1.18.0) (2026-08-13)


### Features

* add the reconstructed discs to the HFE archive ([#831](https://github.com/mattgodbolt/jsbeeb/issues/831)) ([80eb015](https://github.com/mattgodbolt/jsbeeb/commit/80eb0151d842e0bf0d36577ced9a824e67b0beb6))
* step MachineSession by frames rather than by cycles ([#850](https://github.com/mattgodbolt/jsbeeb/issues/850)) ([a9bccc4](https://github.com/mattgodbolt/jsbeeb/commit/a9bccc45428fe55915c64676ad04740053cac762))


### Bug Fixes

* give CA2/CB2 pulse mode a real width ([#836](https://github.com/mattgodbolt/jsbeeb/issues/836)) ([e7afa21](https://github.com/mattgodbolt/jsbeeb/commit/e7afa2122ed3cb4a831d6f1240e9aaec26feb8fc))
* keep the touchscreen polling across a snapshot restore ([#839](https://github.com/mattgodbolt/jsbeeb/issues/839)) ([b5f3679](https://github.com/mattgodbolt/jsbeeb/commit/b5f3679ddc53e7900afc17068bba0c334b89b8d2))
* model teletext conceal as a state, not a recolour ([#840](https://github.com/mattgodbolt/jsbeeb/issues/840)) ([03e6163](https://github.com/mattgodbolt/jsbeeb/commit/03e6163d545ee02165344e5d7ddc382818da08f9)), closes [#833](https://github.com/mattgodbolt/jsbeeb/issues/833)
* restore the emulator display ([#847](https://github.com/mattgodbolt/jsbeeb/issues/847)) ([ffba2c5](https://github.com/mattgodbolt/jsbeeb/commit/ffba2c517238ff33f6159a053bed29f7a294f93a))
* say when a load fails instead of failing silently ([#829](https://github.com/mattgodbolt/jsbeeb/issues/829)) ([48d87cf](https://github.com/mattgodbolt/jsbeeb/commit/48d87cf0f583f94d0a1e1d563641102253a40b5b))
* say which files a zip archive held but did not load ([#837](https://github.com/mattgodbolt/jsbeeb/issues/837)) ([4e8f406](https://github.com/mattgodbolt/jsbeeb/commit/4e8f406e8116fea8feed4178f7f00a52429a01a8))
* snapshot the teletext adaptor, and return after rejecting a failed load ([#838](https://github.com/mattgodbolt/jsbeeb/issues/838)) ([7fdd226](https://github.com/mattgodbolt/jsbeeb/commit/7fdd226ac8993a8f89c7701cff701c5d842cab10)), closes [#745](https://github.com/mattgodbolt/jsbeeb/issues/745)
* stop the unstyled flash on load ([#844](https://github.com/mattgodbolt/jsbeeb/issues/844)) ([4a9051b](https://github.com/mattgodbolt/jsbeeb/commit/4a9051b85489a2001e82fd718a2f9ce683f17ddf))

## [1.17.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.17.0...v1.17.1) (2026-08-12)


### Bug Fixes

* ack printer output so programs do not wait for a printer window ([#813](https://github.com/mattgodbolt/jsbeeb/issues/813)) ([2ebf0cb](https://github.com/mattgodbolt/jsbeeb/commit/2ebf0cbc7a3d7f7ca4c9f5774254a1ba97fb9759)), closes [#288](https://github.com/mattgodbolt/jsbeeb/issues/288)
* decode every member of a multi-member gzip ([#823](https://github.com/mattgodbolt/jsbeeb/issues/823)) ([34afb25](https://github.com/mattgodbolt/jsbeeb/commit/34afb254ba7a89b4da57d49e75d6cefa17b014e3))
* let go of a toast once it has been and gone ([#810](https://github.com/mattgodbolt/jsbeeb/issues/810)) ([14e97bb](https://github.com/mattgodbolt/jsbeeb/commit/14e97bb0e71777ff7c8218371b02e80d293c8472))
* let sniff-disc-layout read a mirror's compressed blobs ([#820](https://github.com/mattgodbolt/jsbeeb/issues/820)) ([8c46f43](https://github.com/mattgodbolt/jsbeeb/commit/8c46f43a7dcddb61ac2ae15504733c1d9b5633a0))
* put an HFE from the archive in the drive the same way as everything else ([#814](https://github.com/mattgodbolt/jsbeeb/issues/814)) ([c0ad224](https://github.com/mattgodbolt/jsbeeb/commit/c0ad2240b64a9e099e6e22951234b3753720e98a))
* put port A data on the pins before the CA2 strobe falls ([#817](https://github.com/mattgodbolt/jsbeeb/issues/817)) ([54bfa34](https://github.com/mattgodbolt/jsbeeb/commit/54bfa3494561d1410a74bc6fbfb2aa28d5db2deb)), closes [#816](https://github.com/mattgodbolt/jsbeeb/issues/816)
* say when a disc write goes nowhere ([#811](https://github.com/mattgodbolt/jsbeeb/issues/811)) ([602be9e](https://github.com/mattgodbolt/jsbeeb/commit/602be9eea6bddd7519ae2db478051f502b26341b))
* stop four silent failures failing silently ([#815](https://github.com/mattgodbolt/jsbeeb/issues/815)) ([e67be21](https://github.com/mattgodbolt/jsbeeb/commit/e67be219730fb15b450d8840a97c0393816a2c99))

## [1.17.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.16.0...v1.17.0) (2026-08-09)


### Features

* add a toast, for saying something that needs nothing doing about it ([#796](https://github.com/mattgodbolt/jsbeeb/issues/796)) ([06cdabf](https://github.com/mattgodbolt/jsbeeb/commit/06cdabf800af4c08ca8a3ea41461fb94d635e9fa))
* browse the HFE disc archive from within jsbeeb ([#800](https://github.com/mattgodbolt/jsbeeb/issues/800)) ([4f8458c](https://github.com/mattgodbolt/jsbeeb/commit/4f8458cd4082bdc41042ad5fab2ef73caefbe69a))
* let a drive be set to 40 or 80 tracks ([#792](https://github.com/mattgodbolt/jsbeeb/issues/792)) ([3f96acc](https://github.com/mattgodbolt/jsbeeb/commit/3f96acc260694a42e25c339ff7a5133119b45c4e))


### Bug Fixes

* keep the unzipped name when loading from the STH archive ([#806](https://github.com/mattgodbolt/jsbeeb/issues/806)) ([3b914cc](https://github.com/mattgodbolt/jsbeeb/commit/3b914cc190c450ececc71355fd362f57eb989e4b))
* let sniff-disc-layout take the directory where its usage says ([#804](https://github.com/mattgodbolt/jsbeeb/issues/804)) ([e805568](https://github.com/mattgodbolt/jsbeeb/commit/e805568b5b96ff08256a55cb6efadb17c2abc0ba))
* read a 40 track disc that a flux image holds as an 80 track drive saw it ([#799](https://github.com/mattgodbolt/jsbeeb/issues/799)) ([bc88a46](https://github.com/mattgodbolt/jsbeeb/commit/bc88a46c3afa75db58beb6856974da46c4300c57))
* read a 40 track disc the way a 40 track drive wrote it ([#791](https://github.com/mattgodbolt/jsbeeb/issues/791)) ([e2a5e6a](https://github.com/mattgodbolt/jsbeeb/commit/e2a5e6a7a6dd56a9807d5fedecbee0b43ab48a3c))
* survive a bad start (bad image, bad model, unseen audio warning) ([#808](https://github.com/mattgodbolt/jsbeeb/issues/808)) ([9d876e6](https://github.com/mattgodbolt/jsbeeb/commit/9d876e60a5520d5f52ff92c7ecb1e134d51a2ad2))
* take an HFE out of a zip ([#809](https://github.com/mattgodbolt/jsbeeb/issues/809)) ([e43975e](https://github.com/mattgodbolt/jsbeeb/commit/e43975ec71918a800fd30f501498998300050547))
* toast the notices that were using the error dialog ([#807](https://github.com/mattgodbolt/jsbeeb/issues/807)) ([68c3b68](https://github.com/mattgodbolt/jsbeeb/commit/68c3b688390fa1070ccf8aae35542242325f8879))
* unzip an ADFS disc image ([#802](https://github.com/mattgodbolt/jsbeeb/issues/802)) ([8f11bd4](https://github.com/mattgodbolt/jsbeeb/commit/8f11bd4c3a6047ddcf9d7a7fc513020437042f2a))

## [1.16.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.15.0...v1.16.0) (2026-08-08)


### Features

* add a disc surface visualiser ([#774](https://github.com/mattgodbolt/jsbeeb/issues/774)) ([5e3a7b2](https://github.com/mattgodbolt/jsbeeb/commit/5e3a7b27e80f78481a836778dd1cc3bd08cc4c50))
* add an xBR display mode that smooths the picture ([#762](https://github.com/mattgodbolt/jsbeeb/issues/762)) ([30fdd39](https://github.com/mattgodbolt/jsbeeb/commit/30fdd39b1f4509ac73886415fd8dadfe84979806))
* load STH discs and tapes from the bbc.xania.org mirror ([#689](https://github.com/mattgodbolt/jsbeeb/issues/689)) ([614b57d](https://github.com/mattgodbolt/jsbeeb/commit/614b57d4c0fb75594f6e4d5482b7b36d3e602a28))
* mirror Stairway to Hell archive into S3 ([#688](https://github.com/mattgodbolt/jsbeeb/issues/688)) ([ef32159](https://github.com/mattgodbolt/jsbeeb/commit/ef3215944b4fca7ca00ed878ffa992fc7e596df8))


### Bug Fixes

* count the Atom's cycleSeconds in real seconds ([#755](https://github.com/mattgodbolt/jsbeeb/issues/755)) ([9814a65](https://github.com/mattgodbolt/jsbeeb/commit/9814a65473f21d97dccb71bed20f8cb54b7a236c)), closes [#751](https://github.com/mattgodbolt/jsbeeb/issues/751)
* give the external second processor its real CMOS instruction set ([#752](https://github.com/mattgodbolt/jsbeeb/issues/752)) ([36f28e0](https://github.com/mattgodbolt/jsbeeb/commit/36f28e0547c2c21333263b7e9fd77e71e12a6814)), closes [#746](https://github.com/mattgodbolt/jsbeeb/issues/746)
* handle every 1770 force interrupt condition instead of throwing ([#763](https://github.com/mattgodbolt/jsbeeb/issues/763)) ([5574446](https://github.com/mattgodbolt/jsbeeb/commit/55744461ca9fb3012e5c0c39f59771edc613f864)), closes [#761](https://github.com/mattgodbolt/jsbeeb/issues/761)
* keep the display working when a filter will not build ([#780](https://github.com/mattgodbolt/jsbeeb/issues/780)) ([3c7645e](https://github.com/mattgodbolt/jsbeeb/commit/3c7645e8f4da31f08c89b9fe5606dc040cf645b5))
* keep the touchscreen polling instead of crashing the emulator ([#759](https://github.com/mattgodbolt/jsbeeb/issues/759)) ([b7b2daa](https://github.com/mattgodbolt/jsbeeb/commit/b7b2daa0ec760b7ab74a1cd9c820a263a583705b)), closes [#758](https://github.com/mattgodbolt/jsbeeb/issues/758)
* keep writing back a disc image with a damaged sector ([#789](https://github.com/mattgodbolt/jsbeeb/issues/789)) ([0ec24c8](https://github.com/mattgodbolt/jsbeeb/commit/0ec24c88bd2591c9114f88c25f84e4e73d9f4ccb))
* latch the Tube ULA's NMI request to the parasite ([#754](https://github.com/mattgodbolt/jsbeeb/issues/754)) ([e05c742](https://github.com/mattgodbolt/jsbeeb/commit/e05c74240ad846ef4ff722c2dd8ac93436b92b03))
* record tracks written to a disc with no write-track callback ([#777](https://github.com/mattgodbolt/jsbeeb/issues/777)) ([323b723](https://github.com/mattgodbolt/jsbeeb/commit/323b723328e1c178c3b565e50b11840b021453ea))
* release GL objects when the display mode changes ([#764](https://github.com/mattgodbolt/jsbeeb/issues/764)) ([873ee29](https://github.com/mattgodbolt/jsbeeb/commit/873ee29f6fedf49b4cdea7000c4fd632a0010f86))
* repaint displays that run with the CRTC's R4 at zero ([#767](https://github.com/mattgodbolt/jsbeeb/issues/767)) ([c115932](https://github.com/mattgodbolt/jsbeeb/commit/c115932b6071232d6a5b13ccf7e0621941559905))
* stop the disc panel's readout reflowing as it updates ([#788](https://github.com/mattgodbolt/jsbeeb/issues/788)) ([d378a24](https://github.com/mattgodbolt/jsbeeb/commit/d378a248be3ee77bd815f35aee68579c2864fbc3))


### Performance Improvements

* decode flux marks with 32 bit words instead of BigInts ([#753](https://github.com/mattgodbolt/jsbeeb/issues/753)) ([c87c134](https://github.com/mattgodbolt/jsbeeb/commit/c87c134fe6d80539004161e2fb290aa1e1ba37de)), closes [#749](https://github.com/mattgodbolt/jsbeeb/issues/749)

## [1.15.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.14.0...v1.15.0) (2026-08-02)


### Features

* document key remapping, and report mappings that can't be applied ([#750](https://github.com/mattgodbolt/jsbeeb/issues/750)) ([3495a77](https://github.com/mattgodbolt/jsbeeb/commit/3495a77b6f4ef4984b6a5f8092707e0b2d9d46a8))
* fit each machine the second processor it was sold with ([5b045c5](https://github.com/mattgodbolt/jsbeeb/commit/5b045c54cbc9995545acf967f6d3775f3eab3232))


### Bug Fixes

* clock the second processor at its own 3MHz ([#732](https://github.com/mattgodbolt/jsbeeb/issues/732)) ([aeadc31](https://github.com/mattgodbolt/jsbeeb/commit/aeadc31affe136332b239ebb08fe8fe289481a71)), closes [#703](https://github.com/mattgodbolt/jsbeeb/issues/703)
* discard stale teletext channel fetches ([#734](https://github.com/mattgodbolt/jsbeeb/issues/734)) ([30229c5](https://github.com/mattgodbolt/jsbeeb/commit/30229c564a7c1f51a1225a59910049ec7b051fa1))
* let Safari finish blob downloads before the URL is revoked ([#741](https://github.com/mattgodbolt/jsbeeb/issues/741)) ([b7501b4](https://github.com/mattgodbolt/jsbeeb/commit/b7501b4b7b23f534aedf7e3caafc151b8ccbffa7)), closes [#494](https://github.com/mattgodbolt/jsbeeb/issues/494)
* model serial transmit timing ([#738](https://github.com/mattgodbolt/jsbeeb/issues/738)) ([00336ff](https://github.com/mattgodbolt/jsbeeb/commit/00336ff14a189eee11e1815076dee6890ec490c9)), closes [#66](https://github.com/mattgodbolt/jsbeeb/issues/66)
* refuse to save a disc an SSD or DSD cannot hold ([#740](https://github.com/mattgodbolt/jsbeeb/issues/740)) ([adc55c8](https://github.com/mattgodbolt/jsbeeb/commit/adc55c87cf8c208037ed9bbba985fe238a4efa16))
* report teletext channel load failures to the user ([#742](https://github.com/mattgodbolt/jsbeeb/issues/742)) ([b6411eb](https://github.com/mattgodbolt/jsbeeb/commit/b6411eb6aa8a5bf3089b1fdf3dac2b0aead41408))


### Performance Improvements

* skip the shortfall scan when forcing an SSD or DSD save ([#744](https://github.com/mattgodbolt/jsbeeb/issues/744)) ([6aad144](https://github.com/mattgodbolt/jsbeeb/commit/6aad14458240cdfcdebd21047051b1abfb9b2e17))

## [1.14.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.13.1...v1.14.0) (2026-07-30)


### Features

* allow MachineSession to attach a Tube 65C02 co-processor ([#706](https://github.com/mattgodbolt/jsbeeb/issues/706)) ([2999610](https://github.com/mattgodbolt/jsbeeb/commit/299961068fb0a91bd726dfe87ad215dd92e3d6db))
* save and restore second processor state ([#719](https://github.com/mattgodbolt/jsbeeb/issues/719)) ([c346d77](https://github.com/mattgodbolt/jsbeeb/commit/c346d779e1e09b2c6c955846a45997dad19cc47c))


### Bug Fixes

* defer the restart instead of discarding the change ([#721](https://github.com/mattgodbolt/jsbeeb/issues/721)) ([9123a0e](https://github.com/mattgodbolt/jsbeeb/commit/9123a0eb0a2cbf4505b23bef4a621d1f5a53ad18)), closes [#717](https://github.com/mattgodbolt/jsbeeb/issues/717)
* let the configuration dialog scroll on short screens ([#726](https://github.com/mattgodbolt/jsbeeb/issues/726)) ([c8ae1d4](https://github.com/mattgodbolt/jsbeeb/commit/c8ae1d451ca4fb907910caaf804c8fe179f80afd))
* make ?cpuMultiplier= run the CPU faster than the peripherals again ([#725](https://github.com/mattgodbolt/jsbeeb/issues/725)) ([4c57345](https://github.com/mattgodbolt/jsbeeb/commit/4c57345fbcdcace4f56f68a7c11c401ccd7b39ff))
* poll the teletext adaptor so it receives broadcast data ([#720](https://github.com/mattgodbolt/jsbeeb/issues/720)) ([07265e0](https://github.com/mattgodbolt/jsbeeb/commit/07265e082f0759a2b904fe6f0669301f4cfeb6f0))
* use clientX/Y for mouse coordinates ([#696](https://github.com/mattgodbolt/jsbeeb/issues/696)) ([8e87f9f](https://github.com/mattgodbolt/jsbeeb/commit/8e87f9ffbd8f1cfe9823639eb3430755cac9e18b))
* work around Chrome 150 V8 bug that wedged the emulator after ~1 minute ([#704](https://github.com/mattgodbolt/jsbeeb/issues/704)) ([efc42cb](https://github.com/mattgodbolt/jsbeeb/commit/efc42cb730a8bbcf5e1f9e7cbfe28e2f7143e317))
* write two-byte Tube R3 transfers into the right FIFO ([#718](https://github.com/mattgodbolt/jsbeeb/issues/718)) ([256d08f](https://github.com/mattgodbolt/jsbeeb/commit/256d08f8c83a6210098e86bf1a550847b3d8053b))

## [1.13.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.13.0...v1.13.1) (2026-05-11)


### Bug Fixes

* use process.defaultApp to detect packaged Electron app ([#692](https://github.com/mattgodbolt/jsbeeb/issues/692)) ([653a5f2](https://github.com/mattgodbolt/jsbeeb/commit/653a5f2c4a0c4b32dfcaf44f581520b43d117035))

## [1.13.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.12.0...v1.13.0) (2026-04-23)


### Features

* add Acorn Atom model definitions and ROM assets ([#635](https://github.com/mattgodbolt/jsbeeb/issues/635)) ([388ca1a](https://github.com/mattgodbolt/jsbeeb/commit/388ca1aead8a54312424332919092578dd52940b))
* add Atom 1-bit speaker channel to SoundChip ([#647](https://github.com/mattgodbolt/jsbeeb/issues/647)) ([0bd8f11](https://github.com/mattgodbolt/jsbeeb/commit/0bd8f1153a568699d5078aa1605fd704a1958cb0))
* add Atom hostname detection and MMC URL parameter ([#650](https://github.com/mattgodbolt/jsbeeb/issues/650)) ([4c6be7a](https://github.com/mattgodbolt/jsbeeb/commit/4c6be7a80526bbf67866a36d8220e4717b6a7033))
* add Atom keyboard mapping utilities ([#637](https://github.com/mattgodbolt/jsbeeb/issues/637)) ([a49afde](https://github.com/mattgodbolt/jsbeeb/commit/a49afdeabf334bc2afaceeff189ba601012131ad))
* add Atom MMC/SD card interface ([#644](https://github.com/mattgodbolt/jsbeeb/issues/644)) ([6ec0361](https://github.com/mattgodbolt/jsbeeb/commit/6ec036126031e105a04b565bdee296493b23c0f4))
* add Atom PPIA (8255 Peripheral Interface Adapter) ([#648](https://github.com/mattgodbolt/jsbeeb/issues/648)) ([1584bd3](https://github.com/mattgodbolt/jsbeeb/commit/1584bd3508dd7662e44c7ed08ed6d2990bb2e92c))
* add Atom snapshot/restore support ([#653](https://github.com/mattgodbolt/jsbeeb/issues/653)) ([0708415](https://github.com/mattgodbolt/jsbeeb/commit/07084157fb1356f20ee9ccd14c8699172b927365))
* add Atom support to MachineSession and emulator skill ([#677](https://github.com/mattgodbolt/jsbeeb/issues/677)) ([0c1de51](https://github.com/mattgodbolt/jsbeeb/commit/0c1de51b9e1ae232ef7669f50436b53968a82b74))
* add AtomCpu6502 subclass for Atom memory map and devices ([#652](https://github.com/mattgodbolt/jsbeeb/issues/652)) ([a0bd4bc](https://github.com/mattgodbolt/jsbeeb/commit/a0bd4bcd0ada3614de40b56aea4b660729cc9e05))
* add cassette play/stop control for Atom tape models ([#675](https://github.com/mattgodbolt/jsbeeb/issues/675)) ([efe0bdd](https://github.com/mattgodbolt/jsbeeb/commit/efe0bdddc8e4b2541d5cf6e80bacd389a17907de))
* add keyboard adapter pattern for BBC/Atom routing ([#651](https://github.com/mattgodbolt/jsbeeb/issues/651)) ([3857d9e](https://github.com/mattgodbolt/jsbeeb/commit/3857d9e54de0d461f857a740b25ba81dfeb2d1f8))
* add MC6847 video chip emulation for Acorn Atom ([#636](https://github.com/mattgodbolt/jsbeeb/issues/636)) ([a9b71b3](https://github.com/mattgodbolt/jsbeeb/commit/a9b71b36c05361fd6ee1fb2b8e0f35793ad1d957))
* extend tape handling for Acorn Atom format ([#649](https://github.com/mattgodbolt/jsbeeb/issues/649)) ([91cd39e](https://github.com/mattgodbolt/jsbeeb/commit/91cd39e12d5eb1cb41d55ae864076d2a97b8b5c5))
* remove VITE_ATOM_ENABLED gate ([#662](https://github.com/mattgodbolt/jsbeeb/issues/662)) ([21eada6](https://github.com/mattgodbolt/jsbeeb/commit/21eada6fcf885218fefcfacae8238e9e56631851))
* wire Atom support into main.js ([#660](https://github.com/mattgodbolt/jsbeeb/issues/660)) ([df1381c](https://github.com/mattgodbolt/jsbeeb/commit/df1381c963dd7adcd203b227b0dd5da90d0218ac))


### Bug Fixes

* add DC-blocking filter to Atom speaker output ([#666](https://github.com/mattgodbolt/jsbeeb/issues/666)) ([8efe781](https://github.com/mattgodbolt/jsbeeb/commit/8efe78151c608f070709164513265ac0a101e231))
* add debounce gap between paste key releases on Atom ([#679](https://github.com/mattgodbolt/jsbeeb/issues/679)) ([dae097a](https://github.com/mattgodbolt/jsbeeb/commit/dae097a3e9a88a2d16da7499cc6fb9480849df46))
* Atom tests, PPIA mirroring, and speaker timing ([#680](https://github.com/mattgodbolt/jsbeeb/issues/680)) ([3276adf](https://github.com/mattgodbolt/jsbeeb/commit/3276adf1f34db2fe2c4efc42da88c82fd0be1058))
* correct paste timing and SHIFT key for Atom ([#663](https://github.com/mattgodbolt/jsbeeb/issues/663)) ([bcb1a10](https://github.com/mattgodbolt/jsbeeb/commit/bcb1a10128e7f56bbb0ac60c7ae524d3181701fa))
* speakerChannel epoch wrong when advance() splits into chunks ([#682](https://github.com/mattgodbolt/jsbeeb/issues/682)) ([a004d99](https://github.com/mattgodbolt/jsbeeb/commit/a004d99d6a2dcd3989285e2869f6aa034a08ea3f))
* use phase-continuous wavebits for Atom tape loading ([#678](https://github.com/mattgodbolt/jsbeeb/issues/678)) ([d27b642](https://github.com/mattgodbolt/jsbeeb/commit/d27b6428f7c5e06a983bd1d5119c68fed7524e0e))

## [1.12.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.11.0...v1.12.0) (2026-04-04)


### Features

* load BeebEm UEF save state files ([#622](https://github.com/mattgodbolt/jsbeeb/issues/622)) ([92cb949](https://github.com/mattgodbolt/jsbeeb/commit/92cb9498fd0b6d63bee231b4b3d0c2223f37717d))


### Bug Fixes

* document intentional empty catch in decompress() ([#639](https://github.com/mattgodbolt/jsbeeb/issues/639)) ([2e5538f](https://github.com/mattgodbolt/jsbeeb/commit/2e5538f99c511c79b13c732b80d15ca52ead6faa))

## [1.11.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.10.1...v1.11.0) (2026-04-04)


### Features

* add configurable Tube CPU multiplier setting (issue [#134](https://github.com/mattgodbolt/jsbeeb/issues/134)) ([c19744a](https://github.com/mattgodbolt/jsbeeb/commit/c19744ad5e8037dcb87f1972660d91ad89872b2f))
* add FDC, disc drive, and disc snapshot/restore (v2 format) ([#592](https://github.com/mattgodbolt/jsbeeb/issues/592)) ([e7ac8db](https://github.com/mattgodbolt/jsbeeb/commit/e7ac8db0199889c50cc9a30b43948c0c4607700c))
* add keyDown, keyUp, and reset methods to MachineSession ([fea06b8](https://github.com/mattgodbolt/jsbeeb/commit/fea06b8f87a0fc8ad822972635d008ae6b329a3b))
* Add native menu support for web modals in Electron app ([#542](https://github.com/mattgodbolt/jsbeeb/issues/542)) ([8cdc6d0](https://github.com/mattgodbolt/jsbeeb/commit/8cdc6d0c791de2b1b0d4997b581f5c7bc6877b7b))
* add non-cycle-accurate mode for Tube 6502 instruction generation ([#584](https://github.com/mattgodbolt/jsbeeb/issues/584)) ([5455952](https://github.com/mattgodbolt/jsbeeb/commit/5455952557ad7ac7b38248ce5a1227b58234060d))
* add persistent breakpoint management to MachineSession ([#589](https://github.com/mattgodbolt/jsbeeb/issues/589)) ([465de85](https://github.com/mattgodbolt/jsbeeb/commit/465de85c2ef51c8448bfae315ce65f371f3be119))
* add rewind scrubber UI with thumbnail filmstrip ([#588](https://github.com/mattgodbolt/jsbeeb/issues/588)) ([78166cc](https://github.com/mattgodbolt/jsbeeb/commit/78166cc7f648b5a04a1a216d2db4fe21e0efc5a7))
* Add settings persistence for Electron app ([#543](https://github.com/mattgodbolt/jsbeeb/issues/543)) ([ec153a0](https://github.com/mattgodbolt/jsbeeb/commit/ec153a062dd3f3e628fd69bea8c510d3c95e0055))
* add VideoNULA palette support for MODE 7 teletext ([#575](https://github.com/mattgodbolt/jsbeeb/issues/575)) ([049bee8](https://github.com/mattgodbolt/jsbeeb/commit/049bee8a98b708bd2c1f02c485270232e6fd6428))
* add VideoNULA programmable palette support ([#574](https://github.com/mattgodbolt/jsbeeb/issues/574)) ([05d7ca3](https://github.com/mattgodbolt/jsbeeb/commit/05d7ca33458ab81bb23928168167d819c98cb2b7))
* cassette motor relay click sound with audio refactor ([#582](https://github.com/mattgodbolt/jsbeeb/issues/582)) ([05906c3](https://github.com/mattgodbolt/jsbeeb/commit/05906c380153e278e542da7336dfbac652a17710))
* Fix debugInstruction breakpoints and make type() hook-based ([#593](https://github.com/mattgodbolt/jsbeeb/issues/593)) ([00da081](https://github.com/mattgodbolt/jsbeeb/commit/00da081318fef96194373672618c99ef41396861))
* Optimised polltime routine ([#540](https://github.com/mattgodbolt/jsbeeb/issues/540)) ([72ca9f5](https://github.com/mattgodbolt/jsbeeb/commit/72ca9f50bd5e2346e8ecb04219b33f2a9af2832b))
* persist dirty disc data and embedded images in snapshots ([#594](https://github.com/mattgodbolt/jsbeeb/issues/594)) ([c4fe340](https://github.com/mattgodbolt/jsbeeb/commit/c4fe34044345f8dae616878ed95e71fc51fe1570))
* snapshot SWRAM, add capture API to TestMachine ([#606](https://github.com/mattgodbolt/jsbeeb/issues/606)) ([08c20de](https://github.com/mattgodbolt/jsbeeb/commit/08c20dece7ee19a1807aa4cc637031dda2b53bbe))
* TestMachine case handling, keyDown/keyUp, loadSidewaysRam ([#598](https://github.com/mattgodbolt/jsbeeb/issues/598)) ([ba6b656](https://github.com/mattgodbolt/jsbeeb/commit/ba6b6569921363cb59a5dfc143aa170cee2c08dd))
* Web Speech API output via RS-423 serial port (*FX3,1) ([#569](https://github.com/mattgodbolt/jsbeeb/issues/569)) ([2f01b04](https://github.com/mattgodbolt/jsbeeb/commit/2f01b041a8147d1138aa3a7e9795cbc72dd28c3c))
* Windows Electron build support ([1955a5f](https://github.com/mattgodbolt/jsbeeb/commit/1955a5f3ad7e9eb12cdff2e9860d8b0e304196ee))
* wire up accessibility switch keys for user port, ADC, and fire buttons ([#565](https://github.com/mattgodbolt/jsbeeb/issues/565)) ([faa63b9](https://github.com/mattgodbolt/jsbeeb/commit/faa63b93e520c0e08c7254668e861687996fa962))


### Bug Fixes

* add application icon for Electron ([#536](https://github.com/mattgodbolt/jsbeeb/issues/536)) ([64c8043](https://github.com/mattgodbolt/jsbeeb/commit/64c80438bf7c0f87db993b9a878665e3d3b090bc))
* add snapshotState/restoreState to FakeVideo and FakeSoundChip ([#607](https://github.com/mattgodbolt/jsbeeb/issues/607)) ([e42271a](https://github.com/mattgodbolt/jsbeeb/commit/e42271aed863ef882eb72ec066f3abd0f7bcf2da))
* always feed SAA5050 teletext pipeline from video bus ([#578](https://github.com/mattgodbolt/jsbeeb/issues/578)) ([7ff0e12](https://github.com/mattgodbolt/jsbeeb/commit/7ff0e1223b37571c26d07865b7daff0b672e8d1d))
* apply NULA paletteMode in blitter to bypass ULA XOR-7 mapping ([#583](https://github.com/mattgodbolt/jsbeeb/issues/583)) ([49ae587](https://github.com/mattgodbolt/jsbeeb/commit/49ae587eebd0b131f10f3f5106c1b70baf2b741a))
* apply Steady teletext code as Set At, not Set After ([#613](https://github.com/mattgodbolt/jsbeeb/issues/613)) ([8625dc5](https://github.com/mattgodbolt/jsbeeb/commit/8625dc5ad62569ee10becf28ca25331584183b3a))
* chdir to public/ so ROM loader finds public/roms/ when installed from npm ([#560](https://github.com/mattgodbolt/jsbeeb/issues/560)) ([593b819](https://github.com/mattgodbolt/jsbeeb/commit/593b81914d8969d9f699812c66fda4c40e5b32b8))
* consistent button2 mapping for gamepad fire buttons ([#604](https://github.com/mattgodbolt/jsbeeb/issues/604)) ([f5da9d6](https://github.com/mattgodbolt/jsbeeb/commit/f5da9d6cf9e7adaead93bcb68c6e849d8df09f5e)), closes [#503](https://github.com/mattgodbolt/jsbeeb/issues/503)
* correct 65C12 timing for dead cycles, RMW spurious ops, and ACCCON TST ([#597](https://github.com/mattgodbolt/jsbeeb/issues/597)) ([f05826a](https://github.com/mattgodbolt/jsbeeb/commit/f05826a4e62b7391cfef78d5e1641e42be9d5825))
* correct default CMOS FDRIVE step rate for BBC Master ([#581](https://github.com/mattgodbolt/jsbeeb/issues/581)) ([b1f71dc](https://github.com/mattgodbolt/jsbeeb/commit/b1f71dc52f491545c67885b961aa382b9ee7cb7a))
* decrement SP by 3 during reset sequence ([#547](https://github.com/mattgodbolt/jsbeeb/issues/547)) ([#549](https://github.com/mattgodbolt/jsbeeb/issues/549)) ([a08f9ff](https://github.com/mattgodbolt/jsbeeb/commit/a08f9ff9c0513d84792138b1a2c6e5d01912de07))
* Electron menu actions broken by Rolldown's export let optimization ([#624](https://github.com/mattgodbolt/jsbeeb/issues/624)) ([26c50ce](https://github.com/mattgodbolt/jsbeeb/commit/26c50ce8f932e54b8fa6a04074d272ce32c7bbe3))
* emulate IC37/IC36 H-blanking feed for SAA5050 pipeline (issue [#546](https://github.com/mattgodbolt/jsbeeb/issues/546)) ([#580](https://github.com/mattgodbolt/jsbeeb/issues/580)) ([7399552](https://github.com/mattgodbolt/jsbeeb/commit/7399552f345e35d7ca4f3276a62dada36cdaed2c))
* enable window scaling in Electron and modernize event handlers ([#533](https://github.com/mattgodbolt/jsbeeb/issues/533)) ([64551c9](https://github.com/mattgodbolt/jsbeeb/commit/64551c9d53c3a1a253dd1ac8f6b0f9dd9f266272))
* Fix Windows Build support ([8ffa1a0](https://github.com/mattgodbolt/jsbeeb/commit/8ffa1a037fdfd7e38e072dca65da5b1959823fb2))
* focus STH archive filter input when modal opens ([#573](https://github.com/mattgodbolt/jsbeeb/issues/573)) ([b0d5c74](https://github.com/mattgodbolt/jsbeeb/commit/b0d5c743321322fc82ff7b26538f8b492c9b4c86))
* pad SSD/DSD disc images that aren't a multiple of sector size ([#602](https://github.com/mattgodbolt/jsbeeb/issues/602)) ([2b5e9e1](https://github.com/mattgodbolt/jsbeeb/commit/2b5e9e194a984ba600eb9e91a8899eecef1cf2d0)), closes [#601](https://github.com/mattgodbolt/jsbeeb/issues/601)
* produce ^ from shift-6 in natural keyboard layout ([#605](https://github.com/mattgodbolt/jsbeeb/issues/605)) ([ff4388a](https://github.com/mattgodbolt/jsbeeb/commit/ff4388ae29762531d079d48190045529e791f032))
* reduce WD1770 head settle time from 30ms to 15ms ([#577](https://github.com/mattgodbolt/jsbeeb/issues/577)) ([7b6a068](https://github.com/mattgodbolt/jsbeeb/commit/7b6a068603d66c2feb373beed8958bb7fd8f3639))
* remove invalid package-name parameter from release-please action ([#535](https://github.com/mattgodbolt/jsbeeb/issues/535)) ([5dd0436](https://github.com/mattgodbolt/jsbeeb/commit/5dd043601282e1aae976a8cd58c2071bd2b15954))
* replace debugInstruction hook with scheduler for paste ([#609](https://github.com/mattgodbolt/jsbeeb/issues/609)) ([f3a8216](https://github.com/mattgodbolt/jsbeeb/commit/f3a821685237ff2f2c05b840edc582d704678ce5))
* speak each CR-terminated line immediately, queue without cancel ([#570](https://github.com/mattgodbolt/jsbeeb/issues/570)) ([6c2bd37](https://github.com/mattgodbolt/jsbeeb/commit/6c2bd37b5321c23d48588f4f13937a8338c49af9))
* use Node 24 in npm-publish job — npm v10 (Node 22) doesn't support OIDC trusted publishing ([#557](https://github.com/mattgodbolt/jsbeeb/issues/557)) ([f8ff684](https://github.com/mattgodbolt/jsbeeb/commit/f8ff6841afa30c88dd502bb8acd297db1ef299c9))

## [1.10.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.10.0...v1.10.1) (2026-04-04)


### Bug Fixes

* Electron menu actions broken by Rolldown's export let optimization ([#624](https://github.com/mattgodbolt/jsbeeb/issues/624)) ([26c50ce](https://github.com/mattgodbolt/jsbeeb/commit/26c50ce8f932e54b8fa6a04074d272ce32c7bbe3))

## [1.10.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.9.1...v1.10.0) (2026-04-03)


### Features

* cassette motor relay click sound with audio refactor ([#582](https://github.com/mattgodbolt/jsbeeb/issues/582)) ([05906c3](https://github.com/mattgodbolt/jsbeeb/commit/05906c380153e278e542da7336dfbac652a17710))


### Bug Fixes

* apply Steady teletext code as Set At, not Set After ([#613](https://github.com/mattgodbolt/jsbeeb/issues/613)) ([8625dc5](https://github.com/mattgodbolt/jsbeeb/commit/8625dc5ad62569ee10becf28ca25331584183b3a))
* replace debugInstruction hook with scheduler for paste ([#609](https://github.com/mattgodbolt/jsbeeb/issues/609)) ([f3a8216](https://github.com/mattgodbolt/jsbeeb/commit/f3a821685237ff2f2c05b840edc582d704678ce5))

## [1.9.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.9.0...v1.9.1) (2026-03-26)


### Bug Fixes

* add snapshotState/restoreState to FakeVideo and FakeSoundChip ([#607](https://github.com/mattgodbolt/jsbeeb/issues/607)) ([e42271a](https://github.com/mattgodbolt/jsbeeb/commit/e42271aed863ef882eb72ec066f3abd0f7bcf2da))

## [1.9.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.8.0...v1.9.0) (2026-03-26)


### Features

* snapshot SWRAM, add capture API to TestMachine ([#606](https://github.com/mattgodbolt/jsbeeb/issues/606)) ([08c20de](https://github.com/mattgodbolt/jsbeeb/commit/08c20dece7ee19a1807aa4cc637031dda2b53bbe))


### Bug Fixes

* consistent button2 mapping for gamepad fire buttons ([#604](https://github.com/mattgodbolt/jsbeeb/issues/604)) ([f5da9d6](https://github.com/mattgodbolt/jsbeeb/commit/f5da9d6cf9e7adaead93bcb68c6e849d8df09f5e)), closes [#503](https://github.com/mattgodbolt/jsbeeb/issues/503)
* pad SSD/DSD disc images that aren't a multiple of sector size ([#602](https://github.com/mattgodbolt/jsbeeb/issues/602)) ([2b5e9e1](https://github.com/mattgodbolt/jsbeeb/commit/2b5e9e194a984ba600eb9e91a8899eecef1cf2d0)), closes [#601](https://github.com/mattgodbolt/jsbeeb/issues/601)
* produce ^ from shift-6 in natural keyboard layout ([#605](https://github.com/mattgodbolt/jsbeeb/issues/605)) ([ff4388a](https://github.com/mattgodbolt/jsbeeb/commit/ff4388ae29762531d079d48190045529e791f032))

## [1.8.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.7.0...v1.8.0) (2026-03-24)


### Features

* TestMachine case handling, keyDown/keyUp, loadSidewaysRam ([#598](https://github.com/mattgodbolt/jsbeeb/issues/598)) ([ba6b656](https://github.com/mattgodbolt/jsbeeb/commit/ba6b6569921363cb59a5dfc143aa170cee2c08dd))

## [1.7.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.6.0...v1.7.0) (2026-03-22)


### Features

* add FDC, disc drive, and disc snapshot/restore (v2 format) ([#592](https://github.com/mattgodbolt/jsbeeb/issues/592)) ([e7ac8db](https://github.com/mattgodbolt/jsbeeb/commit/e7ac8db0199889c50cc9a30b43948c0c4607700c))
* add rewind scrubber UI with thumbnail filmstrip ([#588](https://github.com/mattgodbolt/jsbeeb/issues/588)) ([78166cc](https://github.com/mattgodbolt/jsbeeb/commit/78166cc7f648b5a04a1a216d2db4fe21e0efc5a7))
* Fix debugInstruction breakpoints and make type() hook-based ([#593](https://github.com/mattgodbolt/jsbeeb/issues/593)) ([00da081](https://github.com/mattgodbolt/jsbeeb/commit/00da081318fef96194373672618c99ef41396861))
* persist dirty disc data and embedded images in snapshots ([#594](https://github.com/mattgodbolt/jsbeeb/issues/594)) ([c4fe340](https://github.com/mattgodbolt/jsbeeb/commit/c4fe34044345f8dae616878ed95e71fc51fe1570))


### Bug Fixes

* correct 65C12 timing for dead cycles, RMW spurious ops, and ACCCON TST ([#597](https://github.com/mattgodbolt/jsbeeb/issues/597)) ([f05826a](https://github.com/mattgodbolt/jsbeeb/commit/f05826a4e62b7391cfef78d5e1641e42be9d5825))

## [1.6.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.5.0...v1.6.0) (2026-03-16)


### Features

* add persistent breakpoint management to MachineSession ([#589](https://github.com/mattgodbolt/jsbeeb/issues/589)) ([465de85](https://github.com/mattgodbolt/jsbeeb/commit/465de85c2ef51c8448bfae315ce65f371f3be119))

## [1.5.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.4.0...v1.5.0) (2026-03-15)


### Features

* add configurable Tube CPU multiplier setting (issue [#134](https://github.com/mattgodbolt/jsbeeb/issues/134)) ([c19744a](https://github.com/mattgodbolt/jsbeeb/commit/c19744ad5e8037dcb87f1972660d91ad89872b2f))
* add non-cycle-accurate mode for Tube 6502 instruction generation ([#584](https://github.com/mattgodbolt/jsbeeb/issues/584)) ([5455952](https://github.com/mattgodbolt/jsbeeb/commit/5455952557ad7ac7b38248ce5a1227b58234060d))
* add VideoNULA palette support for MODE 7 teletext ([#575](https://github.com/mattgodbolt/jsbeeb/issues/575)) ([049bee8](https://github.com/mattgodbolt/jsbeeb/commit/049bee8a98b708bd2c1f02c485270232e6fd6428))
* add VideoNULA programmable palette support ([#574](https://github.com/mattgodbolt/jsbeeb/issues/574)) ([05d7ca3](https://github.com/mattgodbolt/jsbeeb/commit/05d7ca33458ab81bb23928168167d819c98cb2b7))
* Web Speech API output via RS-423 serial port (*FX3,1) ([#569](https://github.com/mattgodbolt/jsbeeb/issues/569)) ([2f01b04](https://github.com/mattgodbolt/jsbeeb/commit/2f01b041a8147d1138aa3a7e9795cbc72dd28c3c))
* wire up accessibility switch keys for user port, ADC, and fire buttons ([#565](https://github.com/mattgodbolt/jsbeeb/issues/565)) ([faa63b9](https://github.com/mattgodbolt/jsbeeb/commit/faa63b93e520c0e08c7254668e861687996fa962))


### Bug Fixes

* always feed SAA5050 teletext pipeline from video bus ([#578](https://github.com/mattgodbolt/jsbeeb/issues/578)) ([7ff0e12](https://github.com/mattgodbolt/jsbeeb/commit/7ff0e1223b37571c26d07865b7daff0b672e8d1d))
* apply NULA paletteMode in blitter to bypass ULA XOR-7 mapping ([#583](https://github.com/mattgodbolt/jsbeeb/issues/583)) ([49ae587](https://github.com/mattgodbolt/jsbeeb/commit/49ae587eebd0b131f10f3f5106c1b70baf2b741a))
* correct default CMOS FDRIVE step rate for BBC Master ([#581](https://github.com/mattgodbolt/jsbeeb/issues/581)) ([b1f71dc](https://github.com/mattgodbolt/jsbeeb/commit/b1f71dc52f491545c67885b961aa382b9ee7cb7a))
* emulate IC37/IC36 H-blanking feed for SAA5050 pipeline (issue [#546](https://github.com/mattgodbolt/jsbeeb/issues/546)) ([#580](https://github.com/mattgodbolt/jsbeeb/issues/580)) ([7399552](https://github.com/mattgodbolt/jsbeeb/commit/7399552f345e35d7ca4f3276a62dada36cdaed2c))
* focus STH archive filter input when modal opens ([#573](https://github.com/mattgodbolt/jsbeeb/issues/573)) ([b0d5c74](https://github.com/mattgodbolt/jsbeeb/commit/b0d5c743321322fc82ff7b26538f8b492c9b4c86))
* reduce WD1770 head settle time from 30ms to 15ms ([#577](https://github.com/mattgodbolt/jsbeeb/issues/577)) ([7b6a068](https://github.com/mattgodbolt/jsbeeb/commit/7b6a068603d66c2feb373beed8958bb7fd8f3639))
* speak each CR-terminated line immediately, queue without cancel ([#570](https://github.com/mattgodbolt/jsbeeb/issues/570)) ([6c2bd37](https://github.com/mattgodbolt/jsbeeb/commit/6c2bd37b5321c23d48588f4f13937a8338c49af9))

## [1.4.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.3.3...v1.4.0) (2026-02-23)


### Features

* add keyDown, keyUp, and reset methods to MachineSession ([fea06b8](https://github.com/mattgodbolt/jsbeeb/commit/fea06b8f87a0fc8ad822972635d008ae6b329a3b))

## [1.3.3](https://github.com/mattgodbolt/jsbeeb/compare/v1.3.2...v1.3.3) (2026-02-23)


### Bug Fixes

* chdir to public/ so ROM loader finds public/roms/ when installed from npm ([#560](https://github.com/mattgodbolt/jsbeeb/issues/560)) ([593b819](https://github.com/mattgodbolt/jsbeeb/commit/593b81914d8969d9f699812c66fda4c40e5b32b8))

## [1.3.2](https://github.com/mattgodbolt/jsbeeb/compare/v1.3.1...v1.3.2) (2026-02-23)


### Bug Fixes

* use Node 24 in npm-publish job — npm v10 (Node 22) doesn't support OIDC trusted publishing ([#557](https://github.com/mattgodbolt/jsbeeb/issues/557)) ([f8ff684](https://github.com/mattgodbolt/jsbeeb/commit/f8ff6841afa30c88dd502bb8acd297db1ef299c9))

## [1.3.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.3.0...v1.3.1) (2026-02-23)


### Bug Fixes

* decrement SP by 3 during reset sequence ([#547](https://github.com/mattgodbolt/jsbeeb/issues/547)) ([#549](https://github.com/mattgodbolt/jsbeeb/issues/549)) ([a08f9ff](https://github.com/mattgodbolt/jsbeeb/commit/a08f9ff9c0513d84792138b1a2c6e5d01912de07))

## [1.3.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.2.0...v1.3.0) (2025-12-01)


### Features

* Add settings persistence for Electron app ([#543](https://github.com/mattgodbolt/jsbeeb/issues/543)) ([ec153a0](https://github.com/mattgodbolt/jsbeeb/commit/ec153a062dd3f3e628fd69bea8c510d3c95e0055))

## [1.2.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.1.1...v1.2.0) (2025-12-01)


### Features

* Add native menu support for web modals in Electron app ([#542](https://github.com/mattgodbolt/jsbeeb/issues/542)) ([8cdc6d0](https://github.com/mattgodbolt/jsbeeb/commit/8cdc6d0c791de2b1b0d4997b581f5c7bc6877b7b))
* Optimised polltime routine ([#540](https://github.com/mattgodbolt/jsbeeb/issues/540)) ([72ca9f5](https://github.com/mattgodbolt/jsbeeb/commit/72ca9f50bd5e2346e8ecb04219b33f2a9af2832b))

## [1.1.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.1.0...v1.1.1) (2025-11-21)


### Bug Fixes

* Fix Windows Build support ([8ffa1a0](https://github.com/mattgodbolt/jsbeeb/commit/8ffa1a037fdfd7e38e072dca65da5b1959823fb2))

## [1.1.0](https://github.com/mattgodbolt/jsbeeb/compare/v1.0.1...v1.1.0) (2025-11-21)


### Features

* Windows Electron build support ([1955a5f](https://github.com/mattgodbolt/jsbeeb/commit/1955a5f3ad7e9eb12cdff2e9860d8b0e304196ee))

## [1.0.1](https://github.com/mattgodbolt/jsbeeb/compare/v1.0.0...v1.0.1) (2025-11-20)


### Bug Fixes

* Trying to get release-please to work

## 1.0.0 (2025-11-20)

First actual release with a changelog! These fixes below are not the only thing in this release, we previously had v0.0.7 which was 4+ years old. But - this include Electron support again!

### Bug Fixes

- add application icon for Electron ([#536](https://github.com/mattgodbolt/jsbeeb/issues/536)) ([64c8043](https://github.com/mattgodbolt/jsbeeb/commit/64c80438bf7c0f87db993b9a878665e3d3b090bc))
- enable window scaling in Electron and modernize event handlers ([#533](https://github.com/mattgodbolt/jsbeeb/issues/533)) ([64551c9](https://github.com/mattgodbolt/jsbeeb/commit/64551c9d53c3a1a253dd1ac8f6b0f9dd9f266272))
- remove invalid package-name parameter from release-please action ([#535](https://github.com/mattgodbolt/jsbeeb/issues/535)) ([5dd0436](https://github.com/mattgodbolt/jsbeeb/commit/5dd043601282e1aae976a8cd58c2071bd2b15954))
