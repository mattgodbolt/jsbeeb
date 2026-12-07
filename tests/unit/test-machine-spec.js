import { describe, expect, it, vi } from "vitest";

import { IrqSource } from "../../src/6502.js";
import { FirstCmosByteRegister } from "../../src/cmos.js";
import { cmosFor, machineSpec, nullIo, romsForFittings } from "../../src/machine-spec.js";
import { findModel, TEST_6502 } from "../../src/models.js";

describe("a CPU fitted from a spec", () => {
    const build = (spec = machineSpec()) => new TEST_6502.Cpu(TEST_6502, { ...nullIo(), config: spec });

    it("is fitted as the spec says", () => {
        const cpu = build(machineSpec({ cpuMultiplier: 2, keyLayout: "natural" }));
        expect(cpu.cpuMultiplier).toBe(2);
        expect(cpu.keyLayout).toBe("natural");
        expect(cpu.hasTube).toBe(false);
    });

    it("changes the key layout for the keyboard and for the next reset alike", () => {
        const cpu = build();
        const viaLayout = vi.spyOn(cpu.sysvia, "setKeyLayout");
        cpu.setKeyLayout("gaming");
        expect(cpu.keyLayout).toBe("gaming");
        expect(viaLayout).toHaveBeenCalledWith("gaming");
    });

    it.each([0xfc00, 0xfc08, 0xfc80, 0xfcf0])("maps a fitted MIDI interface at %s", (midiAddress) => {
        const sendByte = vi.fn();
        const cpu = build(machineSpec({ hasMidiInterface: true, midiAddress, midiOutput: { sendByte } }));

        expect(cpu.peekDevice(midiAddress) & 0x02).toBe(0x02);
        cpu.writeDevice(midiAddress + 1, 0x90);
        expect(sendByte).toHaveBeenCalledWith(0x90, expect.any(Number));
        expect(cpu.readDevice(midiAddress) & 0x02).toBe(0);

        cpu.scheduler.polltime(640);
        expect(cpu.peekDevice(midiAddress) & 0x02).toBe(0x02);
        expect(cpu.readDevice(midiAddress) & 0x02).toBe(0x02);
    });

    it("carries a byte in flight across a snapshot, and resets the MIDI ACIA for one without it", () => {
        const fitted = machineSpec({ hasMidiInterface: true, midiInterrupt: "irq" });
        const source = build(fitted);
        source.writeDevice(0xfc00, 0x20);
        source.writeDevice(0xfc01, 0x90);
        source.scheduler.polltime(100);
        const inFlight = source.snapshotState();

        const restored = build(fitted);
        restored.restoreState(inFlight);
        expect(restored.peekDevice(0xfc00) & 0x02).toBe(0);
        expect(restored.peekDevice(0xfc01)).toBe(0x90);
        expect(restored.interrupt & IrqSource.midi).toBe(0);
        restored.scheduler.polltime(540);
        expect(restored.peekDevice(0xfc00) & 0x02).toBe(0x02);
        expect(restored.interrupt & IrqSource.midi).toBe(IrqSource.midi);

        restored.writeDevice(0xfc01, 0x90);
        restored.restoreState(build().snapshotState());
        expect(restored.peekDevice(0xfc00) & 0x02).toBe(0x02);
    });

    it("drives the CPU NMI line when the MIDI interrupt pin is configured as NMI", () => {
        const cpu = build(machineSpec({ hasMidiInterface: true, midiInterrupt: "nmi" }));

        cpu.writeDevice(0xfc00, 0x20);
        expect(cpu.nmi).toBe(true);

        cpu.writeDevice(0xfc01, 0x90);
        expect(cpu.nmi).toBe(false);
        cpu.scheduler.polltime(640);
        expect(cpu.nmi).toBe(true);
    });
});

describe("machineSpec", () => {
    it("fills in everything a machine needs by default", () => {
        const spec = machineSpec();
        expect(spec.keyLayout).toBe("physical");
        expect(spec.cpuMultiplier).toBe(1);
        expect(spec.tube).toBeNull();
        expect(spec.midiAddress).toBe(0xfc00);
        expect(spec.midiInterrupt).toBe("none");
        expect(spec.extraRoms).toEqual([]);
        expect(spec.userPort.read()).toBe(0xff);
    });

    it("takes what it is given and ignores an undefined override", () => {
        const spec = machineSpec({ cpuMultiplier: 2, tubeCpuMultiplier: undefined, extraRoms: ["a.rom"] });
        expect(spec.cpuMultiplier).toBe(2);
        expect(spec.tubeCpuMultiplier).toBe(1);
        expect(spec.extraRoms).toEqual(["a.rom"]);
    });

    it("refuses a field it does not know, including one every object inherits", () => {
        expect(() => machineSpec({ keylayout: "natural" })).toThrow("Unknown machine spec fields: keylayout");
        expect(() => machineSpec({ toString: () => "" })).toThrow("Unknown machine spec fields: toString");
    });

    it("cannot be changed afterwards", () => {
        const spec = machineSpec();
        expect(Object.isFrozen(spec)).toBe(true);
        expect(Object.isFrozen(spec.extraRoms)).toBe(true);
        expect(Object.isFrozen(spec.keymap)).toBe(true);
    });
});

describe("romsForFittings", () => {
    const anfs = "master/anfs-4.25.rom";
    const none = { hasEconet: false, hasMusic5000: false, hasTeletextAdaptor: false };
    const everything = { hasEconet: true, hasMusic5000: true, hasTeletextAdaptor: true };
    const mine = "https://example.com/ats-3.0.rom?raw=1";
    const banked = (...roms) => roms.map((rom, bank) => ({ bank, rom }));

    it.each([
        ["B-DFS1.2", none, [], [], ["user.rom"], [], ["user.rom"]],
        ["B-DFS1.2", { ...none, hasMusic5000: true }, [], [], [], ["ample.rom"], []],
        ["B-DFS1.2", { ...none, hasTeletextAdaptor: true }, [], [], [], ["ats-3.0.rom"], []],
        ["B-DFS1.2", { ...none, hasEconet: true }, [], [], [], [], []],
        ["Master", { ...none, hasEconet: true }, [], [], [], [anfs], []],
        ["Master", everything, [], [], [], [anfs, "ample.rom", "ats-3.0.rom"], []],
        [
            "Master",
            everything,
            [],
            [],
            ["user.rom", mine, "anfs-4.25.rom"],
            ["anfs-4.25.rom", "ample.rom", mine],
            ["user.rom"],
        ],
        [
            "Master",
            everything,
            [],
            [],
            ["github:me/roms/ample.rom", "local:ample.rom"],
            [anfs, "github:me/roms/ample.rom", "ats-3.0.rom"],
            ["local:ample.rom"],
        ],
        ["Master", everything, [], banked("user.rom", "local:ample.rom", anfs), [], ["ats-3.0.rom"], []],
        ["B-DFS1.2", everything, ["BASIC.ROM", "ample.rom"], [], ["ample.rom"], ["ats-3.0.rom"], ["ample.rom"]],
        ["B-DFS1.2", everything, [], [], ["ATS-3.0.ROM"], ["ample.rom", "ats-3.0.rom"], ["ATS-3.0.ROM"]],
    ])(
        "fits a %s with %o, model ROMs %o, named banks %o and extra ROMs %o with %o, leaving %o",
        (name, fittings, modelRoms, bankRoms, extraRoms, fittedRoms, leftOver) => {
            const model = findModel(name);
            expect(romsForFittings({ model, ...fittings, modelRoms, bankRoms, extraRoms })).toEqual({
                fittedRoms,
                extraRoms: leftOver,
            });
        },
    );
});

describe("cmosFor's initial bytes", () => {
    const LanguageAndFilingSystem = 5;
    const FloppyDriveSettings = 11;
    const MasterRegister = (byte) => FirstCmosByteRegister + byte;
    const LastEepromByte = 127;
    const stored = (length, value) => ({ load: () => Array(length).fill(value), save() {} });
    const station = { stationId: 0x42 };
    const chipByte = (chip, address) => {
        const { registers, bytes } = chip.inspect();
        return (registers ?? bytes)[address];
    };

    it.each([
        ["Master", null, null, { [LanguageAndFilingSystem]: 0x49 }, MasterRegister(LanguageAndFilingSystem), 0x49],
        ["MasterADFS", null, null, { [LanguageAndFilingSystem]: 0x49 }, MasterRegister(LanguageAndFilingSystem), 0x49],
        ["MasterADFS", null, null, { [FloppyDriveSettings]: 0xc9 }, MasterRegister(LanguageAndFilingSystem), 0xcd],
        ["MasterCompact", null, null, { [LastEepromByte]: 0xb2 }, LastEepromByte, 0xb2],
        ["Master", null, station, { 0: 7 }, MasterRegister(0), 0x42],
        ["MasterCompact", null, station, { 0: 7 }, 0, 0x42],
        [
            "Master",
            stored(64, 0x19),
            null,
            { [LanguageAndFilingSystem]: 0x49 },
            MasterRegister(LanguageAndFilingSystem),
            0x19,
        ],
        ["MasterCompact", stored(128, 0x22), null, { [LastEepromByte]: 0xb2 }, LastEepromByte, 0x22],
    ])(
        "on a %s stored in %o with Econet %o, %o leaves chip address %i holding %i",
        (name, store, econet, initial, address, value) => {
            expect(chipByte(cmosFor(findModel(name), store, econet, initial), address)).toBe(value);
        },
    );

    it("saves its first settings, which a later machine on the store keeps over its own, its override still made", () => {
        let saved = null;
        const store = { load: () => saved && [...saved], save: (bytes) => (saved = [...bytes]) };
        const model = findModel("MasterADFS");
        cmosFor(model, store, null, { [LanguageAndFilingSystem]: 0x49 });
        const later = cmosFor(model, store, null, { [LanguageAndFilingSystem]: 0x29 });
        expect(chipByte(later, MasterRegister(LanguageAndFilingSystem))).toBe(0x4d);
    });

    it.each([
        ["B-DFS1.2", null, { 0: 1 }, "The BBC B with 8271 (DFS 1.2) has no CMOS RAM or EEPROM to set"],
        ["Atom", null, { 0: 1 }, "has no CMOS RAM or EEPROM to set"],
        ["Master", null, { 50: 1 }, "There is no CMOS byte 50; they are 0 to 49"],
        ["Master", stored(48, 0), { 50: 1 }, "There is no CMOS byte 50; they are 0 to 49"],
        ["MasterCompact", null, { 128: 1 }, "There is no CMOS byte 128; they are 0 to 127"],
        ["MasterCompact", stored(128, 0), { 128: 1 }, "There is no CMOS byte 128; they are 0 to 127"],
        ["MasterCompact", null, { [-1]: 1 }, "There is no CMOS byte -1"],
        ["MasterCompact", null, { "0x10": 1 }, "There is no CMOS byte 0x10"],
        ["MasterCompact", null, { NaN: 1 }, "There is no CMOS byte NaN"],
        ["MasterCompact", null, { 1.5: 1 }, "There is no CMOS byte 1.5"],
        ["Master", null, { 5: 0x100 }, "CMOS byte 5 cannot hold 256, which is not 0 to 255"],
    ])("refuses, on a %s stored in %o, %o", (name, store, initial, error) => {
        expect(() => cmosFor(findModel(name), store, null, initial)).toThrow(error);
    });
});
