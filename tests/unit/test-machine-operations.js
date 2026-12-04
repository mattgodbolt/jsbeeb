// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MachineOperations, ResetEvent } from "../../src/web/machine-operations.js";
import { Boot } from "../../src/web/autoboot.js";
import { ReplacingStateEvent, RunMode, TickEvent } from "../../src/web/emulation-loop.js";
import { SlotChangedEvent, SlotInstalledEvent } from "../../src/web/media-slots.js";
import { discFor } from "../../src/fdc.js";
import { Light, LightsEvent } from "../../src/web/lights.js";
import { ReplayHistory } from "../../src/replay.js";
import { BBC } from "../../src/keymap.js";
import { built, stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { ssdImage, teardownDom } from "./helpers.js";

const SysViaPortB = 0xfe40;
const SysViaDdrB = 0xfe42;
const CapsLockLatch = 6;
const ShiftLockLatch = 7;
const TypingDelayMs = 1000;
const ShiftHoldMs = 1000;
const Text = { text: "PRINT 1\n" };

describe("MachineOperations", () => {
    afterEach(teardownDom);

    describe("on a built machine", () => {
        let parts;

        beforeEach(async () => {
            vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
            stubCanvasContexts();
            stubWebAudio();
            parts = built();
            await parts.operations.start();
        });

        afterEach(() => parts.dispose());

        describe("reset", () => {
            it.each([
                [false, ["reset"]],
                [true, []],
            ])("hard %s logs %j for a replay, and says so", (hard, logged) => {
                const { operations, processor } = parts;
                const history = new ReplayHistory(processor);
                const said = [];
                operations.addEventListener(ResetEvent.type, (event) => said.push(event.hard));
                const reset = vi.spyOn(processor, "reset");

                operations.reset(hard);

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
                parts.operations.boot(boot, options);
                expect(send.mock.calls).toEqual(sent());
            });

            it("refuses a boot that is not one", () => {
                expect(() => parts.operations.boot("shift-break")).toThrow("Unknown boot: shift-break");
            });
        });

        describe("snapshot and restore", () => {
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
                    seen.push(`state, held ${!loop.isRunning() && loop.holds.size > 0}`);
                    restoreState.call(processor, state);
                });
                vi.spyOn(loop, "stop").mockImplementation((debug) => seen.push(`stop ${debug}`));
                return seen;
            };

            it("fits a snapshot of the same model, without a co-processor", () => {
                const snapshot = parts.operations.snapshot();
                expect(parts.operations.fits(snapshot)).toBe(true);
                expect(parts.operations.fits({ ...snapshot, model: "Master" })).toBe(false);
                expect(parts.operations.fits({ ...snapshot, coProcessor: true })).toBe(false);
            });

            it.each([
                [false, []],
                [true, ["stop true"]],
            ])(
                "puts the discs back, then the state, then tells the slots; stopped in the debugger %s",
                async (stopped, stops) => {
                    parts.loop.go();
                    withDisc();
                    if (stopped) stopAtNextInstruction();
                    const snapshot = parts.operations.snapshot();
                    parts.media.slots.eject(parts.media.slots.drive(0));
                    const seen = watched();

                    await parts.operations.restore(snapshot);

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

            it("leaves the machine's state and history alone when a disc cannot be put back", async () => {
                const disc = withDisc();
                const snapshot = parts.operations.snapshot();
                snapshot.media.disc1Crc32 = disc.originalImageCrc32 + 1;
                const seen = watched();

                await expect(parts.operations.restore(snapshot)).rejects.toThrow(
                    "has changed since this state was saved",
                );

                expect(seen).toEqual([]);
                expect(parts.loop.mode).not.toBe(RunMode.debugging);
            });
        });

        describe("lights", () => {
            it("says which are on each time that changes, and only then", () => {
                const { operations, loop, processor } = parts;
                const said = [];
                operations.addEventListener(LightsEvent.type, ({ lit }) => said.push([...lit]));
                const tick = () => loop.dispatchEvent(new TickEvent());
                const latch = (bit, value) => processor.writemem(SysViaPortB, bit | (value << 3));
                processor.writemem(SysViaDdrB, 0xff);
                latch(ShiftLockLatch, 1);

                for (const capsOff of [1, 1, 0, 0, 1]) {
                    latch(CapsLockLatch, capsOff);
                    tick();
                }

                expect(said).toEqual([[Light.capsLock], []]);
                expect(operations.lights).toEqual(new Set());
            });
        });
    });

    describe("start", () => {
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
                media: {
                    slots: {
                        drive: (index) => `drive ${index}`,
                        deck: "the deck",
                        load: vi.fn().mockResolvedValue("loaded"),
                    },
                },
                autoBoot: { insertBasic: vi.fn().mockResolvedValue() },
                audioHandler: { initialise: initialised("audio") },
                onLoadFailure: vi.fn(),
            };
        });

        const make = () => new MachineOperations(deps);

        it("initialises the audio and the processor, then wires the RS-423 handler", async () => {
            await make().start();
            expect(deps.log.at(-1)).toBe("rs423");
            expect(deps.log).toHaveLength(3);
        });

        it("loads both discs and the tape into their slots, naming in the URL what the URL named", async () => {
            await make().start({
                discImage: "elite.ssd",
                discImageInUrl: false,
                secondDiscImage: "sth:B.zip",
                tape: "t.uef",
            });
            const { load } = deps.media.slots;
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
            await make().start({ discImage: "chuckie.ssd", discImageInUrl: true });
            expect(deps.media.slots.load).toHaveBeenCalledWith("drive 0", expect.anything(), {
                inUrl: true,
                recent: false,
                entry: "url",
            });
        });

        it("finishes starting whatever became of an image", async () => {
            deps.media.slots.load.mockResolvedValue("failed");
            await expect(make().start({ discImage: "gone.ssd", tape: "t.uef" })).resolves.toBeDefined();
        });

        it("reports an image that fails to load", async () => {
            const error = new Error("404");
            deps.media.slots.load.mockRejectedValue(error);
            await make().start({ discImage: "gone.ssd" });
            expect(deps.onLoadFailure).toHaveBeenCalledWith("disc gone.ssd", error);
        });

        it("only loads an MMC image on an Atom", async () => {
            await make().start({ mmcImage: "sd.img" });
            expect(deps.processor.atommc.SetMMCData).not.toHaveBeenCalled();
        });

        it("inserts a BASIC program to run when asked", async () => {
            await make().start({ embedBasic: "10 PRINT", basicNeedsRun: false });
            expect(deps.autoBoot.insertBasic).toHaveBeenCalledWith(expect.anything(), true);
        });
    });
});
