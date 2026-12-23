import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readWorkload, restoreWorkload } from "../../src/benchmark-workloads.js";
import { DdNoise } from "../../src/ddnoise.js";
import { Filestore } from "../../src/filestore.js";
import { NoticeEvent } from "../../src/notice.js";
import { RelayNoise } from "../../src/relaynoise.js";
import * as loader from "../../src/loader.js";
import { readLocalFile as readLocalFileOffNode } from "../../src/local-files-none.js";
import { loadData, LoadFailures, setAssetBase } from "../../src/loader.js";
import { TeletextAdaptor } from "../../src/teletext_adaptor.js";
import { TestMachine } from "../../src/test-machine.js";
import { PALCompositeFilter } from "../../src/video-filters/pal-composite.js";
import { PassthroughFilter } from "../../src/video-filters/passthrough-filter.js";
import { XbrFilter } from "../../src/video-filters/xbr-filter.js";
import { BuiltInFiles } from "../../src/web/built-in-files.js";
import { stubAudioContext } from "../helpers/stub-audio-context.js";

const httpFailure = (status, loadFailure) => ({ message: expect.stringContaining(`http code ${status}`), loadFailure });

describe("loadData in node", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("reads a bare path from public", async () => {
        const data = await loadData("roms/os.rom");
        expect(data.length).toBe(16384);
    });

    it("reads a file: URL as the file it names", async () => {
        const data = await loadData(new URL("../../public/roms/os.rom", import.meta.url).href);
        expect(data.length).toBe(16384);
    });

    it("fetches a URL", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
        );
        expect(await loadData("https://example.com/a.ssd")).toEqual(new Uint8Array([1, 2, 3]));
        expect(fetch).toHaveBeenCalledWith("https://example.com/a.ssd");
    });

    it.each([
        ["an HTTP 404 as not_found", async () => new Response(null, { status: 404 }), httpFailure(404, "not_found")],
        ["an HTTP 500 as http", async () => new Response(null, { status: 500 }), httpFailure(500, "http")],
        [
            "a request that never got a response as a network failure",
            async () => Promise.reject(new TypeError("Failed to fetch")),
            { loadFailure: "network" },
        ],
    ])("fails %s", async (_, fetchResult, failure) => {
        vi.stubGlobal("fetch", vi.fn(fetchResult));
        await expect(loadData("https://example.com/a.ssd")).rejects.toMatchObject(failure);
    });
});

describe("local files in Node with no base path set", () => {
    let folder;

    beforeEach(() => {
        folder = mkdtempSync(path.join(tmpdir(), "local-files-"));
        mkdirSync(path.join(folder, "public/roms"), { recursive: true });
        writeFileSync(path.join(folder, "public/roms/os.rom"), "public's");
        writeFileSync(path.join(folder, "BASIC.ROM"), "as given");
    });

    afterEach(() => rmSync(folder, { recursive: true }));

    it.each([
        ["roms/os.rom", "public's"],
        ["BASIC.ROM", "as given"],
        ["roms/master/mos3.20", `${readFileSync("public/roms/master/mos3.20").length} bytes`],
        ["roms/no-such.rom", "ENOENT: no such file or directory, open 'roms/no-such.rom'"],
    ])("reads %s from the working directory before jsbeeb's own files", (file, expected) => {
        const module = new URL("../../src/local-files-node.js", import.meta.url).href;
        const script = `
            import { readLocalFile } from ${JSON.stringify(module)};
            try {
                const data = readLocalFile(${JSON.stringify(file)}, null);
                console.log(data.length < 100 ? data.toString() : data.length + " bytes");
            } catch (error) {
                console.log(error.message);
            }`;
        const output = execFileSync("node", ["--input-type=module", "-e", script], { cwd: folder, encoding: "utf8" });
        expect(output.trim()).toBe(expected);
    });
});

describe("local files outside Node", () => {
    it("are refused, saying Node is needed", () => {
        expect(() => readLocalFileOffNode("roms/os.rom")).toThrow(
            "Cannot read roms/os.rom: reading local files needs Node",
        );
    });
});

describe("loadData in a browser", () => {
    let respond;

    class FakeXhr {
        open(method, url) {
            this.url = url;
        }
        overrideMimeType() {}
        send() {
            respond(this);
        }
    }

    const browserLoadData = async () => {
        vi.stubGlobal("window", {});
        vi.stubGlobal("XMLHttpRequest", FakeXhr);
        vi.resetModules();
        return (await import("../../src/loader.js")).loadData;
    };

    afterEach(() => vi.unstubAllGlobals());

    const httpStatus = (status) => (xhr) => {
        xhr.status = status;
        xhr.onload();
    };

    it.each([
        ["an HTTP 404 as not_found", httpStatus(404), httpFailure(404, "not_found")],
        ["an HTTP 500 as http", httpStatus(500), httpFailure(500, "http")],
        [
            "a request that never got a response as a network failure",
            (xhr) => xhr.onerror(),
            { loadFailure: "network" },
        ],
    ])("fails %s", async (_, response, failure) => {
        respond = response;
        await expect((await browserLoadData())("https://example.com/a.ssd")).rejects.toMatchObject(failure);
    });
});

describe("built-in assets", () => {
    const PublicUrl = new URL("../../public/", import.meta.url).href;
    const boot = (model, options) => new TestMachine(model, options).initialise();
    const masterWithTube = () => boot("Master", { tube: true });
    const atom = () => boot("Atom");
    const discSounds = () => new DdNoise({ ...stubAudioContext(), decodeAudioData: async () => ({}) }).initialise();

    afterEach(() => {
        setAssetBase("");
        vi.restoreAllMocks();
    });

    /** The URLs `load` loads from. */
    async function loadedBy(load) {
        vi.spyOn(console, "log").mockImplementation(() => {});
        const loads = vi.spyOn(loader, "loadData");
        await load();
        expect(loads).toHaveBeenCalled();
        return loads.mock.calls.map(([url]) => url);
    }

    it.each([
        [
            "a model's ROMs and a benchmark workload's snapshot and discs",
            async () => {
                const machine = new TestMachine();
                await machine.initialise();
                await restoreWorkload(machine.processor, await readWorkload("elite"));
            },
        ],
        ["a Master's host and Tube ROMs", masterWithTube],
        ["an Atom's ROMs", atom],
        ["a teletext channel", () => new TeletextAdaptor({ interrupt: 0 }).loadChannelStream(0)],
        ["the file server's files", () => new Filestore().load()],
        ["the disc drive's sounds", discSounds],
    ])("loads %s from the asset base", async (_, load) => {
        setAssetBase(PublicUrl);
        expect((await loadedBy(load)).filter((url) => !url.startsWith(PublicUrl))).toEqual([]);
    });

    it.each([
        ["a Model B's ROMs", () => boot()],
        ["a Master's host and Tube ROMs", masterWithTube],
        ["an Atom's ROMs", atom],
        ["the disc drive's sounds", discSounds],
        [
            "the tape relay's sounds",
            () => new RelayNoise({ ...stubAudioContext(), decodeAudioData: async () => ({}) }).initialise(),
        ],
    ])("finds %s among the built-in files", async (_, load) => {
        setAssetBase("https://elsewhere.invalid/", BuiltInFiles);
        const builtIn = new Set(Object.values(BuiltInFiles));
        expect((await loadedBy(load)).filter((url) => !builtIn.has(url))).toEqual([]);
    });

    it.each([
        [
            "a teletext channel, as a notice",
            async () => {
                const adaptor = new TeletextAdaptor({ interrupt: 0 });
                const notices = [];
                adaptor.addEventListener(NoticeEvent.type, ({ message }) => notices.push(message));
                await adaptor.loadChannelStream(0);
                return notices.join();
            },
        ],
        [
            "the file server's files, as a rejection",
            () =>
                new Filestore().load().then(
                    () => "",
                    (error) => error.message,
                ),
        ],
    ])(
        "refuses an HTML page served in place of %s, saying the server lacks public/ and what a createBeeb page can do",
        async (_, failure) => {
            const served = mkdtempSync(path.join(tmpdir(), "html-for-everything-"));
            try {
                for (const file of ["teletext/txt0.dat", "econet/L3FS.dat", "econet/scsi.dat"]) {
                    mkdirSync(path.join(served, path.dirname(file)), { recursive: true });
                    writeFileSync(path.join(served, file), "<!doctype html><html></html>");
                }
                vi.spyOn(console, "error").mockImplementation(() => {});
                setAssetBase(pathToFileURL(`${served}/`).href);
                expect(await failure()).toMatch(
                    /gave an HTML page.*lacks jsbeeb's public\/ folder; a page using createBeeb can give that folder's URL as its assets option/,
                );
            } finally {
                rmSync(served, { recursive: true });
            }
        },
    );

    it.each([PALCompositeFilter, PassthroughFilter, XbrFilter].map((filter) => [filter.name, filter]))(
        "shows %s's monitor from the asset base",
        (_, filter) => {
            setAssetBase(PublicUrl);
            expect(filter.getDisplayConfig().image.startsWith(PublicUrl)).toBe(true);
        },
    );
});

describe("LoadFailures", () => {
    const sources = readdirSync(new URL("../../src", import.meta.url), { recursive: true })
        .filter((file) => file.endsWith(".js"))
        .map((file) => readFileSync(new URL(`../../src/${file}`, import.meta.url), "utf8"))
        .join("\n");

    it.each(Object.keys(LoadFailures))("has %s raised somewhere", (key) => {
        expect(sources).toContain(`LoadFailures.${key}`);
    });
});
