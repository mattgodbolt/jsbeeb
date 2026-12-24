// @vitest-environment jsdom
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { findModel } from "../../src/models.js";
import { PrinterOutputEvent } from "../../src/printer.js";
import { createAudio } from "../../src/web/audio-handler.js";
import { Boot } from "../../src/web/autoboot.js";
import { LoadFailureEvent } from "../../src/web/beeb.js";
import { OptionGroups } from "../../src/web/build-machine.js";
import { createBeeb, CreateBeebOptions, LinkOptions, MediaOptions } from "../../src/web/create-beeb.js";
import { stubCanvasContexts } from "../helpers/built-machine.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { mode7Text } from "../helpers/mode7-text.js";
import { RepoRoot } from "../helpers/repo-files.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { ssdImage, teardownDom } from "./helpers.js";

const PromptTimeoutMs = 20_000;
const PublicFolder = pathToFileURL(path.join(RepoRoot, "public/")).href;

const screenText = ({ processor }) => mode7Text({ readbyte: (address) => processor.readmem(address) });
const atThePrompt = (beeb) =>
    vi.waitFor(() => expect(screenText(beeb)).toMatch(/BASIC\s+>/), { timeout: PromptTimeoutMs });
const cyclesRun = ({ processor }) => processor.cycleSeconds * processor.model.cyclesPerSecond + processor.currentCycles;
const runsOn = async (beeb) => {
    const before = cyclesRun(beeb);
    await vi.waitFor(() => expect(cyclesRun(beeb)).toBeGreaterThan(before));
};
const aTask = () => new Promise((resolve) => setTimeout(resolve));

/** `createBeeb` on a canvas of its own in the page, without WebGL or disc noise; `options` go over those. */
const created = ({ tuning, sound, ...options } = {}, create = createBeeb) =>
    create({
        canvas: document.body.appendChild(document.createElement("canvas")),
        tuning: { gl: false, ...tuning },
        sound: { discNoise: false, ...sound },
        ...options,
    });

describe("createBeeb", () => {
    let audio;
    const machines = [];
    const kept = async (beeb) => {
        machines.push(await beeb);
        return machines.at(-1);
    };

    beforeEach(() => {
        vi.stubGlobal("XMLHttpRequest", FileBackedXhr);
        stubCanvasContexts();
        audio = stubWebAudio();
    });

    afterEach(async () => {
        for (const beeb of machines.splice(0)) beeb.destroy();
        await teardownDom();
    });

    it.each([
        ["only a canvas", {}],
        [
            "null for each option of its own",
            { model: null, media: null, boot: null, text: null, start: null, signal: null },
        ],
    ])("boots a B to the prompt given %s", { timeout: PromptTimeoutMs }, async (_, options) => {
        const beeb = await kept(created(options));
        expect(beeb.model).toBe(findModel("B-DFS1.2"));
        await atThePrompt(beeb);
    });

    it.each([
        ["typing at boot", { boot: Boot.type, text: "PRINT 6*7\n" }],
        ["a BASIC program it runs", { media: { basic: { text: "10 PRINT 6*7", run: true } } }],
    ])("runs what it is given, %s", { timeout: PromptTimeoutMs }, async (_, options) => {
        const beeb = await kept(created(options));
        await vi.waitFor(() => expect(screenText(beeb)).toMatch(/\b42\b/), { timeout: PromptTimeoutMs });
    });

    it("gives what the machine prints, as it prints it and all together", { timeout: PromptTimeoutMs }, async () => {
        const beeb = await kept(created({ media: { basic: { text: '10 VDU2:PRINT "HELLO":VDU3', run: true } } }));
        const heard = [];
        beeb.printer.addEventListener(PrinterOutputEvent.type, ({ char }) => heard.push(char));
        await vi.waitFor(() => expect(beeb.printer.text).toBe("HELLO\r"), { timeout: PromptTimeoutMs });
        expect(heard.join("")).toBe("HELLO\r");

        const snapshot = beeb.saveSnapshot();
        beeb.reset({ hard: true });
        await beeb.loadSnapshot(snapshot);
        expect(beeb.printer.text).toBe("HELLO\r");
    });

    it("builds but does not run a machine with start: false", async () => {
        const beeb = await kept(created({ start: false }));
        expect(beeb.loop.isRunning()).toBe(false);
    });

    it.each([
        [{ disc1: "discs/not-there.ssd" }, ["disc discs/not-there.ssd"], false],
        [{ disc1: { name: "blank.ssd", bytes: ssdImage() } }, [], true],
        [{ disc1: "elite.ssd", disc2: "discs/not-there.ssd" }, ["disc discs/not-there.ssd"], true],
        [{ tape: "tapes/not-there.uef" }, ["tape tapes/not-there.uef"], false],
        [{ basic: { ref: "not-there.bas" } }, ["BASIC program not-there.bas"], false],
    ])(
        "starts with media %o, telling a listener added once it resolves of %j failing",
        async (media, failed, inDrive) => {
            const beeb = await kept(created({ media }));
            const heard = [];
            beeb.addEventListener(LoadFailureEvent.type, ({ description }) => heard.push(description));
            await aTask();
            expect([heard, beeb.loop.isRunning(), !!beeb.loader.slots.drive(0).media]).toEqual([failed, true, inDrive]);
        },
    );

    it.each([
        [{ colour: "green" }, "Unknown createBeeb options: colour", 0],
        [{ media: { disc3: "elite.ssd" } }, "Unknown media: disc3", 0],
        [{ model: "Spectrum" }, 'There is no model called "Spectrum"', 0],
        [{ fittings: { extraRoms: ["roms/not-there.rom"] } }, "roms/not-there.rom", 1],
    ])("rejects %o, naming what is wrong and closing the audio of what it built", async (options, error, contexts) => {
        await expect(created(options)).rejects.toThrow(error);
        expect(audio.contexts.map((context) => context.close.mock.calls.length)).toEqual(Array(contexts).fill(1));
    });

    it.each([
        ["before the call", "call", {}, "rejects", []],
        ["while a ROM loads", "roms/os.rom", {}, "rejects", [1]],
        ["while a disc loads", "elite.ssd", {}, "rejects", [1]],
        ["once it has resolved", "resolved", {}, "kept", [0]],
        ["never, with a ROM missing", "never", { fittings: { extraRoms: ["roms/not-there.rom"] } }, "not-there", [1]],
    ])(
        "aborted %s (at %s), with %o, settles as %s, closing the audio %j and removing its listeners",
        async (_, abortAt, options, outcome, closes) => {
            const controller = new AbortController();
            const reason = new Error("Another model was picked");
            const abort = () => controller.abort(reason);
            const { signal } = controller;
            const added = vi.spyOn(signal, "addEventListener");
            const removed = vi.spyOn(signal, "removeEventListener");
            vi.stubGlobal(
                "XMLHttpRequest",
                class extends FileBackedXhr {
                    send() {
                        if (this._url.includes(abortAt)) setTimeout(abort);
                        else super.send();
                    }
                },
            );
            if (abortAt === "call") abort();

            const settled = await created({ media: { disc1: "elite.ssd" }, start: false, signal, ...options }).then(
                (beeb) => {
                    machines.push(beeb);
                    abort();
                    return beeb.destroyed ? "destroyed" : "kept";
                },
                (error) => (error === reason ? "rejects" : error.message),
            );

            const contextsClosed = audio.contexts.map((context) => context.close.mock.calls.length);
            const listenersOf = (spy) => spy.mock.calls.map(([, listener]) => listener);
            expect([settled, contextsClosed]).toEqual([expect.stringContaining(outcome), closes]);
            expect(listenersOf(removed)).toEqual(listenersOf(added));
        },
    );

    it.each([
        ["MasterTurbo", undefined, "Master", true],
        ["MasterTurbo", { tube: false }, "Master", false],
        ["MasterTurbo", { tube: undefined }, "Master", true],
        ["Master", undefined, "Master", false],
    ])("builds %s with fittings %o as a %s, with a co-processor: %s", async (model, fittings, name, tube) => {
        const beeb = await kept(created({ model, fittings, start: false }));
        expect([beeb.model, beeb.processor.hasTube]).toEqual([findModel(name), tube]);
    });

    it(
        "runs two machines on one page, and one destroyed leaves the other running",
        async () => {
            const [first, second] = await Promise.all([kept(created()), kept(created())]);
            await Promise.all([atThePrompt(first), atThePrompt(second)]);

            first.destroy();
            const stoppedAt = cyclesRun(first);
            await runsOn(second);

            expect(cyclesRun(first)).toBe(stoppedAt);
        },
        PromptTimeoutMs,
    );

    it("leaves an audio it was given open on destroy", async () => {
        const beeb = await created({ audio: createAudio(), start: false });
        beeb.destroy();
        expect(audio.contexts.map((context) => context.close.mock.calls.length)).toEqual([0]);
    });

    describe("on a page of its own", () => {
        let empty;

        beforeEach(() => {
            vi.resetModules();
            empty = mkdtempSync(path.join(tmpdir(), "no-public-"));
        });

        afterEach(() => rmSync(empty, { recursive: true }));

        it("takes its assets from the first base asked for, refusing another and naming the file it lacks", async () => {
            const { createBeeb: onThisPage } = await import("../../src/web/create-beeb.js");
            const missing = pathToFileURL(`${empty}/`).href;

            await expect(created({ assets: missing }, onThisPage)).rejects.toThrow(`${missing}roms/os.rom`);
            await expect(created({ assets: PublicFolder }, onThisPage)).rejects.toThrow(
                `This page's machines load their assets from ${missing}, so cannot load them from ${PublicFolder}`,
            );
            await expect(created({}, onThisPage)).rejects.toThrow("roms/os.rom");
        });

        it.each([
            ["the base asked for", PublicFolder],
            ["where the bundler put them, for a page asking for none", undefined],
        ])("loads the audio worklets from %s", async (_, assets) => {
            const addModule = vi.fn(async () => {});
            stubWebAudio({ addModule });
            const { createBeeb: onThisPage } = await import("../../src/web/create-beeb.js");
            const { BuiltInFiles } = await import("../../src/web/built-in-files.js");
            const urlOf = (file) => (assets ? `${assets}${file}` : BuiltInFiles[file]);
            await kept(created({ assets, fittings: { music5000: true }, start: false }, onThisPage));
            await vi.waitFor(() =>
                expect(addModule.mock.calls.map(([url]) => url).sort()).toEqual(
                    [urlOf("worklets/audio-renderer.js"), urlOf("worklets/music5000.js")].sort(),
                ),
            );
        });
    });

    describe("Link parameters", () => {
        const stableParameters = () => {
            const doc = readFileSync(path.join(RepoRoot, "docs/embedding.md"), "utf8");
            const [, list] = doc.match(/- Stable parameters: ([^]*?)\. Each is marked/);
            return [...list.matchAll(/`([^`]+)`/g)].map(([, name]) => name);
        };
        const takes = (option) => {
            const [group, key] = option.split(".");
            if (group === "media") return MediaOptions.includes(key);
            if (key === undefined) return CreateBeebOptions.includes(group);
            return Object.hasOwn(OptionGroups[group] ?? {}, key);
        };

        it("maps each stable parameter the doc lists, and no other", () => {
            expect(Object.keys(LinkOptions).sort()).toEqual(stableParameters().sort());
        });

        it("maps each to options createBeeb takes", () => {
            const options = Object.values(LinkOptions).flat();
            expect(options.filter((option) => !takes(option))).toEqual([]);
        });
    });
});
