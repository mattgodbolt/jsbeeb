// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Drives, TracksChangedEvent } from "../../src/web/drives.js";
import { DiscLayout } from "../../src/disc.js";
import { DriveTracks } from "../../src/url-params.js";
import { NoticeKind } from "../../src/notice.js";
import { discFor } from "../../src/fdc.js";
import { captureDownloads, fakeFdc, ssdImage, teardownDom } from "./helpers.js";
import { fmDiscWithSector } from "../helpers/disc-builders.js";

function fakeDisc({ name = "game.ssd", savesChanges = false, is40Track = false } = {}) {
    const disc = { name, savesChanges, is40Track, onFirstWrite: null };
    disc.notifyOnFirstTrackWrite = (callback) => (disc.onFirstWrite = callback);
    return disc;
}

describe("Drives", () => {
    let fdc;
    let confirm;
    let notices;
    let handling;

    beforeEach(() => {
        vi.useFakeTimers();
        fdc = fakeFdc();
        confirm = vi.fn().mockResolvedValue(false);
        notices = [];
        handling = [];
    });

    afterEach(teardownDom);

    const make = (driveTracks = [DriveTracks.auto, DriveTracks.auto]) =>
        new Drives({
            fdc,
            hasDiscDrives: true,
            driveTracks,
            onNotice: ({ message, kind, quietKey }) => {
                notices.push(message);
                handling.push([kind, quietKey]);
            },
        });

    describe("what the URL fixed each drive at", () => {
        it("loads an image contiguously for a drive fixed at 80 tracks, and lets the others be detected", () => {
            const drives = make([DriveTracks.eighty, DriveTracks.forty]);
            expect(drives.layoutForDrive(0)).toBe(DiscLayout.contiguous);
            expect(drives.layoutForDrive(1)).toBe(DiscLayout.auto);
            expect(make().layoutForDrive(0)).toBe(DiscLayout.auto);
        });

        it("turns the setting into a tracks-per-step, or nothing when the drive is on auto", () => {
            const drives = make([DriveTracks.forty, DriveTracks.eighty]);
            expect(drives.tracksPerStepForDrive(0)).toBe(2);
            expect(drives.tracksPerStepForDrive(1)).toBe(1);
            expect(make().tracksPerStepForDrive(0)).toBeUndefined();
        });

        it("sets a fixed drive's switch as soon as it is built", () => {
            make([DriveTracks.forty, DriveTracks.auto]);
            expect(fdc.drives[0].tracksPerStep).toBe(2);
            expect(fdc.drives[1].tracksPerStep).toBe(1);
        });
    });

    describe("putDiscIn", () => {
        it("hands the disc and the fixed setting to the FDC", () => {
            const disc = fakeDisc();
            make([DriveTracks.eighty, DriveTracks.auto]).putDiscIn(0, disc);
            expect(fdc.loadDisc).toHaveBeenCalledWith(0, disc, 1);
            expect(fdc.drives[0].disc).toBe(disc);
        });

        it("says when an unfixed drive switched itself for the disc", () => {
            make().putDiscIn(1, fakeDisc({ name: "forty.ssd", is40Track: true }));
            expect(notices).toEqual([expect.stringContaining("Drive 1 switched to 40 track for forty.ssd")]);
        });

        it("says nothing when the switch did not move", () => {
            make().putDiscIn(0, fakeDisc());
            expect(notices).toEqual([]);
        });

        it("says nothing about a switch the user fixed, whatever the disc", () => {
            make([DriveTracks.forty, DriveTracks.auto]).putDiscIn(0, fakeDisc({ is40Track: false }));
            expect(notices).toEqual([]);
        });
    });

    describe("what the drives hold", () => {
        it("ejects a disc, leaving the drive empty", () => {
            const drives = make();
            drives.putDiscIn(0, fakeDisc());
            drives.eject(0);
            expect(fdc.drives[0].disc).toBeUndefined();
        });

        it("keeps a fixed switch where the user put it across an eject", () => {
            const drives = make([DriveTracks.forty, DriveTracks.auto]);
            drives.putDiscIn(0, fakeDisc({ is40Track: false }));
            drives.eject(0);
            expect(fdc.loadDisc).toHaveBeenLastCalledWith(0, undefined, 2);
        });

        it("lets an unfixed switch rest at 80 track once the drive is empty", () => {
            const drives = make();
            drives.putDiscIn(1, fakeDisc({ is40Track: true }));
            drives.eject(1);
            expect(fdc.drives[1].tracksPerStep).toBe(1);
        });
    });

    describe("unsaved writes", () => {
        it("warns on the first write to a disc whose changes go nowhere", () => {
            const disc = fakeDisc({ name: "elite.ssd" });
            make().putDiscIn(0, disc);
            expect(notices).toEqual([]);
            disc.onFirstWrite();
            expect(notices).toEqual(["Changes to elite.ssd are not saved."]);
            expect(handling).toEqual([[NoticeKind.unsavedChanges, "quietDiscNotSaved"]]);
        });

        it("warns once, however many discs are written", () => {
            const drives = make();
            const first = fakeDisc({ name: "a.ssd" });
            const second = fakeDisc({ name: "b.ssd" });
            drives.putDiscIn(0, first);
            drives.putDiscIn(1, second);
            first.onFirstWrite();
            second.onFirstWrite();
            expect(notices).toHaveLength(1);
            drives.putDiscIn(0, fakeDisc({ name: "c.ssd" }));
            expect(fdc.drives[0].disc.onFirstWrite).toBeNull();
        });

        it("does not watch a disc that saves its own changes", () => {
            const disc = fakeDisc({ savesChanges: true });
            make().putDiscIn(0, disc);
            expect(disc.onFirstWrite).toBeNull();
        });
    });

    describe("downloads", () => {
        it("say so instead of saving when the drive is empty", async () => {
            const drives = make();
            await drives.downloadSsdOrDsd(0, { confirm });
            drives.downloadHfe(1);
            expect(notices).toEqual([
                expect.stringContaining("no disc in drive 0"),
                expect.stringContaining("no disc in drive 1"),
            ]);
            expect(confirm).not.toHaveBeenCalled();
        });

        it("give a drive's disc as a sector image, and nothing for an empty drive", async () => {
            const drives = make();
            expect(await drives.sectorImage(1, { confirm })).toBeNull();
            drives.putDiscIn(0, discFor("a.ssd", ssdImage()));
            const image = await drives.sectorImage(0, { confirm });
            expect(image.length).toBe(ssdImage().length);
            expect(confirm).not.toHaveBeenCalled();
        });

        it.each([
            ["a.ssd", "a.ssd", "a.hfe"],
            ["", "disc1.ssd", "disc1.hfe"],
        ])("name a disc called %j after itself or, with no name, its drive", async (name, ssdName, hfeName) => {
            const downloads = captureDownloads();
            const drives = make();
            drives.putDiscIn(1, discFor(name, ssdImage()));
            await drives.downloadSsdOrDsd(1, { confirm });
            drives.downloadHfe(1);
            expect(downloads().map((file) => file.name)).toEqual([ssdName, hfeName]);
        });

        it.each([
            [true, true],
            [false, false],
        ])("ask the confirm they are given before saving what fits; answered %s, they save %s", async (yes, saves) => {
            const drives = make();
            drives.putDiscIn(0, fmDiscWithSector({ sector: 12 }));
            const asked = vi.fn().mockResolvedValue(yes);
            expect(!!(await drives.sectorImage(0, { confirm: asked }))).toBe(saves);
            expect(asked).toHaveBeenCalledWith(
                expect.stringMatching(/Save it as HFE to keep everything\. Save anyway/),
                "Save anyway",
                "Cancel",
            );
        });
    });

    describe("the 40/80 switch", () => {
        it("leaves the settings it was built from alone", () => {
            const driveTracks = [DriveTracks.auto, DriveTracks.auto];
            make(driveTracks).setTracksPerStep(1, 2);
            expect(driveTracks).toEqual([DriveTracks.auto, DriveTracks.auto]);
        });

        it("moves the drive's switch, pins the drive there, and says so", () => {
            const drives = make();
            const seen = [];
            drives.addEventListener(TracksChangedEvent.type, ({ driveIndex }) => seen.push(driveIndex));
            drives.setTracksPerStep(1, 2);
            expect(fdc.drives[1].tracksPerStep).toBe(2);
            expect(drives.tracksPerStepForDrive(1)).toBe(2);
            drives.setTracksPerStep(1, 1);
            expect(fdc.drives[1].tracksPerStep).toBe(1);
            expect(drives.tracksPerStepForDrive(1)).toBe(1);
            expect(seen).toEqual([1, 1]);
        });

        it("reads the next disc at the pitch the switch was thrown to", () => {
            const drives = make();
            drives.setTracksPerStep(0, 2);
            drives.putDiscIn(0, fakeDisc({ is40Track: false }));
            expect(fdc.loadDisc).toHaveBeenLastCalledWith(0, expect.anything(), 2);
            expect(notices).toEqual([]);
        });

        it("follows a restored state's pitch when pinned, and leaves an auto drive be", () => {
            const drives = make([DriveTracks.forty, DriveTracks.auto]);
            fdc.drives[0].tracksPerStep = 1;
            fdc.drives[1].tracksPerStep = 2;
            drives.followRestoredPitch(0);
            drives.followRestoredPitch(1);
            expect(drives.tracksPerStepForDrive(0)).toBe(1);
            expect(drives.tracksPerStepForDrive(1)).toBeUndefined();
        });

        it("pins a drive that was on auto even when the switch does not move", () => {
            const drives = make();
            const seen = vi.fn();
            drives.addEventListener(TracksChangedEvent.type, seen);
            drives.setTracksPerStep(0, 1);
            expect(drives.tracksPerStepForDrive(0)).toBe(1);
            expect(seen).toHaveBeenCalledTimes(1);
            drives.setTracksPerStep(0, 1);
            expect(seen).toHaveBeenCalledTimes(1);
        });
    });
});
