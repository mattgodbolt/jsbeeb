// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MediaSlots, SlotChangedEvent, SlotInstalledEvent } from "../../src/web/media-slots.js";
import { Drives } from "../../src/web/drives.js";
import { DriveTracks } from "../../src/url-params.js";
import { discFor } from "../../src/fdc.js";
import { SlotMedia, slotsOnFakes } from "../helpers/media-slots.js";
import { deferred, ssdImage, teardownDom } from "./helpers.js";

const { elite, chuckie, opened } = SlotMedia;

describe("MediaSlots", () => {
    let fdc;
    let tapeInterface;
    let loader;
    let slots;
    let loadFailures;
    let recent;
    let changes;

    beforeEach(() => {
        ({ fdc, tapeInterface, loader, slots, loadFailures, recent } = slotsOnFakes());
        changes = [];
        slots.addEventListener(SlotChangedEvent.type, ({ slot }) => changes.push(slot.name));
    });

    afterEach(teardownDom);

    const ssd = (name) => discFor(name, ssdImage());

    describe("loading", () => {
        it("puts a disc in the drive it was asked for, saying so twice over and once that it went in", async () => {
            const disc = ssd("elite.ssd");
            loader.loadDiscImage.mockResolvedValue(disc);
            const installed = [];
            slots.addEventListener(SlotInstalledEvent.type, ({ slot }) => installed.push(slot.name));
            expect(await slots.load(slots.drive(1), elite)).toBe("loaded");
            expect(loader.loadDiscImage).toHaveBeenCalledWith("sth:Games/Elite.zip", "auto");
            expect(fdc.drives[1].disc).toBe(disc);
            expect(slots.drive(1).ref).toBe("sth:Games/Elite.zip");
            expect(changes).toEqual(["drive 1", "drive 1"]);
            expect(installed).toEqual(["drive 1"]);
        });

        it("puts a tape in the deck", async () => {
            const tape = { name: "chuckie.uef" };
            loader.loadTapeImage.mockResolvedValue(tape);
            expect(await slots.load(slots.deck, chuckie)).toBe("loaded");
            expect(tapeInterface.setTape).toHaveBeenCalledWith(tape);
        });

        it("knows a slot by the file opened this session that it holds, which the URL cannot name", async () => {
            loader.loadDiscImage.mockResolvedValue(ssd("mine.ssd"));
            await slots.load(slots.drive(0), opened);
            expect(slots.drive(0).ref).toBe("session:mine.ssd");
            expect(slots.drive(0).inUrl).toBe(false);
            expect(slots.holding("session:mine.ssd")).toBe(slots.drive(0));
        });

        it("shows the load in flight, and a failure with what failed", async () => {
            const pending = deferred();
            loader.loadDiscImage.mockReturnValue(pending.promise);
            const loading = slots.load(slots.drive(0), elite);
            expect(slots.drive(0).busy).toBe(elite);
            pending.reject(new Error("HTTP 404"));
            expect(await loading).toBe("failed");
            expect(slots.drive(0).busy).toBeNull();
            expect(slots.drive(0).failed).toEqual({ descriptor: elite, error: new Error("HTTP 404") });
            expect(loadFailures).toEqual([["Elite from STH archive", new Error("HTTP 404")]]);
        });

        it("ends up with the last load asked for, whichever finishes first", async () => {
            const first = deferred();
            const second = ssd("b.ssd");
            loader.loadDiscImage.mockReturnValueOnce(first.promise).mockResolvedValueOnce(second);
            const firstLoad = slots.load(slots.drive(0), elite);
            const secondLoad = slots.load(slots.drive(0), { ...elite, ref: "sth:B.zip", title: "B" });
            expect(await secondLoad).toBe("loaded");
            first.resolve(ssd("a.ssd"));
            expect(await firstLoad).toBe("overtaken");
            expect(fdc.drives[0].disc).toBe(second);
            expect(slots.drive(0).ref).toBe("sth:B.zip");
        });

        it("keeps a failure from an overtaken load to itself", async () => {
            const first = deferred();
            loader.loadDiscImage.mockReturnValueOnce(first.promise).mockResolvedValueOnce(ssd("b.ssd"));
            const firstLoad = slots.load(slots.drive(0), elite);
            await slots.load(slots.drive(0), { ...elite, ref: "sth:B.zip" });
            first.reject(new Error("late"));
            expect(await firstLoad).toBe("overtaken");
            expect(slots.drive(0).failed).toBeNull();
            expect(loadFailures).toEqual([]);
        });

        it.each([
            ["a load in flight that arrives", (pending) => pending.resolve(ssd("late.ssd"))],
            ["a load in flight that fails", (pending) => pending.reject(new Error("late"))],
            ["a load asked for after", () => slots.load(slots.drive(0), elite)],
            ["media put in after", () => slots.put(slots.drive(0), ssd("dropped.ssd"), "session:dropped.ssd")],
        ])("puts nothing in, reports nothing and fetches nothing more once disposed: %s", async (_, after) => {
            const pending = deferred();
            loader.loadDiscImage.mockReturnValueOnce(pending.promise).mockResolvedValue(ssd("elite.ssd"));
            const inFlight = slots.load(slots.drive(0), elite);
            slots.dispose();
            await after(pending);
            pending.resolve(null);
            await inFlight;
            expect(fdc.drives[0].disc).toBeUndefined();
            expect(loadFailures).toEqual([]);
            expect(loader.loadDiscImage).toHaveBeenCalledTimes(1);
        });

        it("announces no slot change after its load failure listener disposes it", async () => {
            loader.loadDiscImage.mockRejectedValue(new Error("missing"));
            slots.onLoadFailure = () => {
                slots.dispose();
                changes = [];
            };
            await slots.load(slots.drive(0), elite);
            expect(changes).toEqual([]);
        });

        it("settles a slot whose load resolved to nothing, without a failure", async () => {
            loader.loadDiscImage.mockResolvedValue(null);
            expect(await slots.load(slots.drive(0), elite)).toBe("nothing");
            expect(slots.drive(0).busy).toBeNull();
            expect(slots.drive(0).failed).toBeNull();
            expect(loadFailures).toEqual([]);
        });

        it("takes the media a fetch of its own makes, and the reference it says it has", async () => {
            const made = ssd("fresh.ssd");
            const outcome = await slots.load(
                slots.drive(0),
                { ...elite, title: "fresh.ssd", source: "gdrive" },
                {
                    fetch: async () => ({ media: made, ref: "gd:xyz/fresh.ssd" }),
                },
            );
            expect(outcome).toBe("loaded");
            expect(fdc.drives[0].disc).toBe(made);
            expect(slots.drive(0).ref).toBe("gd:xyz/fresh.ssd");
        });

        it("notes what went in each slot as loaded recently, but not a load that failed", async () => {
            loader.loadTapeImage.mockResolvedValue({ name: "chuckie.uef" });
            await slots.load(slots.deck, chuckie);
            slots.put(slots.drive(1), ssd("mine.ssd"), opened.ref, { inUrl: false });
            loader.loadDiscImage.mockRejectedValue(new Error("Not found"));
            await slots.load(slots.drive(0), elite);
            expect(recent.rank(opened)).toBe(0);
            expect(recent.rank(chuckie)).toBe(1);
            expect(recent.rank(elite)).toBe(-1);
        });

        it("fails a disc load, in words, on a machine without disc drives", async () => {
            const drives = new Drives({
                fdc,
                hasDiscDrives: false,
                driveTracks: [DriveTracks.auto, DriveTracks.auto],
            });
            const none = new MediaSlots({ loader, drives, processor: { fdc, tapeInterface }, onLoadFailure: () => {} });
            loader.loadDiscImage.mockResolvedValue(ssd("elite.ssd"));
            expect(await none.load(none.drive(0), elite)).toBe("failed");
            expect(none.drive(0).failed.error.message).toBe("This machine has no disc drives");
            expect(fdc.loadDisc).not.toHaveBeenCalled();
        });
    });

    describe("putting in and taking out", () => {
        it.each([
            ["a load", () => slots.load(slots.drive(0), elite, { recent: false })],
            ["media put in", () => slots.put(slots.drive(0), ssd("elite.ssd"), elite.ref, { recent: false })],
        ])("leaves what was loaded recently alone when told %s is not a new one", async (_, putIn) => {
            loader.loadDiscImage.mockResolvedValue(ssd("elite.ssd"));
            await putIn();
            expect(fdc.drives[0].disc).toBeTruthy();
            expect(recent.rank(elite)).toBe(-1);
        });

        const dropped = ssd("dropped.ssd");
        it.each([
            [
                "puts media that is to hand straight in",
                () => slots.put(slots.drive(0), dropped, "session:dropped.ssd", { inUrl: false }),
                dropped,
            ],
            ["ejects", () => slots.eject(slots.drive(0)), undefined],
        ])("%s, overtaking any load in flight", async (_, act, left) => {
            const pending = deferred();
            loader.loadDiscImage.mockReturnValue(pending.promise);
            const loading = slots.load(slots.drive(0), elite);
            act();
            expect(slots.drive(0).busy).toBeNull();
            pending.resolve(ssd("elite.ssd"));
            expect(await loading).toBe("overtaken");
            expect(fdc.drives[0].disc).toBe(left);
        });

        it("changes a disc where it is, refusing the input log as a disc change does and saying the slot changed", () => {
            const disc = ssd("mine.ssd");
            slots.put(slots.drive(0), disc, "session:mine.ssd");
            const refuse = vi.fn();
            slots.processor.inputLog = { refuse };
            changes.length = 0;
            const change = vi.fn(() => expect(refuse).toHaveBeenCalledWith("a disc change in drive 0"));
            slots.rewrite(slots.drive(0), change);
            expect(change).toHaveBeenCalledTimes(1);
            expect(changes).toEqual([slots.drive(0).name]);
            expect(fdc.drives[0].disc).toBe(disc);
        });

        it("keeps a disc changed where it is over a load into its drive still in flight", async () => {
            const disc = ssd("mine.ssd");
            slots.put(slots.drive(0), disc, "session:mine.ssd");
            const pending = deferred();
            loader.loadDiscImage.mockReturnValue(pending.promise);
            const loading = slots.load(slots.drive(0), elite);
            slots.rewrite(slots.drive(0), () => {});
            expect(slots.drive(0).busy).toBeNull();
            pending.resolve(ssd("elite.ssd"));
            expect(await loading).toBe("overtaken");
            expect(fdc.drives[0].disc).toBe(disc);
        });

        it("ejects, clearing the drive and the reference", async () => {
            loader.loadDiscImage.mockResolvedValue(ssd("elite.ssd"));
            await slots.load(slots.drive(0), elite);
            slots.eject(slots.drive(0));
            expect(fdc.drives[0].disc).toBeUndefined();
            expect(slots.drive(0).ref).toBeUndefined();
            expect(slots.holding("sth:Games/Elite.zip")).toBeNull();
        });

        it("leaves what was loaded recently alone on an eject", async () => {
            loader.loadDiscImage.mockResolvedValue(ssd("elite.ssd"));
            await slots.load(slots.drive(0), elite);
            slots.eject(slots.drive(0));
            expect(recent.entries).toEqual([{ ref: elite.ref, kind: "disc" }]);
        });

        it("ejects the tape likewise", async () => {
            loader.loadTapeImage.mockResolvedValue({ name: "t.uef" });
            await slots.load(slots.deck, chuckie);
            slots.eject(slots.deck);
            expect(tapeInterface.setTape).toHaveBeenLastCalledWith(undefined);
        });

        it("says every slot changed once a state has been restored, the switches first", () => {
            const followed = vi.spyOn(slots.drives, "followRestoredPitch");
            slots.restored();
            expect(followed.mock.calls).toEqual([[0], [1]]);
            expect(changes).toEqual(["drive 0", "drive 1", "the deck"]);
        });
    });
});
