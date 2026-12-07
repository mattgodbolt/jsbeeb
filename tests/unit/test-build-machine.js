// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createZipBlob } from "../../src/archive.js";
import { FakeMusic5000 } from "../../src/music5000.js";
import { describeRef } from "../../src/web/media-catalogue.js";
import { MicrophoneEvent, MicrophoneState, ScreenClickEvent } from "../../src/web/analogue-inputs.js";
import { AudioStateEvent } from "../../src/web/audio-handler.js";
import { LoadFailureEvent } from "../../src/web/machine-operations.js";
import { NoticeEvent } from "../../src/notice.js";
import { DefaultStationId } from "../../src/econet.js";
import { buildMachine } from "../../src/web/build-machine.js";
import { findModel } from "../../src/models.js";
import { built, runningMachine, stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { BrowserRules, browserBreaches, importGraph, moduleOf } from "../helpers/import-graph.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { ssdImage, teardownDom } from "./helpers.js";

const BuilderModule = "src/web/build-machine.js";
const SiteOnlyModule =
    /^src\/web\/(?:analytics|audio-warning|browser-storage|config[^/]*|console-surface|debug[^/]*|floating-panel|help|machine-options|modals|page-actions|parameters|panel-[^/]*|[^/]*-panel|popup-menu|quick-settings|reporting|run-controls|settings|startup|toast|url-state)\.js$/;
// Both are gaps for #1956: labelPageShortcuts relabels the site's help, and the keyboard leaves the site's
// paste box, media window and panel fields their keys.
const KnownPageLookups = ["src/web/shortcuts.js", "src/web/keyboard-setup.js"];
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

        it("is nothing a browser cannot run, taking package.json's imports as a browser build does", () => {
            expect(ours).toContain("src/local-files-none.js");
            expect(ours).not.toContain("src/local-files-node.js");
            expect(browserBreaches(graph)).toEqual([]);
        });

        it.each([
            ["a Node built-in", 'import { readFileSync } from "node:fs";', "node:fs"],
            ["a Node built-in", 'import assert from "assert";', "assert"],
            [
                "a package not known to bundle for the browser",
                'const { default: sharp } = await import("sharp");',
                "sharp",
            ],
            ["a Vite query beyond those allowed", 'import shader from "./a.glsl?inline";', "?inline"],
            ["an import of JSON", 'import discs from "./discs.json";', "./discs.json"],
            ["an import of JSON", 'import discs from "./discs.json" with { type: "json" };', "./discs.json"],
            ["an import() of a name not written out", "await import(`./${name}.js`);", "import(`./${name}.js`)"],
            ["a Node global", "const home = process.env.HOME;", "process."],
            ["a Node global", "const home = process?.env.HOME;", "process?."],
            ["a Node global", "Buffer.from(bytes);", "Buffer."],
            ["a Node global", 'const fs = require("fs");', "require("],
            ["a Node global", "const here = import.meta.dirname;", "import.meta.dirname"],
            ["a Node global", "const here = import.meta.filename;", "import.meta.filename"],
            ["a Node global", "const here = __dirname;", "__dirname"],
            ["a Node global", "const here = __filename;", "__filename"],
        ])("would find %s in `%s`", (rule, line, found) => {
            expect(BrowserRules[rule](moduleOf("sample.js", line))).toEqual([found]);
        });

        it.each([
            ["src/test-machine.js", ["a Node built-in: node:path"]],
            [
                "src/machine-session.js",
                [
                    "a Node built-in: fs",
                    "a package not known to bundle for the browser: sharp",
                    "a Node global: Buffer.",
                ],
            ],
        ])("would find what makes %s Node's", (root, breaches) => {
            expect(browserBreaches(importGraph(root))).toEqual(
                expect.arrayContaining(breaches.map((breach) => `${root}: ${breach}`)),
            );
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

        /** What the machine says on `operations` as each of `kinds` of event: a notice whole, or a state. */
        const hearing = ({ operations }, ...kinds) => {
            const said = [];
            for (const kind of kinds)
                operations.addEventListener(kind.type, (event) => said.push(event.state ?? event));
            return said;
        };

        const cyclesRun = ({ processor }) =>
            processor.cycleSeconds * processor.model.cyclesPerSecond + processor.currentCycles;
        const runsOn = async (machine) => {
            const before = cyclesRun(machine);
            await vi.waitFor(() => expect(cyclesRun(machine)).toBeGreaterThan(before));
        };

        it("runs on a canvas and a model alone, taking its keys on the canvas", async () => {
            stubWebAudio();
            const canvas = document.body.appendChild(document.createElement("canvas"));
            const parts = buildMachine({ canvas, model: findModel("B-DFS1.2") });
            await parts.operations.start();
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

        it.each([
            [{ settings: {} }, "Unknown buildMachine options: settings"],
            [{ fittings: { coProcessor: true } }, "Unknown fittings options: coProcessor"],
            [{ fittings: { midi: { pin: "nmi" } } }, "Unknown fittings.midi options: pin"],
            [{ tuning: { glEnabled: false } }, "Unknown tuning options: glEnabled"],
        ])("refuses %o, an option it does not know", (options, error) => {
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
