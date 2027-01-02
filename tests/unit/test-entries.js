import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { build, createLogger } from "vite";
import { describe, expect, it } from "vitest";

import * as basic from "../../src/exports/basic.js";
import * as keymap from "../../src/exports/keymap.js";
import * as sound from "../../src/exports/sound.js";
import * as main from "../../src/index.js";
import * as web from "../../src/web/index.js";
import { BrowserRules, browserBreaches, importGraph, moduleOf } from "../helpers/import-graph.js";
import { RepoRoot } from "../helpers/repo-files.js";

const Entry = "src/web/index.js";
const Exports = [
    "AudioOutputs",
    "AudioState",
    "AudioStateEvent",
    "BeebAudio",
    "Boot",
    "CoProcessor",
    "DisplayMode",
    "DriveTracks",
    "KeyLayout",
    "Light",
    "LightsEvent",
    "LoadFailureEvent",
    "MachineErrorEvent",
    "MicrophoneEvent",
    "MicrophoneState",
    "MidiInterrupt",
    "NoticeEvent",
    "NoticeKind",
    "PrinterOutputEvent",
    "ResetEvent",
    "allModels",
    "createAudio",
    "createBeeb",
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

    it("exports the same from the prebuilt bundle", async () => {
        const [{ output }] = await build({
            root: RepoRoot,
            configFile: path.join(RepoRoot, "vite.web-bundle.config.js"),
            logLevel: "silent",
            build: { write: false },
        });
        expect(output.find(({ isEntry }) => isEntry).exports.sort()).toEqual(Exports);
    });

    it("reaches nothing a browser cannot run, taking package.json's imports as a browser build does", () => {
        const graph = importGraph(Entry);
        expect([...graph.keys()]).toContain("src/local-files-none.js");
        expect([...graph.keys()]).not.toContain("src/local-files-node.js");
        expect(browserBreaches(graph)).toEqual([]);
    });

    it.each([
        ["a Node built-in", 'import { readFileSync } from "node:fs";', "node:fs"],
        ["a Node built-in", 'import assert from "assert";', "assert"],
        ["a package not known to bundle for the browser", 'const { default: sharp } = await import("sharp");', "sharp"],
        ["a bundler's query", 'import shader from "./a.glsl?raw";', "?raw"],
        ["an import of JSON", 'import discs from "./discs.json";', "./discs.json"],
        ["an import of JSON", 'import discs from "./discs.json" with { type: "json" };', "./discs.json"],
        ["an import() of a name not written out", "await import(`./${name}.js`);", "import(`./${name}.js`)"],
        ["a Node global", "const home = process.env.HOME;", "process."],
        ["a Node global", "const home = process?.env.HOME;", "process?."],
        ["a Node global", "Buffer.from(bytes);", "Buffer."],
        ["a Node global", 'Buffer["from"](bytes);', "Buffer["],
        ["a Node global", 'const fs = require("fs");', "require("],
        ["a Node global", "const here = import.meta.dirname;", "import.meta.dirname"],
        ["a Node global", "const here = import.meta.filename;", "import.meta.filename"],
        ["a Node global", "const here = __dirname;", "__dirname"],
        ["a Node global", "const here = __filename;", "__filename"],
    ])("would find %s in `%s`", (rule, line, found) => {
        expect(BrowserRules[rule](moduleOf("sample.js", line))).toEqual([found]);
    });

    it("would find what makes src/machine-session.js Node's", () => {
        expect(browserBreaches(importGraph("src/machine-session.js"))).toEqual(
            expect.arrayContaining([
                "src/machine-session.js: a Node built-in: fs",
                "src/machine-session.js: a package not known to bundle for the browser: sharp",
                "src/machine-session.js: a Node global: Buffer.",
            ]),
        );
    });

    it("bundles for the browser with no Node module stubbed out", async () => {
        expect(await nodeStubs(Entry)).toEqual([]);
        expect(await nodeStubs("src/test-machine.js")).not.toEqual([]);
    });
});

describe("the other entries", () => {
    it.each([
        [
            "jsbeeb",
            main,
            [
                "CoProcessor",
                "DefaultStationId",
                "FileServerStationId",
                "MachineSession",
                "MediaResolver",
                "PageHistory",
                "TestMachine",
                "TraceDepth",
                "allModels",
                "findModel",
                "machineSpec",
                "nullIo",
            ],
        ],
        [
            "jsbeeb/basic",
            basic,
            [
                "ErrorBlockPointer",
                "LanguageRomNumber",
                "TextPointerBase",
                "TextPointerOffset",
                "basicRom",
                "createTokeniser",
                "findLine",
                "firstStatement",
                "holds",
                "installBasic",
                "lineHolding",
                "readPointers",
                "readReportedError",
                "readResidentIntegers",
                "readVariables",
                "readWait",
                "romTitle",
            ],
        ],
        ["jsbeeb/keymap", keymap, ["ATOM", "BBC", "KeyLayout", "keyCodes"]],
        [
            "jsbeeb/sound",
            sound,
            [
                "AudioBoards",
                "AudioOutputs",
                "BBCMosEngine",
                "Biquad",
                "ChipClockHz",
                "DefaultAudioBoard",
                "DefaultAudioOutput",
                "MosToSnChannel",
                "PolyphaseResampler",
                "SoundChip",
                "SoundEngine",
                "SoundRenderer",
                "ToneClockHz",
                "ToneCounterSteps",
                "encodeExilePulseSample",
                "encodePcmToSnSpeech",
                "frequencyToPeriod",
                "isAudioOutput",
                "linearToSnAttenuation",
                "mosPitchToSnPeriod",
                "noiseByte",
                "outputStages",
                "toneBytes",
                "unpackSpeech4Bit",
                "volumeByte",
                "volumeTable",
            ],
        ],
    ])("%s exports what it is pinned to", (_, entry, names) => {
        expect(Object.keys(entry).sort()).toEqual(names);
    });

    it.each(["basic", "keymap", "sound"])("jsbeeb/%s reaches nothing a browser cannot run", (name) => {
        expect(browserBreaches(importGraph(`src/exports/${name}.js`))).toEqual([]);
    });

    it("jsbeeb/sound bundles for the browser with no Node module stubbed out", async () => {
        expect(await nodeStubs("src/exports/sound.js")).toEqual([]);
    });

    it("jsbeeb/basic tokenises from any working directory, with the package's own ROMs", () => {
        const entry = pathToFileURL(path.join(RepoRoot, "src/exports/basic.js")).href;
        const script = `
            const { createTokeniser } = await import(${JSON.stringify(entry)});
            const { tokenise } = await createTokeniser();
            console.log(JSON.stringify(tokenise("10PRINT")));`;
        const output = execFileSync("node", ["--input-type=module", "-e", script], { cwd: tmpdir(), encoding: "utf8" });
        expect(JSON.parse(output.trim().split("\n").at(-1))).toBe("\r\x00\x0a\x05\xf1\r\xff");
    });
});
