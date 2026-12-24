// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Beeb, InitialisedEvent, LoadFailureEvent, MachineErrorEvent, ResetEvent } from "../../src/web/beeb.js";
import { describeRef } from "../../src/web/media-catalogue.js";
import { createAudio } from "../../src/web/audio-handler.js";
import { findModel } from "../../src/models.js";
import { Boot } from "../../src/web/autoboot.js";
import { ReplacingStateEvent, RunMode, TickEvent } from "../../src/web/emulation-loop.js";
import { TickMs } from "../../src/emulation-tick.js";
import { MediaLoadEvent, SlotChangedEvent, SlotInstalledEvent } from "../../src/web/media-slots.js";
import { discFor } from "../../src/fdc.js";
import { LoadSD } from "../../src/mmc.js";
import { Light, LightsEvent } from "../../src/web/lights.js";
import { ReplayHistory } from "../../src/replay.js";
import { BBC, keyCodes, KeyLayout } from "../../src/keymap.js";
import { built, stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { fakeAnimationFrames, ssdImage, teardownDom } from "./helpers.js";

const SysViaPortB = 0xfe40;
const SysViaDdrB = 0xfe42;
const CapsLockLatch = 6;
const ShiftLockLatch = 7;
const TypingDelayMs = 1000;
const ShiftHoldMs = 1000;
const Text = { text: "PRINT 1\n" };
const ZippedImage = "tapes/atom/TangledUEFhq.zip";
// Long enough after a reset for the MOS to have read the ADC.
const ReadsTheAdcCycles = 4_000_000;
const FrameCycles = 40_000;
const BootCycles = 4_000_000;

describe("Beeb", () => {
    afterEach(teardownDom);

    describe("on a built machine", () => {
        let parts;

        beforeEach(async () => {
            vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
            stubCanvasContexts();
            stubWebAudio();
            parts = built();
            await parts.beeb.initialise();
        });

        afterEach(() => parts.dispose());

        describe("reset", () => {
            it.each([
                [false, ["reset"]],
                [true, []],
            ])("hard %s logs %j for a replay, and says so", (hard, logged) => {
                const { beeb, processor } = parts;
                const history = new ReplayHistory(processor);
                const said = [];
                beeb.addEventListener(ResetEvent.type, (event) => said.push(event.hard));
                const reset = vi.spyOn(processor, "reset");

                beeb.reset({ hard });

                expect(reset.mock.calls).toEqual([[hard]]);
                expect(history.log.inputs.map(({ input }) => input.kind)).toEqual(logged);
                expect(said).toEqual([hard]);
            });
        });

        describe("boot", () => {
            const typed = (text) => [[TypingDelayMs, ...parts.processor.model.stringToKeys(text)], false];

            it.each([
                [Boot.none, Text, () => []],
                [Boot.disc, Text, () => [[[BBC.SHIFT, ShiftHoldMs], false]]],
                [Boot.tapeChain, Text, () => [typed('*TAPE\nCH.""\n')]],
                [Boot.tapeRun, Text, () => [typed("*TAPE\n*/\n")]],
                [Boot.type, Text, () => [typed(Text.text)]],
                [Boot.type, undefined, () => [typed("")]],
            ])("%s with %j sends the keys it takes", (boot, options, sent) => {
                const send = vi.spyOn(parts.keyboard, "sendRawKeyboard").mockImplementation(() => {});
                parts.beeb.boot(boot, options);
                expect(send.mock.calls).toEqual(sent());
            });

            it("refuses a boot that is not one", () => {
                expect(() => parts.beeb.boot("shift-break")).toThrow("Unknown boot: shift-break");
            });
        });

        describe("snapshot and restore", () => {
            it.each([
                [{ coProcessor: true }, true],
                [{ coProcessor: true, coProcessorModel: "Tube65C102" }, false],
            ])("with a co-processor, fits a snapshot with %o: %s", (fields, fits) => {
                const machine = built({ fittings: { tube: true } });
                try {
                    expect(machine.beeb.fits({ ...parts.beeb.saveSnapshot(), ...fields })).toBe(fits);
                } finally {
                    machine.dispose();
                }
            });

            const withDisc = () => {
                const image = ssdImage();
                const disc = discFor("mine.ssd", image);
                disc.setOriginalImage(image);
                const { slots } = parts.media;
                slots.put(slots.drive(0), disc, undefined, { recent: false });
                return disc;
            };
            const stopAtNextInstruction = () => {
                const { processor } = parts;
                const stop = processor.debugInstruction.add(() => true);
                processor.execute(1);
                stop.remove();
            };
            const watched = () => {
                const { loop, processor, media } = parts;
                const seen = [];
                for (const Type of [SlotInstalledEvent, SlotChangedEvent])
                    media.slots.addEventListener(Type.type, ({ slot }) => seen.push(`${Type.type} ${slot.name}`));
                loop.addEventListener(ReplacingStateEvent.type, () => seen.push("replacing"));
                const { restoreState } = processor;
                vi.spyOn(processor, "restoreState").mockImplementation((state) => {
                    seen.push(`state, held ${!loop.isRunning()}`);
                    restoreState.call(processor, state);
                });
                vi.spyOn(loop, "stop").mockImplementation((debug) => seen.push(`stop ${debug}`));
                return seen;
            };

            it.each([
                [false, []],
                [true, ["stop true"]],
            ])(
                "puts the discs back, then the state, then tells the slots; stopped in the debugger %s",
                async (stopped, stops) => {
                    parts.loop.go();
                    withDisc();
                    if (stopped) stopAtNextInstruction();
                    const snapshot = parts.beeb.saveSnapshot();
                    parts.media.slots.eject(parts.media.slots.drive(0));
                    const seen = watched();

                    await parts.beeb.loadSnapshot(snapshot);

                    const slotNames = parts.media.slots.all.map(({ name }) => `changed ${name}`);
                    expect(seen).toEqual([
                        "installed drive 0",
                        "changed drive 0",
                        "replacing",
                        "state, held true",
                        ...slotNames,
                        ...stops,
                    ]);
                    expect(parts.processor.fdc.drives[0].disc.name).toBe("mine.ssd");
                },
            );

            it.each([
                [
                    "a disc that cannot be put back",
                    (snapshot, disc) => (snapshot.media.disc1Crc32 = disc.originalImageCrc32 + 1),
                    "has changed since this state was saved",
                ],
                ["another model", (snapshot) => (snapshot.model = "Master"), "Master"],
            ])(
                "leaves the machine's state, history and discs alone, and running, for %s",
                async (_name, spoil, message) => {
                    parts.loop.go();
                    const disc = withDisc();
                    const snapshot = parts.beeb.saveSnapshot();
                    spoil(snapshot, disc);
                    parts.media.slots.eject(parts.media.slots.drive(0));
                    const seen = watched();

                    await expect(parts.beeb.loadSnapshot(snapshot)).rejects.toThrow(message);

                    expect(seen).toEqual([]);
                    expect(parts.loop.isRunning()).toBe(true);
                },
            );

            it.each([
                ["a Uint8Array", (file) => file],
                ["an ArrayBuffer", (file) => file.slice().buffer],
            ])("restores a save file given as %s as it restores the snapshot, its disc included", async (_name, as) => {
                withDisc();
                const before = { cycles: parts.beeb.cycles, registers: parts.beeb.registers() };
                const file = await parts.beeb.saveSnapshotFile();
                parts.media.slots.eject(parts.media.slots.drive(0));
                await parts.beeb.run(FrameCycles);

                await parts.beeb.loadSnapshotFile(as(file));

                expect({ cycles: parts.beeb.cycles, registers: parts.beeb.registers() }).toEqual(before);
                expect(parts.processor.fdc.drives[0].disc.name).toBe("mine.ssd");
            });

            it("destroyed while putting the discs back, rejects with an AbortError and restores no state", async () => {
                withDisc();
                const snapshot = parts.beeb.saveSnapshot();
                parts.media.slots.eject(parts.media.slots.drive(0));
                const seen = watched();

                const loading = parts.beeb.loadSnapshot(snapshot);
                parts.beeb.destroy();

                await expect(loading).rejects.toMatchObject({ name: "AbortError" });
                expect(seen).toEqual(["installed drive 0", "changed drive 0"]);
            });
        });

        describe("a machine that throws while running", () => {
            beforeEach(() => {
                vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
                // The loop takes a time of zero to mean it has never ticked.
                vi.advanceTimersByTime(TickMs);
                fakeAnimationFrames();
            });

            afterEach(() => vi.useRealTimers());

            it.each([
                ["a listener", false, (receive) => receive, true, false],
                ["a listener object", false, (receive) => ({ handleEvent: receive }), true, false],
                ["no listener", true, (receive) => receive, false, false],
                ["a listener since removed", true, (receive) => receive, true, true],
            ])(
                "with %s, dispatches error after stopping in the debugger; rethrows the exception: %s",
                (_name, thrown, as, adds, removes) => {
                    const { beeb, loop, processor } = parts;
                    const received = [];
                    const listener = as(({ error }) => received.push([error.message, loop.mode, loop.isRunning()]));
                    if (adds) beeb.addEventListener(MachineErrorEvent.type, listener);
                    if (removes) beeb.removeEventListener(MachineErrorEvent.type, listener);
                    vi.spyOn(processor, "execute").mockImplementation(() => {
                        throw new Error("bad opcode");
                    });
                    beeb.start();
                    vi.advanceTimersByTime(0);

                    const tick = () => vi.advanceTimersByTime(TickMs * 5);
                    if (thrown) expect(tick).toThrow("bad opcode");
                    else expect(tick).not.toThrow();

                    expect(received).toEqual(adds && !removes ? [["bad opcode", RunMode.debugging, false]] : []);
                    expect(loop.mode).toBe(RunMode.debugging);
                },
            );
        });

        it.each([
            ["start", true, 1, (beeb) => beeb.start()],
            ["pause", false, 0, (beeb) => beeb.pause()],
        ])("%s leaves the machine running %s and resumes its sound %i times", (_name, running, resumes, call) => {
            const { beeb, loop, audioHandler } = parts;
            loop.go();
            const resume = vi.spyOn(audioHandler, "tryResume");
            call(beeb);
            expect(loop.isRunning()).toBe(running);
            expect(resume).toHaveBeenCalledTimes(resumes);
        });

        it("tells a frame hook of each whole frame the machine paints", async () => {
            const { beeb, processor } = parts;
            await beeb.initialise();
            processor.execute(BootCycles);
            const fields = [];
            beeb.video.onFrame(({ fieldCount, width, height }) => fields.push([fieldCount, width, height]));
            processor.execute(FrameCycles * 2);
            const [first] = fields[0];
            expect(fields).toEqual([
                [first, 1024, 625],
                [first + 1, 1024, 625],
            ]);
        });

        it("runs a paused machine for the cycles asked, and stays paused", async () => {
            const { beeb } = parts;
            const before = beeb.cycles;
            const { cyclesRun, completed } = await beeb.run(BootCycles);
            expect([completed, beeb.running, beeb.cycles - before]).toEqual([true, false, cyclesRun]);
            expect(Math.abs(cyclesRun - BootCycles)).toBeLessThan(100);
            expect(beeb.memory.peek(0x7c00 + 41)).toBe("B".charCodeAt(0));
        });

        it.each([
            ["pause", false],
            ["start", true],
            ["destroy", false],
        ])("cuts run() short when a frame hook calls %s()", async (method, runsOn) => {
            const { beeb } = parts;
            let cutAt;
            const hook = beeb.video.onFrame(() => {
                hook.remove();
                cutAt = beeb.cycles;
                beeb[method]();
            });
            const { completed } = await beeb.run(FrameCycles * 100);
            expect([completed, beeb.running]).toEqual([false, runsOn]);
            expect(beeb.cycles - cutAt).toBeLessThan(2 * FrameCycles);
        });

        it("rejects run() if the emulator throws", async () => {
            const { beeb } = parts;
            const hook = beeb.debug.onInstruction(() => {
                throw new Error("a fault");
            });
            await expect(beeb.run(FrameCycles)).rejects.toThrow("a fault");
            hook.remove();
            expect((await beeb.run(100)).cyclesRun).toBeLessThan(200);
        });

        it("runs silently even before it is first started, and mutes and unmutes", async () => {
            const { beeb, audioHandler } = parts;
            const { gain } = audioHandler.masterGain;
            await beeb.run(FrameCycles);
            const whileRun = gain.value;
            beeb.start();
            const started = gain.value;
            beeb.sound.muted = true;
            expect([whileRun, started, gain.value, beeb.sound.muted]).toEqual([0, 1, 0, true]);
            beeb.sound.muted = false;
            expect(gain.value).toBe(1);
            beeb.pause();
        });

        it("shows the frame down to the beam, then the last whole one again", async () => {
            const { beeb, display } = parts;
            await beeb.run(BootCycles + FrameCycles / 2);
            const whole = display.canvas.fb32.slice();
            beeb.video.paintToBeam();
            expect(display.canvas.fb32).not.toEqual(whole);
            beeb.video.showWholeFrame();
            expect(display.canvas.fb32).toEqual(whole);
        });

        it("crops the picture as asked, and refuses an unknown side", () => {
            const { beeb, screenCanvas, dispose } = built({ display: { crop: { left: 115, right: 130 } } });
            expect(screenCanvas.width).toBe(896 - 245);
            beeb.video.crop = { left: 10 };
            expect(screenCanvas.width).toBe(896 - 10);
            expect(beeb.video.crop).toEqual({ left: 10, top: 0, right: 0, bottom: 0 });
            expect(() => (beeb.video.crop.left = 20)).toThrow(TypeError);
            dispose();
            expect(() => built({ display: { crop: { x: 1 } } })).toThrow("Unknown crop options: x");
        });

        it("stops run() short at a breakpoint, and refuses it while running", async () => {
            const { beeb, processor } = parts;
            const hook = processor.debugInstruction.add(() => true);
            expect((await beeb.run(FrameCycles)).completed).toBe(false);
            hook.remove();
            expect((await beeb.run(100)).cyclesRun).toBeLessThan(200);
            beeb.start();
            expect(beeb.running).toBe(true);
            await expect(beeb.run(FrameCycles)).rejects.toThrow("run() needs the machine paused");
            beeb.pause();
            expect(beeb.running).toBe(false);
        });

        describe("the keyboard", () => {
            const runUntil = (settled) => {
                for (let frames = 0; frames < 500 && !settled(); frames++) parts.processor.execute(40000);
            };

            it("types, resolving once the last key is up", async () => {
                const { beeb, processor } = parts;
                let done = false;
                const typing = beeb.keyboard.type("A").then(() => (done = true));
                expect(beeb.keyboard.typing).toBe(true);
                runUntil(() => !beeb.keyboard.typing);
                await typing;
                expect([done, beeb.keyboard.typing, processor.sysvia.hasAnyKeyDown()]).toEqual([true, false, false]);
            });

            it.each([
                ["cancelTyping", (keyboard) => keyboard.cancelTyping()],
                ["releaseAll", (keyboard) => keyboard.releaseAll()],
                ["a reset", (_keyboard, beeb) => beeb.reset()],
                ["a state restore", (_keyboard, beeb) => beeb.replaceState(() => {})],
            ])("%s stops the typing, which rejects with an AbortError", async (_name, stop) => {
                const { keyboard } = parts.beeb;
                const typing = keyboard.type("AAAA");
                stop(keyboard, parts.beeb);
                await expect(typing).rejects.toMatchObject({ name: "AbortError" });
                expect(keyboard.typing).toBe(false);
            });

            it.each([
                ["the layout changes", () => (parts.beeb.keyboard.layout = KeyLayout.gaming)],
                ["the window loses focus", () => window.dispatchEvent(new Event("blur"))],
            ])("types the same keys when %s with one of them down", (_what, interrupt) => {
                const { beeb, processor } = parts;
                const keysTyped = (onFirstKey) => {
                    const seen = [];
                    beeb.keyboard.type("AB");
                    runUntil(() => {
                        const down = processor.sysvia.keys.map((column) => column.join("")).join();
                        if (down !== seen.at(-1)) seen.push(down);
                        if (processor.sysvia.hasAnyKeyDown()) {
                            onFirstKey();
                            onFirstKey = () => {};
                        }
                        return !beeb.keyboard.typing;
                    });
                    return [...seen, processor.sysvia.hasAnyKeyDown()];
                };
                const undisturbed = keysTyped(() => {});
                expect(undisturbed.length).toBeGreaterThan(4);
                expect(keysTyped(interrupt)).toEqual(undisturbed);
            });

            const throughASession = () => {
                const input = {
                    keyDown: vi.fn(),
                    keyUp: vi.fn(),
                    keyRaw: vi.fn(),
                    setReset: vi.fn(),
                    clearKeys: vi.fn(),
                };
                parts.keyboard.setInput(input);
                return input;
            };

            it("presses keys through a shared session's input, and drops them while typing", () => {
                const { keyboard } = parts.beeb;
                const input = throughASession();
                keyboard.keyDown(keyCodes.A);
                keyboard.type("BBBB").catch(() => {});
                keyboard.keyDown(keyCodes.C);
                keyboard.keyUp(keyCodes.B);
                expect([input.keyDown.mock.calls, input.keyUp.mock.calls]).toEqual([
                    [[keyCodes.A, false]],
                    [[keyCodes.A]],
                ]);
            });

            it.each([
                ["releaseAll", (beeb) => beeb.keyboard.releaseAll()],
                ["a layout", (beeb) => (beeb.keyboard.layout = KeyLayout.natural)],
                ["typing", (beeb) => beeb.keyboard.type("B").catch(() => {})],
                ["the window losing focus", () => window.dispatchEvent(new Event("blur"))],
                ["destroy", (beeb) => beeb.destroy()],
            ])("lets go of its keys through a shared session's input on %s", (_what, change) => {
                const input = throughASession();
                parts.beeb.keyboard.keyDown(keyCodes.A);
                change(parts.beeb);
                expect(input.keyUp.mock.calls).toEqual([[keyCodes.A]]);
            });

            it.each([
                ["setBreak(false)", (beeb) => beeb.keyboard.setBreak(false)],
                ["releaseAll", (beeb) => beeb.keyboard.releaseAll()],
                ["destroy", (beeb) => beeb.destroy()],
            ])("holds BREAK until %s", (_what, letGo) => {
                const input = throughASession();
                parts.beeb.keyboard.setBreak(true);
                letGo(parts.beeb);
                expect(input.setReset.mock.calls).toEqual([[true], [false]]);
            });

            it("presses and lets go of keys by their host code, and all of them at once", () => {
                const { beeb, processor } = parts;
                beeb.keyboard.keyDown(keyCodes.A);
                expect(processor.sysvia.hasAnyKeyDown()).toBe(true);
                beeb.keyboard.keyUp(keyCodes.A);
                expect(processor.sysvia.hasAnyKeyDown()).toBe(false);
                beeb.keyboard.keyDown(keyCodes.A);
                beeb.keyboard.keyDown(keyCodes.B, true);
                beeb.keyboard.releaseAll();
                expect(processor.sysvia.hasAnyKeyDown()).toBe(false);
            });

            it.each([
                [KeyLayout.physical, "Digit2", true],
                [KeyLayout.natural, "Digit2", false],
                [KeyLayout.natural, "2", true],
            ])("in the %s layout, presses a key named %s: %s", (layout, key, pressed) => {
                const { beeb, processor } = parts;
                beeb.keyboard.layout = layout;
                beeb.keyboard.keyDown(key);
                expect([beeb.keyboard.layout, processor.sysvia.hasAnyKeyDown()]).toEqual([layout, pressed]);
            });
        });

        describe("the media", () => {
            const ReadMeText = "discs/README.Irq-Timing";
            const slotFor = (kind) => (kind === "tape" ? parts.media.slots.deck : parts.media.slots.drive(1));
            const load = (kind, source) =>
                kind === "tape" ? parts.beeb.media.loadTape(source) : parts.beeb.media.loadDisc(source, { drive: 1 });
            const session = expect.stringMatching(/^session:/);

            it.each([
                ["disc", "a bare name", "elite.ssd", { name: "elite.ssd", ref: "elite.ssd" }],
                ["disc", "a Uint8Array", { name: "blank.ssd", bytes: ssdImage() }, { name: "blank.ssd", ref: session }],
                [
                    "disc",
                    "an ArrayBuffer",
                    { name: "blank.ssd", bytes: ssdImage().buffer },
                    { name: "blank.ssd", ref: session },
                ],
                ["tape", "a bare name", "Welcome.uef", { name: "Welcome.uef", ref: "Welcome.uef" }],
                [
                    "tape",
                    "a zip's bytes",
                    { name: "Tangled.zip", bytes: readFileSync(`public/${ZippedImage}`) },
                    { name: "TangledUEFhq.uef", ref: session },
                ],
            ])(
                "loads a %s from %s, resolving its name and reference, and says so",
                async (kind, _shape, source, expected) => {
                    const said = [];
                    parts.media.slots.addEventListener(MediaLoadEvent.type, ({ entry, result }) =>
                        said.push({ entry, result }),
                    );
                    const loaded = await load(kind, source);
                    expect(loaded).toEqual(expected);
                    expect(slotFor(kind)).toMatchObject({ ref: loaded.ref, media: expect.anything() });
                    expect(said).toEqual([{ entry: "api", result: "loaded" }]);
                },
            );

            it.each([
                ["an awaited loadDisc", true, false, "api", ({ beeb }) => beeb.media.loadDisc("missing.ssd")],
                [
                    "the site's slots",
                    false,
                    true,
                    "url",
                    ({ media }) =>
                        media.slots.load(media.slots.drive(0), describeRef("missing.ssd", "disc"), { entry: "url" }),
                ],
            ])(
                "a failed load from %s rejects: %s, and is a mediaerror: %s",
                async (_who, rejects, heard, entry, call) => {
                    const mediaErrors = [];
                    const said = [];
                    parts.beeb.addEventListener(LoadFailureEvent.type, (event) => mediaErrors.push(event));
                    parts.media.slots.addEventListener(MediaLoadEvent.type, ({ entry, ref, result }) =>
                        said.push({ entry, ref, result }),
                    );
                    const outcome = await call(parts).then(
                        () => false,
                        () => true,
                    );
                    expect([outcome, mediaErrors.length > 0]).toEqual([rejects, heard]);
                    expect(said).toEqual([{ entry, ref: "missing.ssd", result: "failed" }]);
                },
            );

            it.each([
                ["a Uint8Array", (bytes) => bytes],
                ["an ArrayBuffer", (bytes) => bytes.buffer],
            ])("keeps its own copy of the bytes it is given as %s", async (_type, given) => {
                const bytes = ssdImage();
                const original = bytes.slice();
                await parts.beeb.media.loadDisc({ name: "blank.ssd", bytes: given(bytes) });
                bytes.fill(0xff);
                expect(parts.media.slots.drive(0).media.originalImageData).toEqual(original);
            });

            const Reference = "elite.ssd";
            const Bytes = { name: "blank.ssd", bytes: ssdImage() };
            const loadNeverFetched = (source) => {
                if (source === Reference)
                    vi.spyOn(parts.media, "loadDiscImage").mockReturnValueOnce(new Promise(() => {}));
                return parts.beeb.media.loadDisc(source);
            };
            it.each([
                ["a reference", "a reference", Reference, "Protection.ssd", "Protection.ssd"],
                ["bytes", "a reference", Bytes, "Protection.ssd", "Protection.ssd"],
                ["a reference", "bytes", Reference, Bytes, session],
                ["bytes", "bytes", { name: "first.ssd", bytes: ssdImage() }, Bytes, session],
            ])(
                "rejects a load from %s that a later load from %s overtakes, keeping the later",
                async (_a, _b, first, second, ref) => {
                    const { media } = parts.beeb;
                    const loads = [loadNeverFetched(first), media.loadDisc(second)];
                    await expect(loads[0]).rejects.toMatchObject({ name: "AbortError" });
                    const kept = await loads[1];
                    expect([kept.ref, parts.media.slots.drive(0).ref]).toEqual([ref, kept.ref]);
                },
            );

            it.each([
                ["a reference", Reference],
                ["bytes", Bytes],
            ])("rejects a load from %s that an eject overtakes, leaving the drive empty", async (_shape, source) => {
                const loading = loadNeverFetched(source);
                parts.beeb.media.ejectDisc(0);
                await expect(loading).rejects.toMatchObject({ name: "AbortError" });
                expect(parts.media.slots.drive(0).media).toBeFalsy();
            });

            it.each([
                ["a reference", Reference],
                ["bytes", Bytes],
            ])("rejects a load from %s the machine is destroyed during with an AbortError", async (_shape, source) => {
                const loading = loadNeverFetched(source);
                parts.beeb.destroy();
                await expect(loading).rejects.toMatchObject({ name: "AbortError" });
            });

            it.each([
                ["a third drive", undefined, 2],
                ["a drive on a model without them", "Acorn Atom (Tape)", 0],
            ])("rejects %s, and ejecting or saving from it", async (_what, model, drive) => {
                const { beeb } = model ? built({ model: findModel(model) }) : parts;
                await expect(beeb.media.loadDisc(Reference, { drive })).rejects.toThrow(RangeError);
                expect(() => beeb.media.ejectDisc(drive)).toThrow(RangeError);
                expect(() => beeb.media.saveDisc(drive)).toThrow(RangeError);
                if (model) beeb.destroy();
            });

            it.each([
                ["a disc", "disc", "elite.ssd", ({ media }) => media.ejectDisc(1)],
                ["the tape", "tape", "Welcome.uef", ({ media }) => media.ejectTape()],
            ])("ejects %s", async (_what, kind, source, eject) => {
                await load(kind, source);
                eject(parts.beeb);
                expect(slotFor(kind).media).toBeFalsy();
            });

            it("gives back a drive's disc as loadDisc takes it, and null for an empty drive", async () => {
                const { media } = parts.beeb;
                expect(media.saveDisc(1)).toBeNull();
                await media.loadDisc("Protection.ssd", { drive: 1 });
                const saved = media.saveDisc(1);
                expect(saved.name).toBe("Protection.ssd");
                await media.loadDisc(saved);
                expect(media.saveDisc()).toEqual(saved);
            });

            it.each([
                ["its text", { text: "PRINT 1" }, true, "PRINT 1"],
                ["a reference", { ref: ReadMeText }, false, readFileSync(`public/${ReadMeText}`, "latin1")],
                ["a bare reference", ReadMeText, false, readFileSync(`public/${ReadMeText}`, "latin1")],
            ])("puts a BASIC program in from %s, running it: %s", async (_shape, source, run, expected) => {
                const insert = vi.spyOn(parts.beeb.autoBoot, "insertBasic").mockResolvedValue();
                await parts.beeb.media.loadBasic(source, { run });
                const [program, runs] = insert.mock.lastCall;
                expect([await program, runs]).toEqual([expected, run]);
            });

            const NeverAnsweredXhr = class {
                open() {}
                overrideMimeType() {}
                send() {}
            };
            it.each([
                ["fetched", { ref: ReadMeText }, () => vi.stubGlobal("XMLHttpRequest", NeverAnsweredXhr)],
                ["put in", { text: "PRINT 1" }, () => {}],
            ])(
                "rejects BASIC the machine is destroyed while it is %s with an AbortError",
                async (_when, source, hang) => {
                    hang();
                    vi.spyOn(parts.beeb.autoBoot, "insertBasic").mockReturnValue(new Promise(() => {}));
                    const loading = parts.beeb.media.loadBasic(source);
                    parts.beeb.destroy();
                    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
                },
            );
        });

        it.each([
            ["the canvas", null, (machine) => machine.screenCanvas],
            ["the document", document, () => document.body],
            ["a wrapper that takes no focus", "wrapper", () => document.body],
        ])(
            "focus with the keys on %s activates the window, takes focus from a field and resumes the sound",
            (_name, target, focused) => {
                const wrapper = document.body.appendChild(document.createElement("div"));
                const machine = built({ input: { target: target === "wrapper" ? wrapper : target } });
                const resume = vi.spyOn(machine.audioHandler, "tryResume");
                const activate = vi.spyOn(window, "focus").mockImplementation(() => {});
                document.body.appendChild(document.createElement("input")).focus();
                machine.beeb.focus();
                expect(activate).toHaveBeenCalledOnce();
                expect(document.activeElement).toBe(focused(machine));
                expect(resume).toHaveBeenCalledOnce();
                machine.dispose();
            },
        );

        it("reads each machine's own gamepads, and not the browser's", async () => {
            const browsers = vi.fn(() => []);
            vi.stubGlobal("navigator", { ...navigator, getGamepads: browsers });
            const readers = [vi.fn(() => []), vi.fn(() => [])];
            const machines = readers.map((gamepads) => built({ input: { gamepads } }));
            for (const { beeb, processor, loop } of machines) {
                await beeb.initialise();
                loop.advance(performance.now(), false);
                processor.execute(ReadsTheAdcCycles);
            }
            expect(readers.map((reader) => reader.mock.calls.length > 0)).toEqual([true, true]);
            expect(browsers).not.toHaveBeenCalled();
            for (const machine of machines) machine.dispose();
        });

        describe("once destroyed", () => {
            it.each([
                ["its own audio", 1, false],
                ["a shared BeebAudio", 0, true],
            ])("with %s, has closed it %i times", (_whose, closes, shared) => {
                const { contexts } = stubWebAudio();
                const audio = shared ? createAudio() : undefined;
                built({ sound: { audio } }).beeb.destroy();
                expect(contexts.map((context) => context.close.mock.calls.length)).toEqual([closes]);
            });

            it("has stopped its speech", () => {
                const dispose = vi.spyOn(parts.speechOutput, "dispose");
                parts.beeb.destroy();
                expect(dispose).toHaveBeenCalledOnce();
            });

            it.each([
                ["start", ({ beeb }) => beeb.start()],
                ["pause", ({ beeb }) => beeb.pause()],
                ["reset", ({ beeb }) => beeb.reset()],
                ["a hard reset", ({ beeb }) => beeb.reset({ hard: true })],
                ["boot", ({ beeb }) => beeb.boot(Boot.disc)],
                ["destroy", ({ beeb }) => beeb.destroy()],
                ["the loop's go", ({ loop }) => loop.go()],
                ["the loop's stop", ({ loop }) => loop.stop(false)],
                ["the loop's stop for the debugger", ({ loop }) => loop.stop(true)],
                ["the loop's step", ({ loop }) => loop.step()],
                ["a key down", ({ beeb }) => beeb.keyboard.keyDown(keyCodes.A)],
                ["a key up", ({ beeb }) => beeb.keyboard.keyUp(keyCodes.A)],
                ["releaseAll", ({ beeb }) => beeb.keyboard.releaseAll()],
                ["cancelTyping", ({ beeb }) => beeb.keyboard.cancelTyping()],
                ["a layout", ({ beeb }) => (beeb.keyboard.layout = KeyLayout.natural)],
                ["focus", ({ beeb }) => beeb.focus()],
                ["ejecting a disc", ({ beeb }) => beeb.media.ejectDisc(0)],
                ["ejecting the tape", ({ beeb }) => beeb.media.ejectTape()],
                ["a crop", ({ beeb }) => (beeb.video.crop = { left: 100 })],
            ])("%s does nothing and says nothing", (_name, call) => {
                const { beeb, loop, screenCanvas } = parts;
                loop.go();
                beeb.destroy();
                const stateNow = () => ({
                    ...beeb.saveSnapshot(),
                    timestamp: undefined,
                    canvasWidth: screenCanvas.width,
                });
                const state = stateNow();
                const { mode } = loop;
                const said = [
                    vi.spyOn(beeb, "dispatchEvent"),
                    vi.spyOn(loop, "dispatchEvent"),
                    vi.spyOn(parts.audioHandler, "tryResume"),
                ];
                const console_ = ["log", "warn", "error"].map((level) => vi.spyOn(console, level));

                call(parts);

                for (const spy of [...said, ...console_]) expect(spy).not.toHaveBeenCalled();
                expect(stateNow()).toEqual(state);
                expect(loop.mode).toBe(mode);
                expect(loop.isRunning()).toBe(false);
            });

            it.each([
                ["initialise", ({ beeb }) => beeb.initialise()],
                ["loadSnapshot", ({ beeb }) => beeb.loadSnapshot(beeb.saveSnapshot())],
                ["loading a save file", async ({ beeb }) => beeb.loadSnapshotFile(await beeb.saveSnapshotFile())],
                ["typing", ({ beeb }) => beeb.keyboard.type("A")],
                ["loading a disc", ({ beeb }) => beeb.media.loadDisc("elite.ssd")],
                ["loading a disc's bytes", ({ beeb }) => beeb.media.loadDisc({ name: "a.ssd", bytes: ssdImage() })],
                ["loading a tape", ({ beeb }) => beeb.media.loadTape("Welcome.uef")],
                ["loading BASIC", ({ beeb }) => beeb.media.loadBasic({ text: "PRINT 1" })],
                ["a screenshot", ({ beeb }) => beeb.screenshot()],
            ])("%s rejects with an AbortError", async (_name, call) => {
                parts.beeb.destroy();
                await expect(call(parts)).rejects.toMatchObject({ name: "AbortError" });
            });

            it("rejects a screenshot still being encoded with an AbortError", async () => {
                vi.spyOn(parts.display, "screenshot").mockReturnValue(new Promise(() => {}));
                const screenshot = parts.beeb.screenshot();
                parts.beeb.destroy();
                await expect(screenshot).rejects.toMatchObject({ name: "AbortError" });
            });
        });

        describe("lights", () => {
            it("says which are on each time that changes, and only then", () => {
                const { beeb, loop, processor } = parts;
                const said = [];
                beeb.addEventListener(LightsEvent.type, ({ lit }) => said.push([...lit]));
                const tick = () => loop.dispatchEvent(new TickEvent());
                const latch = (bit, value) => processor.writemem(SysViaPortB, bit | (value << 3));
                processor.writemem(SysViaDdrB, 0xff);
                latch(ShiftLockLatch, 1);

                for (const capsOff of [1, 1, 0, 0, 1]) {
                    latch(CapsLockLatch, capsOff);
                    tick();
                }

                expect(said).toEqual([[Light.capsLock], []]);
                expect(beeb.lights).toEqual(new Set());
            });
        });
    });

    describe("destroyed while initialising", () => {
        beforeEach(() => {
            vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
            stubCanvasContexts();
            stubWebAudio();
        });

        it.each([
            ["never", "elite.ssd", ["initialised", "loaded"]],
            ["at once", undefined, []],
            ["while the disc is fetched", undefined, ["initialised"]],
        ])("destroyed %s, it loads %s and says %j", async (when, loaded, says) => {
            const { beeb, media } = built();
            const said = [];
            media.slots.addEventListener(MediaLoadEvent.type, ({ result }) => said.push(result));
            beeb.addEventListener(InitialisedEvent.type, () => said.push("initialised"));
            media.slots.addEventListener(SlotChangedEvent.type, ({ slot }) => {
                if (when === "while the disc is fetched" && slot.busy) beeb.destroy();
            });
            const initialising = beeb.initialise({ discImage: "elite.ssd" });
            if (when === "at once") beeb.destroy();

            if (when === "never") await initialising;
            else await expect(initialising).rejects.toMatchObject({ name: "AbortError" });

            expect(media.slots.drive(0).media?.name).toBe(loaded);
            expect(said).toEqual(says);
            beeb.destroy();
        });
    });

    describe("initialise", () => {
        let deps;

        beforeEach(() => {
            const log = [];
            const initialised = (name) => async () => {
                await Promise.resolve();
                log.push(name);
            };
            deps = {
                log,
                machine: { setupRs423Handler: () => log.push("rs423") },
                processor: { atommc: { SetMMCData: vi.fn() }, initialise: initialised("processor") },
                model: { isAtom: false, hasDiscDrives: true },
                loop: new EventTarget(),
                loader: {
                    slots: {
                        drive: (index) => `drive ${index}`,
                        deck: "the deck",
                        load: vi.fn().mockResolvedValue("loaded"),
                    },
                },
                autoBoot: { insertBasic: vi.fn().mockResolvedValue() },
                audioHandler: { initialise: initialised("audio") },
                onLoadFailure: vi.fn(),
                dispose: () => {},
            };
        });

        const make = () => new Beeb(deps);

        it("says the processor is initialised without waiting for the audio, then wires the RS-423 handler and loads", async () => {
            const beeb = make();
            beeb.addEventListener(InitialisedEvent.type, () => deps.log.push("initialised"));
            deps.audioHandler.initialise = async () => {
                await new Promise((resolve) => setTimeout(resolve));
                deps.log.push("audio");
            };
            deps.loader.slots.load.mockImplementation(async () => (deps.log.push("load"), "loaded"));
            await beeb.initialise({ discImage: "elite.ssd" });
            expect(deps.log).toEqual(["processor", "initialised", "audio", "rs423", "load"]);
        });

        it("loads both discs and the tape into their slots, naming in the URL what the URL named", async () => {
            await make().initialise({
                discImage: "elite.ssd",
                discImageInUrl: false,
                secondDiscImage: "sth:B.zip",
                tape: "t.uef",
            });
            const { load } = deps.loader.slots;
            expect(load).toHaveBeenCalledWith(
                "drive 0",
                expect.objectContaining({ ref: "elite.ssd", kind: "disc", title: "elite.ssd" }),
                { inUrl: false, recent: false, entry: "default" },
            );
            expect(load).toHaveBeenCalledWith("drive 1", expect.objectContaining({ ref: "sth:B.zip", source: "sth" }), {
                recent: false,
                entry: "url",
            });
            expect(load).toHaveBeenCalledWith("the deck", expect.objectContaining({ ref: "t.uef", kind: "tape" }), {
                recent: false,
                entry: "url",
            });
        });

        it("counts nothing a page starts with as loaded recently, even what the URL names", async () => {
            await make().initialise({ discImage: "chuckie.ssd", discImageInUrl: true });
            expect(deps.loader.slots.load).toHaveBeenCalledWith("drive 0", expect.anything(), {
                inUrl: true,
                recent: false,
                entry: "url",
            });
        });

        it("finishes initialising whatever became of an image", async () => {
            deps.loader.slots.load.mockResolvedValue("failed");
            await expect(make().initialise({ discImage: "gone.ssd", tape: "t.uef" })).resolves.toBeDefined();
        });

        it("reports an image that fails to load", async () => {
            const error = new Error("404");
            deps.loader.slots.load.mockRejectedValue(error);
            await make().initialise({ discImage: "gone.ssd" });
            expect(deps.onLoadFailure).toHaveBeenCalledWith("disc gone.ssd", error);
        });

        it("only loads an MMC image on an Atom", async () => {
            await make().initialise({ mmcImage: "sd.img" });
            expect(deps.processor.atommc.SetMMCData).not.toHaveBeenCalled();
        });

        it.each([
            [false, 1],
            [true, 0],
        ])("on an Atom destroyed %s while its MMC image loads, puts it in %i times", async (destroyed, times) => {
            deps.model.isAtom = true;
            const beeb = make();
            vi.stubGlobal(
                "XMLHttpRequest",
                class extends FileBackedXhr {
                    send(...args) {
                        if (destroyed) beeb.destroy();
                        return super.send(...args);
                    }
                },
            );
            const initialising = beeb.initialise({ mmcImage: ZippedImage });
            if (destroyed) await expect(initialising).rejects.toMatchObject({ name: "AbortError" });
            else await initialising;
            // This load starts after the machine's own, so once it finishes the machine's has finished too.
            await LoadSD(ZippedImage);
            expect(deps.processor.atommc.SetMMCData).toHaveBeenCalledTimes(times);
        });

        it("inserts a BASIC program to run when asked", async () => {
            await make().initialise({ embedBasic: "10 PRINT", basicNeedsRun: false });
            expect(deps.autoBoot.insertBasic).toHaveBeenCalledWith(expect.anything(), true);
        });
    });
});
