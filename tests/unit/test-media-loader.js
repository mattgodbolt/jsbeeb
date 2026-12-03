// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BuiltInImages, FilesChangedEvent, MediaLoader } from "../../src/web/media-loader.js";
import { addArchiveSources } from "../../src/web/archive-sources.js";
import { MachineRequirements, RecentMedia } from "../../src/web/media-catalogue.js";
import { DiscLayout } from "../../src/disc.js";
import { discFor } from "../../src/fdc.js";
import { toHfe } from "../../src/disc-hfe.js";
import { createZipBlob } from "../../src/archive.js";
import { ssdImage, teardownDom } from "./helpers.js";

const fileFor = (name, bytes) => new File([bytes], name);

describe("MediaLoader", () => {
    let deps;
    let notices;
    let sources;

    beforeEach(() => {
        notices = [];
        deps = {
            processor: {
                fdc: null,
                tapeInterface: { setTape: vi.fn() },
                filestore: {},
                econet: {},
            },
            model: { isAtom: false },
            drives: { layoutForDrive: () => DiscLayout.auto, putDiscIn: vi.fn(), eject: vi.fn() },
            isSnapshotFile: (name) => name.endsWith(".snp"),
            loadSnapshot: vi.fn(),
            recent: new RecentMedia(() => window.localStorage),
            onNotice: ({ message }) => notices.push(message),
        };
        sources = { sth: vi.fn(), tapeSth: vi.fn(), hfe: vi.fn(), drive: vi.fn(), browser: vi.fn() };
    });

    afterEach(teardownDom);

    const make = () => {
        const media = new MediaLoader(deps);
        for (const [schema, fetcher] of Object.entries(sources)) media.addSource(schema, fetcher);
        return media;
    };

    describe.each([
        ["loadDiscImage", "sth", "x.hfe"],
        ["loadTapeImage", "tapeSth", "x.uef"],
    ])("%s", (load, source, name) => {
        it("returns nothing for no reference", async () => {
            expect(await make()[load](undefined)).toBeNull();
        });

        it("fails an image that is not one as a bad image", async () => {
            sources[source].mockResolvedValue({ name, data: new Uint8Array(10), ignored: [] });
            await expect(make()[load]("sth:X.zip")).rejects.toMatchObject({ loadFailure: "bad_image" });
        });
    });

    describe("loadDiscImage", () => {
        it("fetches an sth: reference and names the disc after what was in the archive", async () => {
            sources.sth.mockResolvedValue({ name: "ELITE.ssd", data: ssdImage(), ignored: [] });
            const loaded = await make().loadDiscImage("sth:ELITE.zip");
            expect(sources.sth).toHaveBeenCalledWith("ELITE.zip");
            expect(loaded.name).toBe("ELITE.ssd");
        });

        it("reports what an archive held besides the file it loaded, and nothing when it held only that", async () => {
            sources.sth.mockResolvedValueOnce({ name: "side1.ssd", data: ssdImage(), ignored: ["side2.ssd"] });
            sources.sth.mockResolvedValueOnce({ name: "only.ssd", data: ssdImage(), ignored: [] });
            const media = make();
            await media.loadDiscImage("sth:Game.zip");
            await media.loadDiscImage("sth:Only.zip");
            expect(notices).toEqual([expect.stringContaining("Loaded side1.ssd. The archive also holds side2.ssd")]);
        });

        it("fetches an hfe: reference from the archive", async () => {
            sources.hfe.mockResolvedValue(toHfe(discFor("x.ssd", ssdImage())));
            const loaded = await make().loadDiscImage("hfe:3A1DAB83.hfe");
            expect(sources.hfe).toHaveBeenCalledWith("3A1DAB83.hfe");
            expect(loaded.name).toBe("3A1DAB83.hfe");
        });

        it("splits a gd: reference into the file id and name for the Drive source", async () => {
            const fromDrive = {};
            sources.drive.mockResolvedValue(fromDrive);
            const loaded = await make().loadDiscImage("gd:abc123/mydisc.ssd", DiscLayout.contiguous);
            expect(sources.drive).toHaveBeenCalledWith({ id: "abc123", name: "mydisc.ssd" }, DiscLayout.contiguous);
            expect(loaded).toBe(fromDrive);
        });

        it("hands a disc kept in this browser to its source by name, however the reference spells it", async () => {
            const kept = {};
            sources.browser.mockReturnValue(kept);
            const media = make();
            expect(await media.loadDiscImage("local:saves.ssd", DiscLayout.contiguous)).toBe(kept);
            expect(await media.loadDiscImage("!saves.ssd")).toBe(kept);
            expect(sources.browser.mock.calls).toEqual([
                ["saves.ssd", DiscLayout.contiguous],
                ["saves.ssd", DiscLayout.auto],
            ]);
        });

        it("decodes a b64data: reference into an anonymous disc", async () => {
            const image = ssdImage();
            const loaded = await make().loadDiscImage(
                "b64data:" + btoa(String.fromCharCode(...image.subarray(0, 0x200))),
            );
            expect(loaded.name).toBe("disk.ssd");
        });
    });

    describe("opening a file", () => {
        it("hands a save state to the snapshot loader, and says so only if it was restored", async () => {
            deps.loadSnapshot.mockResolvedValue(true);
            const media = make();
            expect(await media.openFile(fileFor("state.snp", new Uint8Array([1])))).toEqual({
                kind: "snapshot",
                name: "state.snp",
                words: "Restored the state saved in state.snp.",
            });
            expect(deps.drives.putDiscIn).not.toHaveBeenCalled();
            deps.loadSnapshot.mockResolvedValue(false);
            expect(await media.openFile(fileFor("bad.snp", new Uint8Array([1])))).toBeNull();
        });
    });

    describe("files opened this session", () => {
        it("remembers a disc file, lists it, and can put it in either drive again by reference", async () => {
            const media = make();
            expect(await media.openFile(fileFor("mine.ssd", ssdImage()), 1)).toEqual({
                kind: "disc",
                name: "mine.ssd",
                ref: expect.stringMatching(/^session:/),
                driveIndex: 1,
                words: "Loaded mine.ssd into drive 1.",
            });
            expect(deps.drives.putDiscIn).toHaveBeenCalledWith(1, expect.objectContaining({ name: "mine.ssd" }));
            const { descriptors } = await media.listAll();
            const listed = descriptors.find((d) => d.source === "session");
            expect(listed).toMatchObject({ title: "mine.ssd", kind: "disc" });
            const again = await media.loadDiscImage(listed.ref);
            expect(again.name).toBe("mine.ssd");
            expect(again.originalImageData).toBeTruthy();
        });

        it("does not list a tape file that turned out not to be one", async () => {
            const media = make();
            await expect(media.openFile(fileFor("junk.uef", new Uint8Array(16)))).rejects.toThrow("not a UEF");
            const { descriptors } = await media.listAll();
            expect(descriptors.filter((d) => d.source === "session")).toEqual([]);
        });

        it("opens a zipped tape as a tape, whatever the zip is called", async () => {
            const uef = new Uint8Array([...new TextEncoder().encode("UEF File!\0"), 6, 0, 0, 1, 1, 0, 0, 0, 1]);
            const zipped = new Uint8Array(await createZipBlob([{ name: "Chuckie.uef", data: uef }]).arrayBuffer());
            const media = make();
            expect(await media.openFile(fileFor("chuckie_egg.zip", zipped))).toEqual({
                kind: "tape",
                name: "Chuckie.uef",
                ref: expect.stringMatching(/^session:/),
                words: "Loaded Chuckie.uef as the tape.",
            });
            expect(deps.processor.tapeInterface.setTape).toHaveBeenCalledWith(
                expect.objectContaining({ name: "Chuckie.uef" }),
            );
            expect(deps.drives.putDiscIn).not.toHaveBeenCalled();
            const { descriptors } = await media.listAll();
            expect(descriptors).toContainEqual(
                expect.objectContaining({ title: "Chuckie.uef", kind: "tape", source: "session" }),
            );
        });

        it("keeps a file in the list after the disc made from it is ejected", async () => {
            const media = make();
            await media.openFile(fileFor("mine.ssd", ssdImage()));
            media.slots.eject(media.slots.drive(0));
            const { descriptors } = await media.listAll();
            expect(descriptors).toContainEqual(expect.objectContaining({ title: "mine.ssd", source: "session" }));
        });

        it("keeps two different files with one name apart, each listed and loadable", async () => {
            const first = ssdImage();
            const second = ssdImage();
            second[0] = 0x41;
            const media = make();
            await media.openFile(fileFor("game.ssd", first), 0);
            await media.openFile(fileFor("game.ssd", second), 1);
            const { descriptors } = await media.listAll();
            const listed = descriptors.filter((d) => d.source === "session");
            expect(listed.map((d) => d.title)).toEqual(["game.ssd", "game.ssd"]);
            expect(listed.map((d) => d.detail)).toEqual([
                "opened this session, 1st of 2",
                "opened this session, 2nd of 2",
            ]);
            expect(new Set(listed.map((d) => d.ref)).size).toBe(2);
            expect(media.slots.drive(0).ref).toBe(listed[0].ref);
            expect(media.slots.drive(1).ref).toBe(listed[1].ref);
            expect((await media.loadDiscImage(listed[0].ref)).originalImageData).toEqual(first);
            expect((await media.loadDiscImage(listed[1].ref)).originalImageData).toEqual(second);
        });

        it("lists a file opened twice once", async () => {
            const media = make();
            const seen = vi.fn();
            media.addEventListener(FilesChangedEvent.type, seen);
            await media.openFile(fileFor("game.ssd", ssdImage()), 0);
            await media.openFile(fileFor("game.ssd", ssdImage()), 1);
            expect(seen).toHaveBeenCalledTimes(1);
            const { descriptors } = await media.listAll();
            const listed = descriptors.filter((d) => d.source === "session");
            expect(listed).toHaveLength(1);
            expect(listed[0].detail).toBe("opened this session");
            expect(media.slots.drive(0).ref).toBe(listed[0].ref);
            expect(media.slots.drive(1).ref).toBe(listed[0].ref);
        });

        it("says when a reference names a file that was never opened", async () => {
            await expect(make().loadDiscImage("session:ghost.ssd")).rejects.toThrow("ghost.ssd was not opened");
        });

        it("lists the built-in discs", async () => {
            const { descriptors, failures } = await make().listAll();
            expect(failures).toEqual([]);
            expect(descriptors.map((d) => d.ref)).toEqual(BuiltInImages.map((image) => image.file));
        });

        it("describes one reference through its source's describer, and nothing without one or when it fails", async () => {
            vi.spyOn(console, "error").mockImplementation(() => {});
            const media = make();
            const elite = { ref: "sth:Games/Elite.zip", title: "Elite" };
            media.addDescriber("sth", async (path) => (path === "Games/Elite.zip" ? elite : undefined));
            media.addDescriber("hfe", async () => {
                throw new Error("offline");
            });
            const listed = vi.fn();
            media.addLister("builtin", listed);
            for (const ref of ["sth:Games/Elite.zip", "|Games/Elite.zip"])
                await expect(media.describe(ref)).resolves.toBe(elite);
            for (const ref of ["sth:Games/Exile.zip", "hfe:a.hfe", "elite.ssd"])
                await expect(media.describe(ref)).resolves.toBeNull();
            expect(listed).not.toHaveBeenCalled();
        });

        it("describes a github: reference on the bundled list, with the machine it needs", async () => {
            const media = make();
            addArchiveSources(media);
            await expect(media.describe("github:mattgodbolt/starglider-beeb/starglider.ssd")).resolves.toMatchObject({
                requires: MachineRequirements.Master,
            });
            await expect(media.describe("github:someone/else/disc.ssd")).resolves.toBeNull();
        });

        it.each([
            ["rejects", async () => Promise.reject(new Error("offline"))],
            [
                "throws before it can answer",
                () => {
                    throw new Error("offline");
                },
            ],
        ])("keeps listing when a source %s, and says which", async (_, lister) => {
            vi.spyOn(console, "error").mockImplementation(() => {});
            const media = make();
            media.addLister("sth", lister);
            const { descriptors, failures } = await media.listAll();
            expect(descriptors.length).toBe(BuiltInImages.length);
            expect(failures).toEqual(["sth: offline"]);
        });

        it("asks every source at once, and keeps them in the order they were added", async () => {
            const media = make();
            let releaseSlow;
            const slowAsked = new Promise((resolve) => {
                media.addLister("slow", () => {
                    resolve();
                    return new Promise((done) => (releaseSlow = () => done([{ ref: "slow" }])));
                });
            });
            const quick = vi.fn(async () => [{ ref: "quick" }]);
            media.addLister("quick", quick);
            const listing = media.listAll();
            await slowAsked;
            expect(quick).toHaveBeenCalled();
            releaseSlow();
            const { descriptors } = await listing;
            expect(descriptors.slice(-2).map((d) => d.ref)).toEqual(["slow", "quick"]);
        });
    });
});
