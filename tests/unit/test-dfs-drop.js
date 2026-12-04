import { describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";

import { DfsDrop, DfsDropAnswer } from "../../src/web/dfs-drop.js";
import { discFor } from "../../src/fdc.js";
import { readDfsCatalogue } from "../../src/dfs-catalogue.js";
import { sectorSide } from "../../src/disc.js";
import { DriveTracks } from "../../src/url-params.js";

const elite = () => discFor("elite.ssd", new Uint8Array(fs.readFileSync("public/discs/elite.ssd")));
const hostFile = (path, length = 10) => ({ path, data: new Uint8Array(length) });

function setUp({ disc = undefined, spinning = false, answer = DfsDropAnswer.add, confirmed = true, tracks } = {}) {
    const drive = { disc, spinning };
    const slot = {
        get media() {
            return drive.disc;
        },
    };
    const slots = { drive: () => slot, rewrite: vi.fn((_, change) => change()) };
    const media = { slots, loadDiscFile: vi.fn() };
    const drives = { fdc: { drives: [drive] }, driveTracks: [tracks ?? DriveTracks.auto] };
    const choose = vi.fn(async () => answer);
    const confirm = vi.fn(async () => confirmed);
    return { drop: new DfsDrop({ media, drives, choose, confirm }), drive, media, choose, confirm };
}
const namesOn = (side) => readDfsCatalogue(side).files.map(({ dir, name }) => `${dir}.${name}`);

describe("files dropped on a drive", () => {
    it("puts them on a new disc, without asking, in an empty drive", async () => {
        const { drop, media, choose } = setUp();
        const words = await drop.put([hostFile("LOADER")], 0, "drop");
        expect(choose).not.toHaveBeenCalled();
        const [[name, image, driveIndex, entry]] = media.loadDiscFile.mock.calls;
        expect([name, driveIndex, entry]).toEqual(["LOADER.ssd", 0, "drop"]);
        expect(readDfsCatalogue(image)).toMatchObject({ title: "LOADER", sectors: 800 });
        expect(namesOn(image)).toEqual(["$.LOADER"]);
        expect(words).toBe("Put $.LOADER (no .inf, so load and exec are 0) on a new disc, LOADER.ssd, in drive 0.");
    });

    it("makes a 40 track disc for a drive set to 40 tracks", async () => {
        const { drop, media } = setUp({ tracks: DriveTracks.forty });
        await drop.put([hostFile("LOADER")], 0);
        expect(readDfsCatalogue(media.loadDiscFile.mock.calls[0][1]).sectors).toBe(400);
    });

    it("adds them to the DFS disc in the drive when asked to, through the slot", async () => {
        const disc = elite();
        const { drop, media, choose } = setUp({ disc });
        const words = await drop.put([hostFile("NEW")], 0);
        expect(choose.mock.calls[0]).toEqual([
            'Add $.NEW to "Elite" in drive 0, or put them on a new disc in its place?',
            ["Add to this disc", "New disc"],
            "Cancel",
        ]);
        expect(media.slots.rewrite).toHaveBeenCalledTimes(1);
        expect(namesOn(sectorSide(disc, false))).toContain("$.NEW");
        expect(media.loadDiscFile).not.toHaveBeenCalled();
        expect(words).toBe("Added $.NEW (no .inf, so load and exec are 0) to the disc in drive 0.");
    });

    it("puts them on a new disc in place of the one in the drive when asked to", async () => {
        const disc = elite();
        const before = sectorSide(disc, false);
        const { drop, media } = setUp({ disc, answer: DfsDropAnswer.newDisc });
        await drop.put([hostFile("NEW")], 0);
        expect(media.loadDiscFile).toHaveBeenCalledTimes(1);
        expect(sectorSide(disc, false)).toEqual(before);
    });

    it("leaves everything alone when the question is cancelled", async () => {
        const disc = elite();
        const { drop, media } = setUp({ disc, answer: null });
        expect(await drop.put([hostFile("NEW")], 0)).toBeNull();
        expect(media.slots.rewrite).not.toHaveBeenCalled();
        expect(media.loadDiscFile).not.toHaveBeenCalled();
    });

    it.each([true, false])("asks before replacing a file already there, replacing it %s", async (confirmed) => {
        const disc = elite();
        const { drop, confirm, media } = setUp({ disc, confirmed });
        const words = await drop.put([hostFile("T.CODE", 3)], 0);
        expect(confirm.mock.calls[0]).toEqual(["Replace T.CODE on the disc?", "Replace", "Cancel"]);
        expect(media.slots.rewrite).toHaveBeenCalledTimes(confirmed ? 1 : 0);
        expect(words === null).toBe(!confirmed);
        const code = readDfsCatalogue(sectorSide(disc, false)).files.find(
            ({ dir, name }) => dir === "T" && name === "CODE",
        );
        expect(code.length).toBe(confirmed ? 3 : 0x4e1d);
    });

    const spoilt = (spoil) => () => {
        const disc = elite();
        spoil(disc);
        return disc;
    };
    // Sector 1's file entry count is not a multiple of 8, as no DFS would write it.
    const notDfs = () => discFor("other.ssd", new Uint8Array(512).fill(3, 0x105, 0x106));

    it.each([
        ["It is write protected.", spoilt((disc) => (disc.isWriteable = false))],
        ["It has no DFS catalogue.", notDfs],
        [
            "It has sectors a DFS disc could not: it may be ADFS, or copy protected.",
            spoilt((disc) => disc.getTrack(false, 3).pulses2Us.fill(0, 600, 700)),
        ],
        ["$.!BOOT is locked on the disc, so it cannot be replaced.", elite, "!BOOT"],
        ["There is no room for $.HUGE", elite, "HUGE", 100 * 1024],
    ])(
        "offers only a new disc in place of one the files cannot go on, before asking anything else: %s",
        async (reason, discToSpoil, name = "NEW", length = 10) => {
            const { drop, choose, confirm, media } = setUp({ disc: discToSpoil() });
            await drop.put([hostFile(name, length)], 0);
            expect(choose).not.toHaveBeenCalled();
            expect(confirm).toHaveBeenCalledTimes(1);
            expect(confirm.mock.calls[0][0]).toContain(`cannot be added to the disc in drive 0. ${reason}`);
            expect(media.slots.rewrite).not.toHaveBeenCalled();
            expect(media.loadDiscFile).toHaveBeenCalledTimes(1);
        },
    );

    it.each([
        ["the drive turned", (drive) => (drive.spinning = true)],
        ["the disc was changed", (drive) => (drive.disc = elite())],
    ])("writes nothing, on either answer, when %s while the question was up", async (_, meanwhile) => {
        for (const answer of [DfsDropAnswer.add, DfsDropAnswer.newDisc]) {
            const disc = elite();
            const before = sectorSide(disc, false);
            const state = setUp({ disc });
            state.choose.mockImplementation(async () => {
                meanwhile(state.drive);
                return answer;
            });
            await expect(state.drop.put([hostFile("NEW")], 0)).rejects.toThrow("nothing was written");
            expect(sectorSide(disc, false)).toEqual(before);
            expect(state.media.slots.rewrite).not.toHaveBeenCalled();
            expect(state.media.loadDiscFile).not.toHaveBeenCalled();
        }
    });

    it.each([
        ["two files of one name", [hostFile("a/X"), hostFile("b/X")], "$.X is there twice among the files."],
        ["more files than any disc holds", Array.from({ length: 32 }, (_, i) => hostFile(`F${i}`)), "holds 31 files"],
        ["a file bigger than any disc", [hostFile("HUGE", 800 * 256)], "There is no room for $.HUGE"],
    ])("refuses %s without offering a new disc that could not take them", async (_, files, message) => {
        const { drop, choose, confirm, media } = setUp({ disc: elite() });
        await expect(drop.put(files, 0)).rejects.toThrow(message);
        expect(choose).not.toHaveBeenCalled();
        expect(confirm).not.toHaveBeenCalled();
        expect(media.loadDiscFile).not.toHaveBeenCalled();
    });

    it.each([
        ["a drive that is turning", { spinning: true }, [hostFile("NEW")], "Drive 0 is busy"],
        ["a file DFS cannot name", {}, [hostFile("much too long")], "Nothing was written."],
        ["no files at all", {}, [hostFile(".DS_Store")], "There were no files"],
    ])("refuses %s, saying why", async (_, state, files, message) => {
        const { drop, media } = setUp(state);
        await expect(drop.put(files, 0)).rejects.toThrow(message);
        expect(media.slots.rewrite).not.toHaveBeenCalled();
        expect(media.loadDiscFile).not.toHaveBeenCalled();
    });
});
