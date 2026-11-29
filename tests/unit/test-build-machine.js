// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildMachine } from "../../src/web/build-machine.js";
import { RecentMedia } from "../../src/web/media-catalogue.js";
import { GamePad } from "../../src/web/gamepads.js";
import { PanelKeys } from "../../src/web/panel-keys.js";
import { PanelArrangement } from "../../src/web/floating-panel.js";
import { DriveTracks } from "../../src/url-params.js";
import { findModel } from "../../src/models.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { RepoRoot } from "../helpers/repo-files.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { teardownDom } from "./helpers.js";

const BuilderModule = "src/web/build-machine.js";
const SiteOnlyModules = [
    "src/web/analytics.js",
    "src/web/browser-storage.js",
    "src/web/debug.js",
    "src/web/floating-panel.js",
    "src/web/modals.js",
    "src/web/reporting.js",
    "src/web/settings.js",
    "src/web/toast.js",
    "src/web/url-state.js",
    "bootstrap",
];
const StaticImport = /^(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)";|^import\s+"([^"]+)";/gm;
const DynamicImport = /\bawait\s+import\(\s*"([^"]+)"\s*\)/g;

/** Every module `file` imports, directly or not, as a path from the repository's root or a package's name. */
function reachedFrom(file, reached = new Set()) {
    reached.add(file);
    const text = readFileSync(path.join(RepoRoot, file), "utf8");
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
            expect(reached.filter((module) => SiteOnlyModules.includes(module))).toEqual([]);
        });

        it("names no page element and no storage of its own", () => {
            const code = (module) =>
                readFileSync(path.join(RepoRoot, module), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
            const reaching = ours.filter((module) => /\blocalStorage\b|getElementById/.test(code(module)));
            expect(reaching).toEqual([]);
        });
    });

    describe("two machines on one page", () => {
        beforeEach(() => {
            vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
            vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({
                fillRect() {},
                createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
                putImageData() {},
                drawImage() {},
            }));
        });

        afterEach(teardownDom);

        const listenersOn = (target) => {
            const live = new Set();
            const { addEventListener, removeEventListener } = target;
            vi.spyOn(target, "addEventListener").mockImplementation((type, listener, options) => {
                const entry = { type, listener };
                live.add(entry);
                options?.signal?.addEventListener("abort", () => live.delete(entry));
                addEventListener.call(target, type, listener, options);
            });
            vi.spyOn(target, "removeEventListener").mockImplementation((type, listener, options) => {
                for (const entry of live) if (entry.type === type && entry.listener === listener) live.delete(entry);
                removeEventListener.call(target, type, listener, options);
            });
            return live;
        };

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

        async function runningMachine(overrides = {}) {
            const model = findModel("B-DFS1.2");
            const target = document.body.appendChild(document.createElement("div"));
            const canvas = target.appendChild(document.createElement("canvas"));
            const parts = buildMachine({
                canvas,
                model,
                settings: settingsFor(model, overrides),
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
            });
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

        it("run apart, and one disposed leaves the other running and nothing of its own on the page", async () => {
            const audio = stubWebAudio();
            const onDocument = listenersOn(document);
            const onWindow = listenersOn(window);
            const pageListeners = () => [...onDocument, ...onWindow];

            const leftAlone = pageListeners();
            const first = await runningMachine({ hasAmxMouse: true });
            const firstsContexts = [...audio.contexts];
            const firstsListeners = pageListeners().filter((entry) => !leftAlone.includes(entry));
            const second = await runningMachine();
            expect(firstsListeners.map(({ type }) => type)).toEqual(
                expect.arrayContaining(["visibilitychange", "pointerlockchange", "pointerlockerror"]),
            );
            await runsOn(first);
            await runsOn(second);

            first.dispose();

            expect(pageListeners().filter((entry) => firstsListeners.includes(entry))).toEqual([]);
            expect(firstsContexts.map((context) => context.close.mock.calls.length)).toEqual([1]);
            const stoppedAt = cyclesRun(first);
            await runsOn(second);
            expect(cyclesRun(first)).toBe(stoppedAt);
            second.dispose();
        });
    });
});
