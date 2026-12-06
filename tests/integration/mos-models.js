import { describe, expect, it, vi } from "vitest";

import { AmxButtons } from "../../src/amx-mouse.js";
import { defaultCmos } from "../../src/cmos.js";
import { defaultEeprom } from "../../src/pcd8572.js";
import { keyCodes } from "../../src/keymap.js";
import { JoystickLines } from "../../src/digital-joystick.js";
import { TestMachine } from "../../src/test-machine.js";
import { Video } from "../../src/video.js";
import { bootedTestMachine, screenLines } from "./helpers.js";

const FramebufferPixels = 1024 * 1024;

/** Types each line and runs to the next prompt, then gives the screen's lines. */
async function typeLines(machine, lines) {
    for (const line of lines) {
        await machine.type(line);
        await machine.runUntilInput(10);
    }
    return screenLines(machine);
}

describe.each([
    { model: "B-DFS1.2", startup: ["BBC Computer 32K", "Acorn DFS", "BASIC", ">"], vsyncAddress: 0xdd15 },
    { model: "B-US", startup: ["Acorn OS", "Acorn DFS", "BASIC", ">"], vsyncAddress: 0xdcec },
    { model: "B-German", startup: ["Acorn OS 32K", "Acorn DFS", "BASIC", ">"], vsyncAddress: 0xdd15 },
    { model: "B-MOS0.10", startup: ["BBC Computer 32K", "BASIC", ">"], vsyncAddress: 0xdf12 },
])("the $model MOS", ({ model, startup, vsyncAddress }) => {
    it("boots to BASIC with its own banner, runs a line and changes mode without touching a VideoNuLA", async () => {
        const onMissingVideoNula = vi.fn();
        const video = new Video(false, FramebufferPixels, () => {}, { onMissingVideoNula });
        const machine = await bootedTestMachine(model, { video }, 10);
        expect(screenLines(machine)).toEqual(startup);

        await machine.type("PRINT 6*7");
        await machine.runUntilInput(10);
        expect(screenLines(machine).slice(-2)).toEqual(["42", ">"]);

        await machine.type("MODE 2");
        await machine.runUntilInput(10);
        expect(onMissingVideoNula).not.toHaveBeenCalled();
    });

    it("stops at its vertical sync interrupt", async () => {
        const video = new Video(false, FramebufferPixels, () => {});
        const machine = new TestMachine(model, { video });
        await machine.initialise();
        await machine.runUntilVblank();
        expect(machine.processor.pc).toBe(vsyncAddress);
    });
});

it("will not wait for the vertical sync of an OS it does not know", async () => {
    const machine = new TestMachine("Master");
    await machine.initialise();
    await expect(machine.runUntilVblank()).rejects.toThrow("BBC Master 128 (DFS)");
});

it.each(["Master", "MasterADFS", "MasterCompact"])(
    "the %s MOS boots and changes mode without touching a VideoNuLA",
    async (model) => {
        const onMissingVideoNula = vi.fn();
        const video = new Video(true, FramebufferPixels, () => {}, {
            onMissingVideoNula,
        });
        const machine = await bootedTestMachine(model, { video }, 10);
        await machine.type("MODE 2");
        await machine.runUntilInput(10);
        expect(onMissingVideoNula).not.toHaveBeenCalled();
    },
);

it("the Master Compact boots MOS 5.10 from its 64K ROM, with ADFS and BASIC in the banks above, and runs a line", async () => {
    const machine = await bootedTestMachine("MasterCompact", undefined, 10);
    expect(screenLines(machine)).toEqual(["Acorn MOS", "Acorn ADFS", "BASIC", ">"]);
    await machine.type("PRINT 6*7");
    await machine.runUntilInput(10);
    expect(screenLines(machine).slice(-2)).toEqual(["42", ">"]);
});

describe("the Master Compact's EEPROM", () => {
    const OsbyteReadCmos = 0xa1;
    const CmosSizeQuery = 0xff;
    const ResultAddress = 0x70;

    it("is the 128 bytes MOS 5.10 asks for, and keeps what *CONFIGURE writes for the next machine", async () => {
        let stored = null;
        const cmosPersistence = { load: () => stored && [...stored], save: (bytes) => (stored = [...bytes]) };
        const machine = await bootedTestMachine("MasterCompact", { cmosPersistence }, 10);
        const lines = await typeLines(machine, [
            `A%=${OsbyteReadCmos}:X%=${CmosSizeQuery}:?${ResultAddress}=(USR(&FFF4) AND &FF0000) DIV &10000`,
            "*STATUS FDRIVE",
            "*CONFIGURE FDRIVE 1",
        ]);
        expect(machine.readbyte(ResultAddress)).toBe(0x7f);
        expect(lines.slice(-3)).toEqual(["3", ">*CONFIGURE FDRIVE 1", ">"]);

        const next = await bootedTestMachine("MasterCompact", { cmosPersistence }, 10);
        expect((await typeLines(next, ["*STATUS FDRIVE"])).slice(-2)).toEqual(["1", ">"]);
    });
});

const SectorBytes = 256;
const AdfsLSectors = 80 * 2 * 16;
const RootSector = 2;
const DirectorySectors = 5;
const MapChecksum = 0xff;
const MapTotalSectors = 0xfc;
const MapFreeListEnd = 0xfe;
const MapEntryBytes = 3;
const DirectoryName = 0x4cc;
const DirectoryParent = 0x4d6;
const DirectoryTitle = 0x4d9;
const DirectoryTailMarker = 0x4fb;
const Hugo = [..."Hugo"].map((char) => char.charCodeAt(0));
const Root = [..."$\r"].map((char) => char.charCodeAt(0));

// ADFS sums each map sector from byte &FE down to byte 0, adding each carry back in.
function mapChecksum(sector) {
    let sum = 0xff;
    for (let i = 0xfe; i >= 0; --i) {
        if (sum > 0xff) sum = (sum + 1) & 0xff;
        sum += sector[i];
    }
    return sum & 0xff;
}

function put24(bytes, offset, value) {
    bytes.set([value & 0xff, (value >> 8) & 0xff, value >> 16], offset);
}

/** A freshly formatted 640K ADFS disc: the free space map, and an empty root directory. */
function blankAdfsL() {
    const image = new Uint8Array(AdfsLSectors * SectorBytes);
    const [starts, lengths] = [0, 1].map((n) => image.subarray(n * SectorBytes, (n + 1) * SectorBytes));
    const firstFree = RootSector + DirectorySectors;
    put24(starts, 0, firstFree);
    put24(starts, MapTotalSectors, AdfsLSectors);
    put24(lengths, 0, AdfsLSectors - firstFree);
    lengths[MapFreeListEnd] = MapEntryBytes;
    starts[MapChecksum] = mapChecksum(starts);
    lengths[MapChecksum] = mapChecksum(lengths);
    const root = image.subarray(RootSector * SectorBytes, firstFree * SectorBytes);
    root.set(Hugo, 1);
    root.set(Root, DirectoryName);
    put24(root, DirectoryParent, RootSector);
    root.set(Root, DirectoryTitle);
    root.set(Hugo, DirectoryTailMarker);
    return image;
}

// MOS 5.10's EEPROM is the Master 128's CMOS from byte 14, after the clock's registers.
const Defaults1 = 11;
const MasterClockRegisters = 14;

describe.each([
    { model: "MasterADFS", settings: defaultCmos, defaults1: MasterClockRegisters + Defaults1 },
    { model: "MasterCompact", settings: defaultEeprom, defaults1: Defaults1 },
])("the $model, with *CONFIGURE DIR and no disc", ({ model, settings, defaults1 }) => {
    const NoDirBit = 0x40;
    const NoDiscSeconds = 3;
    const StatusMotorOn = 0x80;
    const StatusBusy = 0x01;

    it("waits for a disc, as a Master 128's 5.25in drive does, and boots once one goes in", async () => {
        const stored = [...settings];
        stored[defaults1] &= ~NoDirBit;
        const cmosPersistence = { load: () => [...stored], save: () => {} };
        const machine = new TestMachine(model, { cmosPersistence });
        await machine.initialise();
        await expect(machine.runUntilInput(NoDiscSeconds)).rejects.toThrow("did not hit appropriate breakpoint");
        const { status, selectedDrive } = machine.processor.fdc.inspect();
        expect({ status: status & (StatusMotorOn | StatusBusy), selectedDrive }).toEqual({
            status: StatusMotorOn | StatusBusy,
            selectedDrive: 0,
        });

        machine.loadDiscData(blankAdfsL(), "blank.adl");
        await machine.runUntilInput(10);
        expect(screenLines(machine)).toEqual(["Acorn MOS", "Acorn ADFS", "BASIC", ">"]);
    });
});

describe("the Master Compact's joystick", () => {
    const HoldSeconds = 1;

    it("is what MOS 5.10 reads into ADVAL(0)'s switches, and steers ADVAL(1) and ADVAL(2) while held", async () => {
        const machine = await bootedTestMachine("MasterCompact", undefined, 10);
        const joystick = machine.processor.digitalJoystick;
        const hold = async (lines) => {
            joystick.setLines(lines);
            await machine.runFor(HoldSeconds * machine.model.cyclesPerSecond);
        };
        const printed = async (expression) => {
            await machine.type(`PRINT ${expression}`);
            await machine.runUntilInput(10);
            return screenLines(machine).at(-2).trim();
        };

        await hold(JoystickLines.right | JoystickLines.fire);
        // ADVAL(0)'s switches run right, up, down, left from bit 7, and FIRE in bit 0.
        expect(await printed("~ADVAL(0) AND &FF")).toBe("81");
        await hold(JoystickLines.left | JoystickLines.up);
        expect(await printed("~ADVAL(0) AND &FF")).toBe("50");
        expect(await printed("ADVAL(1)>0 AND ADVAL(2)>0")).toBe("-1");
        await hold(0);
        expect(await printed("ADVAL(0) AND &FF")).toBe("0");
    });
});

describe("the Master Compact's keyboard", () => {
    const KeyHoldSeconds = 0.1;

    it("types @ as shift and 0, and its blank key, where the BBC has @, types nothing", async () => {
        const machine = await bootedTestMachine("MasterCompact", undefined, 10);
        const KeyHoldCycles = KeyHoldSeconds * machine.model.cyclesPerSecond;
        machine.keyDown(keyCodes.BACK_QUOTE);
        await machine.runFor(KeyHoldCycles);
        machine.keyUp(keyCodes.BACK_QUOTE);
        await machine.runFor(KeyHoldCycles);
        expect((await typeLines(machine, ['PRINT ASC"@"'])).slice(-3)).toEqual(['>PRINT ASC"@"', "64", ">"]);
    });
});

describe("the Master Compact's mouse", () => {
    // ADVAL(0)'s FIRE, left and down: the joystick's lines on PB0 to PB2. The mouse's X2 and Y2 are on up and right.
    const FireLeftDown = 0x31;

    it("is in its joystick's place, its buttons the joystick's lines on the same pins to MOS 5.10", async () => {
        const machine = await bootedTestMachine("MasterCompact", { hasAmxMouse: true }, 10);
        const read = async (buttons) => {
            machine.processor.amxMouse.setButtons(buttons);
            await machine.type(`PRINT ~ADVAL(0) AND &${FireLeftDown.toString(16)}`);
            await machine.runUntilInput(10);
            return screenLines(machine).at(-2).trim();
        };
        expect([
            await read(AmxButtons.left),
            await read(AmxButtons.middle),
            await read(AmxButtons.right),
            await read(0),
        ]).toEqual(["1", "10", "20", "0"]);
    });
});

describe("the Master Compact's ADFS on its 1772", () => {
    it("catalogues a blank disc, then saves a program to it and loads it back", async () => {
        const machine = await bootedTestMachine("MasterCompact", undefined, 10);
        machine.loadDiscData(blankAdfsL(), "blank.adl");
        const lines = await typeLines(machine, [
            "*CAT",
            '10 PRINT "SAVED"',
            'SAVE "PROG"',
            "NEW",
            'LOAD "PROG"',
            "RUN",
        ]);
        expect(lines.slice(4, 8)).toEqual([
            "$                   (00)",
            "Drive:0             Option 00 (Off )",
            'Dir. "Unset"        Lib. "Unset"',
            '>10 PRINT "SAVED"',
        ]);
        expect(lines.slice(-2)).toEqual(["SAVED", ">"]);
    });
});

it.each(["Master", "MasterCompact"])("starts the %s LOUD", async (model) => {
    const machine = await bootedTestMachine(model, undefined, 10);
    await machine.type("*STATUS LOUD");
    await machine.runUntilInput(10);
    expect(screenLines(machine).slice(-2)).toEqual(["Loud", ">"]);
});

describe("the Master's TIME$", () => {
    it.each([
        { set: "Tue,20 Oct 2026.12:34:00", shown: "Tue,20 Oct 2026.12:34" },
        { set: "Tue,28 Dec 1999.23:58:00", shown: "Mon,28 Dec 2099.23:58" },
        { set: "Sat,15 Mar 1980.01:02:00", shown: "Fri,15 Mar 2080.01:02" },
        { from: "Sun,01 Feb 2026.12:00:00", set: "Tue,31 Mar 2026.12:00:00", shown: "Tue,31 Mar 2026.12:00" },
        { from: "Wed,15 Apr 2026.12:00:00", set: "Fri,31 Jul 2026.12:00:00", shown: "Fri,31 Jul 2026.12:00" },
        { from: "Sun,01 Feb 2026.12:00:00", set: "Tue,29 Feb 2028.12:00:00", shown: "Tue,29 Feb 2028.12:00" },
    ])("reads back $set as $shown", async ({ from, set, shown }) => {
        const machine = await bootedTestMachine("Master", undefined, 10);
        for (const time of [from, set].filter(Boolean)) {
            await machine.type(`TIME$="${time}"`);
            await machine.runUntilInput(10);
        }
        await machine.type("PRINT LEFT$(TIME$, 21)");
        await machine.runUntilInput(10);
        expect(screenLines(machine).slice(-2)).toEqual([shown, ">"]);
    });

    it("is a fixed date on the Compact, which has no clock to set", async () => {
        const machine = await bootedTestMachine("MasterCompact", undefined, 10);
        await machine.type('TIME$="Tue,20 Oct 2026.12:34:00"');
        await machine.runUntilInput(10);
        await machine.type("PRINT TIME$");
        await machine.runUntilInput(10);
        expect(screenLines(machine).slice(-2)).toEqual(["Fri,31 Dec 1999.23:59:59", ">"]);
    });
});

it("MOS 0.10 names itself to *FX0", async () => {
    const machine = await bootedTestMachine("B-MOS0.10", undefined, 10);
    await machine.type("*FX0");
    await machine.runUntilInput(10);
    expect(screenLines(machine).slice(-2)).toEqual(["OS EPROM 0.10", ">"]);
});
