import { build, createLogger } from "vite";
import { describe, expect, it } from "vitest";

import * as web from "../../src/web/index.js";
import { browserBreaches, importGraph } from "../helpers/import-graph.js";
import { RepoRoot } from "../helpers/repo-files.js";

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
        build: { write: false, minify: false, lib: { entry, formats: ["es"] } },
    });
    const code = output.map(({ fileName, code, source }) => `${fileName}: ${code ?? source}`);
    return [...warnings, ...code].filter((text) => NodeStub.test(text));
}

describe("jsbeeb/web", () => {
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
        expect(await nodeStubs(Entry)).toEqual([]);
        expect(await nodeStubs("src/test-machine.js")).not.toEqual([]);
    });
});
