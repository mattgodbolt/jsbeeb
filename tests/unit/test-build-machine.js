// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createZipBlob } from "../../src/archive.js";
import { FirstCmosByteRegister } from "../../src/cmos.js";
import { FakeMusic5000 } from "../../src/music5000.js";
import { describeRef } from "../../src/web/media-catalogue.js";
import { MicrophoneEvent, MicrophoneState, ScreenClickEvent } from "../../src/web/analogue-inputs.js";
import { AudioStateEvent } from "../../src/web/audio-handler.js";
import { LoadFailureEvent } from "../../src/web/beeb.js";
import { NoticeEvent } from "../../src/notice.js";
import { DefaultStationId } from "../../src/econet.js";
import { buildMachine } from "../../src/web/build-machine.js";
import { findModel } from "../../src/models.js";
import { BBC, keyCodes } from "../../src/keymap.js";
import { built, runningMachine, stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { importGraph } from "../helpers/import-graph.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { ssdImage, teardownDom } from "./helpers.js";

const BuilderModule = "src/web/build-machine.js";
const SiteOnlyModule =
    /^src\/web\/(?:analytics|audio-warning|browser-storage|config[^/]*|console-surface|debug[^/]*|floating-panel|help|machine-options|modals|page-actions|parameters|panel-[^/]*|[^/]*-panel|popup-menu|quick-settings|reporting|run-controls|settings|startup|toast|url-state)\.js$/;
// labelPageShortcuts relabels the site's help.
const KnownPageLookups = ["src/web/shortcuts.js"];
// An id selector in any string, written out or interpolated; the disassembler's "#$" is an immediate operand, and
// `from "#x"` a module of package.json's imports.
const PageLookup = /getElementById|(?<!from )["'`][^"'`\n]*#(?:[a-zA-Z]|\$\{)/;
describe("buildMachine", () => {
    describe("what it reaches", () => {
        const graph = importGraph(BuilderModule);
        const ours = [...graph.keys()];
        const code = (module) => graph.get(module).code;

        it("is the machine, not the site around it", () => {
            expect(ours).toContain("src/web/machine.js");
            expect(ours.filter((module) => SiteOnlyModule.test(module))).toEqual([]);
        });

        it("looks up no page element by id and reaches no storage of its own", () => {
            const looksUp = ours.filter(
                (module) => !KnownPageLookups.includes(module) && PageLookup.test(code(module)),
            );
            expect(looksUp).toEqual([]);
            expect(KnownPageLookups.filter((module) => !PageLookup.test(code(module)))).toEqual([]);
            expect(ours.filter((module) => /\blocalStorage\b/.test(code(module)))).toEqual([]);
        });
    });

    describe("on a page", () => {
        let contexts;

        beforeEach(() => {
            vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
            contexts = stubCanvasContexts();
        });

        afterEach(teardownDom);

        /** Every listener on the window or a node of the page from here on, while it stays, as `{ on, type }`. */
        const pageListeners = () => {
            const live = new Set();
            const onPage = (target) => target === window || target instanceof Node;
            // Vitest's jsdom environment gives the window its own listener methods, not EventTarget's.
            for (const owner of [EventTarget.prototype, window]) {
                const { addEventListener, removeEventListener } = owner;
                vi.spyOn(owner, "addEventListener").mockImplementation(function (type, listener, options) {
                    if (onPage(this)) {
                        const entry = { on: this, type, listener };
                        live.add(entry);
                        options?.signal?.addEventListener("abort", () => live.delete(entry));
                    }
                    addEventListener.call(this, type, listener, options);
                });
                vi.spyOn(owner, "removeEventListener").mockImplementation(function (type, listener, options) {
                    for (const entry of live)
                        if (entry.on === this && entry.type === type && entry.listener === listener) live.delete(entry);
                    removeEventListener.call(this, type, listener, options);
                });
            }
            return live;
        };
        const named = ({ on, type }) =>
            `${on === window ? "window" : on === document ? "document" : on.localName} ${type}`;

        /** What the machine says on `beeb` as each of `kinds` of event: a notice whole, or a state. */
        const hearing = ({ beeb }, ...kinds) => {
            const said = [];
            for (const kind of kinds) beeb.addEventListener(kind.type, (event) => said.push(event.state ?? event));
            return said;
        };

        const cyclesRun = ({ processor }) =>
            processor.cycleSeconds * processor.model.cyclesPerSecond + processor.currentCycles;
        const runsOn = async (machine) => {
            const before = cyclesRun(machine);
            await vi.waitFor(() => expect(cyclesRun(machine)).toBeGreaterThan(before));
        };

        it.each([
            [true, undefined],
            [false, false],
        ])(
            "gives %s for running on in a hidden page with a motor on when loadWhileHidden is %s",
            (runs, loadWhileHidden) => {
                const { processor, loop, dispose } = built({ loadWhileHidden });
                processor.tapeInterface.motorOn = true;
                loop.go();
                vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
                document.dispatchEvent(new Event("visibilitychange"));
                expect(loop.isRunning()).toBe(runs);
                dispose();
            },
        );

        it("runs on a canvas and a model alone, taking its keys on the canvas", async () => {
            stubWebAudio();
            const canvas = document.body.appendChild(document.createElement("canvas"));
            const parts = buildMachine({ canvas, model: findModel("B-DFS1.2") });
            await parts.beeb.initialise();
            parts.loop.go();
            await runsOn(parts);
            canvas.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA", key: "a", keyCode: 65 }));
            expect(parts.processor.sysvia.hasAnyKeyDown()).toBe(true);
            parts.dispose();
        });

        it.each([
            [null, "the canvas", "0"],
            ["-1", "the canvas", "-1"],
            [null, "elsewhere", null],
        ])("gives a canvas whose tabindex is %s, taking the keys %s, the tabindex %s", (attribute, takes, tabindex) => {
            const canvas = document.body.appendChild(document.createElement("canvas"));
            if (attribute !== null) canvas.setAttribute("tabindex", attribute);
            const target = takes === "elsewhere" ? document.body : null;
            const parts = buildMachine({
                canvas,
                model: findModel("B-DFS1.2"),
                input: { target },
                tuning: { gl: false },
            });
            expect(canvas.getAttribute("tabindex")).toBe(tabindex);
            parts.dispose();
        });

        it.each([
            [{ tube: true }, ({ hasTube }) => hasTube],
            [{ music5000: true }, ({ hasMusic5000 }) => hasMusic5000],
            [{ teletextAdaptor: true }, ({ teletextAdaptor }) => !!teletextAdaptor],
            [{ amxMouse: true }, ({ amxMouse }) => !!amxMouse],
            [{ econet: { stationId: 7 } }, ({ econet }) => econet?.stationId === 7],
            [{ econet: {} }, ({ econet }) => econet?.stationId === DefaultStationId],
            [{ midi: {} }, ({ hasMidiInterface }) => hasMidiInterface],
        ])("fits %o, and leaves it out by default", (fittings, fitted) => {
            const fitting = built({ fittings });
            const plain = built();
            expect([fitted(fitting.processor), fitted(plain.processor)]).toEqual([true, false]);
            fitting.dispose();
            plain.dispose();
        });

        it("binds the keys its keymap names", () => {
            const machine = built({ input: { keymap: [{ host: "ENTER", key: "COPY" }] } });
            expect(machine.processor.sysvia.keyMapping(keyCodes.ENTER, false)).toEqual(BBC.COPY);
            machine.dispose();
        });

        it("starts the CMOS with the bytes it is given", () => {
            const LanguageAndFilingSystem = 5;
            const machine = built({
                model: findModel("Master"),
                cmos: { initial: { [LanguageAndFilingSystem]: 0x49 } },
            });
            expect(machine.processor.cmos.inspect().registers[FirstCmosByteRegister + LanguageAndFilingSystem]).toBe(
                0x49,
            );
            machine.dispose();
        });

        it.each([
            [{ settings: {} }, "Unknown buildMachine options: settings"],
            [{ fittings: { coProcessor: true } }, "Unknown fittings options: coProcessor"],
            [{ fittings: { midi: { pin: "nmi" } } }, "Unknown fittings.midi options: pin"],
            [{ tuning: { glEnabled: false } }, "Unknown tuning options: glEnabled"],
            [{ cmos: { load: () => null, save() {} } }, "Unknown cmos options: load, save"],
        ])("refuses %o, an option it does not know", (options, error) => {
            const canvas = document.body.appendChild(document.createElement("canvas"));
            expect(() => buildMachine({ canvas, model: findModel("B-DFS1.2"), ...options })).toThrow(error);
        });

        it.each([
            ...[0, 254, 999, 2.5, "x"].map((stationId) => [
                { fittings: { econet: { stationId } } },
                `Station ${stationId} is not 1 to 253`,
            ]),
            [{ sound: { output: "loud" } }, "Unknown sound.output: loud"],
            [{ drives: { tracks: ["42", "auto"] } }, 'needs a DriveTracks for each drive, not ["42","auto"]'],
            [{ drives: { tracks: ["40"] } }, 'needs a DriveTracks for each drive, not ["40"]'],
            [{ input: { gamepad: false } }, "input.gamepad must be a GamePad"],
        ])("refuses %o, a value the option cannot have", (options, error) => {
            const canvas = document.body.appendChild(document.createElement("canvas"));
            expect(() => buildMachine({ canvas, model: findModel("B-DFS1.2"), ...options })).toThrow(error);
        });

        it("two run apart, and one disposed leaves the other running and nothing of its own on the page", async () => {
            const audio = stubWebAudio();
            const live = pageListeners();

            const first = await runningMachine({ fittings: { amxMouse: true } });
            const firstsContexts = [...audio.contexts];
            const firstsListeners = [...live];
            const second = await runningMachine();
            expect(firstsListeners.map(named)).toEqual(
                expect.arrayContaining([
                    "div keydown",
                    "div focusout",
                    "canvas mousedown",
                    "document visibilitychange",
                    "document pointerlockchange",
                    "window blur",
                    "window focus",
                ]),
            );
            await runsOn(first);
            await runsOn(second);

            first.dispose();

            expect(firstsListeners.filter((entry) => live.has(entry)).map(named)).toEqual([]);
            expect(firstsContexts.map((context) => context.close.mock.calls.length)).toEqual([1]);
            const stoppedAt = cyclesRun(first);
            await runsOn(second);
            expect(cyclesRun(first)).toBe(stoppedAt);
            const drawn = contexts.get(first.screenCanvas).drawImage;
            drawn.mockClear();
            first.video.paint();
            first.display.present();
            expect(drawn).not.toHaveBeenCalled();
            second.dispose();
        });

        it("a screen click is the machine's unless a listener takes it", async () => {
            stubWebAudio();
            const parts = await runningMachine({ fittings: { amxMouse: true } });
            const pressed = () => parts.processor.amxMouse.buttons;
            const click = () => {
                parts.screenCanvas.dispatchEvent(new MouseEvent("mousedown", { button: 0, buttons: 1, bubbles: true }));
                const seen = pressed();
                parts.screenCanvas.dispatchEvent(new MouseEvent("mouseup", { button: 0, buttons: 0, bubbles: true }));
                return seen;
            };
            const taking = (click) => click.preventDefault();

            const machines = click();
            parts.inputs.addEventListener(ScreenClickEvent.type, taking);
            const listeners = click();

            expect([machines, listeners]).toEqual([1, 0]);
            parts.dispose();
        });

        it.each([
            ["the canvas", "the canvas", "mousemove", "the canvas", true],
            ["the canvas", "a button", "mousemove", "a button", true],
            ["the canvas", "a button", "mousedown", "the canvas", true],
            ["the document", "a button", "mousemove", "the body", true],
            ["the document", "a button", "mousedown", "the body", true],
            ["the body", "a button", "mousemove", "the body", false],
            ["the body", "a button", "mousedown", "the body", false],
            ["a wrapper", "the canvas", "mousedown", "the canvas", true],
            ["a wrapper", "a button", "mousedown", "the body", true],
        ])(
            "with keys on %s, focus on %s and a %s on the screen, leaves focus on %s and a held key held: %s",
            async (keysOn, focusedBefore, mouseEvent, focusedAfter, keyHeld) => {
                stubWebAudio();
                const button = document.body.appendChild(document.createElement("button"));
                const inputs = {
                    "the canvas": { target: null },
                    "the document": { target: document },
                    "the body": { target: document.body },
                    "a wrapper": {},
                };
                const parts = await runningMachine({ input: inputs[keysOn] });
                parts.screenCanvas.tabIndex = 0;
                const places = {
                    "the canvas": parts.screenCanvas,
                    "the document": document,
                    "the body": document.body,
                    "a wrapper": parts.screenCanvas.parentElement,
                    "a button": button,
                };
                const keyTarget = places[keysOn];

                places[focusedBefore].focus();
                keyTarget.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA", key: "a", keyCode: 65 }));
                parts.screenCanvas.dispatchEvent(new MouseEvent(mouseEvent, { button: 0, buttons: 1, bubbles: true }));

                expect(document.activeElement).toBe(places[focusedAfter]);
                expect(parts.processor.sysvia.hasAnyKeyDown()).toBe(keyHeld);
                parts.dispose();
            },
        );

        it("times a fitted MIDI interface's output from the start of each tick", async () => {
            stubWebAudio();
            const output = { beginBatch: vi.fn(), sendByte: vi.fn() };
            const parts = await runningMachine({ fittings: { midi: { output } } });
            const before = performance.now();
            await vi.waitFor(() => expect(output.beginBatch).toHaveBeenCalled());
            const [epoch, startMs, cyclesPerSecond, speedy] = output.beginBatch.mock.lastCall;
            expect(epoch).toBeLessThanOrEqual(parts.processor.scheduler.epoch);
            expect(startMs).toBeGreaterThanOrEqual(before);
            expect(startMs).toBeLessThanOrEqual(performance.now());
            expect([cyclesPerSecond, speedy]).toEqual([parts.processor.model.cyclesPerSecond, false]);
            parts.dispose();
        });

        it("lets go of the keys and takes the unfocused audio lead when the window blurs, and back on focus", async () => {
            stubWebAudio();
            const parts = await runningMachine();
            const target = parts.screenCanvas.parentElement;
            const { sysvia } = parts.processor;

            target.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA", key: "a", keyCode: 65 }));
            expect(sysvia.hasAnyKeyDown()).toBe(true);
            window.dispatchEvent(new Event("blur"));
            expect(sysvia.hasAnyKeyDown()).toBe(false);
            expect(parts.audioHandler.windowFocused).toBe(false);
            expect(parts.loop.emulationLeadMs).toBeGreaterThan(0);
            window.dispatchEvent(new Event("focus"));
            expect(parts.audioHandler.windowFocused).toBe(true);
            expect(parts.loop.emulationLeadMs).toBe(0);
            parts.dispose();
        });

        it("puts nothing in and says nothing from a load still in flight when disposed", async () => {
            const parts = built();
            const said = hearing(parts, NoticeEvent, LoadFailureEvent);
            const zip = await createZipBlob([
                { name: "side1.ssd", data: ssdImage() },
                { name: "side2.ssd", data: ssdImage() },
            ]).arrayBuffer();
            const { slots } = parts.media;

            const loading = slots.load(
                slots.drive(0),
                describeRef(`data:${Buffer.from(zip).toString("base64")}`, "disc"),
            );
            parts.dispose();
            await loading;

            expect(said).toEqual([]);
            expect(parts.processor.fdc.drives[0].disc).toBeFalsy();
        });

        it("fits a Music 5000 asked for to the sound as well as the processor", () => {
            stubWebAudio();
            const machine = built({ fittings: { music5000: true } });
            expect(machine.audioHandler.music5000).not.toBeInstanceOf(FakeMusic5000);
            expect(machine.processor.music5000).toBe(machine.audioHandler.music5000);
            machine.dispose();
        });

        it("tells a listener of a load that fails, with what it was and why", async () => {
            const parts = built();
            const said = hearing(parts, LoadFailureEvent);
            const { slots } = parts.media;
            await slots.load(slots.drive(0), describeRef("data:", "disc"));
            expect(said).toEqual([
                expect.objectContaining({ description: expect.any(String), error: expect.any(Error) }),
            ]);
            parts.dispose();
        });

        it("lets go of what it had built when a part fails to build", () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            const audio = stubWebAudio();
            const live = pageListeners();

            expect(() => built({ input: { shortcuts: [{ key: "Sideways", run() {} }] } })).toThrow(
                "Unknown shortcut key",
            );

            expect(audio.contexts.map((context) => context.close.mock.calls.length)).toEqual([1]);
            expect([...live].map(named)).toEqual([]);
            expect(vi.getTimerCount()).toBe(0);
        });

        it("takes a null option as one left out", async () => {
            const parts = built({ input: { microphoneChannel: null } });
            const said = hearing(parts, NoticeEvent, MicrophoneEvent);
            await Promise.resolve();
            expect(said).toEqual([]);
            parts.dispose();
        });

        it("tells a listener added after it returns what it said while being built", async () => {
            const parts = built({ input: { microphoneChannel: 5 } });
            const said = hearing(parts, NoticeEvent, MicrophoneEvent);
            expect(said).toEqual([]);
            await Promise.resolve();
            expect(said).toEqual([expect.objectContaining({ title: "Microphone" }), MicrophoneState.noChannel]);
            parts.dispose();
        });

        it("says nothing, of its build or at its start-up times, once disposed, and a second dispose does nothing more", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            const audio = stubWebAudio();
            const parts = built({ input: { microphoneChannel: 0 }, display: { mode: "pal" } });
            const said = hearing(parts, NoticeEvent, AudioStateEvent, MicrophoneEvent);

            parts.dispose();
            parts.dispose();
            vi.runAllTimers();
            await Promise.resolve();

            expect(said).toEqual([]);
            expect(audio.contexts.map((context) => context.close.mock.calls.length)).toEqual([1]);
        });
    });
});
