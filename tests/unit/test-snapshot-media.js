// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reloadSnapshotMedia, snapshotMedia } from "../../src/web/snapshot-media.js";
import { DiscLayout } from "../../src/disc.js";
import { MediaSlots } from "../../src/web/media-slots.js";
import { RecentMedia } from "../../src/web/media-catalogue.js";
import { followMedia } from "../../src/web/media-reports.js";
import { Drives } from "../../src/web/drives.js";
import { DriveTracks } from "../../src/url-params.js";
import { discFor } from "../../src/fdc.js";
import { fakeFdc, fakeUrlState, sentEvents, ssdImage, teardownDom, toasts } from "./helpers.js";

afterEach(teardownDom);

describe("snapshot media manifest", () => {
    const urlDisc = { originalImageCrc32: 0x1234, is40Track: false, originalImageData: null };
    const localDisc = {
        originalImageCrc32: 0x5678,
        is40Track: true,
        originalImageData: new Uint8Array([1, 2]),
        name: "mine.ssd",
    };
    const slotsHolding = (drive0, drive1) => ({
        driveSlots: [
            { index: 0, media: drive0?.disc ?? null, ref: drive0?.ref },
            { index: 1, media: drive1?.disc ?? null, ref: drive1?.ref },
        ],
    });

    it("is nothing when no drive holds anything worth recording", () => {
        expect(snapshotMedia(slotsHolding())).toBeUndefined();
    });

    it("names a disc by its reference and carries its CRC and layout", () => {
        const manifest = snapshotMedia(slotsHolding({ disc: urlDisc, ref: "sth:ELITE.zip" }));
        expect(manifest).toEqual({
            disc1: "sth:ELITE.zip",
            disc1Crc32: 0x1234,
            disc1Layout: DiscLayout.contiguous,
        });
    });

    it("embeds the bytes of a local disc, with its name and 40 track layout, whatever it is called", () => {
        const manifest = snapshotMedia(slotsHolding({ disc: localDisc, ref: "session:mine.ssd" }));
        expect(manifest.disc1).toBeUndefined();
        expect(manifest.disc1ImageData).toBe(localDisc.originalImageData);
        expect(manifest.disc1Name).toBe("mine.ssd");
        expect(manifest.disc1Layout).toBe(DiscLayout.expanded40);
    });

    it("records drive 1 under its own keys", () => {
        const manifest = snapshotMedia(slotsHolding(null, { disc: urlDisc, ref: "b.ssd" }));
        expect(manifest.disc2).toBe("b.ssd");
        expect(manifest.disc2Crc32).toBe(0x1234);
    });

    it("names the page's own boot disc, which the URL does not, by the reference its slot knows", () => {
        const manifest = snapshotMedia(slotsHolding({ disc: { ...urlDisc, name: "elite.ssd" }, ref: "elite.ssd" }));
        expect(manifest.disc1).toBe("elite.ssd");
        expect(manifest.disc1Crc32).toBe(0x1234);
    });
});

describe("reloading a snapshot's media", () => {
    let deps;
    let fdc;
    let slots;
    let sent;

    beforeEach(() => {
        sent = sentEvents();
        fdc = fakeFdc();
        deps = {
            model: { name: "B-DFS1.2", hasDiscDrives: true },
            media: { loadDiscImage: vi.fn() },
            urlState: fakeUrlState(),
        };
        const drives = new Drives({
            fdc,
            hasDiscDrives: true,
            driveTracks: [DriveTracks.auto, DriveTracks.auto],
        });
        slots = new MediaSlots({ loader: deps.media, drives, processor: { fdc }, recent: new RecentMedia(null) });
        followMedia({ slots, drives }, deps.urlState);
        deps.media.slots = slots;
    });

    const ssd = (name) => discFor(name, ssdImage());
    const crc = ssd("any.ssd").originalImageCrc32;
    const reload = (manifest) => reloadSnapshotMedia({ ...deps, fdc }, manifest);

    it("does nothing for a snapshot with none", async () => {
        await reload(undefined);
        expect(deps.media.loadDiscImage).not.toHaveBeenCalled();
        expect(fdc.drives.map((drive) => drive.disc)).toEqual([undefined, undefined]);
    });

    it("leaves out the disc a state from a machine without drives recorded", async () => {
        deps.model.hasDiscDrives = false;
        await reload({ disc1: "elite.ssd", disc1Crc32: crc });
        expect(deps.media.loadDiscImage).not.toHaveBeenCalled();
        expect(toasts()).toEqual([]);
    });

    it("reloads a URL-sourced disc from its source and names it in the URL, but not as loaded recently", async () => {
        const loaded = ssd("ELITE.ssd");
        deps.media.loadDiscImage.mockResolvedValue(loaded);
        await reload({ disc1: "sth:ELITE.zip", disc1Crc32: crc });
        expect(deps.media.loadDiscImage).toHaveBeenCalledWith("sth:ELITE.zip", DiscLayout.contiguous);
        expect(fdc.drives[0].disc).toBe(loaded);
        expect(deps.urlState.params).toEqual({ disc1: "sth:ELITE.zip" });
        expect(slots.recent.entries).toEqual([]);
        expect(sent("media_load")).toEqual([expect.objectContaining({ slot: "drive0", entry: "restore" })]);
        expect(toasts()).toEqual([]);
    });

    it("restores drive 1 alongside drive 0", async () => {
        const loaded = ssd("B.ssd");
        deps.media.loadDiscImage.mockResolvedValue(loaded);
        await reload({ disc2: "b.ssd" });
        expect(fdc.drives[1].disc).toBe(loaded);
        expect(deps.urlState.params).toEqual({ disc2: "b.ssd" });
    });

    it("restores over a disc that keeps its changes at its source, however its bytes have moved on", async () => {
        const loaded = ssd("mine.ssd");
        loaded.addTrackWriteListener(() => {}, true);
        deps.media.loadDiscImage.mockResolvedValue(loaded);
        await reload({ disc1: "local:mine.ssd", disc1Crc32: crc + 1 });
        expect(fdc.drives[0].disc).toBe(loaded);
        expect(slots.drive(0).ref).toBe("local:mine.ssd");
    });

    it("refuses to restore when the source has changed under the state", async () => {
        deps.media.loadDiscImage.mockResolvedValue(ssd("ELITE.ssd"));
        await expect(reload({ disc1: "sth:ELITE.zip", disc1Crc32: crc + 1 })).rejects.toThrow(
            "ELITE.ssd has changed since this state was saved",
        );
        expect(fdc.drives[0].disc).toBeUndefined();
    });

    it.each([
        ["an empty drive", undefined, {}, "does not record where the disc in drive 0 came from"],
        ["a different disc", { originalImageCrc32: 0x9999 }, {}, "does not hold a matching disc"],
        [
            "the matching disc laid out differently",
            { originalImageCrc32: 0x1234, is40Track: true },
            { disc1Layout: DiscLayout.contiguous },
            "does not hold a matching disc",
        ],
    ])("refuses a state with a CRC but no source over %s", async (_, inDrive, manifest, message) => {
        fdc.drives[0].disc = inDrive;
        await expect(reload({ disc1Crc32: 0x1234, ...manifest })).rejects.toThrow(message);
        expect(fdc.drives[0].disc).toBe(inDrive);
    });

    it("accepts a sourceless state when the drive already holds the matching disc", async () => {
        const inDrive = { name: "elite.ssd", originalImageCrc32: 0x1234 };
        fdc.drives[0].disc = inDrive;
        await reload({ disc1Crc32: 0x1234 });
        expect(fdc.drives[0].disc).toBe(inDrive);
        expect(deps.media.loadDiscImage).not.toHaveBeenCalled();
    });

    it("round-trips the media of a default-boot session", async () => {
        const bootDisc = ssd("elite.ssd");
        slots.put(slots.drive(0), bootDisc, "elite.ssd", { inUrl: false });
        const manifest = snapshotMedia(slots);
        slots.eject(slots.drive(0));
        deps.media.loadDiscImage.mockResolvedValue(bootDisc);
        await reload(manifest);
        expect(deps.media.loadDiscImage).toHaveBeenCalledWith("elite.ssd", DiscLayout.contiguous);
        expect(fdc.drives[0].disc).toBe(bootDisc);
        expect(slots.drive(0).ref).toBe("elite.ssd");
    });

    it.each([
        ["as bytes", (image) => image],
        ["serialised as a plain object", (image) => Object.fromEntries(image.entries())],
    ])("rebuilds an embedded local disc from its image %s and keeps it out of the URL", async (_, asSaved) => {
        const image = ssdImage();
        await reload({ disc1ImageData: asSaved(image), disc1Name: "mine.ssd", disc1Layout: DiscLayout.contiguous });
        expect(fdc.drives[0].disc.name).toBe("mine.ssd");
        expect(fdc.drives[0].disc.originalImageCrc32).toBe(crc);
        expect(slots.drive(0).ref).toBeUndefined();
        expect(deps.urlState.params).toEqual({});
    });
});
