// @vitest-environment jsdom
import { build, createLogger } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as web from "../../src/web/index.js";
import { firShaderPlugin } from "../../tools/vite-plugin-fir-shader.js";
import { stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { browserBreaches, importGraph } from "../helpers/import-graph.js";
import { RepoRoot } from "../helpers/repo-files.js";
import { teardownDom } from "./helpers.js";

const Entry = "src/web/index.js";
const Exports = [
    "AudioOutputs",
    "AudioState",
    "AudioStateEvent",
    "DisplayMode",
    "DriveTracks",
    "KeyLayout",
    "Light",
    "LightsEvent",
    "LoadFailureEvent",
    "MicrophoneEvent",
    "MicrophoneState",
    "MidiInterrupt",
    "NoticeEvent",
    "NoticeKind",
    "ResetEvent",
    "allModels",
    "buildMachine",
    "findModel",
];

// Vite warns of a Node module it stubs out when building for production, and leaves the stub's name in the output
// otherwise, as under Vitest.
const NodeStub = /externalized for browser compatibility|__vite-browser-external/;

/** What says Vite stubbed out a Node module, building `entry` as a browser library with everything it imports. */
async function nodeStubs(entry) {
    const warnings = [];
    const customLogger = createLogger("warn");
    customLogger.warn = customLogger.warnOnce = (message) => warnings.push(message);
    const [{ output }] = await build({
        root: RepoRoot,
        configFile: false,
        logLevel: "warn",
        customLogger,
        plugins: [firShaderPlugin()],
        build: { write: false, minify: false, lib: { entry, formats: ["es"] } },
    });
    const code = output.filter(({ type }) => type === "chunk").map(({ fileName, code }) => `${fileName}: ${code}`);
    return [...warnings, ...code].filter((text) => NodeStub.test(text));
}

describe("jsbeeb/web", () => {
    afterEach(teardownDom);

    it("exports what it is pinned to", () => {
        expect(Object.keys(web).sort()).toEqual(Exports);
    });

    it("reaches nothing a browser cannot run, taking package.json's imports as a browser build does", () => {
        const graph = importGraph(Entry);
        expect([...graph.keys()]).toContain("src/local-files-none.js");
        expect([...graph.keys()]).not.toContain("src/local-files-node.js");
        expect(browserBreaches(graph)).toEqual([]);
    });

    it("bundles for the browser with no Node module stubbed out", async () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        expect(await nodeStubs(Entry)).toEqual([]);
        expect(await nodeStubs("src/test-machine.js")).not.toEqual([]);
    });

    it("builds and starts a machine from its exports alone", async () => {
        vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
        stubCanvasContexts();
        const machine = web.buildMachine({
            canvas: document.body.appendChild(document.createElement("canvas")),
            model: web.findModel("B-DFS1.2"),
            display: { mode: web.DisplayMode.rgb },
            sound: { discNoise: false },
            tuning: { gl: false },
        });
        await machine.operations.start();
        expect(machine.operations.fittedLights).toContain(web.Light.drive0);
        machine.dispose();
    });
});
