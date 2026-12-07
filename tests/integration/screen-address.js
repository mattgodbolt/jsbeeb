import { describe, expect, it } from "vitest";
import { TestMachine } from "../../src/test-machine.js";
import { FakeVideo, Video } from "../../src/video.js";
import { FbHeight, FbWidth, FrameCapturingVideo } from "../helpers/frame-capturing-video.js";
import { bootedTestMachine } from "./helpers.js";

// Three fields: both of an interlaced picture, whatever field the run starts in.
const PictureCycles = 120000;
const ScreenEnd = 0x8000;
const ScreenBase = [0x3000, 0x3000, 0x3000, 0x4000, 0x5800, 0x5800, 0x6000, 0x7c00];
const SamplesPerMode = 9;
const Teletext = 7;
const TeletextBlank = 0x20;
const TeletextW = 0x57;
// White on black in every bitmap mode: in MODE 2 both pixels are colour 7, not flashing 15.
const litByte = (mode) => (mode === 2 ? 0x3f : 0xff);

/** The bounding box of the framebuffer offsets `isIn` accepts, or null if it accepts none. */
function boxWhere(isIn) {
    let box = null;
    for (let y = 0; y < FbHeight; ++y) {
        for (let x = 0; x < FbWidth; ++x) {
            if (!isIn(y * FbWidth + x)) continue;
            box ??= { left: x, top: y, right: x, bottom: y };
            box.left = Math.min(box.left, x);
            box.right = Math.max(box.right, x);
            box.bottom = y;
        }
    }
    return box;
}

/** The bounding box of the pixels that differ between two frames, or null if none do. */
const changedBox = (before, after) => boxWhere((offset) => before[offset] !== after[offset]);

/** What a click on framebuffer pixel (x, y) finds. */
function addressAtPixel(video, x, y) {
    const across = (x + 0.5 - video.leftBorder) / (FbWidth - video.leftBorder - video.rightBorder);
    const down = (y + 0.5 - video.topBorder) / (FbHeight - video.topBorder - video.bottomBorder);
    return video.addressShownAt(across, down);
}

/** A machine in `mode`, scrolled so its picture starts part way through its memory and wraps. */
async function scrolledMachine(model, mode) {
    const video = new FrameCapturingVideo({ isMaster: model.startsWith("Master"), isAtom: false });
    const machine = await bootedTestMachine(model, { video });
    await machine.type(`MODE ${mode}:VDU 23,1,0;0;0;0;:FOR I=1 TO 37:PRINT:NEXT`);
    await machine.runUntilInput();
    const blank = mode === Teletext ? TeletextBlank : 0;
    for (let address = ScreenBase[mode]; address < ScreenEnd; ++address) machine.writebyte(address, blank);
    await machine.runFor(PictureCycles);
    return { machine, video, blank };
}

describe("the address of the byte drawn at a point of the screen", () => {
    it.each([
        ["B-DFS1.2", 0],
        ["B-DFS1.2", 1],
        ["B-DFS1.2", 2],
        ["B-DFS1.2", 3],
        ["B-DFS1.2", 4],
        ["B-DFS1.2", 5],
        ["B-DFS1.2", 6],
        ["B-DFS1.2", 7],
        ["Master", 7],
    ])("is the byte that lights it, on a %s in MODE %i", async (model, mode) => {
        const { machine, video, blank } = await scrolledMachine(model, mode);
        const lit = mode === Teletext ? TeletextW : litByte(mode);
        const base = ScreenBase[mode];
        const step = Math.floor((ScreenEnd - base) / SamplesPerMode);
        const found = [];
        const drawn = [];
        for (let address = base; address < ScreenEnd; address += step) {
            const before = video.frame.fb32;
            machine.writebyte(address, lit);
            await machine.runFor(PictureCycles);
            const box = changedBox(before, video.frame.fb32);
            machine.writebyte(address, blank);
            await machine.runFor(PictureCycles);
            // MODE 3, 6 and 7 leave some of their memory off the picture.
            if (!box) continue;
            drawn.push(address);
            for (const [x, y] of [
                [box.left, box.top],
                [(box.left + box.right) >> 1, (box.top + box.bottom) >> 1],
                [box.right, box.bottom],
            ])
                found.push(addressAtPixel(video, x, y));
        }
        expect(drawn.length).toBeGreaterThanOrEqual(SamplesPerMode - 2);
        expect(found).toEqual(drawn.flatMap((address) => [address, address, address]));
    });

    it("is nothing in the border, off the picture, or on a machine without a CRTC", async () => {
        const { video } = await scrolledMachine("B-DFS1.2", 0);
        for (const [x, y] of [
            [0, 0],
            [0.999, 0.999],
            [-0.01, 0.5],
            [0.5, 1],
        ])
            expect(video.addressShownAt(x, y)).toBeNull();
        expect(video.addressShownAt(0.5, 0.5)).not.toBeNull();

        const atom = new Video(false, FbWidth * FbHeight, () => {}, { isAtom: true });
        expect(atom.addressShownAt(0.5, 0.5)).toBeNull();
        expect(new FakeVideo().addressShownAt(0.5, 0.5)).toBeNull();
    });
});

/** The bounding box of the pixels that are not black, as a rectangle. */
function litArea(fb32) {
    const box = boxWhere((offset) => (fb32[offset] & 0xffffff) !== 0);
    return { x: box.left, y: box.top, width: box.right + 1 - box.left, height: box.bottom + 1 - box.top };
}

/** A booted machine whose `painted` lists what displayedArea() said as each field was painted. */
async function machineNotingAreas(model) {
    const video = new FrameCapturingVideo({ isMaster: model.startsWith("Master"), isAtom: false });
    const capture = video.paint_ext;
    const painted = [];
    video.paint_ext = (...args) => {
        capture(...args);
        painted.push(video.displayedArea());
    };
    const machine = await bootedTestMachine(model, { video });
    return { machine, video, painted };
}

// The last character row's blank scanlines, two TV lines of two framebuffer rows each.
const UnlitFootRows = { 3: 4, 6: 4 };
const TeletextNewBackground = 0x9d;
const CyclesPerScanline = 128;
const CrtcAddress = 0xfe00;
const CrtcData = 0xfe01;
const UlaControl = 0xfe20;
const Mode0UlaControl = 0x9c;

describe("where the displayed area lands in the framebuffer", () => {
    const standard = { x: 200, y: 64, width: 640, height: 512, teletext: false };
    const spaced = { ...standard, height: 500 };
    const teletext = { x: 216, y: 64, width: 640, height: 500, teletext: true };
    it.each([
        ["B-DFS1.2", "MODE 0", 0, standard],
        ["B-DFS1.2", "MODE 1", 1, standard],
        ["B-DFS1.2", "MODE 2", 2, standard],
        ["B-DFS1.2", "MODE 3", 3, spaced],
        ["B-DFS1.2", "MODE 4", 4, standard],
        ["B-DFS1.2", "MODE 5", 5, standard],
        ["B-DFS1.2", "MODE 6", 6, spaced],
        ["B-DFS1.2", "MODE 7", 7, teletext],
        ["B-DFS1.2", "*TV 3\nMODE 1", 1, { ...standard, y: 16 }],
        ["B-DFS1.2", "*TV 254\nMODE 1", 1, { ...standard, y: 96 }],
        ["B-DFS1.2", "MODE 1:VDU 23,0,2,96;0;0;0;", 1, { ...standard, x: 216 }],
        ["B-DFS1.2", "MODE 1:VDU 23,0,7,33;0;0;0;", 1, { ...standard, y: 80 }],
        ["Master", "MODE 0", 0, standard],
        ["Master", "MODE 7", 7, teletext],
        ["Master", "*TV 3\nMODE 1", 1, { ...standard, y: 16 }],
    ])("is where a whole-screen background lights, on a %s after %j", async (model, commands, mode, expected) => {
        const { machine, video, painted } = await machineNotingAreas(model);
        await machine.type(`${commands}:VDU 23,1,0;0;0;0;`);
        await machine.runUntilInput();
        const background = mode === Teletext ? TeletextNewBackground : litByte(mode);
        for (let address = ScreenBase[mode]; address < ScreenEnd; ++address) machine.writebyte(address, background);
        await machine.runFor(PictureCycles);

        // Both fields of an interlaced picture.
        expect(painted.slice(-2)).toEqual([expected, expected]);
        if (!expected) return;
        const unlitFootRows = UnlitFootRows[mode] ?? 0;
        const { x, y, width, height } = expected;
        expect(litArea(video.frame.fb32)).toEqual({ x, y, width, height: height - unlitFootRows });
    });

    it.each([
        [6, 40],
        [7, 20],
    ])("is unknown from the first paint on after R%i becomes %i", async (register, value) => {
        const { machine, painted } = await machineNotingAreas("B-DFS1.2");
        await machine.type("MODE 1");
        await machine.runUntilInput();
        await machine.runUntilVblank();
        expect(painted.at(-1)).toEqual(standard);

        machine.writebyte(CrtcAddress, register);
        machine.writebyte(CrtcData, value);
        painted.length = 0;
        await machine.runUntilVblank();
        await machine.runUntilVblank();
        expect(painted).toEqual([null, null]);
    });

    it("is unknown until a frame is drawn from its start, and says the mode it was drawn in", async () => {
        expect(new FrameCapturingVideo({ isMaster: false, isAtom: false }).displayedArea()).toBeNull();

        const { machine, video, painted } = await machineNotingAreas("B-DFS1.2");
        expect(painted[0]).toBeNull();
        await machine.runFor(PictureCycles);
        const teletext = video.displayedArea();
        expect(teletext).not.toBeNull();
        while (video.vertCounter === 0 || video.vertCounter >= video.regs[6]) await machine.runFor(CyclesPerScanline);
        const teletextPartWay = video.snapshotState();
        await machine.type("MODE 0");
        await machine.runFor(PictureCycles);

        video.restoreState(teletextPartWay);
        expect(video.displayedArea()).toBeNull();
        painted.length = 0;
        await machine.runFor(PictureCycles);
        expect(painted[0]).toBeNull();
        expect(video.displayedArea()).toEqual(teletext);

        machine.writebyte(UlaControl, Mode0UlaControl);
        expect(video.displayedArea()).toEqual(teletext);
    });

    it("is never known on a machine without a CRTC", async () => {
        const atom = new TestMachine("Atom");
        await atom.initialise();
        await atom.runFor(PictureCycles);
        expect(atom.processor.video.displayedArea()).toBeNull();
        expect(new FakeVideo().displayedArea()).toBeNull();
    });
});
