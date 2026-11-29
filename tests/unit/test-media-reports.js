// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { followMedia } from "../../src/web/media-reports.js";
import { MediaSlots } from "../../src/web/media-slots.js";
import { Drives } from "../../src/web/drives.js";
import { DriveTracks } from "../../src/url-params.js";
import { discFor } from "../../src/fdc.js";
import { failedFor, LoadFailures } from "../../src/loader.js";
import { fakeFdc, fakeUrlState, sentEvents, ssdImage, teardownDom } from "./helpers.js";

const elite = { ref: "sth:Games/Elite.zip", kind: "disc", title: "Elite", publisher: "", detail: "", source: "sth" };
const chuckie = {
    ref: "sth:AnF/Chuckie.zip",
    kind: "tape",
    title: "Chuckie",
    publisher: "",
    detail: "",
    source: "sth",
};
const opened = { ...elite, ref: "session:mine.ssd", title: "mine.ssd", source: "session" };

describe("followMedia", () => {
    let fdc;
    let loader;
    let urlState;
    let drives;
    let slots;

    beforeEach(() => {
        fdc = fakeFdc();
        const tapeInterface = { tape: undefined, setTape: vi.fn((tape) => (tapeInterface.tape = tape)) };
        loader = { loadDiscImage: vi.fn(), loadTapeImage: vi.fn() };
        urlState = fakeUrlState();
        drives = new Drives({ fdc, hasDiscDrives: true, driveTracks: [DriveTracks.auto, DriveTracks.auto] });
        slots = new MediaSlots({ loader, drives, processor: { fdc, tapeInterface } });
        followMedia({ slots, drives }, urlState);
    });

    afterEach(teardownDom);

    const ssd = (name) => discFor(name, ssdImage());
    const deferred = () => {
        let resolve;
        let reject;
        const promise = new Promise((yes, no) => {
            resolve = yes;
            reject = no;
        });
        return { promise, resolve, reject };
    };

    describe("the URL", () => {
        it.each([
            ["drive 1's disc as disc2", {}, (s) => s.drive(1), elite, {}, { disc2: elite.ref }],
            ["the deck's tape as tape", {}, (s) => s.deck, chuckie, {}, { tape: chuckie.ref }],
            [
                "drive 0's disc as disc1, displacing a bare disc",
                { disc: "old.ssd" },
                (s) => s.drive(0),
                elite,
                {},
                { disc1: elite.ref },
            ],
            ["no file opened this session", {}, (s) => s.drive(0), opened, {}, {}],
            ["nothing it was told not to", {}, (s) => s.drive(0), elite, { inUrl: false }, {}],
            ["nothing for a load that failed", { disc1: "old.ssd" }, (s) => s.drive(0), null, {}, { disc1: "old.ssd" }],
        ])("names %s", async (_, before, slotOf, descriptor, options, after) => {
            vi.spyOn(console, "error").mockImplementation(() => {});
            Object.assign(urlState.params, before);
            loader.loadDiscImage.mockImplementation(async () =>
                descriptor ? ssd("x.ssd") : Promise.reject(new Error("gone")),
            );
            loader.loadTapeImage.mockResolvedValue({ name: "chuckie.uef" });
            await slots.load(slotOf(slots), descriptor ?? elite, options);
            expect(urlState.params).toEqual(after);
        });

        it("leaves a URL alone that already names the disc, however it spells the drive", async () => {
            urlState.params.disc = "elite.ssd";
            vi.spyOn(urlState, "set");
            loader.loadDiscImage.mockResolvedValue(ssd("elite.ssd"));
            await slots.load(slots.drive(0), { ...elite, ref: "elite.ssd" });
            await slots.load(slots.drive(1), { ...elite, ref: "elite.ssd" }, { inUrl: false });
            expect(urlState.set).not.toHaveBeenCalled();
            expect(urlState.params).toEqual({ disc: "elite.ssd" });
        });

        it("names the reference a fetch of its own ends up with, and the last load asked for", async () => {
            const first = deferred();
            loader.loadDiscImage.mockReturnValueOnce(first.promise);
            const firstLoad = slots.load(slots.drive(0), elite);
            await slots.load(slots.drive(0), elite, {
                fetch: async () => ({ media: ssd("fresh.ssd"), ref: "gd:xyz/fresh.ssd" }),
            });
            first.resolve(ssd("a.ssd"));
            await firstLoad;
            expect(urlState.params).toEqual({ disc1: "gd:xyz/fresh.ssd" });
        });

        it("clears a slot ejected", async () => {
            loader.loadDiscImage.mockResolvedValue(ssd("elite.ssd"));
            await slots.load(slots.drive(0), elite);
            slots.eject(slots.drive(0));
            expect(urlState.params).toEqual({});
        });

        it("pins a drive at the 40/80 switch's setting each time it is thrown or followed", () => {
            drives.setTracksPerStep(1, 2);
            expect(urlState.params).toEqual({ drive1Tracks: "40" });
            drives.setTracksPerStep(1, 1);
            fdc.drives[1].tracksPerStep = 2;
            slots.restored();
            expect(urlState.params).toEqual({ drive1Tracks: "40" });
        });
    });

    describe("analytics", () => {
        let sent;

        beforeEach(() => {
            sent = sentEvents();
            vi.spyOn(console, "error").mockImplementation(() => {});
        });

        it("notes a load with where it came from, how it was asked for and how it ended", async () => {
            loader.loadDiscImage.mockResolvedValue(ssd("elite.ssd"));
            await slots.load(slots.drive(1), elite, { entry: "list" });
            loader.loadTapeImage.mockResolvedValue(null);
            await slots.load(slots.deck, chuckie, { entry: "url" });
            expect(sent("media_load")).toEqual([
                { media_source: "sth", kind: "disc", slot: "drive1", entry: "list", ref: elite.ref, result: "loaded" },
                { media_source: "sth", kind: "tape", slot: "deck", entry: "url", ref: chuckie.ref, result: "nothing" },
            ]);
            expect(sent("load_failed")).toEqual([]);
        });

        it("names the user's own media only by its source, and takes the reference a fetch ends up with", async () => {
            const making = { ...elite, ref: undefined, title: "fresh.ssd", source: "gdrive" };
            await slots.load(slots.drive(0), making, {
                entry: "create",
                fetch: async () => ({ media: ssd("fresh.ssd"), ref: "gd:xyz/fresh.ssd" }),
            });
            await slots.load(slots.drive(0), making, {
                entry: "create",
                fetch: async () => {
                    throw new Error("Drive is full");
                },
            });
            expect(sent("media_load")).toEqual([
                {
                    media_source: "gdrive",
                    kind: "disc",
                    slot: "drive0",
                    entry: "create",
                    ref: "gdrive",
                    result: "loaded",
                },
                { media_source: "gdrive", kind: "disc", slot: "drive0", entry: "create", result: "failed" },
            ]);
        });

        it("notes why a load failed, as the error says, or as other", async () => {
            loader.loadDiscImage.mockRejectedValueOnce(failedFor(new Error("gone"), LoadFailures.notFound));
            await slots.load(slots.drive(0), elite, { entry: "retry" });
            loader.loadTapeImage.mockRejectedValueOnce(new Error("odd"));
            await slots.load(slots.deck, chuckie, { entry: "list" });
            expect(sent("media_load").map(({ result }) => result)).toEqual(["failed", "failed"]);
            expect(sent("load_failed")).toEqual([
                { media_source: "sth", kind: "disc", reason: "not_found" },
                { media_source: "sth", kind: "tape", reason: "other" },
            ]);
        });

        it("notes an overtaken load as overtaken, and not as a failure", async () => {
            const first = deferred();
            loader.loadDiscImage.mockReturnValueOnce(first.promise).mockResolvedValueOnce(ssd("b.ssd"));
            const firstLoad = slots.load(slots.drive(0), elite, { entry: "list" });
            await slots.load(slots.drive(0), { ...elite, ref: "sth:B.zip" }, { entry: "list" });
            first.reject(new Error("late"));
            await firstLoad;
            expect(sent("media_load").map(({ result }) => result)).toEqual(["loaded", "overtaken"]);
            expect(sent("load_failed")).toEqual([]);
        });

        it("notes media put straight in as loaded", () => {
            slots.put(slots.drive(1), ssd("mine.ssd"), "session:1/mine.ssd", { entry: "drop" });
            slots.put(slots.drive(0), ssd("saved.ssd"), undefined, { entry: "restore" });
            expect(sent("media_load")).toEqual([
                {
                    media_source: "session",
                    kind: "disc",
                    slot: "drive1",
                    entry: "drop",
                    ref: "session",
                    result: "loaded",
                },
                { kind: "disc", slot: "drive0", entry: "restore", result: "loaded" },
            ]);
        });
    });
});
