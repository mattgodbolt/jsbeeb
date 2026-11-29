// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createZipBlob } from "../../src/archive.js";
import { buildMachine } from "../../src/web/build-machine.js";
import { describeRef, RecentMedia } from "../../src/web/media-catalogue.js";
import { GamePad } from "../../src/web/gamepads.js";
import { PanelKeys } from "../../src/web/panel-keys.js";
import { PanelArrangement } from "../../src/web/floating-panel.js";
import { DriveTracks } from "../../src/url-params.js";
import { findModel } from "../../src/models.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { RepoRoot } from "../helpers/repo-files.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { ssdImage, teardownDom } from "./helpers.js";

const BuilderModule = "src/web/build-machine.js";
const SiteOnlyModule =
    /^src\/web\/(?:analytics|audio-warning|browser-storage|config[^/]*|console-surface|debug[^/]*|floating-panel|help|modals|page-actions|panel-[^/]*|[^/]*-panel|popup-menu|quick-settings|reporting|run-controls|settings|startup|toast|url-state)\.js$|^bootstrap/;
// Both are gaps for #1956: labelPageShortcuts relabels the site's help, and the keyboard leaves the site's
// paste box, media window and panel fields their keys.
const KnownPageLookups = ["src/web/shortcuts.js", "src/web/keyboard-setup.js"];
// An id selector in any string, written out or interpolated; the disassembler's "#$" is an immediate operand.
const PageLookup = /getElementById|["'`][^"'`\n]*#(?:[a-zA-Z]|\$\{)/;
const StaticImport = /^(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)";|^import\s+"([^"]+)";/gm;
const DynamicImport = /\bimport\(\s*"([^"]+)"\s*\)/g;

const code = (file) => readFileSync(path.join(RepoRoot, file), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

/** Every module `file` imports, directly or not, as a path from the repository's root or a package's name. */
function reachedFrom(file, reached = new Set()) {
    reached.add(file);
    const text = code(file);
    for (const [, ...specifiers] of [...text.matchAll(StaticImport), ...text.matchAll(DynamicImport)]) {
        const specifier = specifiers.find(Boolean).split("?")[0];
        const module = specifier.startsWith(".") ? path.posix.join(path.posix.dirname(file), specifier) : specifier;
        if (!reached.has(module)) {
            if (module.startsWith("src/")) reachedFrom(module, reached);
            else reached.add(module);
        }
    }
    return reached;
}

describe("buildMachine", () => {
    describe("what it reaches", () => {
        const reached = [...reachedFrom(BuilderModule)];
        const ours = reached.filter((module) => module.startsWith("src/"));

        it("is the machine, not the site around it", () => {
            expect(reached).toContain("src/web/machine.js");
            expect(reached.filter((module) => SiteOnlyModule.test(module))).toEqual([]);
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
            contexts = new Map();
            vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function () {
                if (!contexts.has(this))
                    contexts.set(this, {
                        fillRect() {},
                        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
                        putImageData() {},
                        drawImage: vi.fn(),
                    });
                return contexts.get(this);
            });
        });

        afterEach(teardownDom);

        /** Every listener on the window or a node of the page from here on, while it stays, as `{ on, type }`. */
        const pageListeners = () => {
            const live = new Set();
            const onPage = (target) => target === window || target instanceof Node;
            const { addEventListener, removeEventListener } = EventTarget.prototype;
            vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(function (type, listener, options) {
                if (onPage(this)) {
                    const entry = { on: this, type, listener };
                    live.add(entry);
                    options?.signal?.addEventListener("abort", () => live.delete(entry));
                }
                addEventListener.call(this, type, listener, options);
            });
            vi.spyOn(EventTarget.prototype, "removeEventListener").mockImplementation(
                function (type, listener, options) {
                    for (const entry of live)
                        if (entry.on === this && entry.type === type && entry.listener === listener) live.delete(entry);
                    removeEventListener.call(this, type, listener, options);
                },
            );
            return live;
        };
        const named = ({ on, type }) =>
            `${on === window ? "window" : on === document ? "document" : on.localName} ${type}`;

        const settingsFor = (model, overrides) => ({
            model,
            displayMode: "rgb",
            keyLayout: "physical",
            tubeCpuMultiplier: 1,
            coProcessor: false,
            hasMusic5000: false,
            hasTeletextAdaptor: false,
            hasMidiInterface: false,
            hasEconet: false,
            fittedRoms: [],
            set() {},
            ...overrides,
        });

        const dbgr = {
            setCpu() {},
            debug() {},
            hide() {},
            replacingState() {},
            toggleDebugger() {},
            togglePanels() {},
            showScreenByteAt: () => false,
            offerScreenByteAt: () => false,
        };

        function built(settings = {}, callbacks = {}) {
            const model = findModel("B-DFS1.2");
            const target = document.body.appendChild(document.createElement("div"));
            const canvas = target.appendChild(document.createElement("canvas"));
            return buildMachine({
                canvas,
                model,
                settings: settingsFor(model, settings),
                parsedQuery: { glEnabled: false, noseek: true },
                cmosStorage: () => window.localStorage,
                recent: new RecentMedia(null),
                keyboardTarget: target,
                driveTracks: [DriveTracks.auto, DriveTracks.auto],
                gamepad: new GamePad(model),
                midiOutput: null,
                dbgr,
                keys: new PanelKeys(new PanelArrangement(() => window.localStorage)),
                actions: { openRewind() {}, openPrinter() {}, openMedia() {} },
                isSnapshotFile: () => false,
                loadSnapshot: async () => false,
                confirm: async () => false,
                onNotice() {},
                onLoadFailure() {},
                onAudioState() {},
                onMicrophoneStatus() {},
                ...callbacks,
            });
        }

        async function runningMachine(settings) {
            const parts = built(settings);
            await parts.machine.start({ media: parts.media, autoBoot: parts.autoBoot });
            parts.loop.go();
            return parts;
        }

        const cyclesRun = ({ processor }) =>
            processor.cycleSeconds * processor.model.cyclesPerSecond + processor.currentCycles;
        const runsOn = async (machine) => {
            const before = cyclesRun(machine);
            await vi.waitFor(() => expect(cyclesRun(machine)).toBeGreaterThan(before));
        };

        it("two run apart, and one disposed leaves the other running and nothing of its own on the page", async () => {
            const audio = stubWebAudio();
            const live = pageListeners();

            const first = await runningMachine({ hasAmxMouse: true });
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

        it("puts nothing in and says nothing from a load still in flight when disposed", async () => {
            const said = [];
            const parts = built(
                {},
                {
                    onNotice: ({ message }) => said.push(message),
                    onLoadFailure: (description) => said.push(description),
                },
            );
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

        it("lets go of what it had built when a part fails to build", () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            const audio = stubWebAudio();
            const live = pageListeners();

            expect(() => built({}, { keys: {} })).toThrow(TypeError);

            expect(audio.contexts.map((context) => context.close.mock.calls.length)).toEqual([1]);
            expect([...live].map(named)).toEqual([]);
            expect(vi.getTimerCount()).toBe(0);
        });

        it("says nothing at its start-up times once disposed, and a second dispose does nothing more", () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            const audio = stubWebAudio();
            const said = [];
            const parts = built(
                { microphoneChannel: 0 },
                { onAudioState: (state) => said.push(state), onMicrophoneStatus: (status) => said.push(status) },
            );

            parts.dispose();
            parts.dispose();
            vi.runAllTimers();

            expect(said).toEqual([]);
            expect(audio.contexts.map((context) => context.close.mock.calls.length)).toEqual([1]);
        });
    });
});
